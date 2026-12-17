// Moteur RSVP : enchaîne les mots du format interne avec un minutage précis.
//
// Minutage : chaque mot a une échéance calculée à partir de l'échéance PRÉCÉDENTE
// (et non de l'heure d'affichage), ce qui compense la dérive : à 1000 mots/min
// la durée moyenne reste exactement 60 ms, même si chaque image arrive avec
// quelques millisecondes d'écart. Les mots sont affichés à l'image près
// (requestAnimationFrame) et l'heure vient de performance.now().
//
// Le moteur ne touche pas au DOM : il annonce ce qu'il faut afficher (écouteurs),
// ce qui permet de le tester avec une horloge simulée (tests.html).

import { ciblePhrasePrecedente, cibleSuivante, chapitreDe, facteurDuree, titresA } from './format-interne.js';

export const VITESSE_MIN = 250;
export const VITESSE_MAX = 1000;
export const PAS_VITESSE = 25;
export const PAUSE_CHAPITRE_MS = 1500;
export const RECUL_REPRISE = 5;

export const bornerVitesse = (v) =>
  Math.min(VITESSE_MAX, Math.max(VITESSE_MIN, Math.round(v / PAS_VITESSE) * PAS_VITESSE));

/** Vitesse à l'instant t (secondes depuis la dernière reprise) avec la montée en vitesse. */
export function vitesseMontee(montee, t) {
  if (!montee?.active) return null;
  const duree = Math.max(0, montee.duree);
  const avancement = duree === 0 ? 1 : Math.min(1, Math.max(0, t / duree));
  return montee.depart + (montee.cible - montee.depart) * avancement;
}

export class Moteur {
  constructor({ maintenant, planifier, annuler } = {}) {
    this.maintenant = maintenant ?? (() => performance.now());
    this.planifier = planifier ?? ((f) => requestAnimationFrame(f));
    this.annuler = annuler ?? ((id) => cancelAnimationFrame(id));
    this.texte = null;
    this.index = 0;
    this.etat = 'pause';            // 'pause' | 'lecture'
    this.vitesse = 300;             // consigne (mots/min)
    this.montee = { active: false, depart: 300, cible: 600, duree: 30 };
    this.pausesPonctuation = true;
    this.termine = false;
    this.ecouteurs = {};
    this._boucle = this._boucle.bind(this);
    this._reinitialiserPosition();
  }

  /** ecouteurs : mot({index, mot, vitesse, duree}), titre({titre, titres, index}), etat(etat), vitesse(v), fin() */
  sur(nom, fn) { this.ecouteurs[nom] = fn; return this; }
  _emettre(nom, donnees) { this.ecouteurs[nom]?.(donnees); }

  configurer({ vitesse, montee, pausesPonctuation } = {}) {
    if (vitesse !== undefined) this.vitesse = bornerVitesse(vitesse);
    if (montee !== undefined) this.montee = { ...montee };
    if (pausesPonctuation !== undefined) this.pausesPonctuation = pausesPonctuation;
    this._emettre('vitesse', this.vitesseAffichee());
  }

  _reinitialiserPosition() {
    this.aAfficher = true;          // le mot `index` n'a pas encore été montré
    this.reculerALaReprise = false;
    this.titreMontre = -1;          // début de chapitre dont le titre a déjà été montré
  }

  charger(texte, index = 0) {
    this.pause(false);
    this.texte = texte;
    this.index = Math.min(Math.max(0, index), Math.max(0, texte.mots.length - 1));
    this.termine = false;
    this._reinitialiserPosition();
    // Reprise d'un marque-page : on revient aussi quelques mots en arrière.
    this.reculerALaReprise = this.index > 0;
    this._montrerPosition();
  }

  get enLecture() { return this.etat === 'lecture'; }

  vitesseCourante(maintenant = this.maintenant()) {
    if (this.montee.active) {
      const t = this.etat === 'lecture' ? (maintenant - this.debutReprise) / 1000 : 0;
      return vitesseMontee(this.montee, t);
    }
    return this.vitesse;
  }

  vitesseAffichee() { return Math.round(this.vitesseCourante()); }

  _debutChapitre(i) {
    const c = chapitreDe(this.texte, i);
    return c ? c.indexDebut : 0;
  }

