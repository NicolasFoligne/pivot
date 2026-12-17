// Import d'un livre : format, empreinte SHA-256 (pas de double import), extraction,
// nettoyage et découpage dans le worker, enregistrement dans IndexedDB.

import * as db from '../db.js';
import { ErreurImport } from './erreurs.js';

/** Empreinte SHA-256 en hexadécimal. */
export async function empreinte(octets) {
  if (!globalThis.crypto?.subtle) throw new ErreurImport('interne');
  const hache = await crypto.subtle.digest('SHA-256', octets);
  return [...new Uint8Array(hache)].map((o) => o.toString(16).padStart(2, '0')).join('');
}

/** 'epub' | 'pdf' d'après le contenu (signature), à défaut d'après l'extension. */
export function detecterFormat(nom, octets) {
  const debut = String.fromCharCode(...octets.subarray(0, 1024));
  const extension = (nom.match(/\.([a-z0-9]+)$/iu)?.[1] ?? '').toLowerCase();
  if (debut.includes('%PDF-')) return 'pdf';
  if (debut.startsWith('PK\u0003\u0004')) return extension === 'pdf' ? 'corrompu' : 'epub';
  if (extension === 'pdf' || extension === 'epub') return 'corrompu';
  return 'inconnu';
}

const titreDuFichier = (nom) => nom.replace(/\.[^.]+$/u, '').replace(/[_]+/gu, ' ').trim() || 'Sans titre';

function traiterDansWorker(message, { progression, signal }) {
  return new Promise((resoudre, rejeter) => {
    const worker = new Worker(new URL('./travailleur.js', import.meta.url), { type: 'module' });
    const finir = () => { worker.terminate(); signal?.removeEventListener('abort', annuler); };
    const annuler = () => { finir(); rejeter(new ErreurImport('annule')); };
    signal?.addEventListener('abort', annuler);
    worker.onmessage = ({ data }) => {
      if (data.type === 'progression') progression(data.valeur);
      else if (data.type === 'resultat') { finir(); resoudre(data); }
      else if (data.type === 'erreur') { finir(); rejeter(new ErreurImport(data.code, { detail: data.message })); }
    };
    worker.onerror = (e) => { finir(); rejeter(new ErreurImport('interne', { detail: e.message })); };
    worker.postMessage(message);
  });
}

/**
 * Importe un fichier (File). suivi({ etape, valeur }) reçoit la progression (0 à 1).
 * Renvoie le livre enregistré. Lève une ErreurImport (code : doublon, drm, pdf-scanne, corrompu…).
 */
export async function importerFichier(fichier, { suivi = () => {}, signal } = {}) {
  const verifier = () => { if (signal?.aborted) throw new ErreurImport('annule'); };
  suivi({ etape: 'Lecture du fichier', valeur: 0 });
  let octets;
  try { octets = new Uint8Array(await fichier.arrayBuffer()); } catch { throw new ErreurImport('corrompu'); }
  if (!octets.length) throw new ErreurImport('corrompu');
  const format = detecterFormat(fichier.name, octets);
  if (format === 'inconnu') throw new ErreurImport('format');
  if (format === 'corrompu') throw new ErreurImport('corrompu');

  suivi({ etape: 'Identification du livre', valeur: 0.03 });
  const id = await empreinte(octets);
  const existant = await db.lire('livres', id);
  if (existant) throw new ErreurImport('doublon', { livre: existant });
  verifier();

  const extraction = (v) => suivi({ etape: format === 'pdf' ? 'Lecture des pages' : 'Lecture des chapitres', valeur: 0.05 + 0.75 * v });
  let meta, message;
  if (format === 'pdf') {
    const { extrairePdf } = await import('./pdf.js');
    const r = await extrairePdf(octets, { progression: extraction, signal });
    meta = r;
    message = { type: 'pdf', pages: r.pages, chapitres: r.chapitres };
  } else {
    const { extraireEpub } = await import('./epub.js');
    const r = await extraireEpub(octets, { progression: extraction, signal });
    meta = r;
    message = { type: 'epub', blocs: r.blocs };
  }
  verifier();

  suivi({ etape: 'Nettoyage et découpage du texte', valeur: 0.82 });
  const { blocs, texte } = await traiterDansWorker(message, {
    progression: (v) => suivi({ etape: 'Nettoyage et découpage du texte', valeur: 0.82 + 0.12 * v }),
    signal,
  });
  verifier();

  suivi({ etape: 'Enregistrement', valeur: 0.96 });
  const livre = {
    id,
    titre: meta.titre || titreDuFichier(fichier.name),
    auteur: meta.auteur || null,
    couverture: meta.couverture ?? null,
    format,
    nomFichier: fichier.name,
    taille: fichier.size,
    nbMots: texte.mots.length,
    dateAjout: Date.now(),
  };
  await db.ecrireTout([['livres', livre], ['textes', { id, blocs, ...texte }]]);
  // Livre attendu (sauvegarde importée) : il est de retour, son marque-page et ses stats s'y rattachent.
  await db.supprimer('attendus', id).catch(() => {});
  // Demander à nouveau un stockage persistant : Safari l'accorde plus volontiers après usage.
  navigator.storage?.persisted?.().then((oui) => { if (!oui) navigator.storage.persist?.(); }).catch(() => {});
  suivi({ etape: 'Terminé', valeur: 1 });
  return livre;
}
