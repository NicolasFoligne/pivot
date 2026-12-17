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
      if (e.isDirectory()) chercherLivres(p); else if (/\.(epub|pdf|mobi|azw3?|prc|kfx|fb2|fbz|docx?)$/i.test(e.name)) livres.push(p);
    }
  };
  chercherLivres(RACINE);
  ok(!livres.length, 'aucun livre (.epub, .pdf, .mobi, .azw3, .fb2, .docx…) dans le dépôt');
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

  for (const [cle, code] of [['pdfScanne', 'pdf-scanne'], ['epubDrm', 'drm'], ['epubCorrompu', 'corrompu'], ['pdfCorrompu', 'corrompu'], ['rtf', 'format']]) {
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

  await phase3({ nav, page, contexte, base, livres, importerOk, texteStocke, capture, erreurs });
  await phase4({ page, livres, importerOk, importerErreur, capture });
  fs.rmSync(dossierLivres, { recursive: true, force: true });

  ok(!erreurs.length, `aucune erreur JavaScript ni HTTP${erreurs.length ? '\n  ' + erreurs.join('\n  ') : ''}`);
  await nav.close();
}

// ---------------------------------------------------------------- Phase 3 : chapitres, statistiques, sauvegarde, hors ligne
async function phase3({ nav, page, base, livres, importerOk, texteStocke, capture, erreurs }) {
  const niveaux = (t) => t.chapitres.map((c) => `${c.niveau ?? 1}:${c.titre}`).join(' / ');
  await page.click('.onglet[data-ecran="bibliotheque"]');

  // Chapitres sur deux niveaux : ePub
  await importerOk(livres.epubParties);
  const parties = await texteStocke('Le Livre en parties');
  ok(parties && niveaux(parties) === '1:Première partie / 2:Chapitre 1 / 2:Chapitre 2 / 1:Seconde partie / 2:Chapitre 3',
    `ePub : parties et chapitres (${parties && niveaux(parties)})`);
  if (parties) {
    ok(parties.chapitres[0].indexDebut === parties.chapitres[1].indexDebut, 'ePub : une partie sans texte commence avec son premier chapitre');
    ok(!/Première partie|Chapitre 1 /.test(parties.mots) && parties.mots.includes('Introduction de la seconde partie.'), 'ePub : intertitres non répétés, introduction de partie conservée');
  }
  // … et PDF (signets imbriqués)
  await importerOk(livres.pdfParties);
  const pdfParties = await texteStocke('Le PDF en parties');
  ok(pdfParties && niveaux(pdfParties) === '1:Première partie / 2:Chapitre 1 / 2:Chapitre 2 / 1:Seconde partie / 2:Chapitre 3',
    `PDF : signets sur deux niveaux (${pdfParties && niveaux(pdfParties)})`);

  // Lecture : titre de la partie au-dessus du titre du chapitre, liste des chapitres en retrait
  const { modifierReglages } = { modifierReglages: (r) => page.evaluate(async (x) => (await import('./js/reglages.js')).modifierReglages(x), r) };
  await modifierReglages({ vitesse: 500, pausesPonctuation: false, montee: { active: false } });
  await page.click('.carte-livre:has-text("Le Livre en parties") .carte-livre-principal');
  await page.waitForSelector('#ecran-lecture.avec-livre');
  await page.keyboard.press(' ');
  await page.waitForTimeout(500);
  const titres = await page.$$eval('#ecran-lecture .mot-titre span', (l) => l.map((e) => `${e.className}=${e.textContent}`));
  ok(JSON.stringify(titres) === JSON.stringify(['mot-titre-partie=Première partie', 'mot-titre-chapitre=Chapitre 1']), `titre de partie au-dessus du chapitre (${titres.join(' / ')})`);
  await capture('30-titre-partie');
  await page.waitForTimeout(3500);            // 1,5 s de titre puis environ 2 s de mots à 500 mots/min
  await page.keyboard.press(' ');
  await page.click('[aria-label="Chapitres"]');
  await page.waitForSelector('.liste-chapitres');
  ok((await page.locator('.chapitre-sous').count()) === 3 && /Chapitre 1/.test(await page.textContent('.chapitre-actuel')), 'liste des chapitres : sous-chapitres en retrait, chapitre en cours signalé');
  await page.waitForTimeout(400);           // fin de l'animation d'ouverture
  await capture('31-chapitres');
  await page.click('.chapitre:has-text("Chapitre 3")');
  await page.waitForTimeout(200);
  const entete = await page.textContent('.lecture-chapitre');
  ok(entete === 'Seconde partie · Chapitre 3', `en-tête à la pause : partie · chapitre (« ${entete} »)`);

  // Statistiques
  await page.click('.onglet[data-ecran="statistiques"]');
  await page.waitForSelector('.stats-tuiles');
  const stats = await page.evaluate(async () => {
    const { lireStats } = await import('./js/livres.js');
    const { stats } = await lireStats();
    return stats;
  });
  const duLivre = stats.filter((e) => e.titre === 'Le Livre en parties');
  const mots = duLivre.reduce((a, e) => a + e.mots, 0);
  const ms = duLivre.reduce((a, e) => a + e.ms, 0);
  const tranche = duLivre.reduce((a, e) => a + e.tranches[2].mots, 0);
  ok(mots > 0 && ms > 0, `statistiques enregistrées à la pause (${mots} mots, ${(ms / 1000).toFixed(1)} s)`);
  const reelle = mots / (ms / 60000);
  ok(reelle > 440 && reelle < 520, `vitesse réelle cohérente à 500 mots/min sans pauses de ponctuation (${Math.round(reelle)} mots/min)`);
  ok(tranche === mots, `chaque mot rangé dans la tranche 500–624 (${tranche}/${mots})`);
  // 4 s de lecture dont 1,5 s de titre : le temps compté reste nettement sous 4 s.
  ok(ms < 3200, `le titre de chapitre (1,5 s) n’est pas compté comme temps de lecture (${(ms / 1000).toFixed(1)} s comptées)`);
  ok(await page.isVisible('.stats-colonne[aria-pressed="true"] .stats-barre'), 'historique : barre du jour, détail affiché');
  ok(/mots\/min en moyenne/.test(await page.textContent('.stats-detail')), `détail du jour (« ${(await page.textContent('.stats-detail')).replace(/\s+/g, ' ')} »)`);
  ok(await page.isVisible('.stats-livre:has-text("Le Livre en parties")'), 'statistiques par livre');
  await capture('32-statistiques');
  await page.evaluate(() => document.querySelector('#ecran-statistiques').scrollTo(0, 10000));
  await capture('32b-statistiques-suite');
  await page.click('.stats-livre:has-text("Le Livre en parties")');
  ok(await page.isVisible('.feuille .stats-tranches'), 'détail d’un livre : tranches de vitesse');
  await page.click('.feuille [aria-label="Fermer"]');

  // Export de la sauvegarde
  await page.click('.onglet[data-ecran="reglages"]');
  await page.click('#bouton-exporter');
  await page.waitForSelector('#lien-sauvegarde');
  await page.waitForTimeout(400);
  await capture('33-export');
  const [telechargement] = await Promise.all([page.waitForEvent('download'), page.click('#lien-sauvegarde')]);
  const cheminSauvegarde = path.join(path.dirname(livres.epub), telechargement.suggestedFilename());
  await telechargement.saveAs(cheminSauvegarde);
  const sauvegarde = JSON.parse(fs.readFileSync(cheminSauvegarde, 'utf8'));
  ok(/^pivot-sauvegarde-\d{4}-\d{2}-\d{2}\.json$/.test(telechargement.suggestedFilename()), `fichier ${telechargement.suggestedFilename()}`);
  ok(sauvegarde.application === 'pivot' && sauvegarde.livres.length === 4 && sauvegarde.stats.length >= 1 && sauvegarde.marquePages.length >= 1 && sauvegarde.reglages.vitesse === 500,
    `sauvegarde : ${sauvegarde.livres.length} livres, ${sauvegarde.marquePages.length} marque-pages, ${sauvegarde.stats.length} stats, réglages`);
  ok(sauvegarde.livres.every((l) => !('couverture' in l) && !('blocs' in l) && !('mots' in l)) && !/"blocs"|"phrases"/.test(JSON.stringify(sauvegarde)),
    'sauvegarde : ni texte des livres, ni couvertures, ni fichiers');
  await page.click('.feuille [aria-label="Fermer"]');
  const marqueOrigine = await page.evaluate(async () => {
    const { listerLivres } = await import('./js/livres.js');
    return (await listerLivres()).find((l) => l.titre === 'Le Livre en parties').pourcentage;
  });

  // Import sur un « nouvel appareil » (contexte vierge), puis hors ligne
  const contexte2 = await nav.newContext({ ...devices['iPhone 13'], locale: 'fr-FR', serviceWorkers: 'allow', deviceScaleFactor: 1 });
  const page2 = await contexte2.newPage();
  page2.on('pageerror', (e) => erreurs.push(`pageerror (2) : ${e.message}`));
  page2.on('console', (m) => { if (m.type() === 'error') erreurs.push(`console (2) : ${m.text()}`); });
  page2.on('response', (r) => { if (r.status() >= 400) erreurs.push(`HTTP ${r.status()} (2) : ${r.url()}`); });
  await page2.goto(`${base}#/reglages`);
  await page2.waitForSelector('#bouton-exporter');
  await page2.setInputFiles('#fichier-sauvegarde', cheminSauvegarde);
  await page2.waitForSelector('#confirmer-import');
  await page2.waitForTimeout(400);
  await page2.screenshot({ path: CAPTURES ? path.join(CAPTURES, '34-import-confirmation.png') : path.join(os.tmpdir(), 'x.png') });
  await page2.click('#confirmer-import');
  await page2.waitForSelector('#livres-a-reimporter');
  ok((await page2.locator('#livres-a-reimporter li').count()) === 4, 'import : liste des 4 livres à réimporter');
  await page2.waitForTimeout(400);
  if (CAPTURES) await page2.screenshot({ path: path.join(CAPTURES, '35-import-termine.png') });
  ok((await page2.evaluate(async () => (await import('./js/reglages.js')).lireReglages().vitesse)) === 500, 'import : réglages restaurés');
  await page2.click('.feuille >> text=Voir la bibliothèque');
  await page2.waitForSelector('.carte-attendue');
  ok(/À réimporter \(4\)/.test(await page2.textContent('#ecran-bibliotheque')), 'bibliothèque : section « À réimporter (4) »');
  if (CAPTURES) await page2.screenshot({ path: path.join(CAPTURES, '36-a-reimporter.png') });

  // Réimport du fichier : marque-page et statistiques rattachés par empreinte SHA-256
  await page2.setInputFiles('#ecran-bibliotheque input[type=file]', livres.epubParties);
  await page2.waitForSelector('.carte-livre:not(.carte-attendue):has-text("Le Livre en parties")', { timeout: 60000 });
  const reimporte = await page2.evaluate(async () => {
    const { listerLivres, listerAttendus, lireStats } = await import('./js/livres.js');
    const livre = (await listerLivres()).find((l) => l.titre === 'Le Livre en parties');
    const { stats } = await lireStats();
    return { pourcentage: livre.pourcentage, attendus: (await listerAttendus()).length, mots: stats.filter((e) => e.livreId === livre.id).reduce((a, e) => a + e.mots, 0) };
  });
  const motsOrigine = mots;
  ok(reimporte.attendus === 3, 'livre réimporté : retiré de la liste « À réimporter »');
  ok(reimporte.pourcentage === marqueOrigine && marqueOrigine > 0, `livre réimporté : marque-page retrouvé (${reimporte.pourcentage} %)`);
  ok(reimporte.mots === motsOrigine, `livre réimporté : statistiques rattachées (${reimporte.mots} mots)`);

  // Réimporter la même sauvegarde ne compte rien en double
  await page2.click('.onglet[data-ecran="reglages"]');
  await page2.setInputFiles('#fichier-sauvegarde', cheminSauvegarde);
  await page2.click('#confirmer-import');
  await page2.waitForSelector('#livres-a-reimporter, .feuille >> text=Import terminé');
  await page2.click('.feuille >> text=OK');
  const total2 = await page2.evaluate(async () => (await (await import('./js/livres.js')).lireStats()).stats.reduce((a, e) => a + e.mots, 0));
  const totalOrigine = stats.reduce((a, e) => a + e.mots, 0);
  ok(total2 === totalOrigine, `même sauvegarde importée deux fois : pas de doublon (${total2} mots, comme à l’export)`);

  // Hors ligne complet : application, tests.html, import d'un PDF (pdf.js et son worker), lecture, stats, export
  await page2.evaluate(() => navigator.serviceWorker.ready);
  await page2.reload();
  await page2.waitForFunction(() => !!navigator.serviceWorker.controller);
  await contexte2.setOffline(true);
  await page2.goto(`${base}tests.html`);
  await page2.waitForFunction(() => window.resultatTests, null, { timeout: 15000 }).catch(() => {});
  const r2 = await page2.evaluate(() => window.resultatTests);
  ok(r2 && r2.echecs === 0, `hors ligne : tests.html (${r2 ? `${r2.total - r2.echecs}/${r2.total}` : 'non chargé'})`);
  await page2.goto(`${base}#/bibliotheque`);
  await page2.waitForSelector('#bouton-importer');
  await page2.setInputFiles('#ecran-bibliotheque input[type=file]', livres.pdf);
  const pdfHorsLigne = await page2.waitForSelector('.carte-livre:has-text("Le Livre de test PDF")', { timeout: 60000 }).catch(() => null);
  ok(!!pdfHorsLigne, 'hors ligne : import d’un PDF (pdf.js et son worker en cache)');
  await page2.setInputFiles('#ecran-bibliotheque input[type=file]', livres.epub);
  const epubHorsLigne = await page2.waitForSelector('.carte-livre:has-text("Le Voyage")', { timeout: 60000 }).catch(() => null);
  ok(!!epubHorsLigne, 'hors ligne : import d’un ePub (JSZip en cache)');
  await page2.click('.carte-livre:has-text("Le Voyage") .carte-livre-principal');
  await page2.waitForSelector('#ecran-lecture.avec-livre');
  await page2.keyboard.press(' ');
  await page2.waitForTimeout(2500);
  await page2.keyboard.press(' ');
  await page2.click('.onglet[data-ecran="statistiques"]');
  await page2.waitForSelector('.stats-tuiles');
  ok(/Le Voyage/.test(await page2.textContent('#ecran-statistiques')), 'hors ligne : lecture et statistiques');
  await page2.click('.onglet[data-ecran="reglages"]');
  await page2.click('#bouton-exporter');
  ok(!!(await page2.waitForSelector('#lien-sauvegarde', { timeout: 5000 }).catch(() => null)), 'hors ligne : export de la sauvegarde');
  if (CAPTURES) await page2.screenshot({ path: path.join(CAPTURES, '37-hors-ligne-export.png') });
  await contexte2.setOffline(false);
  await contexte2.close();
}

