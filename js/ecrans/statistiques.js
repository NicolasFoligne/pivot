// Écran Statistiques : totaux, historique des 30 derniers jours, tranches de vitesse, détail par livre.

import { el, feuille } from '../ui.js';
import { lireStats } from '../livres.js';
import { agreger, libelleTranche } from '../stats.js';

const nombre = (n) => Math.round(n).toLocaleString('fr-FR');

/** Durée courte : « 45 s », « 12 min », « 1 h 05 ». */
export function dureeCourte(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

const dateDe = (jour) => { const [a, m, j] = jour.split('-').map(Number); return new Date(a, m - 1, j, 12); };
const jourLong = (jour) => dateDe(jour).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const jourCourt = (jour) => dateDe(jour).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const vitesseTexte = (v) => (v ? `${nombre(v)} mots/min` : '—');

function tuiles(s) {
  return el('div', { class: 'stats-tuiles' },
    el('div', { class: 'stats-tuile' }, el('div', { class: 'stats-valeur' }, dureeCourte(s.ms)), el('div', { class: 'stats-libelle' }, 'Temps de lecture')),
    el('div', { class: 'stats-tuile' }, el('div', { class: 'stats-valeur' }, nombre(s.mots)), el('div', { class: 'stats-libelle' }, 'Mots lus')),
    el('div', { class: 'stats-tuile' }, el('div', { class: 'stats-valeur' }, s.vitesse ? nombre(s.vitesse) : '—'), el('div', { class: 'stats-libelle' }, 'Mots/min réels')));
}

/** Répartition par tranche de vitesse : barres horizontales (temps), valeurs en texte à droite. */
function tranches(t) {
  const max = Math.max(1, ...t.map((x) => x.ms));
  return el('div', { class: 'stats-tranches', role: 'table', 'aria-label': 'Temps et mots lus par tranche de vitesse' },
    t.map((x, k) => el('div', { class: 'stats-tranche', role: 'row' },
      el('span', { class: 'stats-tranche-libelle', role: 'rowheader' }, libelleTranche(k)),
      el('span', { class: 'stats-tranche-piste', 'aria-hidden': 'true' },
        el('span', { class: 'stats-tranche-barre', style: `width:${x.ms ? Math.max(2, (x.ms / max) * 100) : 0}%` })),
      el('span', { class: 'stats-tranche-valeurs', role: 'cell' },
        x.ms ? `${dureeCourte(x.ms)} · ${nombre(x.mots)} mots` : '—'))));
}

/** Historique : une colonne par jour (temps lu) ; le jour touché est détaillé sous le graphique. */
function historique(jours) {
  const max = Math.max(...jours.map((j) => j.ms));
  const detail = el('p', { class: 'stats-detail', 'aria-live': 'polite' });
  const colonnes = [];
  const choisir = (k) => {
    colonnes.forEach((c, i) => c.setAttribute('aria-pressed', String(i === k)));
    const j = jours[k];
    detail.replaceChildren(
      el('strong', {}, jourLong(j.jour)), el('br'),
      j.ms ? `${dureeCourte(j.ms)} · ${nombre(j.mots)} mots · ${vitesseTexte(j.vitesse)} en moyenne` : 'Pas de lecture ce jour-là.');
  };
  jours.forEach((j, k) => {
    const hauteur = j.ms && max ? Math.max(3, (j.ms / max) * 100) : 0;
    colonnes.push(el('button', {
      class: 'stats-colonne',
      'aria-label': `${jourLong(j.jour)} : ${j.ms ? `${dureeCourte(j.ms)}, ${nombre(j.mots)} mots, ${vitesseTexte(j.vitesse)}` : 'pas de lecture'}`,
      onclick: () => choisir(k),
    }, el('span', { class: 'stats-barre', style: `height:${hauteur}%` })));
  });
  // Par défaut : le dernier jour lu (ou aujourd'hui).
  let defaut = jours.length - 1;
  for (let k = jours.length - 1; k >= 0; k--) if (jours[k].ms) { defaut = k; break; }
  choisir(defaut);
  return el('div', { class: 'stats-historique' },
    el('div', { class: 'stats-graphique' },
      el('span', { class: 'stats-max', 'aria-hidden': 'true' }, max ? dureeCourte(max) : ''),
      el('div', { class: 'stats-colonnes' }, colonnes)),
    el('div', { class: 'stats-axe', 'aria-hidden': 'true' },
      el('span', {}, jourCourt(jours[0].jour)), el('span', {}, "aujourd'hui")),
    detail);
}

export function creerEcranStatistiques() {
  const contenu = el('div', { class: 'stats' });
  const racine = el('section', { class: 'ecran ecran-defilant', id: 'ecran-statistiques', hidden: true },
    el('header', { class: 'entete-ecran' }, el('h1', {}, 'Statistiques')),
    contenu);

  function detailLivre(l) {
    feuille(l.titre, [
      l.present ? null : el('p', { class: 'reglage-aide' }, "Ce livre n'est plus dans la bibliothèque : ses statistiques sont conservées."),
      tuiles(l),
      el('h3', { class: 'stats-sous-titre' }, 'Par tranche de vitesse (mots/min)'),
      tranches(l.tranches),
    ]);
  }

  async function afficher() {
    racine.hidden = false;
    const { stats, livres } = await lireStats();
    const { total, parLivre, historique: jours } = agreger(stats, { livres });
    if (!total.ms) {
      contenu.replaceChildren(el('div', { class: 'etat-vide' },
        el('h2', {}, 'Pas encore de statistiques'),
        el('p', {}, 'Lisez quelques minutes : le temps de lecture, les mots lus et votre vitesse réelle apparaîtront ici.')));
      return;
    }
    contenu.replaceChildren(
      el('h2', { class: 'titre-section' }, 'Au total'),
      tuiles(total),
      el('p', { class: 'stats-note' },
        `${total.jours} jour${total.jours > 1 ? 's' : ''} de lecture. Vitesse réelle : mots lus divisés par le temps d'affichage, pauses exclues `
        + '(les pauses de ponctuation et les mots relus la rendent un peu plus basse que la vitesse réglée).'),

      el('h2', { class: 'titre-section' }, '30 derniers jours'),
      el('div', { class: 'groupe stats-groupe' }, historique(jours)),

      el('h2', { class: 'titre-section' }, 'Par tranche de vitesse (mots/min)'),
      el('div', { class: 'groupe stats-groupe' }, tranches(total.tranches),
        el('p', { class: 'stats-note' }, 'Chaque mot compte dans la tranche de la vitesse à laquelle il a été affiché (montée en vitesse comprise).')),

      el('h2', { class: 'titre-section' }, 'Par livre'),
      el('div', { class: 'groupe' }, parLivre.map((l) => el('button', { class: 'stats-livre', onclick: () => detailLivre(l) },
        el('span', { class: 'stats-livre-titre' }, l.titre, l.present ? null : el('span', { class: 'stats-supprime' }, ' (supprimé)')),
        el('span', { class: 'stats-livre-valeurs' }, `${dureeCourte(l.ms)} · ${nombre(l.mots)} mots · ${vitesseTexte(l.vitesse)}`)))),
    );
  }

  return { racine, afficher, cacher: () => { racine.hidden = true; } };
}
