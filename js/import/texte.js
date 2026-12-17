// Fichiers texte (.txt) : encodage, paragraphes et chapitres (module pur, utilisé dans le Web Worker).
//
// Encodage : marque d'ordre (BOM) UTF-8 / UTF-16, sinon UTF-8 s'il est valide, sinon Windows-1252
// (qui couvre le Latin-1 des vieux fichiers français).
// Paragraphes : séparés par des lignes vides ; un texte sans lignes vides est lu ligne par ligne,
// ou par retraits de première ligne s'il en a. Les lignes coupées (« lec- / ture ») sont recollées.
// Chapitres : lignes isolées et courtes du type « Chapitre 3 », « CHAPITRE PREMIER », « XII »,
// « Prologue », et parties (« Première partie », « Livre II ») ; un sous-titre court qui suit
// (« LA GARE ») complète le titre. Parties et chapitres → deux niveaux.
// Projet Gutenberg : en-tête et licence retirés, titre et auteur repris de l'en-tête.

import { joindreCesure } from './nettoyage.js';

/** Décode des octets en texte. indice : encodage déclaré (meta charset, déclaration XML). */
export function decoderTexte(octets, { indice } = {}) {
  if (octets[0] === 0xEF && octets[1] === 0xBB && octets[2] === 0xBF) return new TextDecoder('utf-8').decode(octets.subarray(3));
  if (octets[0] === 0xFF && octets[1] === 0xFE) return new TextDecoder('utf-16le').decode(octets.subarray(2));
  if (octets[0] === 0xFE && octets[1] === 0xFF) return new TextDecoder('utf-16be').decode(octets.subarray(2));
  if (indice && !/^utf-?8$/iu.test(indice)) {
    try { return new TextDecoder(indice).decode(octets); } catch { /* encodage inconnu : on devine */ }
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(octets); } catch {
    return new TextDecoder('windows-1252').decode(octets);
  }
}

const ORDINAUX = 'premi[eè]re|deuxi[eè]me|seconde|troisi[eè]me|quatri[eè]me|cinqui[eè]me|sixi[eè]me|septi[eè]me|huiti[eè]me|neuvi[eè]me|dixi[eè]me|derni[eè]re';
const NOMBRES = '[ivxlcdm]+|\\d+|premier|premi[eè]re|second|seconde|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|one|two|three|four|five|six|seven|eight|nine|ten';
const RE_PARTIE = new RegExp(`^(?:(?:${ORDINAUX})\\s+partie|(?:partie|livre|tome|part|book)\\s+(?:${NOMBRES}))\\b`, 'iu');
const RE_CHAPITRE = new RegExp(`^(?:chapitre|chapter|chap\\.)\\s+(?:${NOMBRES}|[a-zà-ÿ-]+)\\b`, 'iu');
const RE_SECTION = /^(?:prologue|[ée]pilogue|pr[ée]face|avant-propos|introduction|conclusion|postface|interlude|appendice|annexe)\b/iu;
const RE_ROMAIN = /^[IVXLC]{1,7}\.?$/u;
// Titre réduit à son étiquette (« CHAPITRE PREMIER », « XII ») : le sous-titre qui suit le complète.
const RE_ETIQUETTE = new RegExp(`^(?:(?:chapitre|chapter|chap\\.)\\s+(?:${NOMBRES})|(?:${ORDINAUX})\\s+partie|(?:partie|livre|tome|part|book)\\s+(?:${NOMBRES})|[IVXLC]{1,7})\\.?$`, 'iu');

/** Niveau d'un titre (1 = partie, 2 = chapitre), ou 0 si la ligne n'est pas un titre. */
export function typeDeTitre(ligne) {
  const l = ligne.trim();
  if (!l || l.length > 80 || /[,;]$/u.test(l)) return 0;
  if (RE_PARTIE.test(l)) return 1;
  if (RE_CHAPITRE.test(l) || RE_ROMAIN.test(l)) return 2;
  if (RE_SECTION.test(l) && l.length <= 40 && !/[.!?…]$/u.test(l)) return 2;
  return 0;
}

