// Écran Lecture : zone RSVP plein écran ; contrôles, chapitres et progression à la pause.

import { el, icone, feuille, dureeLisible, toast } from '../ui.js';
import { AfficheurMot } from '../affichage.js';
import { installerGestes } from '../gestes.js';
import { Moteur, VITESSE_MIN, VITESSE_MAX, PAS_VITESSE, bornerVitesse } from '../moteur.js';
import { chapitreDe, cheminChapitre, sommesFacteurs } from '../format-interne.js';
import { lireReglages, modifierReglages, surReglages } from '../reglages.js';
import { ouvrirLivre, enregistrerMarquePage, enregistrerStats } from '../livres.js';
import { Collecteur } from '../stats.js';
import { garderEcranAllume } from '../eveil.js';

const CLE_DERNIER = 'pivot.dernierLivre';
const INTERVALLE_SAUVEGARDE = 5000;

export function creerEcranLecture({ naviguer }) {
  const moteur = new Moteur();
  const collecteur = new Collecteur({ maintenant: () => moteur.maintenant() });
  let courant = null;            // { livre, texte, sommes }
  let derniereSauvegarde = 0;
  let actif = false;

  // ----- Construction du DOM -----
  const motZone = el('div', { class: 'mot-zone' });
  const vitesseAffichee = el('div', { class: 'vitesse-affichee', 'aria-live': 'off' });
  const indication = el('div', { class: 'indication' });
  const cadre = el('div', { class: 'cadre' },
    el('div', { class: 'repere repere-haut' }), motZone, el('div', { class: 'repere repere-bas' }),
    el('div', { class: 'sous-cadre' }, vitesseAffichee, indication));
  const zone = el('div', { class: 'zone-rsvp', tabindex: '-1' }, cadre);
  const afficheur = new AfficheurMot(motZone);

  const titreLivre = el('div', { class: 'lecture-titre' });
  const titreChapitre = el('div', { class: 'lecture-chapitre' });
  const entete = el('header', { class: 'lecture-entete controles' },
    el('button', { class: 'bouton-icone', 'aria-label': 'Bibliothèque', onclick: () => naviguer('bibliotheque') }, icone('retour')),
    el('div', { class: 'lecture-titres' }, titreLivre, titreChapitre));

  const barre = el('div', { class: 'progression-remplie' });
  const texteProgression = el('div', { class: 'progression-texte' });
  const boutonLire = el('button', { class: 'bouton-rond bouton-lire', 'aria-label': 'Lire', onclick: () => basculer() }, icone('lire'));
  const curseurVitesse = el('input', {
    type: 'range', min: VITESSE_MIN, max: VITESSE_MAX, step: PAS_VITESSE, 'aria-label': 'Vitesse',
    oninput: (e) => regler(Number(e.target.value)),
  });
  const interrupteurMontee = el('input', {
    type: 'checkbox', role: 'switch', class: 'interrupteur',
    onchange: (e) => modifierReglages({ montee: { active: e.target.checked } }),
  });
  const detailMontee = el('span', { class: 'detail-montee' });

  const pied = el('footer', { class: 'lecture-pied controles' },
    el('div', { class: 'progression' },
      el('div', { class: 'progression-barre', role: 'progressbar' }, barre), texteProgression),
    el('div', { class: 'rangee-commandes' },
      el('button', { class: 'bouton-rond', 'aria-label': 'Phrase précédente', onclick: () => moteur.phrasePrecedente() }, icone('precedente')),
      boutonLire,
      el('button', { class: 'bouton-rond', 'aria-label': 'Phrase suivante', onclick: () => moteur.phraseSuivante() }, icone('suivante')),
      el('button', { class: 'bouton-rond', 'aria-label': 'Chapitres', onclick: () => montrerChapitres() }, icone('chapitres'))),
    el('div', { class: 'rangee-vitesse' },
      el('button', { class: 'bouton-pas', 'aria-label': 'Moins vite', onclick: () => changer(-PAS_VITESSE) }, '−'),
      el('div', { class: 'curseur-vitesse' }, curseurVitesse),
      el('button', { class: 'bouton-pas', 'aria-label': 'Plus vite', onclick: () => changer(PAS_VITESSE) }, '+')),
    el('label', { class: 'rangee-montee' }, interrupteurMontee,
      el('span', {}, 'Montée en vitesse ', detailMontee)));

  const vide = el('div', { class: 'lecture-vide' },
    el('p', {}, 'Aucun livre ouvert.'),
    el('button', { class: 'bouton bouton-principal', onclick: () => naviguer('bibliotheque') }, 'Choisir dans la bibliothèque'));

  const racine = el('section', { class: 'ecran ecran-lecture', id: 'ecran-lecture', hidden: true }, zone, entete, pied, vide);

  installerGestes(zone, {
    tap: () => basculer(),
    phrasePrecedente: () => moteur.phrasePrecedente(),
    phraseSuivante: () => moteur.phraseSuivante(),
    vitesse: (crans) => changer(crans * PAS_VITESSE),
  });

  // ----- Moteur -----
  moteur
    .sur('mot', ({ mot, statique, vitesse, duree }) => {
      afficheur.afficher(mot);
      if (!statique && moteur.enLecture && courant) {
        collecteur.mot({ livreId: courant.livre.id, titre: courant.livre.titre, vitesse, duree });
      }
      if (statique) sauvegarder(); else sauvegarderSiBesoin();
      if (!moteur.enLecture) majProgression();
    })
    .sur('titre', ({ titres }) => { collecteur.arreter(); afficheur.afficherTitre(titres); })
    .sur('vitesse', () => majVitesse())
    .sur('etat', (etat) => {
      const lecture = etat === 'lecture';
      document.body.classList.toggle('en-lecture', lecture);
      boutonLire.replaceChildren(icone(lecture ? 'pause' : 'lire'));
      boutonLire.setAttribute('aria-label', lecture ? 'Pause' : 'Lire');
      garderEcranAllume(lecture);
      if (!lecture) { collecteur.arreter(); sauvegarder(); majProgression(); }
      majIndication();
      majVitesse();
    })
    .sur('fin', () => { collecteur.arreter(); majIndication(); sauvegarder(); });

  function basculer() {
    if (!courant) return;
    moteur.basculer();
  }

  function changer(delta) {
    moteur.changerVitesse(delta);
    enregistrerVitesse();
    if (moteur.montee.active && moteur.enLecture) {
      vitesseAffichee.textContent = `cible : ${moteur.montee.cible} mots/min`;
      clearTimeout(changer.minuteur);
      changer.minuteur = setTimeout(majVitesse, 1200);
    }
  }

  function regler(valeur) {
    const v = bornerVitesse(valeur);
    if (moteur.montee.active) modifierReglages({ montee: { cible: v } });
    else modifierReglages({ vitesse: v });
  }

  function enregistrerVitesse() {
    modifierReglages({ vitesse: moteur.vitesse, montee: { cible: moteur.montee.cible } });
  }

  function majVitesse() {
    const r = lireReglages();
    const m = r.montee;
    if (m.active && !moteur.enLecture) {
      vitesseAffichee.textContent = `${m.depart} → ${m.cible} mots/min`;
    } else {
      vitesseAffichee.textContent = `${moteur.vitesseAffichee()} mots/min`;
    }
    const valeur = m.active ? m.cible : r.vitesse;
    curseurVitesse.value = valeur;
    curseurVitesse.setAttribute('aria-label', m.active ? 'Vitesse cible' : 'Vitesse');
    interrupteurMontee.checked = m.active;
    detailMontee.textContent = `(${m.depart} → ${m.cible} en ${m.duree} s)`;
    if (!moteur.enLecture) majProgression();
  }

  function majIndication() {
    if (!courant) { indication.textContent = ''; return; }
    if (moteur.enLecture) indication.textContent = '';
    else if (moteur.termine) indication.textContent = 'Fin du texte — touchez pour recommencer';
    else indication.textContent = 'Touchez pour lire';
  }

  function majProgression() {
    if (!courant) return;
    const { texte, sommes } = courant;
    const n = texte.mots.length;
    const i = moteur.indexCourant();
    const pourcentage = n > 1 ? Math.round((i / (n - 1)) * 100) : 100;
    const r = lireReglages();
    const vitesse = r.montee.active ? r.montee.cible : r.vitesse;
    const secondes = ((sommes[n] - sommes[i]) * 60) / vitesse;
    barre.style.width = `${pourcentage}%`;
    texteProgression.textContent = `${pourcentage} % · ${dureeLisible(secondes)} restantes à ${vitesse} mots/min`;
    titreChapitre.textContent = cheminChapitre(texte, i).map((c) => c.titre).join(' · ');
  }

  function sauvegarderSiBesoin() {
    const maintenant = Date.now();
    if (maintenant - derniereSauvegarde > INTERVALLE_SAUVEGARDE) sauvegarder();
  }

  function sauvegarder() {
    if (!courant) return;
    derniereSauvegarde = Date.now();
    enregistrerStats(collecteur.extraire());
    enregistrerMarquePage(courant.livre.id, courant.texte, moteur.indexCourant()).catch((e) => console.warn(e));
  }

  function montrerChapitres() {
    if (!courant) return;
    const { texte } = courant;
    const { chapitres } = texte;
    const i = moteur.indexCourant();
    const actuel = chapitreDe(texte, i);
    const n = Math.max(1, texte.mots.length - 1);
    let boutonActuel = null;
    const contenu = chapitres.length
      ? el('ul', { class: 'liste-chapitres' }, chapitres.map((c) => {
        const bouton = el('button', {
          class: ['chapitre', c.niveau > 1 ? 'chapitre-sous' : '', c === actuel ? 'chapitre-actuel' : '', c.indexDebut < (actuel?.indexDebut ?? 0) ? 'chapitre-lu' : ''].filter(Boolean).join(' '),
          'aria-current': c === actuel ? 'true' : null,
          onclick: () => { moteur.allerA(c.indexDebut); f.fermer(); },
        }, el('span', { class: 'chapitre-titre' }, c.titre),
        el('span', { class: 'chapitre-position' }, `${Math.round((c.indexDebut / n) * 100)} %`));
        if (c === actuel) boutonActuel = bouton;
        return el('li', {}, bouton);
      }))
      : el('p', {}, "Ce texte n'a pas de chapitres.");
    const f = feuille('Chapitres', contenu);
    // Le chapitre en cours est visible dès l'ouverture, même dans une longue table des matières.
    requestAnimationFrame(() => boutonActuel?.scrollIntoView({ block: 'center' }));
  }

  surReglages((r) => {
    const avant = moteur.pausesPonctuation;
    moteur.configurer({ vitesse: r.vitesse, montee: r.montee, pausesPonctuation: r.pausesPonctuation });
    if (courant && avant !== r.pausesPonctuation) courant.sommes = sommesFacteurs(courant.texte, r.pausesPonctuation);
    afficheur._position = undefined;
    if (courant && !moteur.enLecture && afficheur.titre.hidden) afficheur.afficher(courant.texte.mots[moteur.indexCourant()]);
    majVitesse();
  });

  addEventListener('resize', () => {
    if (courant && afficheur.titre.hidden) afficheur.afficher(courant.texte.mots[moteur.indexCourant()]);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { moteur.pause(); sauvegarder(); }
  });
  addEventListener('pagehide', () => sauvegarder());

  // ----- API de l'écran -----
  async function ouvrir(id) {
    if (courant) { moteur.pause(); collecteur.arreter(); sauvegarder(); }
    const ouvert = await ouvrirLivre(id);
    if (!ouvert) { toast('Livre introuvable.'); return false; }
    const r = lireReglages();
    moteur.configurer({ vitesse: r.vitesse, montee: r.montee, pausesPonctuation: r.pausesPonctuation });
    courant = { ...ouvert, sommes: sommesFacteurs(ouvert.texte, r.pausesPonctuation) };
    localStorage.setItem(CLE_DERNIER, id);
    titreLivre.textContent = ouvert.livre.titre;
    racine.classList.add('avec-livre');
    moteur.charger(ouvert.texte, ouvert.index);
    majIndication();
    majVitesse();
    return true;
  }

  async function afficher() {
    actif = true;
    racine.hidden = false;
    if (!courant) {
      const dernier = localStorage.getItem(CLE_DERNIER);
      if (dernier) await ouvrir(dernier);
    } else if (afficheur.titre.hidden) {
      afficheur.afficher(courant.texte.mots[moteur.indexCourant()]);
    }
    majVitesse();
    zone.focus({ preventScroll: true });
  }

  function cacher() {
    actif = false;
    moteur.pause();
    racine.hidden = true;
  }

  function fermerLivre(id) {
    if (courant?.livre.id !== id) return;
    moteur.pause();
    collecteur.arreter();
    enregistrerStats(collecteur.extraire());
    courant = null;
    racine.classList.remove('avec-livre');
    afficheur.vider();
    localStorage.removeItem(CLE_DERNIER);
  }

  function clavier(e) {
    if (!actif || e.target.closest?.('input, textarea, select, .feuille')) return;
    const actions = {
      ' ': () => basculer(),
      ArrowLeft: () => moteur.phrasePrecedente(),
      ArrowRight: () => moteur.phraseSuivante(),
      ArrowUp: () => changer(PAS_VITESSE),
      ArrowDown: () => changer(-PAS_VITESSE),
    };
    const action = actions[e.key];
    if (action) { e.preventDefault(); action(); }
  }

  return { racine, afficher, cacher, ouvrir, fermerLivre, clavier, moteur };
}
