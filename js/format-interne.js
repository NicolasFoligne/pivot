// Format interne commun à tous les formats de livre (module pur).
//
// Les analyseurs (ePub, PDF, et plus tard .docx, .txt) produisent des « blocs » :
//   [{ titre: 'Chapitre 1' | null, paragraphes: ['…', '…'], navigation?: true }, …]
// navigation : simple repère (ex. « Pages 11 à 20 » d'un PDF sans signets), sans pause de titre.
// construireTexte() les transforme en :
//   { mots: string[], phrases: number[], chapitres: [{ titre, indexDebut }], versionTokenizer }
// Le moteur RSVP et l'interface ne connaissent QUE ce format.

import { segmenter, finDePhraseEntre, VERSION_TOKENIZER } from './tokenizer.js';
import { nombreDeLettres } from './pivot.js';

export function construireTexte(blocs) {
  const mots = [];
  const phrases = [];
  const chapitres = [];

  for (const bloc of blocs) {
    const debutBloc = mots.length;
    let titreEnregistre = false;
    for (const paragraphe of bloc.paragraphes) {
      const morceaux = segmenter(paragraphe);
      if (!morceaux.length) continue;
      if (bloc.titre && !titreEnregistre) {
        chapitres.push({ titre: bloc.titre.trim(), indexDebut: debutBloc, ...(bloc.navigation ? { navigation: true } : {}) });
        titreEnregistre = true;
      }
      // Début de paragraphe = début de phrase.
      phrases.push(mots.length);
      for (let i = 0; i < morceaux.length; i++) {
        if (i > 0 && finDePhraseEntre(morceaux[i - 1], morceaux[i])) phrases.push(mots.length);
        mots.push(morceaux[i]);
      }
    }
  }
  return { mots, phrases, chapitres, versionTokenizer: VERSION_TOKENIZER };
}

/** Début de la phrase qui contient le mot d'indice i (recherche dichotomique). */
export function debutDePhrase(texte, i) {
  const p = texte.phrases;
  let bas = 0, haut = p.length - 1, trouve = 0;
  while (bas <= haut) {
    const milieu = (bas + haut) >> 1;
    if (p[milieu] <= i) { trouve = milieu; bas = milieu + 1; } else haut = milieu - 1;
  }
  return { rang: trouve, index: p.length ? p[trouve] : 0 };
}

/** Phrase précédente : début de la phrase en cours, ou de la précédente si on y est déjà. */
export function ciblePhrasePrecedente(texte, i) {
  const { rang, index } = debutDePhrase(texte, i);
  if (i > index) return index;
  return rang > 0 ? texte.phrases[rang - 1] : 0;
}

export function cibleSuivante(texte, i) {
  const { rang } = debutDePhrase(texte, i);
  const suivante = texte.phrases[rang + 1];
  return suivante ?? i;
}

/** Chapitre qui contient le mot d'indice i (ou null). */
export function chapitreDe(texte, i) {
  let courant = null;
  for (const c of texte.chapitres) {
    if (c.indexDebut <= i) courant = c; else break;
  }
  return courant;
}

/** Facteur de durée d'un mot : fins de phrase, ponctuation, mots longs. */
export function facteurDuree(mot, pausesPonctuation = true) {
  if (!pausesPonctuation) return 1;
  const fin = mot.replace(/[»”’›)\]}\s\u00A0\u202F—–]+$/u, '');
  let f = 1;
  if (/(?:[.!?…])$/u.test(fin)) f = 2;
  else if (/[,;:]$/u.test(fin)) f = 1.5;
  if (nombreDeLettres(mot) > 12) f *= 1.3;
  return f;
}

/** Sommes cumulées des facteurs, pour estimer le temps restant. */
export function sommesFacteurs(texte, pausesPonctuation = true) {
  const s = new Float64Array(texte.mots.length + 1);
  for (let i = 0; i < texte.mots.length; i++) s[i + 1] = s[i] + facteurDuree(texte.mots[i], pausesPonctuation);
  return s;
}
