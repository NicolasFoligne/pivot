// Génère les icônes PNG à partir de icons/icone.svg (Chromium via Playwright).
// Usage : node outils/generer-icones.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const dossier = path.join(__dirname, '..', 'icons');
const svg = fs.readFileSync(path.join(dossier, 'icone.svg'), 'utf8');
const dataUrl = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');

const SORTIES = [
  ['icone-192.png', 192, 1],
  ['icone-512.png', 512, 1],
  ['apple-touch-icon.png', 180, 1],
  ['icone-masquable-512.png', 512, 0.8], // contenu réduit dans la zone sûre des icônes masquables
];

(async () => {
  const navigateur = await chromium.launch();
  const page = await navigateur.newPage();
  for (const [nom, taille, echelle] of SORTIES) {
    await page.setViewportSize({ width: taille, height: taille });
    await page.setContent(`<html><body style="margin:0;background:#1c1a17">
      <img src="${dataUrl}" style="display:block;width:${taille * echelle}px;height:${taille * echelle}px;margin:${(taille * (1 - echelle)) / 2}px"></body></html>`);
    await page.waitForFunction(() => document.images[0].complete);
    await page.screenshot({ path: path.join(dossier, nom), clip: { x: 0, y: 0, width: taille, height: taille } });
    console.log('écrit', nom);
  }
  await navigateur.close();
})();
