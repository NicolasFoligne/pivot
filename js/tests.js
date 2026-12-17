// Tests automatiques affichés par tests.html (vert = réussi, rouge = échec).
// Couvre le tokenizer, la lettre pivot, les règles du moteur (minutage, montée,
// phrases, chapitres, marque-page), l'import (nettoyage PDF, extraction ePub, DRM, empreinte),
// les chapitres sur deux niveaux, les statistiques et la sauvegarde.

import { segmenter, VERSION_TOKENIZER } from './tokenizer.js';
import { indexPivot, decouperMot } from './pivot.js';
import { construireTexte, ciblePhrasePrecedente, cibleSuivante, facteurDuree, cheminChapitre, titresA } from './format-interne.js';
import { Moteur, vitesseMontee, bornerVitesse } from './moteur.js';
import { creerMarquePage, repositionner } from './marque-page.js';
import { DEMO } from './demo.js';
import {
  nettoyerParagraphe, nettoyerBlocs, joindreCesure, recollerCesures, filtrerPagesPdf, paragraphesPdf,
  retirerAppelsDeNote, texteDeLigne, blocsPdf, caracteresPdf,
} from './import/nettoyage.js';
import { construireLignes } from './import/pdf.js';
import { extraireParagraphes, resoudreChemin, estProtege } from './import/epub.js';
import { empreinte, detecterFormat } from './import/importer.js';
import { indiceTranche, Collecteur, cumuler, agreger, derniersJours, jourLocal, fusionnerEnregistrement } from './stats.js';
import { testsFormats } from './tests-formats.js';
import { construireSauvegarde, analyserSauvegarde, planifierImport, nomFichierSauvegarde, ErreurSauvegarde } from './sauvegarde.js';

const F = '\u202F';   // espace fine insécable
const I = '\u00A0';   // espace insécable

const groupes = [];
let groupe;
const section = (titre) => { groupe = { titre, cas: [] }; groupes.push(groupe); };
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const montrer = (v) => JSON.stringify(v).replace(/\\u202f/gi, '⍽').replace(/\\u00a0/gi, '␣');

function cas(nom, obtenu, attendu) {
  groupe.cas.push({ nom, ok: egal(obtenu, attendu), obtenu: montrer(obtenu), attendu: montrer(attendu) });
}

// ---------------------------------------------------------------- Tokenizer
section('Découpage : apostrophes');
cas("l'homme", segmenter("L'homme est là."), ["L'homme", 'est', 'là.']);
cas('aujourd’hui (apostrophe typographique)', segmenter('Aujourd’hui, il pleut.'), ['Aujourd’hui,', 'il', 'pleut.']);
cas("jusqu'au, qu'il", segmenter("Jusqu'au bout, qu'il vienne"), ["Jusqu'au", 'bout,', "qu'il", 'vienne']);
cas('c’est-à-dire', segmenter('c’est-à-dire'), ['c’est-à-dire']);

section('Découpage : guillemets et ponctuation haute');
cas('« » avec espaces normales', segmenter('Il dit : « Bonjour ! »'), ['Il', `dit${F}:`, `«${F}Bonjour${F}!${F}»`]);
cas('« » avec espaces insécables', segmenter(`Il dit${I}: «${I}Bonjour${I}!${I}»`), ['Il', `dit${F}:`, `«${F}Bonjour${F}!${F}»`]);
cas('« » avec espaces fines', segmenter(`«${F}Oui${F}», dit-elle${F};`), [`«${F}Oui${F}»,`, `dit-elle${F};`]);
cas('« » collés', segmenter('«Bonjour»'), ['«Bonjour»']);
cas('guillemet ouvrant en fin de mot', segmenter('Il cria « Au secours »'), ['Il', 'cria', `«${F}Au`, `secours${F}»`]);
cas('point-virgule et deux-points', segmenter('Un ; deux : trois'), [`Un${F};`, `deux${F}:`, 'trois']);
cas('points de suspension', segmenter('Eh bien … non.'), ['Eh', 'bien…', 'non.']);
cas('trois points séparés', segmenter('Eh bien ... non.'), ['Eh', 'bien...', 'non.']);
cas('guillemets anglais', segmenter('“ Hello ” world'), ['“Hello”', 'world']);
cas('parenthèses espacées', segmenter('( voir plus bas )'), ['(voir', 'plus', 'bas)']);

section('Découpage : tirets');
cas('tiret de dialogue', segmenter('— Tu viens ? demanda-t-elle.'), [`—${I}Tu`, `viens${F}?`, 'demanda-t-elle.']);
cas('tiret demi-cadratin de dialogue', segmenter('– Oui.'), [`–${I}Oui.`]);
cas('incise entre tirets', segmenter('Il savait — tout le monde savait — que c’était faux.'),
  ['Il', 'savait', `—${I}tout`, 'le', 'monde', `savait${I}—`, 'que', 'c’était', 'faux.']);
cas('nouvelle réplique dans le même paragraphe', segmenter('Bonjour. — Bonsoir.'), ['Bonjour.', `—${I}Bonsoir.`]);
cas('trait d’union conservé', segmenter('Peut-être demain'), ['Peut-être', 'demain']);

