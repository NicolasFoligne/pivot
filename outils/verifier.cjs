// Vérification avant livraison : contrôles statiques + parcours dans Chromium (Playwright).
// L'application est servie sous /pivot/ comme sur GitHub Pages.
// Usage : node outils/verifier.cjs [dossier-captures]
// Échoue à la moindre erreur JavaScript, requête en échec ou test rouge de tests.html.

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium, devices } = require('playwright');
const { fabriquerLivres } = require('./livres-essai.cjs');

const RACINE = path.join(__dirname, '..');
const CAPTURES = process.argv[2];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

let echecs = 0;
const ok = (condition, message) => {
  console.log(`${condition ? '✓' : '✗'} ${message}`);
  if (!condition) echecs++;
};

// ---------------------------------------------------------------- Contrôles statiques
function statique() {
  const sw = fs.readFileSync(path.join(RACINE, 'sw.js'), 'utf8');
  const versionSw = sw.match(/const VERSION = '([^']+)'/)[1];
  const versionJs = fs.readFileSync(path.join(RACINE, 'js/version.js'), 'utf8').match(/VERSION = '([^']+)'/)[1];
  ok(versionSw === versionJs, `même version dans sw.js et js/version.js (${versionSw})`);

  const fichiers = [...new Set([...sw.match(/const FICHIERS = \[([\s\S]*?)\];/)[1].matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter(Boolean))];
  for (const f of fichiers) ok(fs.existsSync(path.join(RACINE, f)), `fichier mis en cache présent : ${f}`);
  const aCacher = [];
  const parcourir = (dossier) => {
    for (const e of fs.readdirSync(path.join(RACINE, dossier), { withFileTypes: true })) {
      const rel = path.posix.join(dossier, e.name);
      if (e.isDirectory()) parcourir(rel);
      else if (/\.(m?js|css|woff2|png|svg)$/.test(e.name)) aCacher.push(rel);
    }
  };
  ['js', 'css', 'fonts', 'icons', 'lib'].forEach((d) => fs.existsSync(path.join(RACINE, d)) && parcourir(d));
  const manquants = aCacher.filter((f) => !fichiers.includes(f));
  ok(!manquants.length, `tous les fichiers de l'application sont dans FICHIERS${manquants.length ? ' — manquants : ' + manquants.join(', ') : ''}`);

  const manifest = JSON.parse(fs.readFileSync(path.join(RACINE, 'manifest.json'), 'utf8'));
  ok(manifest.start_url === './' && manifest.scope === './', 'manifest : start_url et scope relatifs');
  ok(manifest.icons.some((i) => i.sizes === '512x512') && manifest.icons.some((i) => i.sizes === '192x192'), 'manifest : icônes 192 et 512');
  for (const i of manifest.icons) ok(fs.existsSync(path.join(RACINE, i.src)), `manifest : icône présente ${i.src}`);

  const absolus = [];
  for (const f of ['index.html', 'tests.html', 'css/app.css', ...fichiers.filter((x) => x.endsWith('.js') && !x.startsWith('lib/'))]) {
    const contenu = fs.readFileSync(path.join(RACINE, f), 'utf8');
    if (/(?:src|href)=["']\/(?!\/)/.test(contenu) || /url\(['"]?\/(?!\/)/.test(contenu) || /from ['"]\/(?!\/)/.test(contenu)) absolus.push(f);
    // Ressource chargée depuis l'extérieur (les URL d'espaces de noms XML ne sont pas des téléchargements).
    if (/(?:src|href)=["']https?:|url\(['"]?https?:|import\(\s*['"`]https?:|from\s+['"]https?:|fetch\(\s*['"`]https?:|\.src\s*=\s*['"`]https?:/.test(contenu)) absolus.push(`${f} (ressource externe)`);
  }
  ok(!absolus.length, `aucun chemin absolu ni ressource externe${absolus.length ? ' — ' + absolus.join(', ') : ''}`);
  const livres = [];
  const chercherLivres = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) chercherLivres(p); else if (/\.(epub|pdf)$/i.test(e.name)) livres.push(p);
    }
  };
  chercherLivres(RACINE);
  ok(!livres.length, 'aucun livre (.epub, .pdf) dans le dépôt');
}

