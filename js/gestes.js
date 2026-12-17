// Gestes sur la zone de lecture (événements pointeur : doigt, souris, stylet).
//   tap                     → basculer (pause / lecture)
//   glisser vers la gauche  → phrase précédente
//   glisser vers la droite  → phrase suivante
//   glisser vers le haut    → +25 mots/min (un cran tous les 40 px)
//   glisser vers le bas     → −25 mots/min

const SEUIL_TAP = 10;        // px
const SEUIL_HORIZONTAL = 50; // px
const PAS_VERTICAL = 40;     // px par cran de vitesse

export function installerGestes(zone, actions) {
  let depart = null;

  zone.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    depart = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, crans: 0, sens: null };
    zone.setPointerCapture?.(e.pointerId);
  });

  zone.addEventListener('pointermove', (e) => {
    if (!depart || e.pointerId !== depart.id) return;
    const dx = e.clientX - depart.x;
    const dy = e.clientY - depart.y;
    if (!depart.sens && Math.hypot(dx, dy) > SEUIL_TAP) depart.sens = Math.abs(dy) > Math.abs(dx) ? 'vertical' : 'horizontal';
    if (depart.sens === 'vertical') {
      const crans = Math.trunc(-dy / PAS_VERTICAL);
      if (crans !== depart.crans) {
        actions.vitesse(crans - depart.crans);
        depart.crans = crans;
      }
    }
  });

  const fin = (e, annule) => {
    if (!depart || e.pointerId !== depart.id) return;
    const dx = e.clientX - depart.x;
    const dy = e.clientY - depart.y;
    const { sens } = depart;
    depart = null;
    if (annule) return;
    if (!sens && Math.hypot(dx, dy) <= SEUIL_TAP) { actions.tap(); return; }
    if (sens === 'horizontal' && Math.abs(dx) >= SEUIL_HORIZONTAL) {
      if (dx < 0) actions.phrasePrecedente(); else actions.phraseSuivante();
    }
  };
  zone.addEventListener('pointerup', (e) => fin(e, false));
  zone.addEventListener('pointercancel', (e) => fin(e, true));

  // Pas de menu contextuel ni de loupe sur appui long.
  zone.addEventListener('contextmenu', (e) => e.preventDefault());
}
