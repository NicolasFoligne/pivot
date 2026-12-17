// Écran Statistiques (contenu complet en phase 3).

import { el } from '../ui.js';

export function creerEcranStatistiques() {
  const racine = el('section', { class: 'ecran ecran-defilant', id: 'ecran-statistiques', hidden: true },
    el('header', { class: 'entete-ecran' }, el('h1', {}, 'Statistiques')),
    el('div', { class: 'etat-vide' },
      el('h2', {}, 'Bientôt ici'),
      el('p', {}, 'Temps de lecture, mots lus, vitesse moyenne réelle, répartition par tranche de vitesse et historique des 30 derniers jours arriveront dans une prochaine version.')));
  return { racine, afficher: () => { racine.hidden = false; }, cacher: () => { racine.hidden = true; } };
}
