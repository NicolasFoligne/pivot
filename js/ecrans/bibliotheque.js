// Écran Bibliothèque : liste des livres, import (ePub, PDF, Kindle, Word, FB2, HTML, texte), texte de démonstration.

import { el, toast, feuille, confirmer } from '../ui.js';
import { listerLivres, ajouterDemo, supprimerLivre, listerAttendus, oublierAttendu } from '../livres.js';
import { importerFichier } from '../import/importer.js';
import { MESSAGES } from '../import/erreurs.js';
import { DEMO } from '../demo.js';

const FORMATS = {
  epub: 'ePub', pdf: 'PDF', mobi: 'Kindle (MOBI)', azw3: 'Kindle (AZW3)', docx: 'Word', fb2: 'FB2', html: 'HTML', txt: 'Texte', demo: 'Démo',
};
// Extensions et types acceptés par le sélecteur. Sur iPhone, l'app Fichiers peut griser une extension
// qu'iOS ne connaît pas (.mobi, .azw3, .fb2…) : un second sélecteur, sans filtre, est proposé.
const ACCEPTES = [
  '.epub', '.pdf', '.mobi', '.azw', '.azw3', '.prc', '.docx', '.fb2', '.fbz', '.html', '.htm', '.xhtml', '.txt',
  'application/epub+zip', 'application/pdf', 'application/x-mobipocket-ebook', 'application/vnd.amazon.ebook',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/x-fictionbook+xml',
  'text/html', 'text/plain',
].join(',');

