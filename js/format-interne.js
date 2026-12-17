// Format interne commun à tous les formats de livre (module pur).
//
// Les analyseurs (ePub, PDF, et plus tard .docx, .txt) produisent des « blocs » :
//   [{ titre: 'Chapitre 1' | null, paragraphes: ['…', '…'], niveau?: 2, navigation?: true }, …]
// niveau : 1 (par défaut) pour une partie ou un chapitre, 2 pour un chapitre à l'intérieur d'une partie.
// navigation : simple repère (ex. « Pages 11 à 20 » d'un PDF sans signets), sans pause de titre.
// construireTexte() les transforme en :
//   { mots: string[], phrases: number[], chapitres: [{ titre, indexDebut, niveau? }], versionTokenizer }
// Une partie sans texte propre (« Première partie » suivie de ses chapitres) est gardée : elle
// commence au même mot que son premier chapitre. Un titre sans texte qui n'englobe rien
// (« Couverture » faite d'une seule image…) est ignoré.
// Le moteur RSVP et l'interface ne connaissent QUE ce format.

import { segmenter, finDePhraseEntre, VERSION_TOKENIZER } from './tokenizer.js';
import { nombreDeLettres } from './pivot.js';

export function construireTexte(blocs) {
  const mots = [];
  const phrases = [];
  const chapitres = [];
  let enAttente = [];      // titres de blocs sans texte, en attente du chapitre suivant

  const chapitre = (bloc) => ({
    titre: bloc.titre.trim(),
    indexDebut: mots.length,
    ...(bloc.niveau > 1 ? { niveau: bloc.niveau } : {}),
    ...(bloc.navigation ? { navigation: true } : {}),
  });

  for (const bloc of blocs) {
    const niveau = bloc.niveau > 1 ? bloc.niveau : 1;
    let titreEnregistre = false;
    for (const paragraphe of bloc.paragraphes) {
      const morceaux = segmenter(paragraphe);
      if (!morceaux.length) continue;
      if (!titreEnregistre) {
        // Parties englobantes en attente : seules les plus proches de niveau inférieur sont gardées.
        const parents = [];
        let plafond = niveau;
        for (let k = enAttente.length - 1; k >= 0; k--) {
          if (enAttente[k].niveau < plafond) { parents.unshift(enAttente[k].bloc); plafond = enAttente[k].niveau; }
        }
        enAttente = [];
        for (const p of parents) chapitres.push(chapitre(p));
        if (bloc.titre) chapitres.push(chapitre(bloc));
        titreEnregistre = true;
      }
      // Début de paragraphe = début de phrase.
      phrases.push(mots.length);
      for (let i = 0; i < morceaux.length; i++) {
        if (i > 0 && finDePhraseEntre(morceaux[i - 1], morceaux[i])) phrases.push(mots.length);
        mots.push(morceaux[i]);
      }
    }
    if (!titreEnregistre && bloc.titre?.trim() && !bloc.navigation) enAttente.push({ bloc, niveau });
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

/**
 * Chemin du chapitre qui contient le mot i : [partie, chapitre] pour un chapitre de niveau 2,
 * [chapitre] sinon, [] avant le premier chapitre.
 */
export function cheminChapitre(texte, i) {
  let rang = -1;
  texte.chapitres.forEach((c, k) => { if (c.indexDebut <= i) rang = k; });
  if (rang < 0) return [];
  const courant = texte.chapitres[rang];
  if (!(courant.niveau > 1)) return [courant];
  for (let k = rang - 1; k >= 0; k--) {
    if (!(texte.chapitres[k].niveau > 1)) return [texte.chapitres[k], courant];
  }
  return [courant];
}

/**
 * Titres à montrer quand la lecture arrive au mot i, ou null si aucun chapitre (hors repères de
 * navigation) ne commence ici. Un chapitre de niveau 2 est précédé du titre de sa partie.
 */
export function titresA(texte, i) {
  const debutent = texte.chapitres.filter((c) => c.indexDebut === i && !c.navigation);
  if (!debutent.length) return null;
  return cheminChapitre(texte, i).map((c) => c.titre);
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
