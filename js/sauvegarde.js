// Sauvegarde : export et import JSON (module pur, testé dans tests.html).
//
// Contenu : liste des livres SANS leurs fichiers (identifiés par leur empreinte SHA-256),
// marque-pages, statistiques et réglages. À l'import (fusion, choisie par l'utilisateur) :
//  - les réglages de la sauvegarde remplacent ceux de l'appareil ;
//  - marque-pages : pour chaque livre, le plus récent gagne (rattachés par empreinte, même si le
//    livre n'est pas encore sur l'appareil : il le retrouvera quand on le réimportera) ;
//  - statistiques : pour un même jour et un même livre, on garde la mesure la plus longue
//    (réimporter deux fois la même sauvegarde ne compte rien en double) ;
//  - livres absents de l'appareil : ajoutés à la liste « À réimporter » de la bibliothèque.

import { fusionnerEnregistrement, TRANCHES } from './stats.js';

export const APPLICATION = 'pivot';
export const FORMAT_SAUVEGARDE = 1;

const CHAMPS_LIVRE = ['id', 'titre', 'auteur', 'format', 'nomFichier', 'taille', 'nbMots', 'dateAjout'];

const choisir = (objet, champs) => Object.fromEntries(champs.filter((c) => objet[c] !== undefined).map((c) => [c, objet[c]]));

export class ErreurSauvegarde extends Error {}

/** Objet à écrire dans le fichier JSON. */
export function construireSauvegarde({ livres = [], attendus = [], progression = [], stats = [], reglages = {}, version = '', date = new Date() }) {
  const ids = new Set(livres.map((l) => l.id));
  return {
    application: APPLICATION,
    format: FORMAT_SAUVEGARDE,
    version,
    date: new Date(date).toISOString(),
    reglages,
    // Les livres pas encore réimportés restent dans la sauvegarde.
    livres: [...livres, ...attendus.filter((a) => !ids.has(a.id))].map((l) => choisir(l, CHAMPS_LIVRE)),
    marquePages: progression,
    stats,
  };
}

export function nomFichierSauvegarde(date = new Date()) {
  const d = new Date(date);
  const p = (n) => String(n).padStart(2, '0');
  return `pivot-sauvegarde-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`;
}

const estEmpreinte = (id) => typeof id === 'string' && (/^[0-9a-f]{64}$/u.test(id) || id === 'demo');
const nombre = (n) => (Number.isFinite(n) && n >= 0 ? n : 0);

/**
 * Vérifie et normalise le contenu d'un fichier de sauvegarde (texte JSON).
 * Lève une ErreurSauvegarde avec un message clair en français.
 */
export function analyserSauvegarde(texte) {
  let s;
  try { s = typeof texte === 'string' ? JSON.parse(texte) : texte; } catch {
    throw new ErreurSauvegarde("Ce fichier n'est pas une sauvegarde Pivot : son contenu est illisible.");
  }
  if (!s || typeof s !== 'object' || s.application !== APPLICATION) {
    throw new ErreurSauvegarde("Ce fichier n'est pas une sauvegarde Pivot.");
  }
  if (!Number.isInteger(s.format) || s.format > FORMAT_SAUVEGARDE) {
    throw new ErreurSauvegarde('Cette sauvegarde vient d’une version plus récente de Pivot. Mettez Pivot à jour, puis réessayez.');
  }
  const livres = (Array.isArray(s.livres) ? s.livres : [])
    .filter((l) => l && estEmpreinte(l.id))
    .map((l) => ({ ...choisir(l, CHAMPS_LIVRE), titre: String(l.titre ?? 'Sans titre'), nbMots: nombre(l.nbMots) }));
  const marquePages = (Array.isArray(s.marquePages) ? s.marquePages : [])
    .filter((m) => m && estEmpreinte(m.livreId) && Number.isInteger(m.index) && m.index >= 0)
    .map((m) => ({
      livreId: m.livreId,
      index: m.index,
      versionTokenizer: Number(m.versionTokenizer) || 0,
      nbMots: nombre(m.nbMots),
      contexte: Array.isArray(m.contexte) ? m.contexte.map(String).slice(0, 10) : [],
      decalage: Number.isInteger(m.decalage) ? m.decalage : 5,
      maj: nombre(m.maj),
    }));
  const stats = (Array.isArray(s.stats) ? s.stats : [])
    .filter((e) => e && /^\d{4}-\d{2}-\d{2}$/u.test(e.jour) && estEmpreinte(e.livreId))
    .map((e) => ({
      cle: `${e.jour}|${e.livreId}`,
      jour: e.jour,
      livreId: e.livreId,
      titre: String(e.titre ?? ''),
      ms: nombre(e.ms),
      mots: nombre(e.mots),
      tranches: TRANCHES.map((_, k) => ({ ms: nombre(e.tranches?.[k]?.ms), mots: nombre(e.tranches?.[k]?.mots) })),
    }));
  const reglages = s.reglages && typeof s.reglages === 'object' ? s.reglages : null;
  return { date: s.date ?? null, version: s.version ?? '', reglages, livres, marquePages, stats };
}

/**
 * Ce que l'import va faire, d'après l'état de l'appareil :
 * { presents, aReimporter, marquePages (à écrire), stats (à écrire), demo }.
 * local : { livres: ids présents, progression: [marque-pages], stats: [enregistrements] }.
 */
export function planifierImport(sauvegarde, local) {
  const presents = new Set(local.livres);
  const progression = new Map(local.progression.map((p) => [p.livreId, p]));
  const statsLocales = new Map(local.stats.map((e) => [e.cle, e]));

  const marquePages = sauvegarde.marquePages.filter((m) => {
    const actuel = progression.get(m.livreId);
    return !actuel || (m.maj ?? 0) > (actuel.maj ?? 0);
  });
  const stats = [];
  for (const e of sauvegarde.stats) {
    const garde = fusionnerEnregistrement(statsLocales.get(e.cle), e);
    if (garde !== statsLocales.get(e.cle)) stats.push(garde);
  }
  const livresPresents = sauvegarde.livres.filter((l) => presents.has(l.id));
  const demo = sauvegarde.livres.some((l) => l.id === 'demo') && !presents.has('demo');
  const aReimporter = sauvegarde.livres.filter((l) => !presents.has(l.id) && l.id !== 'demo');
  return { presents: livresPresents, aReimporter, marquePages, stats, demo };
}