section('Découpage : nombres');
cas('1 250 (espace normale)', segmenter('Il y avait 1 250 personnes.'), ['Il', 'y', 'avait', `1${F}250`, 'personnes.']);
cas('1 250 (espace insécable)', segmenter(`1${I}250 euros`), [`1${F}250`, 'euros']);
cas('12 345 678', segmenter('12 345 678 habitants'), [`12${F}345${F}678`, 'habitants']);
cas('3,5', segmenter('3,5 kilos'), ['3,5', 'kilos']);
cas('1 250,75 €', segmenter('1 250,75 €'), [`1${F}250,75${F}€`]);
cas('année puis nombre : pas de fusion', segmenter('En 1914 300 soldats'), ['En', '1914', '300', 'soldats']);
cas('50 %', segmenter('50 % des gens'), [`50${F}%`, 'des', 'gens']);

section('Découpage : ponctuation isolée');
cas('signes en fin de paragraphe', segmenter('Bonjour ! ? ;'), [`Bonjour${F}!${F}?${F};`]);
cas('virgule en début de paragraphe', segmenter(', puis la suite'), [`,${F}puis`, 'la', 'suite']);
cas('séparateur « * * * » ignoré', segmenter('* * *'), []);
cas('puce', segmenter('• Premier point'), [`•${I}Premier`, 'point']);
cas('tiret seul en fin', segmenter('Et puis —'), ['Et', `puis${I}—`]);
cas('aucun symbole seul dans la démo', construireTexte(DEMO.blocs).mots.filter((m) => !/[\p{L}\p{N}]/u.test(m)), []);

section('Découpage : mots longs');
cas('anticonstitutionnellement', segmenter('anticonstitutionnellement.'), ['anticonstitutionnellement.']);

// ---------------------------------------------------------------- Pivot
section('Lettre pivot');
const pivot = (m) => decouperMot(m).pivot;
cas('1 lettre : « a » → a', pivot('a'), 'a');
cas('2 lettres : « le » → e', pivot('le'), 'e');
cas('5 lettres : « monde » → o', pivot('monde'), 'o');
cas('6 lettres : « maison » → i', pivot('maison'), 'i');
cas('9 lettres : « bibliothè » → b', pivot('bibliothè'), 'b');
cas('10 lettres : « rapidement » → i', pivot('rapidement'), 'i');
cas('13 lettres : « Développement » → e', pivot('Développement'), 'e');
cas('14 lettres : « extraordinaire » → a', pivot('extraordinaire'), 'a');
cas('25 lettres : « anticonstitutionnellement » → c (5e)', decouperMot('anticonstitutionnellement'),
  { avant: 'anti', pivot: 'c', apres: 'onstitutionnellement' });
cas('ponctuation de début exclue : « «⍽Bonjour »', decouperMot(`«${F}Bonjour`), { avant: `«${F}Bo`, pivot: 'n', apres: 'jour' });
cas('ponctuation de fin exclue : « là. »', decouperMot('là.'), { avant: 'l', pivot: 'à', apres: '.' });
cas('« Bonjour⍽!⍽» → n', pivot(`Bonjour${F}!${F}»`), 'n');
cas('apostrophe jamais pivot : « c’est » → e', decouperMot('c’est'), { avant: 'c’', pivot: 'e', apres: 'st' });
cas("« l'homme » (6 lettres) → o", pivot("l'homme"), 'o');
cas('tiret de dialogue exclu', decouperMot(`—${I}Tu`), { avant: `—${I}T`, pivot: 'u', apres: '' });
cas('nombre « 1⍽250 » → 2', pivot(`1${F}250`), '2');
cas('index en caractères', indexPivot('élan'), 1);

// ---------------------------------------------------------------- Format interne
section('Format interne : phrases et chapitres');
const texte = construireTexte([
  { titre: 'Un', paragraphes: ['Il pleut. Elle dit « Viens ! » et part. M. Martin arrive.', '— Oui ? demanda-t-il.'] },
  { titre: 'Deux', paragraphes: ['Fin du texte.'] },
]);
cas('mots', texte.mots, ['Il', 'pleut.', 'Elle', 'dit', `«${F}Viens${F}!${F}»`, 'et', 'part.', 'M.', 'Martin', 'arrive.', `—${I}Oui${F}?`, 'demanda-t-il.', 'Fin', 'du', 'texte.']);
cas('débuts de phrase (pas après « M. », ni après « ! » suivi de minuscule)', texte.phrases, [0, 2, 7, 10, 12]);
cas('chapitres', texte.chapitres, [{ titre: 'Un', indexDebut: 0 }, { titre: 'Deux', indexDebut: 12 }]);
cas('version du tokenizer', texte.versionTokenizer, VERSION_TOKENIZER);
cas('phrase précédente depuis le milieu → début de phrase', ciblePhrasePrecedente(texte, 4), 2);
cas('phrase précédente depuis un début → phrase d’avant', ciblePhrasePrecedente(texte, 2), 0);
cas('phrase précédente au tout début → 0', ciblePhrasePrecedente(texte, 0), 0);
cas('phrase suivante', cibleSuivante(texte, 3), 7);

