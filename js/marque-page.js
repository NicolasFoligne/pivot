// Marque-page : index du mot, version du tokenizer et 10 mots qui l'entourent (module pur).
// Si la version du tokenizer a changé, on retrouve la position en cherchant ces mots.

import { VERSION_TOKENIZER } from './tokenizer.js';

const normaliser = (m) => (m ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function creerMarquePage(livreId, texte, index) {
  const debut = Math.max(0, index - 5);
  return {
    livreId,
    index,
    versionTokenizer: texte.versionTokenizer ?? VERSION_TOKENIZER,
    nbMots: texte.mots.length,
    contexte: texte.mots.slice(debut, debut + 10),
    decalage: index - debut,           // position du mot dans le contexte
    maj: Date.now(),
  };
}

/** Index à utiliser dans `texte` pour ce marque-page. */
export function repositionner(marque, texte) {
  const n = texte.mots.length;
  if (!marque || !n) return 0;
  const borne = (i) => Math.min(Math.max(0, i), n - 1);
  if (marque.versionTokenizer === texte.versionTokenizer) return borne(marque.index);

  // Le découpage a changé : on cherche les mots du contexte (sans la ponctuation).
  const contexte = (marque.contexte ?? []).map(normaliser);
  const cle = contexte.filter(Boolean);
  const estime = marque.nbMots ? Math.round(marque.index * n / marque.nbMots) : marque.index;
  if (!cle.length) return borne(estime);

  const mots = texte.mots.map(normaliser).filter(Boolean);
  // Correspondance entre mots normalisés et indices réels.
  const reels = [];
  texte.mots.forEach((m, i) => { if (normaliser(m)) reels.push(i); });

  let meilleur = -1, meilleurScore = 0, meilleureDistance = Infinity;
  for (let j = 0; j < mots.length; j++) {
    if (mots[j] !== cle[0]) continue;
    let score = 0;
    for (let k = 0; k < cle.length && j + k < mots.length; k++) if (mots[j + k] === cle[k]) score++;
    const distance = Math.abs(reels[j] - estime);
    if (score > meilleurScore || (score === meilleurScore && distance < meilleureDistance)) {
      meilleur = j; meilleurScore = score; meilleureDistance = distance;
    }
  }
  if (meilleur < 0 || meilleurScore < Math.ceil(cle.length / 2)) return borne(estime);
  // Décalage du mot marqué dans la clé (mots vides retirés).
  const avant = contexte.slice(0, marque.decalage ?? 5).filter(Boolean).length;
  return borne(reels[Math.min(meilleur + avant, reels.length - 1)]);
}
