// Service worker de Pivot : tout est mis en cache pour fonctionner hors ligne.
// À chaque livraison : incrémenter VERSION (ici ET dans js/version.js) et ajouter
// tout nouveau fichier à FICHIERS (vérifié par outils/verifier.cjs).
// La nouvelle version ne s'active pas toute seule : la page affiche
// « Nouvelle version disponible » et envoie { type: 'activer' }.

const VERSION = '0.4.0';
const CACHE = `pivot-${VERSION}`;

const FICHIERS = [
  './',
  './index.html',
  './tests.html',
  './manifest.json',
  './css/app.css',
  './fonts/Inter-Regular.woff2',
  './fonts/OpenDyslexic-Regular.woff2',
  './icons/icone.svg',
  './icons/icone-192.png',
  './icons/icone-512.png',
  './icons/icone-masquable-512.png',
  './icons/apple-touch-icon.png',
  './js/app.js',
  './js/version.js',
  './js/tokenizer.js',
  './js/pivot.js',
  './js/format-interne.js',
  './js/marque-page.js',
  './js/demo.js',
  './js/moteur.js',
  './js/reglages.js',
  './js/db.js',
  './js/livres.js',
  './js/eveil.js',
  './js/miseajour.js',
  './js/ui.js',
  './js/affichage.js',
  './js/gestes.js',
  './js/tests.js',
  './js/tests-formats.js',
  './js/stats.js',
  './js/sauvegarde.js',
  './js/import/importer.js',
  './js/import/erreurs.js',
  './js/import/epub.js',
  './js/import/pdf.js',
  './js/import/nettoyage.js',
  './js/import/travailleur.js',
  './js/import/texte.js',
  './js/import/html.js',
  './js/import/mobi.js',
  './js/import/docx.js',
  './js/import/fb2.js',
  './lib/jszip/jszip.min.js',
  './lib/pdfjs/pdf.min.js',
  './lib/pdfjs/pdf.worker.min.js',
  './js/ecrans/bibliotheque.js',
  './js/ecrans/lecture.js',
  './js/ecrans/statistiques.js',
  './js/ecrans/reglages.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FICHIERS.map((f) => new Request(f, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cles = await caches.keys();
    await Promise.all(cles.filter((c) => c.startsWith('pivot-') && c !== CACHE).map((c) => caches.delete(c)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'activer') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const requete = event.request;
  if (requete.method !== 'GET') return;
  const url = new URL(requete.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (requete.mode === 'navigate') {
      const page = url.pathname.endsWith('/tests.html') ? './tests.html' : './index.html';
      return (await cache.match(page)) ?? fetch(requete);
    }
    const enCache = await cache.match(requete, { ignoreSearch: true });
    if (enCache) return enCache;
    try {
      return await fetch(requete);
    } catch {
      return new Response('Hors ligne', { status: 503, statusText: 'Hors ligne' });
    }
  })());
});