section('Durées d’affichage');
cas('mot simple ×1', facteurDuree('maison'), 1);
cas('fin de phrase ×2', facteurDuree('fin.'), 2);
cas('fin de phrase avant guillemet ×2', facteurDuree(`Viens${F}!${F}»`), 2);
cas('virgule ×1,5', facteurDuree('alors,'), 1.5);
cas('mot de plus de 12 lettres ×1,3', facteurDuree('extraordinaire'), 1.3);
cas('pauses désactivées ×1', facteurDuree('fin.', false), 1);
cas('vitesse bornée et arrondie au pas de 25', [bornerVitesse(100), bornerVitesse(1200), bornerVitesse(312)], [250, 1000, 300]);
cas('montée 300 → 750 en 30 s : t=0, 15, 30, 60', [0, 15, 30, 60].map((t) => vitesseMontee({ active: true, depart: 300, cible: 750, duree: 30 }, t)), [300, 525, 750, 750]);

// ---------------------------------------------------------------- Moteur (horloge simulée)
section('Moteur RSVP (horloge simulée)');
function moteurSimule(t) {
  const horloge = { t: 0 };
  const m = new Moteur({ maintenant: () => horloge.t, planifier: () => 1, annuler: () => {} });
  const affiches = [];
  m.sur('mot', (e) => { if (!e.statique) affiches.push([horloge.t, e.mot]); });
  m.sur('titre', (e) => affiches.push([horloge.t, `[${e.titre}]`]));
  m.configurer({ vitesse: 1000, pausesPonctuation: false });
  m.charger(t, 0);
  // Avance l'horloge image par image (60 Hz) et laisse le moteur décider.
  const avancer = (ms, image = 1000 / 60) => {
    const fin = horloge.t + ms;
    while (horloge.t < fin) { horloge.t += image; if (m.enLecture) m._boucle(); }
  };
  return { m, horloge, affiches, avancer };
}
const simple = construireTexte([{ titre: null, paragraphes: [Array.from({ length: 200 }, (_, i) => `mot${i}`).join(' ')] }]);
{
  const { m, affiches, avancer } = moteurSimule(simple);
  m.lire();
  avancer(6100);
  const ecart = Math.abs(affiches[100][0] - 6000);
  cas('1000 mots/min : le 101e mot tombe à 6,000 s à une image près (dérive compensée)', ecart < 1000 / 60, true);
  cas('… et 60 ms par mot en moyenne', Math.round((affiches[100][0] - affiches[0][0]) / 100), 60);
  m.pause();
  const dernier = m.indexCourant();
  m.lire();
  cas('reprise après pause : 5 mots en arrière', affiches[affiches.length - 1][1], `mot${dernier - 5}`);
}
{
  const { m, affiches, avancer } = moteurSimule(texte);
  m.lire();
  avancer(1600);
  cas('début de chapitre : titre affiché d’abord, 1,5 s', affiches.slice(0, 2).map((a) => a[1]), ['[Un]', 'Il']);
  cas('… puis le premier mot à 1,5 s', Math.round(affiches[1][0] / 100) * 100, 1500);
}
{
  const { m, avancer, affiches } = moteurSimule(texte);
  m.allerA(5);
  m.lire();
  avancer(20);
  cas('après un déplacement explicite, pas de recul de 5 mots', affiches[0][1], 'et');
  m.phrasePrecedente();
  avancer(20);
  cas('phrase précédente pendant la lecture', affiches[affiches.length - 1][1], 'Elle');
}
{
  const { m } = moteurSimule(simple);
  m.configurer({ montee: { active: true, depart: 300, cible: 600, duree: 30 } });
  m.changerVitesse(25);
  cas('montée active : ±25 modifie la vitesse cible', m.montee.cible, 625);
}

// ---------------------------------------------------------------- Marque-page
section('Marque-page');
{
  const ancien = { ...simple, versionTokenizer: 0 };
  const marque = creerMarquePage('x', ancien, 120);
  cas('contexte de 10 mots', marque.contexte.length, 10);
  cas('même version : index conservé', repositionner({ ...marque, versionTokenizer: VERSION_TOKENIZER }, simple), 120);
  const decale = { ...simple, mots: ['Préface', 'ajoutée', 'ici.', ...simple.mots] };
  cas('version différente : repositionné par les mots voisins', repositionner(marque, decale), 123);
  cas('contexte introuvable : position proportionnelle', repositionner({ ...marque, contexte: ['zzz'] }, decale), Math.round(120 * 203 / 200));
}

// ---------------------------------------------------------------- Nettoyage (tous formats)
section('Nettoyage du texte');
cas('ligatures ﬁ ﬂ ﬀ', nettoyerParagraphe('La ﬁn du ﬂeuve, l’eﬀort'), 'La fin du fleuve, l’effort');
cas('espaces multiples, tabulations, retours', nettoyerParagraphe('  un   deux\t\ttrois\n quatre '), 'un deux trois quatre');
cas('césure conditionnelle (U+00AD)', nettoyerParagraphe('lec\u00ADture'), 'lecture');
cas('caractères invisibles', nettoyerParagraphe('mot\u200Bmot\uFEFF'), 'motmot');
cas('espace insécable conservée, espaces autour retirées', nettoyerParagraphe(`quoi \u00A0 ?`), `quoi${I}?`);
cas('blocs vides retirés', nettoyerBlocs([{ titre: ' T ', paragraphes: [' a ', '  '] }, { titre: null, paragraphes: [''] }]), [{ titre: 'T', paragraphes: ['a'] }]);

