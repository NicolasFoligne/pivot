// Tests automatiques affichés par tests.html (vert = réussi, rouge = échec).
// Couvre le tokenizer, la lettre pivot, les règles du moteur (minutage, montée,
// phrases, chapitres, marque-page) et l'import (nettoyage PDF, extraction ePub, DRM, empreinte).

import { segmenter, VERSION_TOKENIZER } from './tokenizer.js';
import { indexPivot, decouperMot } from './pivot.js';
import { construireTexte, ciblePhrasePrecedente, cibleSuivante, facteurDuree } from './format-interne.js';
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
cas('format : autre fichier → non pris en charge', detecterFormat('notes.txt', octetsDe('bonjour')), 'inconnu');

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
