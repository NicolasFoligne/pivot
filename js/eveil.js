// Garde l'écran allumé pendant la lecture (Screen Wake Lock API).
// Si l'API n'existe pas ou refuse, on n'insiste pas et on n'affiche rien.

let verrou = null;
let souhaite = false;

async function demander() {
  if (!souhaite || verrou || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    verrou = await navigator.wakeLock.request('screen');
    verrou.addEventListener('release', () => { verrou = null; });
  } catch { verrou = null; }
}

export function garderEcranAllume(actif) {
  souhaite = actif;
  if (actif) demander();
  else if (verrou) { verrou.release().catch(() => {}); verrou = null; }
}

// Le verrou est perdu quand l'application passe en arrière-plan : on le reprend au retour.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') demander(); });
