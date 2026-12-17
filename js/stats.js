// Statistiques de lecture (module pur, testé dans tests.html).
//
// Pendant la lecture, un Collecteur mesure le temps réel d'affichage de chaque mot (pauses
// exclues : le temps compté s'arrête à la pause, au titre de chapitre ou à la fin du livre) et
// le range dans la tranche de la vitesse à laquelle le mot a été affiché (avec la montée en
// vitesse, chaque mot compte dans la tranche de SA vitesse).
// Les mesures sont cumulées par jour et par livre : un enregistrement
//   { cle: 'AAAA-MM-JJ|livreId', jour, livreId, titre, ms, mots, tranches: [{ ms, mots }] × 6 }
// dans le magasin IndexedDB « stats ». Les totaux, l'historique et les tranches s'en déduisent.

export const TRANCHES = [[250, 374], [375, 499], [500, 624], [625, 749], [750, 874], [875, 1000]];

/** Rang de la tranche d'une vitesse (mots/min). */
export function indiceTranche(vitesse) {
  const v = Math.round(vitesse);
  return Math.min(TRANCHES.length - 1, Math.max(0, Math.floor((v - 250) / 125)));
}

export const libelleTranche = (k) => `${TRANCHES[k][0]}–${TRANCHES[k][1]}`;

/** Date locale au format AAAA-MM-JJ. */
export function jourLocal(date = new Date()) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Les n jours qui finissent à `aujourdhui` (inclus), du plus ancien au plus récent. */
export function derniersJours(n, aujourdhui = new Date()) {
  const fin = new Date(aujourdhui);
  const jours = [];
  for (let k = n - 1; k >= 0; k--) {
    const d = new Date(fin.getFullYear(), fin.getMonth(), fin.getDate() - k, 12);
    jours.push(jourLocal(d));
  }
  return jours;
}

const tranchesVides = () => TRANCHES.map(() => ({ ms: 0, mots: 0 }));

export function enregistrementVide(jour, livreId, titre = '') {
  return { cle: `${jour}|${livreId}`, jour, livreId, titre, ms: 0, mots: 0, tranches: tranchesVides() };
}

/** Ajoute un cumul (delta) à un enregistrement (ou à un enregistrement vide). */
export function cumuler(enregistrement, delta) {
  const e = enregistrement ? structuredCloneSimple(enregistrement) : enregistrementVide(delta.jour, delta.livreId, delta.titre);
  e.ms += delta.ms;
  e.mots += delta.mots;
  if (delta.titre) e.titre = delta.titre;
  delta.tranches.forEach((t, k) => { e.tranches[k].ms += t.ms; e.tranches[k].mots += t.mots; });
  return e;
}

const structuredCloneSimple = (e) => ({ ...e, tranches: e.tranches.map((t) => ({ ...t })) });

/** Vitesse réelle en mots/min (null si aucun temps). */
export const vitesseReelle = (mots, ms) => (ms > 0 ? Math.round(mots / (ms / 60000)) : null);

/**
 * Mesure la lecture mot par mot. `maintenant` donne l'heure en ms (performance.now),
 * `date` la date courante (pour le jour).
 */
export class Collecteur {
  constructor({ maintenant = () => performance.now(), date = () => new Date() } = {}) {
    this.maintenant = maintenant;
    this.date = date;
    this.courant = null;
    this.cumuls = new Map();
  }

  /** Un mot vient d'être affiché pendant la lecture. */
  mot({ livreId, titre, vitesse, duree }) {
    this.arreter();
    this.courant = { livreId, titre, vitesse, duree, debut: this.maintenant(), jour: jourLocal(this.date()) };
  }

  /** Pause, titre de chapitre, fin du livre : le mot affiché cesse d'être lu. */
  arreter() {
    const c = this.courant;
    if (!c) return;
    this.courant = null;
    const ecoule = Math.max(0, this.maintenant() - c.debut);
    // Plafond : au-delà de la durée prévue (+50 %), l'écran n'était plus vraiment lu
    // (application ralentie, appel système…).
    const ms = Math.min(ecoule, c.duree * 1.5 + 50);
    // Un mot interrompu avant la moitié de sa durée compte dans le temps, pas dans les mots lus.
    const mots = ecoule >= c.duree / 2 ? 1 : 0;
    if (!ms && !mots) return;
    const cle = `${c.jour}|${c.livreId}`;
    if (!this.cumuls.has(cle)) this.cumuls.set(cle, enregistrementVide(c.jour, c.livreId, c.titre));
    const e = this.cumuls.get(cle);
    const k = indiceTranche(c.vitesse);
    e.ms += ms; e.mots += mots;
    e.tranches[k].ms += ms; e.tranches[k].mots += mots;
  }

  /** Cumuls en attente d'enregistrement (et remise à zéro). Le mot en cours n'est pas compté. */
  extraire() {
    const deltas = [...this.cumuls.values()];
    this.cumuls.clear();
    return deltas;
  }
}

function sommer(enregistrements) {
  const s = { ms: 0, mots: 0, tranches: tranchesVides() };
  for (const e of enregistrements) {
    s.ms += e.ms; s.mots += e.mots;
    e.tranches?.forEach((t, k) => { if (s.tranches[k]) { s.tranches[k].ms += t.ms; s.tranches[k].mots += t.mots; } });
  }
  s.vitesse = vitesseReelle(s.mots, s.ms);
  return s;
}

/**
 * Totaux, détail par livre et historique des `nbJours` derniers jours.
 * livres : Map(id → { titre }) des livres de la bibliothèque (les autres sont marqués « supprimés »).
 */
export function agreger(enregistrements, { livres = new Map(), aujourdhui = new Date(), nbJours = 30 } = {}) {
  const total = sommer(enregistrements);
  total.jours = new Set(enregistrements.filter((e) => e.ms > 0).map((e) => e.jour)).size;

  const parLivreMap = new Map();
  for (const e of enregistrements) {
    if (!parLivreMap.has(e.livreId)) parLivreMap.set(e.livreId, []);
    parLivreMap.get(e.livreId).push(e);
  }
  const parLivre = [...parLivreMap].map(([livreId, liste]) => {
    const recent = liste.reduce((a, b) => (b.jour > a.jour ? b : a));
    const livre = livres.get(livreId);
    return { livreId, titre: livre?.titre ?? recent.titre ?? 'Livre', present: !!livre, dernierJour: recent.jour, ...sommer(liste) };
  }).sort((a, b) => (b.dernierJour.localeCompare(a.dernierJour)) || b.ms - a.ms);

  const parJour = new Map();
  for (const e of enregistrements) {
    if (!parJour.has(e.jour)) parJour.set(e.jour, []);
    parJour.get(e.jour).push(e);
  }
  const historique = derniersJours(nbJours, aujourdhui).map((jour) => {
    const s = sommer(parJour.get(jour) ?? []);
    return { jour, ms: s.ms, mots: s.mots, vitesse: s.vitesse };
  });
  return { total, parLivre, historique };
}

/** Fusion pour l'import d'une sauvegarde : pour un même jour et un même livre, on garde le plus long. */
export function fusionnerEnregistrement(local, importe) {
  if (!local) return importe;
  return importe.ms > local.ms ? { ...importe, titre: importe.titre || local.titre } : local;
}
