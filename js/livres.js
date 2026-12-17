// Bibliothèque : livres enregistrés, textes découpés, marque-pages, statistiques, sauvegarde.

import * as db from './db.js';
import { construireTexte } from './format-interne.js';
import { VERSION_TOKENIZER } from './tokenizer.js';
import { creerMarquePage, repositionner } from './marque-page.js';
import { DEMO } from './demo.js';
import { cumuler } from './stats.js';
import { construireSauvegarde, planifierImport } from './sauvegarde.js';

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

// ----- Livres à réimporter (venus d'une sauvegarde, sans leur fichier) -----

export async function listerAttendus() {
  const [attendus, progressions] = await Promise.all([db.tout('attendus'), db.tout('progression')]);
  const parLivre = new Map(progressions.map((p) => [p.livreId, p]));
  return attendus.map((a) => {
    const p = parLivre.get(a.id);
    const pourcentage = p && a.nbMots > 1 ? Math.round((Math.min(p.index, a.nbMots - 1) / (a.nbMots - 1)) * 100) : 0;
    return { ...a, pourcentage };
  }).sort((a, b) => a.titre.localeCompare(b.titre, 'fr'));
}

/** Retire un livre de la liste « À réimporter » (avec son marque-page ; ses statistiques restent). */
export async function oublierAttendu(id) {
  await db.supprimer('attendus', id);
  if (!(await db.lire('livres', id))) await db.supprimer('progression', id);
}

// ----- Statistiques -----

let ecritureStats = Promise.resolve();

/** Ajoute des cumuls (Collecteur.extraire) aux enregistrements du jour. Les écritures s'enchaînent. */
export function enregistrerStats(deltas) {
  if (!deltas.length) return ecritureStats;
  ecritureStats = ecritureStats
    .then(() => db.fusionner('stats', 'cle', deltas, (ancien, delta) => cumuler(ancien, delta)))
    .catch((e) => console.warn('Statistiques non enregistrées', e));
  return ecritureStats;
}

/** Tous les enregistrements de statistiques (après les écritures en cours) et les livres présents. */
export async function lireStats() {
  await ecritureStats;
  const [stats, livres] = await db.lireTout(['stats', 'livres']);
  return { stats, livres: new Map(livres.map((l) => [l.id, l])) };
}

// ----- Sauvegarde -----

export async function exporterDonnees({ reglages, version }) {
  await ecritureStats;
  const [livres, attendus, progression, stats] = await db.lireTout(['livres', 'attendus', 'progression', 'stats']);
  return construireSauvegarde({ livres, attendus, progression, stats, reglages, version });
}

/** Ce que l'import d'une sauvegarde (déjà analysée) va faire sur cet appareil. */
export async function preparerImport(sauvegarde) {
  await ecritureStats;
  const [livres, progression, stats] = await db.lireTout(['livres', 'progression', 'stats']);
  return planifierImport(sauvegarde, { livres: livres.map((l) => l.id), progression, stats });
}

/** Applique un plan d'import (preparerImport). Renvoie les livres à réimporter. */
export async function appliquerImport(plan) {
  await ecritureStats;
  if (plan.demo) await ajouterDemo();
  const ecritures = [
    ...plan.marquePages.map((m) => ['progression', m]),
    ...plan.stats.map((e) => ['stats', e]),
    ...plan.aReimporter.map((l) => ['attendus', l]),
  ];
  if (ecritures.length) await db.ecrireTout(ecritures);
  return plan.aReimporter;
}