section('Nettoyage : mots coupés en fin de ligne');
cas('« lec- » + « ture » → lecture', joindreCesure('une lec-', 'ture rapide'), 'une lecture rapide');
cas('« peut- » + « être » : trait d’union gardé', joindreCesure('peut-', 'être'), 'peut-être');
cas('« lui- » + « même »', joindreCesure('lui-', 'même'), 'lui-même');
cas('« Jean- » + « Pierre » (majuscule)', joindreCesure('Jean-', 'Pierre'), 'Jean-Pierre');
cas('« grand- » + « mère »', joindreCesure('sa grand-', 'mère'), 'sa grand-mère');
cas('« va-t- » + « il »', joindreCesure('va-t-', 'il'), 'va-t-il');
cas('pas de coupure : null', joindreCesure('fin.', 'Début'), null);
cas('« lec- ture » au milieu d’une ligne', recollerCesures('la lec- ture du texte'), 'la lecture du texte');
cas('« pré- et post- » inchangé', recollerCesures('pré- et postopératoire'), 'pré- et postopératoire');

// Pages PDF synthétiques : corps 10 pt, interligne 14, marge gauche 72, ligne pleine jusqu'à 520.
const seg = (texte, x, largeur, taille, y) => ({ texte, x, largeur, taille, y });
const L = (texte, y, { x = 72, largeur = 448, taille = 10, segments } = {}) => ({
  segments: segments ?? [seg(texte, x, largeur, taille, y)], y, taille, x, xFin: x + largeur,
});
const P = (numero, lignes) => ({ numero, hauteur: 800, largeur: 600, lignes });
const pagesTest = [
  P(1, [
    L('Le Livre de test', 40, { taille: 9, largeur: 90 }),
    L('Il était une fois une longue lec-', 100),
    L('ture qui commençait ici.', 114, { largeur: 150 }),
    L('Un deuxième paragraphe commence', 128, { x: 88, largeur: 432 }),
    L('avec un retrait et continue sur la', 142),
    L('page suivante sans', 156),
    L('Figure 1 : Un schéma', 300, { taille: 9, largeur: 100 }),
    L('d’une gare', 312, { taille: 9, largeur: 50 }),
    L('1. Une note de bas de page.', 720, { taille: 8, largeur: 140 }),
    L('1', 770, { taille: 9, largeur: 5, x: 300 }),
  ]),
  P(2, [
    L('Le Livre de test', 40, { taille: 9, largeur: 90 }),
    L('interruption, puis se termine.', 100, { largeur: 160 }),
    L('', 130, { segments: [seg('Année', 72, 30, 10, 130), seg('Ventes', 200, 35, 10, 130), seg('Total', 350, 30, 10, 130)] }),
    L('', 144, { segments: [seg('2024', 72, 25, 10, 144), seg('1 250', 200, 30, 10, 144), seg('3,5', 350, 20, 10, 144)] }),
    L('— Bonjour, dit-elle.', 180, { largeur: 100 }),
    L('— Bonsoir.', 194, { largeur: 60 }),
    L('2', 770, { taille: 9, largeur: 5, x: 300 }),
  ]),
  P(3, [
    L('Le Livre de test', 40, { taille: 9, largeur: 90 }),
    L('Dernière page du livre.', 100, { largeur: 120 }),
    L('- 3 -', 770, { taille: 9, largeur: 15, x: 295 }),
  ]),
];

section('Nettoyage PDF');
const filtrees = filtrerPagesPdf(pagesTest);
const textes = (p) => p.lignes.map((l) => l.texte);
cas('en-tête répété retiré (3 pages)', filtrees.every((p) => !textes(p).includes('Le Livre de test')), true);
cas('numéros de page retirés (« 1 », « 2 », « - 3 - »)', filtrees.every((p) => !textes(p).some((t) => /^[-\s\d]+$/u.test(t))), true);
cas('note de bas de page (petite police) retirée', textes(filtrees[0]).some((t) => t.includes('note de bas')), false);
cas('légende « Figure 1 : … » et sa suite retirées', textes(filtrees[0]).some((t) => /Figure|gare/u.test(t)), false);
cas('tableau retiré', textes(filtrees[1]).some((t) => /Année|Ventes|2024/u.test(t)), false);
cas('paragraphes reconstitués (césure, retrait, pages, dialogues)', paragraphesPdf(filtrees).map((p) => p.texte), [
  'Il était une fois une longue lecture qui commençait ici.',
  'Un deuxième paragraphe commence avec un retrait et continue sur la page suivante sans interruption, puis se termine.',
  '— Bonjour, dit-elle.',
  '— Bonsoir.',
  'Dernière page du livre.',
]);
{
  const ligne = { segments: [seg('mot', 72, 15, 10, 100), seg('1', 87, 3, 6, 96), seg(' suivant', 90, 40, 10, 100)], y: 100, taille: 10, x: 72, xFin: 130 };
  cas('appel de note en exposant retiré (« mot¹ suivant »)', texteDeLigne(retirerAppelsDeNote(ligne)), 'mot suivant');
  const siecle = { segments: [seg('XIX', 72, 15, 10, 100), seg('e', 87, 3, 6, 96), seg(' siècle', 90, 40, 10, 100)], y: 100, taille: 10, x: 72, xFin: 130 };
  cas('exposant lettre conservé (« XIXe siècle »)', texteDeLigne(retirerAppelsDeNote(siecle)), 'XIXe siècle');
  cas('segments recollés sans espace s’ils se touchent', texteDeLigne({ segments: [seg('Bon', 72, 15, 10, 100), seg('jour', 87, 20, 10, 100)] }), 'Bonjour');
}
{
  // Même livre, mais en-têtes écrits en FIN de flux et note de bas de page en DÉBUT de flux (fréquent).
  const melangees = pagesTest.map((p) => {
    const [entete, ...reste] = p.lignes;
    const note = reste.find((l) => l.texte === '1. Une note de bas de page.' || l.segments[0].texte === '1. Une note de bas de page.');
    return { ...p, lignes: [...(note ? [note] : []), ...reste.filter((l) => l !== note), entete] };
  });
  cas('en-tête en fin de flux et note en début de flux : même résultat', paragraphesPdf(filtrerPagesPdf(melangees)).map((p) => p.texte),
    paragraphesPdf(filtrees).map((p) => p.texte));
}
cas('titre du chapitre non répété dans le texte', blocsPdf([P(1, [L('Chapitre 1', 100, { taille: 16, largeur: 120 }), L('Le texte commence.', 130, { largeur: 140 })])], [{ titre: 'Chapitre 1', page: 1 }]),
  [{ titre: 'Chapitre 1', paragraphes: ['Le texte commence.'] }]);
