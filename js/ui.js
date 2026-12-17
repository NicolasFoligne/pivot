// Petits utilitaires d'interface.

export function el(balise, attributs = {}, ...enfants) {
  const e = document.createElement(balise);
  for (const [cle, valeur] of Object.entries(attributs ?? {})) {
    if (valeur === undefined || valeur === null || valeur === false) continue;
    if (cle === 'class') e.className = valeur;
    else if (cle === 'dataset') Object.assign(e.dataset, valeur);
    else if (cle.startsWith('on') && typeof valeur === 'function') e.addEventListener(cle.slice(2), valeur);
    else if (cle === 'html') e.innerHTML = valeur;
    else e.setAttribute(cle, valeur === true ? '' : valeur);
  }
  for (const enfant of enfants.flat()) {
    if (enfant === null || enfant === undefined || enfant === false) continue;
    e.append(enfant instanceof Node ? enfant : document.createTextNode(String(enfant)));
  }
  return e;
}

let minuteurToast;
export function toast(message) {
  const t = document.getElementById('toast');
  t.textContent = message;
  t.hidden = false;
  t.classList.add('visible');
  clearTimeout(minuteurToast);
  minuteurToast = setTimeout(() => { t.classList.remove('visible'); }, 2600);
}

/** Feuille modale en bas de l'écran. Renvoie { fermer }. */
export function feuille(titre, contenu, { auFermer, fixe = false } = {}) {
  document.getElementById('toast')?.classList.remove('visible');   // ne pas masquer la feuille
  const fond = el('div', { class: 'feuille-fond' });
  const panneau = el('div', { class: 'feuille', role: 'dialog', 'aria-modal': 'true', 'aria-label': titre },
    el('div', { class: 'feuille-entete' },
      el('h2', {}, titre),
      fixe ? null : el('button', { class: 'bouton-icone', 'aria-label': 'Fermer', onclick: () => fermer() }, '✕')),
    el('div', { class: 'feuille-corps' }, contenu));
  fond.append(panneau);
  fond.addEventListener('click', (e) => { if (e.target === fond && !fixe) fermer(); });
  document.body.append(fond);
  requestAnimationFrame(() => fond.classList.add('ouverte'));
  let ferme = false;
  function fermer() {
    if (ferme) return;
    ferme = true;
    fond.remove();
    auFermer?.();
  }
  return { fermer, panneau };
}

/** Demande de confirmation. Renvoie une promesse booléenne. */
export function confirmer(message, { libelleOk = 'Confirmer', danger = false } = {}) {
  return new Promise((resoudre) => {
    let reponse = false;
    const f = feuille('Confirmation', [
      el('p', { class: 'confirmation-texte' }, message),
      el('div', { class: 'rangee-boutons' },
        el('button', { class: 'bouton', onclick: () => f.fermer() }, 'Annuler'),
        el('button', { class: `bouton ${danger ? 'bouton-danger' : 'bouton-principal'}`, onclick: () => { reponse = true; f.fermer(); } }, libelleOk)),
    ], { auFermer: () => resoudre(reponse) });
  });
}

/** Durée lisible : « 12 min », « 1 h 05 », « moins d'une minute ». */
export function dureeLisible(secondes) {
  if (secondes < 60) return "moins d'une minute";
  const minutes = Math.round(secondes / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  return `${h} h ${String(minutes % 60).padStart(2, '0')}`;
}

export const ICONES = {
  bibliotheque: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h4v16H4zM10 4h4v16h-4zM16.5 4.5l3.5 1-3.6 14.6-3.5-1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  lecture: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h18M3 17h18M12 7v3M12 14v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg>',
  stats: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 20V11M12 20V5M19 20v-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  reglages: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="16" cy="7" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="10" cy="17" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  lire: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>',
  precedente: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5v14M19 5l-10 7 10 7z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  suivante: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 5v14M5 5l10 7-10 7z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  chapitres: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h14M5 12h14M5 18h9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  retour: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

export const icone = (nom) => el('span', { class: 'icone', html: ICONES[nom] });
