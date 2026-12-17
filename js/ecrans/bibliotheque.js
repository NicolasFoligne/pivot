// Écran Bibliothèque : liste des livres, import, texte de démonstration.

import { el, toast, feuille, confirmer } from '../ui.js';
import { listerLivres, ajouterDemo, supprimerLivre } from '../livres.js';
import { DEMO } from '../demo.js';

export function creerEcranBibliotheque({ ouvrirLivre, livreSupprime }) {
  const liste = el('div', { class: 'liste-livres' });
  const racine = el('section', { class: 'ecran ecran-defilant', id: 'ecran-bibliotheque', hidden: true },
    el('header', { class: 'entete-ecran' },
      el('h1', {}, 'Bibliothèque'),
      el('button', { class: 'bouton bouton-principal', onclick: importer }, 'Importer')),
    liste);

  function importer() {
    toast("L'import des livres ePub et PDF arrive dans la prochaine version.");
  }

  async function essayerDemo() {
    await ajouterDemo();
    ouvrirLivre(DEMO.id);
  }

  function etatVide() {
    return el('div', { class: 'etat-vide' },
      el('div', { class: 'etat-vide-illustration', 'aria-hidden': 'true' },
        el('span', {}, 'lec'), el('span', { class: 'lettre-pivot-demo' }, 't'), el('span', {}, 'ure')),
      el('h2', {}, 'Bienvenue dans Pivot'),
      el('p', {}, "Pivot affiche les mots d'un livre un par un, au centre de l'écran. Votre œil ne bouge plus : seuls les mots changent, et vous lisez plus vite."),
      el('p', {}, "Importez un livre ePub ou PDF depuis l'app Fichiers, ou commencez par le texte de démonstration."),
      el('button', { class: 'bouton bouton-principal bouton-large', onclick: essayerDemo }, 'Essayer le texte de démonstration'),
      el('button', { class: 'bouton bouton-large', onclick: importer }, 'Importer un livre'));
  }

  function carte(livre) {
    const couverture = livre.couverture
      ? el('img', { class: 'couverture', src: livre.couverture, alt: '' })
      : el('div', { class: 'couverture couverture-vide', 'aria-hidden': 'true' }, (livre.titre || '?').trim()[0]);
    return el('div', { class: 'carte-livre' },
      el('button', { class: 'carte-livre-principal', onclick: () => ouvrirLivre(livre.id) },
        couverture,
        el('div', { class: 'carte-livre-infos' },
          el('div', { class: 'carte-livre-titre' }, livre.titre),
          livre.auteur ? el('div', { class: 'carte-livre-auteur' }, livre.auteur) : null,
          el('div', { class: 'carte-livre-progression' },
            el('div', { class: 'progression-barre' }, el('div', { class: 'progression-remplie', style: `width:${livre.pourcentage}%` })),
            el('span', {}, `${livre.pourcentage} % lu`)))),
      el('button', { class: 'bouton-icone', 'aria-label': `Options pour ${livre.titre}`, onclick: () => options(livre) }, '⋯'));
  }

  function options(livre) {
    const f = feuille(livre.titre, [
      el('button', { class: 'bouton bouton-large', onclick: () => { f.fermer(); ouvrirLivre(livre.id); } }, 'Lire'),
      el('button', {
        class: 'bouton bouton-large bouton-danger',
        onclick: async () => {
          f.fermer();
          const ok = await confirmer(`Supprimer « ${livre.titre} » de la bibliothèque ? Le marque-page sera perdu.`, { libelleOk: 'Supprimer', danger: true });
          if (!ok) return;
          await supprimerLivre(livre.id);
          livreSupprime(livre.id);
          toast('Livre supprimé.');
          afficher();
        },
      }, 'Supprimer'),
    ]);
  }

  async function afficher() {
    racine.hidden = false;
    const livres = await listerLivres();
    if (!livres.length) { liste.replaceChildren(etatVide()); return; }
    const elements = livres.map(carte);
    if (!livres.some((l) => l.id === DEMO.id)) {
      elements.push(el('button', { class: 'lien', onclick: essayerDemo }, 'Ajouter le texte de démonstration'));
    }
    liste.replaceChildren(...elements);
  }

  const cacher = () => { racine.hidden = true; };
  return { racine, afficher, cacher };
}