cas('signets → chapitres', blocsPdf(pagesTest, [{ titre: 'Chapitre 2', page: 2 }]).map((b) => [b.titre, b.paragraphes.length]), [[null, 2], ['Chapitre 2', 3]]);
{
  const longues = Array.from({ length: 25 }, (_, i) => P(i + 1, [L('Une ligne pleine qui va jusqu’au bout', 386), L(`et la fin de la page ${i + 1}.`, 400, { largeur: 120 })]));
  const blocs = blocsPdf(longues);
  cas('sans signets : repères toutes les 10 pages', blocs.map((b) => b.titre), ['Pages 1 à 10', 'Pages 11 à 20', 'Pages 21 à 25']);
  cas('… sans pause de titre (navigation)', blocs.every((b) => b.navigation), true);
  cas('… et pas de titre affiché par le moteur', construireTexte(blocs).chapitres.every((c) => c.navigation), true);
}
cas('PDF scanné : aucun caractère', caracteresPdf([P(1, []), P(2, [])]), 0);
cas('lignes pdf.js regroupées', construireLignes([
  { str: 'Bonjour', transform: [10, 0, 0, 10, 72, 700], width: 35, hasEOL: false },
  { str: ' le', transform: [10, 0, 0, 10, 107, 700], width: 12, hasEOL: true },
  { str: 'monde', transform: [10, 0, 0, 10, 72, 686], width: 28, hasEOL: false },
], 800).map((l) => [texteDeLigne(l), l.y]), [['Bonjour le', 100], ['monde', 114]]);

