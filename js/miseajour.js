// Service worker : enregistrement et bannière « Nouvelle version disponible ».

let enAttente = null;
let miseAJourDemandee = false;

function montrerBanniere(worker) {
  enAttente = worker;
  document.getElementById('banniere-maj').hidden = false;
}

export async function initialiserMisesAJour() {
  if (!('serviceWorker' in navigator)) return;
  const bouton = document.getElementById('bouton-maj');
  bouton.addEventListener('click', () => {
    if (!enAttente) return;
    bouton.disabled = true;
    miseAJourDemandee = true;
    enAttente.postMessage({ type: 'activer' });
  });

  let rechargement = false;
  // On ne recharge que si l'utilisateur a demandé la mise à jour : à la toute première visite,
  // le service worker prend aussi le contrôle de la page (clients.claim), sans qu'il faille recharger.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (rechargement || !miseAJourDemandee) return;
    rechargement = true;
    location.reload();
  });

  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    const surveiller = (worker) => {
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) montrerBanniere(worker);
      });
    };
    if (reg.waiting && navigator.serviceWorker.controller) montrerBanniere(reg.waiting);
    surveiller(reg.installing);
    reg.addEventListener('updatefound', () => surveiller(reg.installing));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
    window.pivotVerifierMaj = async () => {
      await reg.update();
      return !!(reg.waiting || reg.installing);
    };
  } catch (e) {
    console.warn('Service worker non enregistré', e);
  }
}