/** Retire l'en-tête et la licence du Projet Gutenberg ; renvoie aussi titre et auteur. */
export function sansGutenberg(texte) {
  const debut = texte.match(/^\*{3}\s*START OF (?:THE|THIS) PROJECT GUTENBERG[^\n]*\n/imu);
  if (!debut) return { texte, titre: null, auteur: null };
  const entete = texte.slice(0, debut.index);
  const champ = (re) => entete.match(re)?.[1]?.trim() || null;
  let corps = texte.slice(debut.index + debut[0].length);
  const fin = corps.match(/^\*{3}\s*END OF (?:THE|THIS) PROJECT GUTENBERG/imu);
  if (fin) corps = corps.slice(0, fin.index);
  return {
    texte: corps,
    titre: champ(/^(?:Title|Titre)\s*:\s*(.+)$/imu),
    auteur: champ(/^(?:Author|Auteur)\s*:\s*(.+)$/imu),
  };
}

function joindre(lignes) {
  let texte = '';
  for (const l of lignes.map((x) => x.trim()).filter(Boolean)) {
    texte = texte ? (joindreCesure(texte, l) ?? `${texte} ${l}`) : l;
  }
  return texte;
}

/** Découpe un texte en paragraphes. */
export function paragraphesTexte(texte) {
  const lignes = texte.replace(/\r\n?/gu, '\n').split('\n');
  const pleines = lignes.filter((l) => l.trim()).length;
  const vides = lignes.filter((l) => !l.trim()).length;
  const paragraphes = [];
  if (vides >= 0.1 * pleines) {
    // Paragraphes séparés par des lignes vides (lignes coupées à 70 caractères recollées).
    let groupe = [];
    for (const l of lignes) {
      if (l.trim()) groupe.push(l);
      else if (groupe.length) { paragraphes.push(joindre(groupe)); groupe = []; }
    }
    if (groupe.length) paragraphes.push(joindre(groupe));
    return paragraphes;
  }
  const retraits = lignes.filter((l) => /^[ \t]+\S/u.test(l)).length;
  if (retraits >= 0.2 * pleines && retraits < 0.9 * pleines) {
    // Pas de lignes vides mais des retraits : une ligne en retrait commence un paragraphe.
    let groupe = [];
    for (const l of lignes) {
      if (!l.trim()) continue;
      if (/^[ \t]+\S/u.test(l) && groupe.length) { paragraphes.push(joindre(groupe)); groupe = []; }
      groupe.push(l);
    }
    if (groupe.length) paragraphes.push(joindre(groupe));
    return paragraphes;
  }
  return lignes.map((l) => l.trim()).filter(Boolean);
}

/** Texte complet → { titre, auteur, blocs } du format interne. */
export function blocsTexte(brut) {
  const { texte, titre, auteur } = sansGutenberg(brut);
  const paragraphes = paragraphesTexte(texte);
  // Le titre du livre répété en tête du texte n'est pas lu.
  const normaliser = (t) => (t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (titre && normaliser(paragraphes[0]) === normaliser(titre)) paragraphes.shift();
  const types = paragraphes.map(typeDeTitre);
  const avecParties = types.includes(1) && types.includes(2);
  const blocs = [];
  let bloc = { titre: null, paragraphes: [] };
  for (let i = 0; i < paragraphes.length; i++) {
    const type = types[i];
    if (!type) { bloc.paragraphes.push(paragraphes[i]); continue; }
    let titreBloc = paragraphes[i].replace(/\.$/u, '');
    const suivant = paragraphes[i + 1];
    // « CHAPITRE PREMIER » puis « LA GARE » : un seul titre.
    if (RE_ETIQUETTE.test(paragraphes[i].trim()) && suivant && !types[i + 1] && suivant.length <= 60
      && !/[.,;:!?…»"]$/u.test(suivant) && !/^[—–-]/u.test(suivant)) {
      titreBloc = `${titreBloc} — ${suivant}`;
      i++;
    }
    if (bloc.titre || bloc.paragraphes.length) blocs.push(bloc);
    bloc = { titre: titreBloc, paragraphes: [], ...(avecParties && type === 2 ? { niveau: 2 } : {}) };
  }
  blocs.push(bloc);
  return { titre, auteur, blocs: blocs.filter((b) => b.titre || b.paragraphes.length) };
}