// ---------------------------------------------------------------- ePub
section('Extraction ePub');
{
  const xhtml = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>x</title></head><body>
<h1 id="c1">Chapitre premier</h1>
<p>Il était<sup><a epub:type="noteref" href="#n1">1</a></sup> une fois.</p>
<p>Deuxième<a href="#n2">[2]</a> paragraphe<br/>avec saut.</p>
<table><tr><td>Cellule de tableau</td></tr></table>
<figure><img src="a.png" alt="image"/><figcaption>Légende de la figure</figcaption></figure>
<h2 id="c2">Section deux</h2>
<p>Texte de la section.</p>
<aside epub:type="footnote" id="n1"><p>1. Une note.</p></aside>
<div class="footnote" id="n2">2. Autre note.</div>
<p>Le XIX<sup>e</sup> siècle.</p>
</body></html>`;
  const doc = new DOMParser().parseFromString(xhtml, 'application/xhtml+xml');
  const etat = { blocs: [], bloc: null };
  extraireParagraphes(doc, etat, new Map([['c1', 'Chapitre premier'], ['c2', 'Section deux']]));
  cas('chapitres, notes, tableau, légende, intertitres répétés', etat.blocs, [
    { titre: 'Chapitre premier', paragraphes: ['Il était une fois.', 'Deuxième paragraphe avec saut.'] },
    { titre: 'Section deux', paragraphes: ['Texte de la section.', 'Le XIXe siècle.'] },
  ]);
}
cas('chemin relatif encodé', resoudreChemin('OEBPS/content.opf', 'Text/ch%201.xhtml#x'), 'OEBPS/Text/ch 1.xhtml');
cas('chemin avec ..', resoudreChemin('OEBPS/Text/nav.xhtml', '../Text/c.xhtml'), 'OEBPS/Text/c.xhtml');
const chiffrement = (algo, uri) => `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="${algo}"/><enc:CipherData><enc:CipherReference URI="${uri}"/></enc:CipherData></enc:EncryptedData></encryption>`;
cas('DRM : rights.xml (Adobe)', estProtege(['META-INF/rights.xml', 'OEBPS/c.xhtml'], null), true);
cas('DRM : licence LCP', estProtege(['META-INF/license.lcpl'], null), true);
cas('DRM : texte chiffré (AES)', estProtege(['META-INF/encryption.xml'], chiffrement('http://www.w3.org/2001/04/xmlenc#aes128-cbc', 'OEBPS/c.xhtml')), true);
cas('pas de DRM : police offusquée', estProtege(['META-INF/encryption.xml'], chiffrement('http://www.idpf.org/2008/embedding', 'OEBPS/Fonts/a.otf')), false);
cas('pas de DRM : rien', estProtege(['mimetype', 'OEBPS/c.xhtml'], null), false);

section('Identification et format');
const octetsDe = (s) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
cas('SHA-256 de « abc »', await empreinte(octetsDe('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
cas('format : signature %PDF', detecterFormat('livre.pdf', octetsDe('%PDF-1.7\n')), 'pdf');
cas('format : signature ZIP → ePub', detecterFormat('livre.epub', octetsDe('PK\u0003\u0004xx')), 'epub');
cas('format : .pdf qui n’en est pas un → corrompu', detecterFormat('livre.pdf', octetsDe('bonjour')), 'corrompu');
cas('format : autre fichier → non pris en charge', detecterFormat('notes.odp', octetsDe('bonjour')), 'inconnu');

await testsFormats(section, cas);


// ---------------------------------------------------------------- Chapitres sur deux niveaux
section('Chapitres : parties et sous-chapitres');
{
  const t = construireTexte([
    { titre: 'Couverture', paragraphes: [] },
    { titre: 'Première partie', paragraphes: [] },
    { titre: 'Chapitre 1', niveau: 2, paragraphes: ['Un deux trois.'] },
    { titre: 'Chapitre 2', niveau: 2, paragraphes: ['Quatre cinq.'] },
    { titre: 'Seconde partie', paragraphes: ['Introduction de la partie.'] },
    { titre: 'Chapitre 3', niveau: 2, paragraphes: ['Six sept.'] },
    { titre: 'Notes', paragraphes: [] },
  ]);
  cas('partie sans texte gardée (même début que son 1er chapitre), titre vide isolé ignoré', t.chapitres, [
    { titre: 'Première partie', indexDebut: 0 }, { titre: 'Chapitre 1', indexDebut: 0, niveau: 2 },
    { titre: 'Chapitre 2', indexDebut: 3, niveau: 2 }, { titre: 'Seconde partie', indexDebut: 5 },
    { titre: 'Chapitre 3', indexDebut: 9, niveau: 2 }]);
  cas('chemin du chapitre : partie › chapitre', cheminChapitre(t, 4).map((c) => c.titre), ['Première partie', 'Chapitre 2']);
  cas('chemin dans une partie avec texte', cheminChapitre(t, 6).map((c) => c.titre), ['Seconde partie']);
  cas('titres montrés au début : partie puis chapitre', titresA(t, 0), ['Première partie', 'Chapitre 1']);
  cas('sous-chapitre au milieu d’une partie : rappel de la partie', titresA(t, 9), ['Seconde partie', 'Chapitre 3']);
  cas('pas de titre hors début de chapitre', titresA(t, 1), null);
  const { m, affiches, avancer } = moteurSimule(t);
  m.lire();
  avancer(1600);
  cas('moteur : une seule pause de 1,5 s avec les deux titres', affiches.slice(0, 2).map((a) => a[1]), ['[Chapitre 1]', 'Un']);
  const titres = [];
  m.sur('titre', (e) => titres.push(e.titres));
  m.allerA(9);
  m.lire();
  avancer(20);
  cas('moteur : titres complets émis (partie, chapitre)', titres[0], ['Seconde partie', 'Chapitre 3']);
}
{
  const xhtml = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>
<h1 id="p1">Première partie</h1><h2 id="c1">Chapitre 1</h2><p>Texte un.</p>
<h2 id="c2">Chapitre 2</h2><p>Texte deux.</p></body></html>`;
  const doc = new DOMParser().parseFromString(xhtml, 'application/xhtml+xml');
  const etat = { blocs: [], bloc: null };
  extraireParagraphes(doc, etat, new Map([
    ['p1', [{ titre: 'Première partie', niveau: 1 }]],
    ['c1', [{ titre: 'Chapitre 1', niveau: 2 }]],
    ['c2', [{ titre: 'Chapitre 2', niveau: 2 }]]]));
  cas('ePub : partie et chapitres, intertitres non répétés', etat.blocs, [
    { titre: 'Première partie', paragraphes: [] },
    { titre: 'Chapitre 1', paragraphes: ['Texte un.'], niveau: 2 },
    { titre: 'Chapitre 2', paragraphes: ['Texte deux.'], niveau: 2 }]);
  const etat2 = { blocs: [], bloc: null };
  extraireParagraphes(new DOMParser().parseFromString(xhtml, 'application/xhtml+xml'), etat2,
    new Map([['', [{ titre: 'Première partie', niveau: 1 }, { titre: 'Chapitre 1', niveau: 2 }]]]));
  cas('ePub : partie et 1er chapitre au même endroit (chapitre 2 absent de la table : reste dans le 1er)', etat2.blocs.map((b) => [b.titre, b.paragraphes.length]), [['Première partie', 0], ['Chapitre 1', 3]]);
  const pages = [P(1, [L('Première partie', 100, { taille: 16, largeur: 150 })]),
    P(2, [L('Chapitre 1', 100, { taille: 16, largeur: 120 }), L('Le texte commence sur une ligne pleine qui', 130),
      L('continue encore sur toute la largeur de la page', 144), L('et se termine ici.', 158, { largeur: 140 })])];
  cas('PDF : signets sur deux niveaux', construireTexte(nettoyerBlocs(blocsPdf(pages, [{ titre: 'Première partie', page: 1 }, { titre: 'Chapitre 1', page: 2, niveau: 2 }]))).chapitres,
    [{ titre: 'Première partie', indexDebut: 0 }, { titre: 'Chapitre 1', indexDebut: 0, niveau: 2 }]);
}