// ---------------------------------------------------------------- Serveur sous /pivot/
function serveur() {
  return new Promise((resoudre) => {
    const s = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      if (!url.pathname.startsWith('/pivot/')) { res.writeHead(404); res.end(); return; }
      let rel = decodeURIComponent(url.pathname.slice('/pivot/'.length)) || 'index.html';
      const fichier = path.join(RACINE, rel);
      if (!fichier.startsWith(RACINE) || !fs.existsSync(fichier) || fs.statSync(fichier).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(fichier)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
      fs.createReadStream(fichier).pipe(res);
    });
    s.listen(0, '127.0.0.1', () => resoudre(s));
  });
}

// ---------------------------------------------------------------- Parcours dans le navigateur
async function navigateur(base) {
  const nav = await chromium.launch();
  const contexte = await nav.newContext({ ...devices['iPhone 13'], locale: 'fr-FR', serviceWorkers: 'allow', deviceScaleFactor: 1 });
  const page = await contexte.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(`pageerror : ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') erreurs.push(`console : ${m.text()}`); });
  page.on('requestfailed', (r) => erreurs.push(`requête en échec : ${r.url()}`));
  page.on('response', (r) => { if (r.status() >= 400) erreurs.push(`HTTP ${r.status()} : ${r.url()}`); });
  const capture = async (nom) => { if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`) }); };

  // tests.html
  await page.goto(`${base}tests.html`);
  await page.waitForFunction(() => window.resultatTests);
  const r = await page.evaluate(() => window.resultatTests);
  ok(r.echecs === 0, `tests.html : ${r.total - r.echecs}/${r.total} cas réussis`);
  if (r.echecs) console.log(await page.$$eval('.cas.ko', (l) => l.map((e) => e.innerText).join('\n')));
  await capture('00-tests');

  // Premier lancement : bibliothèque vide
  await page.goto(base);
  await page.waitForSelector('.etat-vide');
  ok(await page.isVisible('text=Essayer le texte de démonstration'), 'premier lancement : écran vide avec le texte de démonstration');
  await capture('01-bibliotheque-vide');

  // Texte de démonstration
  await page.click('text=Essayer le texte de démonstration');
  await page.waitForSelector('#ecran-lecture.avec-livre');
  ok((await page.evaluate(() => location.hash)) === '#/lecture', 'ouverture de la démo dans l’onglet Lecture');
  await page.waitForTimeout(300);
  await capture('02-lecture-pause');

  // Alignement : centre de la lettre pivot sur le repère
  const alignement = async () => page.evaluate(() => {
    const l = document.querySelector('#ecran-lecture .mot-lettre').getBoundingClientRect();
    const z = document.querySelector('#ecran-lecture .mot-zone').getBoundingClientRect();
    const repere = z.left + z.width * 0.38;
    return Math.abs(l.left + l.width / 2 - repere);
  });
  ok((await alignement()) < 0.6, 'lettre pivot centrée sur le repère (< 0,6 px)');

  // Lecture : tap → lecture, contrôles et onglets masqués
  await page.tap('#ecran-lecture .zone-rsvp', { position: { x: 195, y: 330 } });
  await page.waitForTimeout(1700);
  ok(await page.evaluate(() => document.body.classList.contains('en-lecture')), 'tap : lecture lancée, contrôles masqués');
  ok(!(await page.isVisible('#onglets .onglet')) || (await page.evaluate(() => getComputedStyle(document.getElementById('onglets')).opacity === '0')), 'barre d’onglets masquée pendant la lecture');
  await page.waitForTimeout(1500);
  await capture('03-lecture-en-cours');
  // Alignement pendant la lecture, sur plusieurs mots
  const ecarts = [];
  for (let i = 0; i < 8; i++) { ecarts.push(await alignement()); await page.waitForTimeout(90); }
  ok(Math.max(...ecarts) < 0.6, `alignement stable pendant la lecture (max ${Math.max(...ecarts).toFixed(2)} px)`);
  const index1 = await page.evaluate(() => document.querySelector('.mot-pivot').innerText);
  await page.tap('#ecran-lecture .zone-rsvp', { position: { x: 195, y: 330 } });
  await page.waitForTimeout(300);
  ok(!(await page.evaluate(() => document.body.classList.contains('en-lecture'))), 'tap : pause, contrôles réaffichés');
  await capture('04-pause-apres-lecture');
  const progression = await page.textContent('.progression-texte');
  ok(/\d+ % · .+ restantes à \d+ mots\/min/.test(progression), `progression affichée (« ${progression} »)`);

  // Vitesse ±
  const vitesseAvant = await page.textContent('.vitesse-affichee');
  await page.click('[aria-label="Plus vite"]');
  const vitesseApres = await page.textContent('.vitesse-affichee');
  ok(parseInt(vitesseApres) === parseInt(vitesseAvant) + 25, `bouton + : ${vitesseAvant} → ${vitesseApres}`);

  // Gestes (souris = événements pointeur, comme le doigt)
  const glisser = async (dx, dy) => {
    await page.mouse.move(195, 330);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(195 + (dx * i) / 8, 330 + (dy * i) / 8);
    await page.mouse.up();
    await page.waitForTimeout(100);
  };
  const motVisible = () => page.evaluate(() => document.querySelector('#ecran-lecture .mot-pivot').textContent);
  await glisser(0, -90);
  ok(parseInt(await page.textContent('.vitesse-affichee')) === parseInt(vitesseApres) + 50, 'glisser vers le haut de 90 px : +50 mots/min');
  await glisser(0, 90);
  ok(parseInt(await page.textContent('.vitesse-affichee')) === parseInt(vitesseApres), 'glisser vers le bas : −50 mots/min');
  await glisser(120, 0);
  const debutPhrase2 = await motVisible();
  await glisser(-120, 0);
  const debutPhrase1 = await motVisible();
  await glisser(120, 0);
  ok(debutPhrase1 !== debutPhrase2 && (await motVisible()) === debutPhrase2,
    `glisser à droite : phrase suivante (« ${debutPhrase2} ») ; à gauche depuis son début : phrase précédente (« ${debutPhrase1} »)`);

  // Montée en vitesse : la vitesse affichée monte pendant la lecture
  await page.click('.rangee-montee');
  ok(/→/.test(await page.textContent('.vitesse-affichee')), `montée activée (« ${await page.textContent('.vitesse-affichee')} »)`);
  await page.keyboard.press(' ');
  await page.waitForTimeout(2500);
  const pendantMontee = parseInt(await page.textContent('.vitesse-affichee'));
  await page.keyboard.press(' ');
  ok(pendantMontee > 300 && pendantMontee < 600, `barre d’espace : lecture ; vitesse en montée après 2,5 s : ${pendantMontee} mots/min`);
  await page.click('.rangee-montee');

  // Chapitres
  await page.click('[aria-label="Chapitres"]');
  await page.waitForSelector('.liste-chapitres');
  await page.waitForTimeout(300);
  await capture('05-chapitres');
  await page.click('text=II. La lecture');
  ok(/II\./.test(await page.textContent('.lecture-chapitre')), 'choix du chapitre II');

  // Marque-page conservé après rechargement
  const motAvant = await page.evaluate(() => document.querySelector('#ecran-lecture .mot-pivot').innerText);
  await page.waitForTimeout(200);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.reload();
  await page.waitForSelector('#ecran-lecture.avec-livre');
  await page.waitForTimeout(300);
  const motApres = await page.evaluate(() => document.querySelector('#ecran-lecture .mot-pivot').innerText);
  ok(motAvant === motApres, `marque-page conservé après rechargement (« ${motApres.replace(/\s/g, ' ')} »)`);

  // Réglages
  await page.click('.onglet[data-ecran="reglages"]');
  await page.waitForSelector('#ecran-reglages .apercu .mot-lettre');
  await capture('06-reglages');
  await page.click('.segment[data-valeur="sombre"]');
  await page.click('.segment[data-valeur="dyslexie"]');
  ok((await page.evaluate(() => document.documentElement.dataset.theme)) === 'sombre', 'thème sombre appliqué');
  await page.waitForTimeout(300);
  await capture('07-reglages-sombre');
  await page.click('.onglet[data-ecran="lecture"]');
  await page.waitForTimeout(300);
  await capture('08-lecture-sombre-dyslexie');

  // Mot très long : réduit pour tenir dans l'écran
  const debordement = await page.evaluate(() => {
    const zone = document.querySelector('#ecran-lecture .mot-zone');
    return [...zone.querySelectorAll('.mot-avant, .mot-lettre, .mot-apres')].map((e) => e.getBoundingClientRect());
  });
  ok(debordement.every((b) => b.left >= -0.5 && b.right <= 390.5), 'aucun mot ne déborde de l’écran');
  const long = await page.evaluate(async () => {
    const { AfficheurMot } = await import('./js/affichage.js');
    const cadre = document.createElement('div');
    cadre.className = 'cadre';
    cadre.style.top = '70%';
    const zone = document.createElement('div');
    zone.className = 'mot-zone';
    cadre.append(zone);
    document.querySelector('#ecran-lecture .zone-rsvp').append(cadre);
    const echelle = new AfficheurMot(zone).afficher('anticonstitutionnellement.');
    const boites = [...zone.querySelectorAll('.mot-avant, .mot-lettre, .mot-apres')].map((e) => e.getBoundingClientRect());
    return { echelle, gauche: Math.min(...boites.map((b) => b.left)), droite: Math.max(...boites.map((b) => b.right)) };
  });
  ok(long.echelle < 1 && long.gauche >= 0 && long.droite <= 390, `mot trop large : taille réduite (×${long.echelle.toFixed(2)}), il tient dans l'écran`);
  await capture('09-mot-long');

  // Paysage
  await page.setViewportSize({ width: 844, height: 390 });
  await page.reload();
  await page.waitForSelector('#ecran-lecture.avec-livre');
  await page.waitForTimeout(300);
  await capture('10-paysage');
  const chevauchement = await page.evaluate(() => {
    const mot = document.querySelector('#ecran-lecture .sous-cadre').getBoundingClientRect();
    const pied = document.querySelector('.lecture-pied').getBoundingClientRect();
    return mot.bottom + 4 > pied.top;
  });
  ok(!chevauchement, 'paysage : les contrôles ne recouvrent pas le mot');
  await page.setViewportSize({ width: 390, height: 664 });

  // Hors ligne (service worker)
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await contexte.setOffline(true);
  const erreursAvant = erreurs.length;
  await page.reload();
  await page.waitForSelector('#ecran-lecture.avec-livre', { timeout: 5000 }).catch(() => {});
  ok(await page.isVisible('#ecran-lecture.avec-livre'), 'hors ligne : l’application se recharge depuis le cache');
  erreurs.splice(erreursAvant);
  await contexte.setOffline(false);

  // Suppression du livre
  await page.click('.onglet[data-ecran="bibliotheque"]');
  await page.click('[aria-label^="Options pour"]');
  await page.click('.feuille >> text=Supprimer');
  await page.click('.feuille .bouton-danger');
  await page.waitForSelector('.etat-vide');
  ok(true, 'suppression du livre avec confirmation');

  // ---------------------------------------------------------------- Import (phase 2)
  const dossierLivres = fs.mkdtempSync(path.join(os.tmpdir(), 'pivot-livres-'));
  const livres = await fabriquerLivres(nav, dossierLivres);
  const champ = '#ecran-bibliotheque input[type=file]';
  const nbCartes = () => page.locator('.carte-livre').count();
  const importerOk = async (chemin) => {
    const avant = await nbCartes();
    await page.setInputFiles(champ, chemin);
    await page.waitForFunction((n) => document.querySelectorAll('.carte-livre').length > n, avant, { timeout: 60000 });
  };
  const importerErreur = async (chemin, code) => {
    await page.setInputFiles(champ, chemin);
    const message = await page.waitForSelector(`.import-erreur[data-code="${code}"]`, { timeout: 60000 }).then((e) => e.innerText()).catch(() => null);
    const vu = message ?? (await page.$$eval('.import-erreur', (l) => l.map((e) => e.dataset.code).join(',')));
    await capture(`20-erreur-${code}`);
    await page.click('.feuille >> text=OK').catch(() => {});
    await page.waitForSelector('.feuille', { state: 'detached' }).catch(() => {});
    return { message, vu };
  };
  const texteStocke = (titre) => page.evaluate(async (t) => {
    const db = await import('./js/db.js');
    const livre = (await db.tout('livres')).find((l) => l.titre === t);
    const texte = livre && await db.lire('textes', livre.id);
    return texte && { livre, mots: texte.mots.join(' '), chapitres: texte.chapitres };
  }, titre);

  await importerOk(livres.epub);
  await capture('11-import-epub');
  const epub = await texteStocke('Le Voyage d’essai');
  ok(!!epub, 'ePub importé : titre lu dans les métadonnées');
  if (epub) {
    ok(epub.livre.auteur === 'Ada Testeur' && /^data:image\/jpeg/.test(epub.livre.couverture ?? ''), 'ePub : auteur et couverture');
    ok(/^[0-9a-f]{64}$/.test(epub.livre.id), 'identifiant = empreinte SHA-256');
    ok(JSON.stringify(epub.chapitres.map((c) => c.titre)) === JSON.stringify(['Le départ', 'L’arrivée']), `ePub : chapitres de la table des matières (${epub.chapitres.map((c) => c.titre).join(' / ')})`);
    ok(!/Cellule|Légende|Selon la compagnie|Note cachée|Sommaire/.test(epub.mots), 'ePub : tableau, légende, notes et sommaire ignorés');
    ok(epub.mots.includes('heure pile.') && epub.mots.includes(`1\u202F250`) && epub.mots.includes('Prélude'), 'ePub : appel de note retiré, nombres et texte hors sommaire conservés');
  }
  ok(await page.isVisible('.carte-livre img.couverture'), 'bibliothèque : couverture affichée');

  // Doublon
  await page.setInputFiles(champ, livres.epub);
  ok(!!(await page.waitForSelector('.import-erreur[data-code="doublon"]', { timeout: 30000 }).catch(() => null)), 'même fichier importé deux fois : refusé (déjà dans la bibliothèque)');
  await capture('12-doublon');
  await page.click('.feuille >> text=OK');

  await importerOk(livres.pdf);
  const pdf = await texteStocke('Le Livre de test PDF');
  ok(!!pdf, 'PDF importé : titre lu dans les métadonnées');
  if (pdf) {
    ok(pdf.mots.includes('lecture coupée.') && !pdf.mots.includes('lec-'), 'PDF : mot coupé en fin de ligne recollé (« lecture »)');
    ok(!/En-tête|Page \d+ sur/.test(pdf.mots), 'PDF : en-têtes et numéros de page retirés');
    ok(JSON.stringify(pdf.chapitres.map((c) => c.titre)) === JSON.stringify(['Chapitre un', 'Chapitre deux']), `PDF : chapitres des signets (${pdf.chapitres.map((c) => c.titre).join(' / ')})`);
    ok(pdf.mots.endsWith('Fin du livre de test.'), 'PDF : texte complet jusqu’à la fin');
    ok(/^data:image\/jpeg/.test(pdf.livre.couverture ?? ''), 'PDF : miniature de la première page comme couverture');
  }
  await capture('13-bibliotheque-livres');

  for (const [cle, code] of [['pdfScanne', 'pdf-scanne'], ['epubDrm', 'drm'], ['epubCorrompu', 'corrompu'], ['pdfCorrompu', 'corrompu'], ['texte', 'format']]) {
    const r = await importerErreur(livres[cle], code);
    ok(!!r.message, `${path.basename(livres[cle])} : message « ${code} »${r.message ? '' : ` (obtenu : ${r.vu})`}`);
  }
  ok((await nbCartes()) === 2, 'les imports refusés n’ajoutent rien à la bibliothèque');

  // Lecture d'un livre importé : titre du chapitre puis texte
  await page.click('.carte-livre:has-text("Le Voyage") .carte-livre-principal');
  await page.waitForSelector('#ecran-lecture.avec-livre');
  await page.keyboard.press(' ');
  await page.waitForTimeout(400);
  ok(/départ/i.test(await page.textContent('#ecran-lecture .mot-titre')), 'livre importé : titre du chapitre affiché au début');
  await page.waitForTimeout(1800);
  await page.keyboard.press(' ');
  await capture('14-lecture-epub');
  ok(!(await page.isVisible('#ecran-lecture .mot-titre')), 'puis les mots du livre');
  fs.rmSync(dossierLivres, { recursive: true, force: true });

  ok(!erreurs.length, `aucune erreur JavaScript ni HTTP${erreurs.length ? '\n  ' + erreurs.join('\n  ') : ''}`);
  await nav.close();
}

(async () => {
  if (CAPTURES) fs.mkdirSync(CAPTURES, { recursive: true });
  statique();
  const s = await serveur();
  const base = `http://127.0.0.1:${s.address().port}/pivot/`;
  try { await navigateur(base); } catch (e) { ok(false, `parcours interrompu : ${e.message}`); }
  s.close();
  console.log(echecs ? `\n${echecs} vérification(s) en échec` : '\nTout est vert.');
  process.exit(echecs ? 1 : 0);
})();
