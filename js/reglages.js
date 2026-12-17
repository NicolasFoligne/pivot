// Réglages enregistrés dans localStorage, et leur application à la page (CSS).

import { bornerVitesse } from './moteur.js';

const CLE = 'pivot.reglages';

export const POLICES = {
  serif: { nom: 'Serif', pile: 'Georgia, "Times New Roman", Times, serif' },
  sans: { nom: 'Sans serif', pile: 'Inter, "Helvetica Neue", Helvetica, Arial, sans-serif' },
  mono: { nom: 'Monospace', pile: 'ui-monospace, Menlo, "SF Mono", Consolas, monospace' },
  dyslexie: { nom: 'OpenDyslexic', pile: 'OpenDyslexic, "Helvetica Neue", Helvetica, sans-serif' },
};

export const COULEURS_PIVOT = ['#e0322b', '#f08c00', '#2f7de1', '#1f9d55', '#9b4dca'];

export const TAILLE_MIN = 24;
export const TAILLE_MAX = 72;

export const DEFAUTS = Object.freeze({
  vitesse: 300,
  pausesPonctuation: true,
  montee: { active: false, depart: 300, cible: 600, duree: 30 },
  police: 'sans',
  taille: 44,
  theme: 'auto',          // 'auto' | 'clair' | 'sombre'
  reperes: true,
  pivotColore: true,
  couleurPivot: '#e0322b',
});

function nettoyer(r) {
  const s = { ...DEFAUTS, ...r, montee: { ...DEFAUTS.montee, ...(r?.montee ?? {}) } };
  s.vitesse = bornerVitesse(Number(s.vitesse) || DEFAUTS.vitesse);
  s.montee.depart = bornerVitesse(Number(s.montee.depart) || DEFAUTS.montee.depart);
  s.montee.cible = bornerVitesse(Number(s.montee.cible) || DEFAUTS.montee.cible);
  s.montee.duree = Math.min(300, Math.max(5, Math.round(Number(s.montee.duree) || 30)));
  s.montee.active = !!s.montee.active;
  if (!POLICES[s.police]) s.police = DEFAUTS.police;
  s.taille = Math.min(TAILLE_MAX, Math.max(TAILLE_MIN, Math.round(Number(s.taille) || DEFAUTS.taille)));
  if (!['auto', 'clair', 'sombre'].includes(s.theme)) s.theme = 'auto';
  s.reperes = s.reperes !== false;
  s.pivotColore = s.pivotColore !== false;
  if (!/^#[0-9a-f]{6}$/i.test(s.couleurPivot)) s.couleurPivot = DEFAUTS.couleurPivot;
  s.pausesPonctuation = s.pausesPonctuation !== false;
  return s;
}

let reglages = charger();
const abonnes = new Set();

function charger() {
  try { return nettoyer(JSON.parse(localStorage.getItem(CLE) || '{}')); }
  catch { return nettoyer({}); }
}

export const lireReglages = () => reglages;

export function modifierReglages(changements) {
  reglages = nettoyer({ ...reglages, ...changements, montee: { ...reglages.montee, ...(changements.montee ?? {}) } });
  try { localStorage.setItem(CLE, JSON.stringify(reglages)); } catch { /* stockage plein : on garde en mémoire */ }
  appliquerReglages();
  abonnes.forEach((fn) => fn(reglages));
  return reglages;
}

export function surReglages(fn) { abonnes.add(fn); return () => abonnes.delete(fn); }

const requeteSombre = matchMedia('(prefers-color-scheme: dark)');

export function themeEffectif() {
  if (reglages.theme === 'auto') return requeteSombre.matches ? 'sombre' : 'clair';
  return reglages.theme;
}

export function appliquerReglages() {
  const racine = document.documentElement;
  const theme = themeEffectif();
  racine.dataset.theme = theme;
  racine.dataset.reperes = reglages.reperes ? 'oui' : 'non';
  racine.style.setProperty('--police-mot', POLICES[reglages.police].pile);
  racine.style.setProperty('--taille-mot', `${reglages.taille}px`);
  racine.style.setProperty('--couleur-pivot', reglages.pivotColore ? reglages.couleurPivot : 'var(--texte)');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'sombre' ? '#121212' : '#f5efe0';
}

requeteSombre.addEventListener?.('change', () => { if (reglages.theme === 'auto') appliquerReglages(); });
