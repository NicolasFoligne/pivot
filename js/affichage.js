// Affichage d'un mot aligné sur sa lettre pivot.
//
// Structure : <span.pivot> est placé en absolu sur le repère (left: --position-pivot)
// et recentré sur lui-même (translateX(-50%)) : le CENTRE de la lettre pivot tombe donc
// exactement sur le repère, quelles que soient la police et la taille. Les parties
// « avant » et « après » sont accrochées de part et d'autre de la lettre pivot.
// Un mot trop large pour l'écran est affiché en plus petit (ce mot seulement).

import { decouperMot } from './pivot.js';
import { el } from './ui.js';

const MARGE = 10; // px laissés libres de chaque côté

export class AfficheurMot {
  constructor(conteneur) {
    this.conteneur = conteneur;
    this.avant = el('span', { class: 'mot-avant' });
    this.lettre = el('span', { class: 'mot-lettre' });
    this.apres = el('span', { class: 'mot-apres' });
    this.pivot = el('span', { class: 'mot-pivot' }, this.avant, this.lettre, this.apres);
    this.titre = el('div', { class: 'mot-titre', hidden: true });
    conteneur.append(this.pivot, this.titre);
    this.tailleReduite = false;
  }

  /** Affiche un mot. Renvoie l'échelle appliquée (1 = taille normale). */
  afficher(mot) {
    const { avant, pivot, apres } = decouperMot(mot ?? '');
    this.titre.hidden = true;
    this.pivot.hidden = false;
    if (this.tailleReduite) { this.pivot.style.fontSize = ''; this.tailleReduite = false; }
    this.avant.textContent = avant;
    this.lettre.textContent = pivot;
    this.apres.textContent = apres;
    return this.ajuster();
  }

  ajuster() {
    const largeur = this.conteneur.clientWidth;
    if (!largeur) return 1;
    const repere = largeur * this.positionPivot();
    const demiLettre = this.lettre.offsetWidth / 2;
    const gauche = this.avant.offsetWidth + demiLettre;
    const droite = this.apres.offsetWidth + demiLettre;
    const echelle = Math.min(1, (repere - MARGE) / gauche, (largeur - repere - MARGE) / droite);
    if (echelle < 1) {
      const taille = parseFloat(getComputedStyle(this.conteneur).fontSize);
      this.pivot.style.fontSize = `${Math.floor(taille * echelle * 10) / 10}px`;
      this.tailleReduite = true;
    }
    return echelle;
  }

  positionPivot() {
    if (this._position === undefined) {
      const v = getComputedStyle(this.conteneur).getPropertyValue('--position-pivot').trim();
      this._position = v.endsWith('%') ? parseFloat(v) / 100 : 0.38;
    }
    return this._position;
  }

  /** Titre de chapitre ; avec plusieurs titres, les premiers (la partie) sont affichés au-dessus, en plus petit. */
  afficherTitre(titres) {
    const liste = Array.isArray(titres) ? titres : [titres];
    this.pivot.hidden = true;
    this.titre.hidden = false;
    this.titre.replaceChildren(...liste.map((t, k) =>
      el('span', { class: k < liste.length - 1 ? 'mot-titre-partie' : 'mot-titre-chapitre' }, t)));
  }

  vider() {
    this.avant.textContent = this.lettre.textContent = this.apres.textContent = '';
    this.titre.hidden = true;
  }
}