  lire() {
    if (!this.texte || !this.texte.mots.length || this.etat === 'lecture') return;
    if (this.termine) { this.index = 0; this.termine = false; this._reinitialiserPosition(); }
    if (this.reculerALaReprise) {
      this.index = Math.max(this._debutChapitre(this.index), this.index - RECUL_REPRISE);
      this.reculerALaReprise = false;
    }
    this.aAfficher = true;
    this.etat = 'lecture';
    this.debutReprise = this.maintenant();   // la montée en vitesse repart de la vitesse de départ
    this.echeance = this.debutReprise;
    this._emettre('etat', this.etat);
    this._boucle();
  }

  pause(emettre = true) {
    if (this.idBoucle !== undefined) { this.annuler(this.idBoucle); this.idBoucle = undefined; }
    if (this.etat !== 'lecture') return;
    this.etat = 'pause';
    this.reculerALaReprise = true;
    if (emettre) this._emettre('etat', this.etat);
  }

  basculer() { this.etat === 'lecture' ? this.pause() : this.lire(); }

  _boucle() {
    this.idBoucle = undefined;
    if (this.etat !== 'lecture') return;
    const maintenant = this.maintenant();
    // Tolérance de 4 ms : mieux vaut afficher un mot à peine en avance qu'une image en retard.
    if (maintenant >= this.echeance - 4) this.etape(maintenant);
    if (this.etat === 'lecture') this.idBoucle = this.planifier(this._boucle);
  }

  /** Passe à l'élément suivant (mot ou titre de chapitre). Public pour les tests. */
  etape(maintenant = this.maintenant()) {
    const mots = this.texte.mots;
    if (!this.aAfficher) {
      if (this.index >= mots.length - 1) { this._finir(); return; }
      this.index++;
    }
    this.aAfficher = false;

    // Début de chapitre : titre affiché 1,5 s (précédé de celui de la partie pour un sous-chapitre).
    const titres = this.titreMontre !== this.index ? titresA(this.texte, this.index) : null;
    if (titres) {
      this.titreMontre = this.index;
      this.aAfficher = true;
      this._programmer(maintenant, PAUSE_CHAPITRE_MS);
      this._emettre('titre', { titre: titres[titres.length - 1], titres, index: this.index });
      return;
    }

    const mot = mots[this.index];
    const vitesse = this.vitesseCourante(maintenant);
    const duree = (60000 / vitesse) * facteurDuree(mot, this.pausesPonctuation);
    this._programmer(maintenant, duree);
    this._emettre('mot', { index: this.index, mot, vitesse, duree });
    this._emettre('vitesse', Math.round(vitesse));
  }

  _programmer(maintenant, duree) {
    // Après un gros retard (onglet ralenti, appel système), on se recale sur l'heure réelle
    // au lieu d'enchaîner les mots en rafale.
    if (maintenant - this.echeance > duree) this.echeance = maintenant;
    this.echeance += duree;
  }

  _finir() {
    this.pause(false);
    this.reculerALaReprise = false;
    this.termine = true;
    this._emettre('etat', this.etat);
    this._emettre('fin');
  }

  /** Affiche le mot à la position courante sans lancer la lecture. */
  _montrerPosition() {
    if (!this.texte?.mots.length) return;
    this._emettre('mot', { index: this.index, mot: this.texte.mots[this.index], vitesse: this.vitesseCourante(), duree: 0, statique: true });
  }

  /** Déplacement explicite (phrase, chapitre) : pas de recul de 5 mots à la reprise. */
  allerA(index, { montrerTitre = true } = {}) {
    if (!this.texte) return;
    this.index = Math.min(Math.max(0, index), this.texte.mots.length - 1);
    this.termine = false;
    this.aAfficher = true;
    this.reculerALaReprise = false;
    if (montrerTitre) this.titreMontre = -1;
    if (this.etat === 'lecture') {
      this.echeance = this.maintenant();     // affichage immédiat
    } else {
      this._montrerPosition();
    }
  }

  /** Index du mot visible (celui à enregistrer dans le marque-page). */
  indexCourant() { return this.index; }

  phrasePrecedente() {
    if (!this.texte) return;
    this.allerA(ciblePhrasePrecedente(this.texte, this.index), { montrerTitre: false });
  }

  phraseSuivante() {
    if (!this.texte) return;
    this.allerA(cibleSuivante(this.texte, this.index), { montrerTitre: false });
  }

  /** Change la vitesse de `delta` : la consigne, ou la vitesse cible si la montée est active. */
  changerVitesse(delta) {
    if (this.montee.active) {
      this.montee.cible = bornerVitesse(this.montee.cible + delta);
    } else {
      this.vitesse = bornerVitesse(this.vitesse + delta);
    }
    this._emettre('vitesse', this.vitesseAffichee());
  }
}
