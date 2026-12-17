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

const latin = (o) => new TextDecoder('latin1').decode(o);
const EXTENSIONS = {
  pdf: 'pdf', epub: 'epub', docx: 'docx', fb2: 'fb2', fbz: 'fb2', mobi: 'mobi', azw: 'mobi', azw3: 'mobi', prc: 'mobi',
  html: 'html', htm: 'html', xhtml: 'html', txt: 'txt', text: 'txt',
};

/**
 * Format d'après le contenu (signature), à défaut d'après l'extension :
 * 'pdf' | 'epub' | 'docx' | 'fb2' | 'mobi' | 'html' | 'txt',
 * ou un code d'erreur : 'kfx' | 'doc' | 'mot-de-passe' | 'corrompu' | 'inconnu'.
 */
export function detecterFormat(nom, octets) {
  const debut = latin(octets.subarray(0, 1024));
  const extension = (nom.match(/\.([a-z0-9]+)$/iu)?.[1] ?? '').toLowerCase();
  const attendu = EXTENSIONS[extension];
  if (debut.includes('%PDF-')) return 'pdf';
  if (debut.startsWith('PK\u0003\u0004')) {
    if (!['epub', 'docx', 'fb2', undefined].includes(attendu)) return 'corrompu';
    // Archive zip : ePub (fichier « mimetype » en tête), Word, FB2 compressé ; le répertoire central
    // (en fin de fichier) liste les noms de tous les fichiers.
    const longueurNom = octets[26] | (octets[27] << 8);
    if (debut.slice(30, 30 + longueurNom) === 'mimetype') {
      const type = debut.slice(30 + longueurNom, 30 + longueurNom + 120);
      if (type.includes('application/epub+zip')) return 'epub';
      if (type.includes('opendocument')) return 'inconnu';
    }
    const repertoire = latin(octets.subarray(Math.max(0, octets.length - 262144)));
    if (repertoire.includes('word/document.xml')) return 'docx';
    if (/META-INF\/container\.xml/u.test(repertoire)) return 'epub';
    if (/\.fb2\b/iu.test(repertoire)) return 'fb2';
    return attendu === 'docx' || attendu === 'fb2' ? 'corrompu' : 'epub';
  }
  if (debut.slice(60, 68) === 'BOOKMOBI' || debut.slice(60, 68) === 'TEXtREAd') return 'mobi';
  if (debut.startsWith('CONT') || debut.startsWith('\u00EADRMION\u00EE')) return 'kfx';
  if (debut.startsWith('\u00D0\u00CF\u0011\u00E0')) {
    // Conteneur OLE : ancien document Word (.doc), ou document Word chiffré par un mot de passe.
    if (attendu === 'docx') return 'mot-de-passe';
    return extension === 'doc' ? 'doc' : 'inconnu';
  }
  if (debut.startsWith('{\\rtf')) return 'inconnu';
  if (/<FictionBook[\s>]/u.test(debut)) return 'fb2';
  if (attendu === 'txt') return 'txt';
  if (/<(?:!doctype\s+html|html)[\s>]/iu.test(debut) || attendu === 'html') return 'html';
  if (attendu) return 'corrompu';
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
  if (['kfx', 'doc', 'mot-de-passe', 'corrompu'].includes(format)) throw new ErreurImport(format);

  suivi({ etape: 'Identification du livre', valeur: 0.03 });
  const id = await empreinte(octets);
  const existant = await db.lire('livres', id);
  if (existant) throw new ErreurImport('doublon', { livre: existant });
  verifier();

  const etape = format === 'pdf' ? 'Lecture des pages' : format === 'txt' ? 'Lecture du texte' : 'Lecture des chapitres';
  const extraction = (v) => suivi({ etape, valeur: 0.05 + 0.75 * v });
  let meta = {};
  let message;
  if (format === 'pdf') {
    const { extrairePdf } = await import('./pdf.js');
    const r = await extrairePdf(octets, { progression: extraction, signal });
    meta = r;
    message = { type: 'pdf', pages: r.pages, chapitres: r.chapitres };
  } else if (format === 'txt') {
    // Texte brut : décodage et découpage entièrement dans le worker.
    message = { type: 'txt', octets };
  } else {
    const extraire = {
      epub: async () => (await import('./epub.js')).extraireEpub,
      docx: async () => (await import('./docx.js')).extraireDocx,
      fb2: async () => (await import('./fb2.js')).extraireFb2,
      mobi: async () => (await import('./mobi.js')).extraireMobi,
      html: async () => (await import('./html.js')).extraireHtml,
    }[format];
    meta = await (await extraire())(octets, { progression: extraction, signal });
    message = { type: 'blocs', blocs: meta.blocs };
  }
  verifier();

  suivi({ etape: 'Nettoyage et découpage du texte', valeur: 0.82 });
  const { blocs, texte, titre, auteur } = await traiterDansWorker(message, {
    progression: (v) => suivi({ etape: 'Nettoyage et découpage du texte', valeur: 0.82 + 0.12 * v }),
    signal,
  });
  verifier();

  suivi({ etape: 'Enregistrement', valeur: 0.96 });
  const livre = {
    id,
    titre: meta.titre || titre || titreDuFichier(fichier.name),
    auteur: meta.auteur || auteur || null,
    couverture: meta.couverture ?? null,
    format: format === 'mobi' && meta.kf8 ? 'azw3' : format,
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
