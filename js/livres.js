// Bibliothèque : livres enregistrés, textes découpés et marque-pages.

import * as db from './db.js';
import { construireTexte } from './format-interne.js';
import { VERSION_TOKENIZER } from './tokenizer.js';
import { creerMarquePage, repositionner } from './marque-page.js';
import { DEMO } from './demo.js';

export async function listerLivres() {
  const [livres, progressions] = await Promise.all([db.tout('livres'), db.tout('progression')]);
  const parLivre = new Map(progressions.map((p) => [p.livreId, p]));
  return livres
    .map((l) => {
      const p = parLivre.get(l.id);
      const pourcentage = p && l.nbMots > 1 ? Math.round((Math.min(p.index, l.nbMots - 1) / (l.nbMots - 1)) * 100) : 0;
      return { ...l, pourcentage, derniereLecture: p?.maj ?? 0 };
    })
    .sort((a, b) => (b.derniereLecture || b.dateAjout) - (a.derniereLecture || a.dateAjout));
}

export async function ajouterDemo() {
  const texte = construireTexte(DEMO.blocs);
  const livre = {
    id: DEMO.id, titre: DEMO.titre, auteur: DEMO.auteur, format: 'demo',
    nbMots: texte.mots.length, dateAjout: Date.now(), couverture: null,
  };
  // Les blocs (texte nettoyé) sont conservés : si les règles de découpage changent,
  // on redécoupe sans avoir besoin du fichier d'origine.
  await db.ecrireTout([['livres', livre], ['textes', { id: DEMO.id, blocs: DEMO.blocs, ...texte }]]);
  return livre;
}

/** Ouvre un livre : texte découpé (redécoupé si le tokenizer a changé) et position du marque-page. */
export async function ouvrirLivre(id) {
  const [livre, stocke, marque] = await Promise.all([db.lire('livres', id), db.lire('textes', id), db.lire('progression', id)]);
  if (!livre || !stocke) return null;
  let texte = stocke;
  if (stocke.versionTokenizer !== VERSION_TOKENIZER) {
    const blocs = id === DEMO.id ? DEMO.blocs : stocke.blocs;
    texte = { id, blocs, ...construireTexte(blocs) };
    livre.nbMots = texte.mots.length;
    await db.ecrireTout([['textes', texte], ['livres', livre]]);
  }
  const index = marque ? repositionner(marque, texte) : 0;
  return { livre, texte, index };
}

export function enregistrerMarquePage(livreId, texte, index) {
  return db.ecrire('progression', creerMarquePage(livreId, texte, index));
}

export const supprimerLivre = (id) => db.supprimerLivre(id);
