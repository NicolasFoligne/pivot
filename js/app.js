// Point d'entrée : écrans, navigation par onglets, service worker.

import { appliquerReglages } from './reglages.js';
import { initialiserMisesAJour } from './miseajour.js';
import { el, ICONES } from './ui.js';
import { creerEcranBibliotheque } from './ecrans/bibliotheque.js';
import { creerEcranLecture } from './ecrans/lecture.js';
import { creerEcranStatistiques } from './ecrans/statistiques.js';
import { creerEcranReglages } from './ecrans/reglages.js';

appliquerReglages();

const ONGLETS = [
  ['bibliotheque', 'Bibliothèque'],
  ['lecture', 'Lecture'],
  ['statistiques', 'Statistiques'],
  ['reglages', 'Réglages'],
];
const ICONE_ONGLET = { bibliotheque: 'bibliotheque', lecture: 'lecture', statistiques: 'stats', reglages: 'reglages' };

const naviguer = (nom) => { location.hash = `#/${nom}`; };

const ecrans = {};
ecrans.lecture = creerEcranLecture({ naviguer });
ecrans.bibliotheque = creerEcranBibliotheque({
  ouvrirLivre: async (id) => { if (await ecrans.lecture.ouvrir(id)) naviguer('lecture'); },
  livreSupprime: (id) => ecrans.lecture.fermerLivre(id),
});
ecrans.statistiques = creerEcranStatistiques();
ecrans.reglages = creerEcranReglages();

const conteneur = document.getElementById('ecrans');
for (const nom of ['bibliotheque', 'lecture', 'statistiques', 'reglages']) conteneur.append(ecrans[nom].racine);

const barre = document.getElementById('onglets');
const boutons = ONGLETS.map(([nom, libelle]) => el('a', {
  class: 'onglet', href: `#/${nom}`, dataset: { ecran: nom },
}, el('span', { class: 'icone', html: ICONES[ICONE_ONGLET[nom]] }), el('span', { class: 'onglet-libelle' }, libelle)));
barre.append(...boutons);

let actuel = null;
function router() {
  const nom = (location.hash.match(/^#\/(\w+)/) ?? [])[1];
  const cible = ecrans[nom] ? nom : 'bibliotheque';
  if (cible === actuel) return;
  if (actuel) ecrans[actuel].cacher();
  actuel = cible;
  document.body.dataset.ecran = cible;
  boutons.forEach((b) => (b.dataset.ecran === cible ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  ecrans[cible].afficher();
}
addEventListener('hashchange', router);
router();

document.addEventListener('keydown', (e) => ecrans.lecture.clavier(e));

// Premier lancement : demander un stockage persistant (les livres ne seront pas effacés
// automatiquement par le navigateur quand l'espace manque).
if (!localStorage.getItem('pivot.premierLancement')) {
  localStorage.setItem('pivot.premierLancement', new Date().toISOString());
  navigator.storage?.persist?.().catch(() => {});
}

initialiserMisesAJour();
