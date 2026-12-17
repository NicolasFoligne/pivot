// Écran Réglages : vitesse, affichage (avec aperçu en direct), aide, version.

import { el, toast } from '../ui.js';
import { AfficheurMot } from '../affichage.js';
import { VITESSE_MIN, VITESSE_MAX, PAS_VITESSE } from '../moteur.js';
import {
  lireReglages, modifierReglages, surReglages, POLICES, COULEURS_PIVOT, TAILLE_MIN, TAILLE_MAX,
} from '../reglages.js';
import { VERSION } from '../version.js';

const MOT_EXEMPLE = 'lecture';

function curseur({ libelle, min, max, pas, lire, ecrire, format }) {
  const valeur = el('span', { class: 'reglage-valeur' });
  const entree = el('input', { type: 'range', min, max, step: pas, 'aria-label': libelle });
  const maj = () => { const v = lire(); entree.value = v; valeur.textContent = format(v); };
  const poser = (v) => ecrire(Math.min(max, Math.max(min, v)));
  entree.addEventListener('input', () => poser(Number(entree.value)));
  maj();
  const bloc = el('div', { class: 'reglage reglage-curseur' },
    el('div', { class: 'reglage-ligne' }, el('span', { class: 'reglage-libelle' }, libelle), valeur),
    el('div', { class: 'curseur-avec-pas' },
      el('button', { class: 'bouton-pas', 'aria-label': `${libelle} : moins`, onclick: () => poser(lire() - pas) }, '−'),
      entree,
      el('button', { class: 'bouton-pas', 'aria-label': `${libelle} : plus`, onclick: () => poser(lire() + pas) }, '+')));
  return { bloc, maj };
}

function interrupteur({ libelle, aide, lire, ecrire }) {
  const entree = el('input', { type: 'checkbox', role: 'switch', class: 'interrupteur', onchange: (e) => ecrire(e.target.checked) });
  const maj = () => { entree.checked = lire(); };
  maj();
  const bloc = el('label', { class: 'reglage reglage-interrupteur' },
    el('span', { class: 'reglage-textes' }, el('span', { class: 'reglage-libelle' }, libelle), aide ? el('span', { class: 'reglage-aide' }, aide) : null),
    entree);
  return { bloc, maj };
}

function segments({ libelle, options, lire, ecrire }) {
  const boutons = options.map(([valeur, texte, style]) =>
    el('button', { class: 'segment', style, 'aria-pressed': 'false', onclick: () => ecrire(valeur), dataset: { valeur } }, texte));
  const maj = () => boutons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.valeur === lire())));
  maj();
  const bloc = el('div', { class: 'reglage' },
    el('div', { class: 'reglage-libelle' }, libelle),
    el('div', { class: 'segments', role: 'group', 'aria-label': libelle }, boutons));
  return { bloc, maj };
}