export function creerEcranBibliotheque({ ouvrirLivre, livreSupprime }) {
  const liste = el('div', { class: 'liste-livres' });
  const choisir = (champ) => () => { const fichiers = [...champ.files]; champ.value = ''; importerTous(fichiers); };
  const selecteur = el('input', { type: 'file', accept: ACCEPTES, multiple: true, hidden: true });
  selecteur.onchange = choisir(selecteur);
  const selecteurLibre = el('input', { type: 'file', multiple: true, hidden: true, id: 'fichier-libre' });
  selecteurLibre.onchange = choisir(selecteurLibre);
  const lienLibre = () => el('button', { class: 'lien lien-fichier-libre', onclick: () => selecteurLibre.click() },
    'Un fichier est grisé ? Choisir n’importe quel fichier');
  const racine = el('section', { class: 'ecran ecran-defilant', id: 'ecran-bibliotheque', hidden: true },
    el('header', { class: 'entete-ecran' },
      el('h1', {}, 'Bibliothèque'),
      el('button', { class: 'bouton bouton-principal', id: 'bouton-importer', onclick: () => selecteur.click() }, 'Importer')),
    liste, selecteur, selecteurLibre);

  async function essayerDemo() {
    await ajouterDemo();
    ouvrirLivre(DEMO.id);
  }

  // ----- Import -----
  async function importerTous(fichiers) {
    for (const fichier of fichiers) {
      const livre = await importerUn(fichier);
      if (livre === 'arret') break;
    }
    afficher();
  }

  function importerUn(fichier) {
    return new Promise((resoudre) => {
      const controleur = new AbortController();
      const etape = el('div', { class: 'import-etape' }, 'Préparation…');
      const barre = el('div', { class: 'progression-remplie' });
      const pourcentage = el('span', { class: 'import-pourcentage' }, '0 %');
      const f = feuille('Import en cours', [
        el('p', { class: 'import-fichier' }, fichier.name),
        el('div', { class: 'progression-barre import-barre', role: 'progressbar', 'aria-label': 'Progression de l’import' }, barre),
        el('div', { class: 'import-ligne' }, etape, pourcentage),
        el('button', { class: 'bouton bouton-large', onclick: () => controleur.abort() }, 'Annuler'),
      ], { fixe: true });

      const suivi = ({ etape: texte, valeur }) => {
        etape.textContent = texte;
        const p = Math.round(valeur * 100);
        barre.style.width = `${p}%`;
        pourcentage.textContent = `${p} %`;
      };

      importerFichier(fichier, { suivi, signal: controleur.signal })
        .then((livre) => {
          f.fermer();
          toast(`« ${livre.titre} » a été ajouté à la bibliothèque.`);
          resoudre(livre);
        })
        .catch((e) => {
          f.fermer();
          if (e?.code === 'annule') { toast('Import annulé.'); resoudre('arret'); return; }
          if (e?.code !== 'interne' && e?.code) console.info('Import refusé :', e.code);
          else console.warn('Import échoué', e?.detail ?? e?.cause ?? e);
          montrerErreur(fichier, e).then(() => resoudre(null));
        });
    });
  }

  function montrerErreur(fichier, erreur) {
    return new Promise((resoudre) => {
      const code = erreur?.code ?? 'interne';
      const message = MESSAGES[code] ?? MESSAGES.interne;
      const contenu = [
        el('p', { class: 'import-fichier' }, fichier.name),
        el('p', { class: 'import-erreur', dataset: { code } },
          code === 'doublon' ? `« ${erreur.livre.titre} » est déjà dans la bibliothèque : ce fichier a déjà été importé.` : message.texte),
      ];
      if (code === 'doublon') {
        contenu.push(el('button', { class: 'bouton bouton-principal bouton-large', onclick: () => { f.fermer(); ouvrirLivre(erreur.livre.id); } }, 'Ouvrir ce livre'));
      }
      contenu.push(el('button', { class: 'bouton bouton-large', onclick: () => f.fermer() }, 'OK'));
      const f = feuille(message.titre, contenu, { auFermer: resoudre });
    });
  }

  // ----- Liste -----
  function etatVide() {
    return el('div', { class: 'etat-vide' },
      el('div', { class: 'etat-vide-illustration', 'aria-hidden': 'true' },
        el('span', {}, 'lec'), el('span', { class: 'lettre-pivot-demo' }, 't'), el('span', {}, 'ure')),
      el('h2', {}, 'Bienvenue dans Pivot'),
      el('p', {}, "Pivot affiche les mots d'un livre un par un, au centre de l'écran. Votre œil ne bouge plus : seuls les mots changent, et vous lisez plus vite."),
      el('p', {}, "Importez un livre depuis l'app Fichiers (ePub, PDF, Kindle sans DRM, Word, FB2, HTML ou texte), ou commencez par le texte de démonstration."),
      el('button', { class: 'bouton bouton-principal bouton-large', onclick: essayerDemo }, 'Essayer le texte de démonstration'),
      el('button', { class: 'bouton bouton-large', onclick: () => selecteur.click() }, 'Importer un livre'),
      lienLibre());
  }

  function carte(livre) {
    const couverture = livre.couverture
      ? el('img', { class: 'couverture', src: livre.couverture, alt: '' })
      : el('div', { class: 'couverture couverture-vide', 'aria-hidden': 'true' }, (livre.titre || '?').trim()[0]);
    return el('div', { class: 'carte-livre', dataset: { id: livre.id } },
      el('button', { class: 'carte-livre-principal', onclick: () => ouvrirLivre(livre.id) },
        couverture,
        el('div', { class: 'carte-livre-infos' },
          el('div', { class: 'carte-livre-titre' }, livre.titre),
          el('div', { class: 'carte-livre-auteur' }, [livre.auteur, FORMATS[livre.format]].filter(Boolean).join(' · ')),
          el('div', { class: 'carte-livre-progression' },
            el('div', { class: 'progression-barre' }, el('div', { class: 'progression-remplie', style: `width:${livre.pourcentage}%` })),
            el('span', {}, `${livre.pourcentage} % lu`)))),
      el('button', { class: 'bouton-icone', 'aria-label': `Options pour ${livre.titre}`, onclick: () => options(livre) }, '⋯'));
  }

  function options(livre) {
    const nbMots = livre.nbMots ? `${livre.nbMots.toLocaleString('fr-FR')} mots` : '';
    const f = feuille(livre.titre, [
      nbMots ? el('p', { class: 'reglage-aide' }, [FORMATS[livre.format], nbMots].filter(Boolean).join(' · ')) : null,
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

  // ----- Livres à réimporter (sauvegarde importée : le fichier n'y est pas) -----
  function carteAttendue(livre) {
    const details = [livre.auteur, FORMATS[livre.format], livre.nomFichier].filter(Boolean).join(' · ');
    return el('div', { class: 'carte-livre carte-attendue', dataset: { id: livre.id } },
      el('button', { class: 'carte-livre-principal', onclick: () => optionsAttendu(livre) },
        el('div', { class: 'couverture couverture-vide', 'aria-hidden': 'true' }, (livre.titre || '?').trim()[0]),
        el('div', { class: 'carte-livre-infos' },
          el('div', { class: 'carte-livre-titre' }, livre.titre),
          el('div', { class: 'carte-livre-auteur' }, details),
          el('div', { class: 'carte-livre-progression' },
            el('span', {}, livre.pourcentage ? `Marque-page à ${livre.pourcentage} % · à réimporter` : 'À réimporter')))),
      el('button', { class: 'bouton-icone', 'aria-label': `Options pour ${livre.titre}`, onclick: () => optionsAttendu(livre) }, '⋯'));
  }

  function optionsAttendu(livre) {
    const f = feuille(livre.titre, [
      el('p', {}, "Ce livre vient d'une sauvegarde : son fichier n'y est pas. Importez le même fichier"
        + (livre.nomFichier ? ` (« ${livre.nomFichier} »)` : '') + ' : son marque-page et ses statistiques s’y rattacheront.'),
      el('button', { class: 'bouton bouton-principal bouton-large', onclick: () => { f.fermer(); selecteur.click(); } }, 'Importer le fichier'),
      el('button', {
        class: 'bouton bouton-large',
        onclick: async () => {
          f.fermer();
          const ok = await confirmer(`Retirer « ${livre.titre} » de la liste des livres à réimporter ? Son marque-page sera perdu ; ses statistiques restent.`, { libelleOk: 'Retirer', danger: true });
          if (!ok) return;
          await oublierAttendu(livre.id);
          afficher();
        },
      }, 'Retirer de la liste'),
    ]);
  }

  async function afficher() {
    racine.hidden = false;
    const [livres, attendus] = await Promise.all([listerLivres(), listerAttendus()]);
    if (!livres.length && !attendus.length) { liste.replaceChildren(etatVide()); return; }
    const elements = livres.map(carte);
    if (attendus.length) {
      elements.push(el('h2', { class: 'titre-section titre-attendus' }, `À réimporter (${attendus.length})`),
        el('p', { class: 'reglage-aide' }, 'Livres de la sauvegarde importée : importez leur fichier pour retrouver marque-page et statistiques.'),
        ...attendus.map(carteAttendue));
    }
    if (!livres.some((l) => l.id === DEMO.id)) {
      elements.push(el('button', { class: 'lien', onclick: essayerDemo }, 'Ajouter le texte de démonstration'));
    }
    elements.push(lienLibre());
    liste.replaceChildren(...elements);
  }

  const cacher = () => { racine.hidden = true; };
  return { racine, afficher, cacher };
}