// ---------------------------------------------------------------- Phase 4 : autres formats de livres
async function phase4({ page, livres, importerOk, importerErreur, capture }) {
  await page.goto(page.url().replace(/#.*$/, '#/bibliotheque'));
  await page.waitForSelector('#bouton-importer');
  const accepte = await page.getAttribute('#ecran-bibliotheque input[type=file]:not(#fichier-libre)', 'accept');
  ok(['.mobi', '.azw3', '.azw', '.prc', '.docx', '.fb2', '.html', '.txt'].every((e) => accepte.split(',').includes(e)), 'sélecteur : extensions des nouveaux formats acceptées');
  ok((await page.getAttribute('#fichier-libre', 'accept')) === null && await page.isVisible('text=Choisir n’importe quel fichier'), 'second sélecteur sans filtre (« Un fichier est grisé ? »)');

  const lireLivre = (nom) => page.evaluate(async (n) => {
    const db = await import('./js/db.js');
    const livre = (await db.tout('livres')).find((l) => l.nomFichier === n);
    const texte = livre && await db.lire('textes', livre.id);
    return texte && { livre, mots: texte.mots.join(' '), chapitres: texte.chapitres.map((c) => `${c.niveau ?? 1}:${c.titre}`).join(' / ') };
  }, nom);
  const PARTIES = (a, b, c) => `1:Première partie / 2:${a} / 2:${b} / 1:Seconde partie / 2:${c}`;
  const verifierLivre = async (cle, { titre, auteur = 'Ada Testeur', format, chapitres, contient = [], absent = null, couverture = false }) => {
    const nom = path.basename(livres[cle]);
    const debut = Date.now();
    if (cle === 'fb2') {
      // Import par le second sélecteur, sans filtre d'extension.
      const avant = await page.locator('.carte-livre').count();
      await page.setInputFiles('#fichier-libre', livres[cle]);
      await page.waitForFunction((n) => document.querySelectorAll('.carte-livre').length > n, avant, { timeout: 60000 });
    } else await importerOk(livres[cle]);
    const duree = Date.now() - debut;
    const l = await lireLivre(nom);
    if (!l) { ok(false, `${nom} : non importé`); return; }
    const details = [];
    if (l.livre.titre !== titre) details.push(`titre « ${l.livre.titre} »`);
    if (l.livre.auteur !== auteur) details.push(`auteur « ${l.livre.auteur} »`);
    if (l.livre.format !== format) details.push(`format ${l.livre.format}`);
    if (l.chapitres !== chapitres) details.push(`chapitres ${l.chapitres}`);
    for (const t of contient) if (!l.mots.includes(t)) details.push(`« ${t} » absent`);
    if (absent && absent.test(l.mots)) details.push(`texte parasite ${l.mots.match(absent)[0]}`);
    if (couverture && !/^data:image\/jpeg/.test(l.livre.couverture ?? '')) details.push('pas de couverture');
    ok(!details.length, `${nom} : titre, auteur, ${chapitres.split(' / ').length} chapitres, texte${couverture ? ', couverture' : ''} (${duree} ms)${details.length ? ' — ' + details.join(' ; ') : ''}`);
  };

  await verifierLivre('txt', {
    titre: 'Le Voyage en train', auteur: 'Jules Essai', format: 'txt',
    chapitres: '1:PREMIÈRE PARTIE / 2:CHAPITRE PREMIER — LA GARE / 2:CHAPITRE II / 1:DEUXIÈME PARTIE / 2:CHAPITRE III',
    contient: ["Les voyageurs montèrent en silence, le cœur léger.", 'Fin du voyage en train.'], absent: /Gutenberg|eBook|United States|LE VOYAGE EN TRAIN/,
  });
  await verifierLivre('html', {
    titre: 'La Page du récit', format: 'html', chapitres: '1:Premier intertitre / 1:Second intertitre / 2:Un détail',
    contient: ['Chapeau de l’article', 'Texte du premier intertitre. Les', 'Fin de la page.'], absent: /Mon site|Accueil|Publicité|Mentions|script de la page|Connexion/,
  });
  await verifierLivre('docx', {
    titre: 'Le Mémoire de Word', format: 'docx', chapitres: PARTIES('Chapitre A', 'Chapitre B', 'Chapitre C'),
    contient: ['Texte conservé.', 'Fin du mémoire.'], absent: /Cellule|supprimé|\t3|Le Mémoire de Word/,
  });
  await verifierLivre('fb2', {
    titre: 'Le Conte FB2', format: 'fb2', chapitres: PARTIES('Chapitre 1 — Le départ', 'Chapitre 2', 'Chapitre 3'),
    contient: ['Il partit à l’aube.', 'Un vers, un autre vers.', 'Fin du conte.'], absent: /note de bas de page|\[1\]|Le Conte FB2/, couverture: true,
  });
  if (livres.docxPandoc) {
    await verifierLivre('docxPandoc', { titre: 'Le Récit de pandoc', format: 'docx', chapitres: PARTIES('Chapitre 1', 'Chapitre 2', 'Chapitre 3'), contient: ['Fin du récit.'], absent: /Le Récit de pandoc|Ada Testeur/ });
    await verifierLivre('fb2Pandoc', { titre: 'Le Récit de pandoc', format: 'fb2', chapitres: PARTIES('Chapitre 1', 'Chapitre 2', 'Chapitre 3'), contient: ['Fin du récit.'], absent: /Le Récit de pandoc|Ada Testeur/ });
  } else console.log('… pandoc absent : Word et FB2 produits par pandoc non vérifiés');
  if (livres.mobi) {
    const kindle = { contient: ['Début du premier chapitre.', 'Introduction de la seconde partie.'], absent: /Table of Contents|Table des matières/, couverture: true };
    // MOBI 6 : Calibre y écrit une table des matières à plat (un seul niveau).
    await verifierLivre('mobi', { ...kindle, titre: 'Le Kindle ancien', format: 'mobi', chapitres: '1:Chapitre 1 / 1:Chapitre 2 / 1:Seconde partie / 1:Chapitre 3' });
    await verifierLivre('mobiMixte', { ...kindle, titre: 'Le Kindle mixte', format: 'mobi', chapitres: '1:Chapitre 1 / 1:Chapitre 2 / 1:Seconde partie / 1:Chapitre 3' });
    await verifierLivre('azw3', { ...kindle, titre: 'Le Kindle AZW3', format: 'azw3', chapitres: PARTIES('Chapitre 1', 'Chapitre 2', 'Chapitre 3') });
  } else console.log('… Calibre absent : livres Kindle réels non vérifiés (le décodage reste couvert par tests.html)');
  await page.waitForTimeout(400);
  await capture('40-bibliotheque-formats');

  const refus = [['kfx', 'kfx'], ['doc', 'doc'], ...(livres.mobiDrm ? [['mobiDrm', 'drm']] : [])];
  for (const [cle, code] of refus) {
    const r = await importerErreur(livres[cle], code);
    ok(!!r.message, `${path.basename(livres[cle])} : message « ${code} »${r.message ? '' : ` (obtenu : ${r.vu})`}`);
  }

  // Lecture d'un livre Kindle : titre de la partie puis du chapitre, puis le texte
  if (livres.azw3) {
    await page.click('.carte-livre:has-text("Le Kindle AZW3") .carte-livre-principal');
    await page.waitForSelector('#ecran-lecture.avec-livre');
    await page.keyboard.press(' ');
    await page.waitForTimeout(500);
    const titre = await page.textContent('#ecran-lecture .mot-titre').catch(() => '');
    await capture('41-lecture-azw3');
    await page.keyboard.press(' ');
    ok(/Première partie/.test(titre) && /Chapitre 1/.test(titre), `lecture d’un AZW3 : partie et chapitre affichés (« ${titre.replace(/\s+/g, ' ').trim()} »)`);
  }
  await page.click('.onglet[data-ecran="reglages"]');
  await page.locator('text=Formats acceptés').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await capture('42-aide-formats');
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