// ---------------------------------------------------------------- Statistiques
section('Statistiques');
cas('tranches : 250, 374, 375, 499, 500, 749, 750, 874, 875, 1000', [250, 374, 375, 499, 500, 749, 750, 874, 875, 1000].map(indiceTranche), [0, 0, 1, 1, 2, 3, 4, 4, 5, 5]);
cas('tranche d’une vitesse de montée non entière (374,6 → 375)', indiceTranche(374.6), 1);
cas('jour local', jourLocal(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
cas('30 derniers jours (fin de mois, année bissextile)', [derniersJours(30, new Date(2028, 2, 1))[0], derniersJours(30, new Date(2028, 2, 1))[29]], ['2028-02-01', '2028-03-01']);
{
  const horloge = { t: 0 };
  const c = new Collecteur({ maintenant: () => horloge.t, date: () => new Date(2026, 11, 17, 10) });
  // 3 mots à 300 mots/min (200 ms), puis 1 mot à 600 (100 ms), puis pause au milieu d'un mot.
  for (let k = 0; k < 3; k++) { c.mot({ livreId: 'a', titre: 'A', vitesse: 300, duree: 200 }); horloge.t += 200; }
  c.mot({ livreId: 'a', titre: 'A', vitesse: 600, duree: 100 }); horloge.t += 100;
  c.mot({ livreId: 'a', titre: 'A', vitesse: 600, duree: 100 }); horloge.t += 30;
  c.arreter();
  horloge.t += 5000;                          // pause : rien n'est compté
  c.mot({ livreId: 'a', titre: 'A', vitesse: 1000, duree: 60 }); horloge.t += 10000;   // écran oublié
  c.arreter();
  const [e] = c.extraire();
  cas('temps réel (pause exclue, plafond à 150 % + 50 ms)', e.ms, 600 + 100 + 30 + 140);
  cas('mots lus (mot interrompu avant la moitié non compté)', e.mots, 5);
  cas('mots par tranche (vitesse de chaque mot)', e.tranches.map((t) => t.mots), [3, 0, 1, 0, 0, 1]);
  cas('temps par tranche', e.tranches.map((t) => t.ms), [600, 0, 130, 0, 0, 140]);
  cas('clé jour|livre', e.cle, '2026-12-17|a');
  cas('extraire vide les cumuls', c.extraire(), []);
  const deux = cumuler(cumuler(null, e), e);
  cas('cumul de deux mesures', [deux.ms, deux.mots, deux.tranches[0].mots], [1740, 10, 6]);
  const r = (jour, livreId, ms, mots) => ({ ...cumuler(null, { ...e, jour, livreId, cle: `${jour}|${livreId}`, titre: livreId.toUpperCase(), ms: 0, mots: 0, tranches: e.tranches.map(() => ({ ms: 0, mots: 0 })) }), ms, mots });
  const enregistrements = [r('2026-12-17', 'a', 60000, 300), r('2026-12-16', 'a', 60000, 250), r('2026-12-16', 'b', 120000, 600), r('2026-10-01', 'b', 60000, 200)];
  const ag = agreger(enregistrements, { livres: new Map([['a', { titre: 'Livre A' }]]), aujourdhui: new Date(2026, 11, 17, 9) });
  cas('total : temps, mots, vitesse réelle, jours', [ag.total.ms, ag.total.mots, ag.total.vitesse, ag.total.jours], [300000, 1350, 270, 3]);
  cas('historique : 30 jours, le dernier = aujourd’hui', [ag.historique.length, ag.historique[29].jour, ag.historique[29].vitesse], [30, '2026-12-17', 300]);
  cas('historique : jour à plusieurs livres', [ag.historique[28].ms, ag.historique[28].mots, ag.historique[28].vitesse], [180000, 850, 283]);
  cas('par livre : titre actuel, livre supprimé conservé', ag.parLivre.map((l) => [l.titre, l.present, l.mots]), [['Livre A', true, 550], ['B', false, 800]]);
  cas('fusion d’import : le plus long gagne', [fusionnerEnregistrement(r('2026-12-17', 'a', 1000, 5), r('2026-12-17', 'a', 2000, 9)).ms,
    fusionnerEnregistrement(r('2026-12-17', 'a', 3000, 5), r('2026-12-17', 'a', 2000, 9)).ms], [2000, 3000]);
}

// ---------------------------------------------------------------- Sauvegarde
section('Sauvegarde : export et import');
{
  const idA = 'a'.repeat(64), idB = 'b'.repeat(64), idC = 'c'.repeat(64);
  const livreA = { id: idA, titre: 'A', auteur: 'X', format: 'epub', nomFichier: 'a.epub', taille: 10, nbMots: 100, dateAjout: 1, couverture: 'data:…' };
  const marque = (livreId, index, maj) => ({ livreId, index, versionTokenizer: 1, nbMots: 100, contexte: ['un'], decalage: 0, maj });
  const stat = (jour, livreId, ms) => ({ cle: `${jour}|${livreId}`, jour, livreId, titre: 't', ms, mots: ms / 100, tranches: [{ ms, mots: ms / 100 }, ...Array(5).fill({ ms: 0, mots: 0 })] });
  const s = construireSauvegarde({
    livres: [livreA], attendus: [{ id: idC, titre: 'C', nbMots: 50 }],
    progression: [marque(idA, 10, 5)], stats: [stat('2026-12-01', idA, 1000)],
    reglages: { vitesse: 450 }, version: '0.3.0', date: new Date(2026, 11, 17),
  });
  cas('export : en-tête', [s.application, s.format, s.version], ['pivot', 1, '0.3.0']);
  cas('export : livres sans couverture ni fichier, livres à réimporter inclus', s.livres.map((l) => [l.id.slice(0, 1), l.titre, 'couverture' in l]), [['a', 'A', false], ['c', 'C', false]]);
  cas('nom du fichier', nomFichierSauvegarde(new Date(2026, 11, 7)), 'pivot-sauvegarde-2026-12-07.json');
  const relu = analyserSauvegarde(JSON.stringify({ ...s, livres: [...s.livres, { id: idB, titre: 'B' }], marquePages: [marque(idA, 50, 9), marque(idB, 7, 1)], stats: [stat('2026-12-01', idA, 3000), stat('2026-12-02', idB, 500)] }));
  cas('import : relu et normalisé', [relu.livres.length, relu.marquePages.length, relu.stats.length, relu.reglages.vitesse], [3, 2, 2, 450]);
  const plan = planifierImport(relu, { livres: [idA], progression: [marque(idA, 20, 7)], stats: [stat('2026-12-01', idA, 2000)] });
  cas('import : livres présents / à réimporter (par empreinte)', [plan.presents.map((l) => l.titre), plan.aReimporter.map((l) => l.titre)], [['A'], ['C', 'B']]);
  cas('import : le marque-page le plus récent gagne, celui d’un livre absent est gardé', plan.marquePages.map((m) => [m.livreId.slice(0, 1), m.index]), [['a', 50], ['b', 7]]);
  cas('import : stats fusionnées sans doublon', plan.stats.map((e) => [e.cle.slice(0, 12), e.ms]), [['2026-12-01|a', 3000], ['2026-12-02|b', 500]]);
  const encore = planifierImport(relu, { livres: [idA], progression: plan.marquePages, stats: plan.stats });
  cas('réimporter la même sauvegarde ne change rien', [encore.marquePages.length, encore.stats.length], [0, 0]);
  const erreur = (texte) => { try { analyserSauvegarde(texte); return 'accepté'; } catch (e) { return e instanceof ErreurSauvegarde ? 'refusé' : 'plantage'; } };
  cas('refus : JSON illisible, autre application, version future', [erreur('{oups'), erreur('{"application":"autre"}'), erreur('{"application":"pivot","format":99}')], ['refusé', 'refusé', 'refusé']);
  cas('données invalides ignorées (empreinte, index, jour)', (() => {
    const r = analyserSauvegarde({ application: 'pivot', format: 1, livres: [{ id: 'x' }], marquePages: [{ livreId: idA, index: -1 }], stats: [{ jour: 'hier', livreId: idA }] });
    return [r.livres.length, r.marquePages.length, r.stats.length];
  })(), [0, 0, 0]);
}

// ---------------------------------------------------------------- Affichage
const racine = document.getElementById('resultats');
let total = 0, echecs = 0;
for (const g of groupes) {
  const bloc = document.createElement('section');
  bloc.innerHTML = `<h2>${g.titre}</h2>`;
  for (const c of g.cas) {
    total++;
    if (!c.ok) echecs++;
    const ligne = document.createElement('div');
    ligne.className = `cas ${c.ok ? 'ok' : 'ko'}`;
    ligne.innerHTML = `<span class="marque">${c.ok ? '✓' : '✗'}</span><span class="nom"></span>`;
    ligne.querySelector('.nom').textContent = c.nom;
    if (!c.ok) {
      const detail = document.createElement('pre');
      detail.textContent = `obtenu  : ${c.obtenu}\nattendu : ${c.attendu}`;
      ligne.append(detail);
    } else {
      const detail = document.createElement('code');
      detail.textContent = c.obtenu;
      ligne.append(detail);
    }
    bloc.append(ligne);
  }
  racine.append(bloc);
}
const resume = document.getElementById('resume');
resume.textContent = echecs ? `${echecs} échec(s) sur ${total} cas` : `${total} cas réussis`;
resume.className = echecs ? 'ko' : 'ok';
window.resultatTests = { total, echecs };
