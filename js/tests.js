// Tests automatiques affichés par tests.html (vert = réussi, rouge = échec).
// Couvre le tokenizer, la lettre pivot, et les règles du moteur (minutage, montée,
// phrases, chapitres, marque-page).

import { segmenter, VERSION_TOKENIZER } from './tokenizer.js';
import { indexPivot, decouperMot } from './pivot.js';
import { construireTexte, ciblePhrasePrecedente, cibleSuivante, facteurDuree } from './format-interne.js';
import { Moteur, vitesseMontee, bornerVitesse } from './moteur.js';
import { creerMarquePage, repositionner } from './marque-page.js';
import { DEMO } from './demo.js';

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