export function creerEcranReglages() {
  const r = lireReglages;
  const controles = [];
  const ajouter = (c) => { controles.push(c); return c.bloc; };

  // Aperçu en direct
  const motZone = el('div', { class: 'mot-zone' });
  const apercu = el('div', { class: 'apercu' },
    el('div', { class: 'cadre' }, el('div', { class: 'repere repere-haut' }), motZone, el('div', { class: 'repere repere-bas' })));
  const afficheur = new AfficheurMot(motZone);

  // Couleur de la lettre pivot
  const pastilles = el('div', { class: 'pastilles' },
    COULEURS_PIVOT.map((c) => el('button', {
      class: 'pastille', style: `--c:${c}`, 'aria-label': `Couleur ${c}`, dataset: { couleur: c },
      onclick: () => modifierReglages({ couleurPivot: c, pivotColore: true }),
    })),
    el('label', { class: 'pastille pastille-perso', 'aria-label': 'Autre couleur' },
      el('input', { type: 'color', oninput: (e) => modifierReglages({ couleurPivot: e.target.value, pivotColore: true }) })));
  const majPastilles = () => {
    const { couleurPivot, pivotColore } = r();
    pastilles.querySelectorAll('.pastille[data-couleur]').forEach((p) => p.setAttribute('aria-pressed', String(pivotColore && p.dataset.couleur === couleurPivot)));
    const perso = pastilles.querySelector('input[type=color]');
    perso.value = couleurPivot;
    perso.parentElement.setAttribute('aria-pressed', String(pivotColore && !COULEURS_PIVOT.includes(couleurPivot)));
    perso.parentElement.style.setProperty('--c', couleurPivot);
  };
  controles.push({ maj: majPastilles });

  const blocMontee = el('div', { class: 'sous-reglages' },
    ajouter(curseur({ libelle: 'Vitesse de départ', min: VITESSE_MIN, max: VITESSE_MAX, pas: PAS_VITESSE, lire: () => r().montee.depart, ecrire: (v) => modifierReglages({ montee: { depart: v } }), format: (v) => `${v} mots/min` })),
    ajouter(curseur({ libelle: 'Vitesse cible', min: VITESSE_MIN, max: VITESSE_MAX, pas: PAS_VITESSE, lire: () => r().montee.cible, ecrire: (v) => modifierReglages({ montee: { cible: v } }), format: (v) => `${v} mots/min` })),
    ajouter(curseur({ libelle: 'Durée de la montée', min: 5, max: 120, pas: 5, lire: () => r().montee.duree, ecrire: (v) => modifierReglages({ montee: { duree: v } }), format: (v) => `${v} s` })));
  controles.push({ maj: () => { blocMontee.hidden = !r().montee.active; } });

  const verifier = el('button', {
    class: 'bouton',
    onclick: async () => {
      if (!window.pivotVerifierMaj) { toast('Mises à jour indisponibles dans ce navigateur.'); return; }
      try {
        const trouve = await window.pivotVerifierMaj();
        toast(trouve ? 'Nouvelle version trouvée : elle se télécharge.' : 'Pivot est à jour.');
      } catch { toast('Vérification impossible (hors ligne ?).'); }
    },
  }, 'Rechercher une mise à jour');

  const racine = el('section', { class: 'ecran ecran-defilant', id: 'ecran-reglages', hidden: true },
    el('header', { class: 'entete-ecran' }, el('h1', {}, 'Réglages')),
    apercu,

    el('h2', { class: 'titre-section' }, 'Vitesse'),
    el('div', { class: 'groupe' },
      ajouter(curseur({ libelle: 'Vitesse de lecture', min: VITESSE_MIN, max: VITESSE_MAX, pas: PAS_VITESSE, lire: () => r().vitesse, ecrire: (v) => modifierReglages({ vitesse: v }), format: (v) => `${v} mots/min` })),
      ajouter(interrupteur({ libelle: 'Pauses de ponctuation', aide: 'Les fins de phrase (×2), virgules (×1,5) et mots très longs (×1,3) restent affichés un peu plus longtemps.', lire: () => r().pausesPonctuation, ecrire: (v) => modifierReglages({ pausesPonctuation: v }) })),
      ajouter(interrupteur({ libelle: 'Montée en vitesse', aide: 'Accélère progressivement de la vitesse de départ à la vitesse cible ; repart de la vitesse de départ après chaque pause.', lire: () => r().montee.active, ecrire: (v) => modifierReglages({ montee: { active: v } }) })),
      blocMontee),

    el('h2', { class: 'titre-section' }, 'Affichage'),
    el('div', { class: 'groupe' },
      ajouter(segments({ libelle: 'Police', options: Object.entries(POLICES).map(([cle, p]) => [cle, p.nom, `font-family:${p.pile}`]), lire: () => r().police, ecrire: (v) => modifierReglages({ police: v }) })),
      ajouter(curseur({ libelle: 'Taille du texte', min: TAILLE_MIN, max: TAILLE_MAX, pas: 2, lire: () => r().taille, ecrire: (v) => modifierReglages({ taille: v }), format: (v) => `${v} px` })),
      ajouter(segments({ libelle: 'Thème', options: [['auto', 'Automatique'], ['clair', 'Clair'], ['sombre', 'Sombre']], lire: () => r().theme, ecrire: (v) => modifierReglages({ theme: v }) })),
      ajouter(interrupteur({ libelle: 'Repères de visée', lire: () => r().reperes, ecrire: (v) => modifierReglages({ reperes: v }) })),
      ajouter(interrupteur({ libelle: 'Lettre pivot colorée', lire: () => r().pivotColore, ecrire: (v) => modifierReglages({ pivotColore: v }) })),
      el('div', { class: 'reglage' }, el('div', { class: 'reglage-libelle' }, 'Couleur de la lettre pivot'), pastilles)),

    el('h2', { class: 'titre-section' }, 'Aide'),
    el('div', { class: 'groupe aide' },
      el('h3', {}, 'Pendant la lecture'),
      el('ul', {},
        el('li', {}, "Touchez l'écran pour mettre en pause ou reprendre (barre d'espace sur ordinateur). À la reprise, la lecture repart 5 mots en arrière."),
        el('li', {}, 'Glissez vers la gauche : début de la phrase (ou phrase précédente). Vers la droite : phrase suivante.'),
        el('li', {}, 'Glissez vers le haut ou le bas : vitesse ±25 mots/min (la vitesse cible si la montée en vitesse est active).'),
        el('li', {}, 'À la pause : progression, temps restant, chapitres et réglage de la vitesse.')),
      el('h3', {}, 'Livres'),
      el('ul', {},
        el('li', {}, "Formats acceptés : ePub (sans DRM) et PDF contenant du texte. Un PDF scanné (images sans couche texte) n'est pas pris en charge."),
        el('li', {}, "Limite connue : sur un PDF à plusieurs colonnes, l'ordre des mots peut être imparfait."),
        el('li', {}, "Tout reste sur cet appareil : aucun compte, aucune donnée envoyée. Pour changer d'appareil, utilisez l'export de sauvegarde."))),

    el('h2', { class: 'titre-section' }, 'À propos'),
    el('div', { class: 'groupe' },
      el('div', { class: 'reglage reglage-ligne' }, el('span', { class: 'reglage-libelle' }, 'Version'), el('span', { class: 'reglage-valeur', id: 'version-app' }, VERSION)),
      el('div', { class: 'reglage' }, verifier),
      el('div', { class: 'reglage' }, el('a', { href: './tests.html', class: 'lien' }, 'Page de tests du découpage'))));

  const majApercu = () => afficheur.afficher(MOT_EXEMPLE);
  surReglages(() => { controles.forEach((c) => c.maj()); afficheur._position = undefined; majApercu(); });

  function afficher() {
    racine.hidden = false;
    controles.forEach((c) => c.maj());
    majApercu();
  }
  return { racine, afficher, cacher: () => { racine.hidden = true; } };
}
