// Fabrique des livres d'essai dans un dossier TEMPORAIRE (jamais dans le dépôt, qui est public) :
// ePub correct, ePub protégé par DRM, ePub corrompu, PDF texte (en-têtes, pieds de page, signets,
// mot coupé), PDF scanné (une image sans texte), PDF corrompu ; ePub et PDF en parties et chapitres
// (table des matières et signets sur deux niveaux).
// Phase 4 : texte (Windows-1252, façon Gutenberg), page HTML, Word (.docx), FB2 ; si pandoc est
// installé, un .docx et un .fb2 produits par pandoc ; si Calibre (ebook-convert) est installé,
// des livres Kindle MOBI 6, mixte (MOBI 6 + KF8) et AZW3, et un MOBI marqué comme chiffré (DRM).
// Fichiers refusés : RTF, Kindle KFX, ancien Word (.doc).
// Utilisé par outils/verifier.cjs.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const JSZip = require('../lib/jszip/jszip.min.js');

const RACINE = path.join(__dirname, '..');

const xhtml = (titre, corps) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="fr">
<head><title>${titre}</title></head><body>${corps}</body></html>`;

async function epub({ drm = false } = {}) {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`);
  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">essai-pivot</dc:identifier>
    <dc:title>Le Voyage d’essai</dc:title>
    <dc:creator>Ada Testeur</dc:creator>
    <dc:language>fr</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="Text/nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="couv" href="Images/couverture.png" media-type="image/png" properties="cover-image"/>
    <item id="c1" href="Text/chapitre%201.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="Text/c2.xhtml" media-type="application/xhtml+xml"/>
    <item id="notes" href="Text/notes.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine><itemref idref="c1"/><itemref idref="c2"/><itemref idref="notes" linear="no"/></spine>
</package>`);
  zip.file('OEBPS/Text/nav.xhtml', xhtml('Sommaire', `<nav epub:type="toc"><ol>
    <li><a href="chapitre%201.xhtml">Le départ</a></li>
    <li><a href="c2.xhtml#arrivee">L’arrivée</a></li></ol></nav>`));
  zip.file('OEBPS/Text/chapitre 1.xhtml', xhtml('Le départ', `<h1>Le départ</h1>
    <p>Ce matin-là, le train partit à l’heure<sup><a epub:type="noteref" href="notes.xhtml#n1">1</a></sup> pile.</p>
    <p>« Enfin ! » dit Claire, qui avait attendu 1 250 jours.</p>
    <table><tr><td>Cellule de tableau</td><td>42</td></tr></table>
    <figure><img src="../Images/couverture.png" alt="Image"/><figcaption>Légende de la figure</figcaption></figure>
    <aside epub:type="footnote" id="n9"><p>Note cachée dans le chapitre.</p></aside>`));
  zip.file('OEBPS/Text/c2.xhtml', xhtml('Suite', `<p>Prélude du second fichier.</p>
    <h2 id="arrivee">L’arrivée</h2>
    <p>Le voyage s’acheva sous la pluie, et personne ne s’en plaignit.</p>`));
  zip.file('OEBPS/Text/notes.xhtml', xhtml('Notes', '<aside epub:type="footnote" id="n1"><p>1. Selon la compagnie.</p></aside>'));
  zip.file('OEBPS/Images/couverture.png', fs.readFileSync(path.join(RACINE, 'icons/icone-192.png')));
  if (drm) {
    zip.file('META-INF/encryption.xml', `<?xml version="1.0"?>
<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
  <enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/>
  <enc:CipherData><enc:CipherReference URI="OEBPS/Text/c2.xhtml"/></enc:CipherData></enc:EncryptedData>
</encryption>`);
  }
  return zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip' });
}

/** ePub en parties : nav sur deux niveaux ; la 1re partie n'a pas de texte propre, la 2de a une introduction. */
async function epubParties() {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`);
  const fichiers = ['p1', 'c1', 'c2', 'p2', 'c3'];
  zip.file('content.opf', `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">essai-parties</dc:identifier><dc:title>Le Livre en parties</dc:title>
    <dc:creator>Ada Testeur</dc:creator><dc:language>fr</dc:language>
  </metadata>
  <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    ${fichiers.map((f) => `<item id="${f}" href="${f}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest>
  <spine>${fichiers.map((f) => `<itemref idref="${f}"/>`).join('')}</spine>
</package>`);
  zip.file('nav.xhtml', xhtml('Table', `<nav epub:type="toc"><ol>
    <li><a href="p1.xhtml">Première partie</a><ol><li><a href="c1.xhtml">Chapitre 1</a></li><li><a href="c2.xhtml">Chapitre 2</a></li></ol></li>
    <li><a href="p2.xhtml">Seconde partie</a><ol><li><a href="c3.xhtml">Chapitre 3</a></li></ol></li></ol></nav>`));
  const longue = 'Les mots passent un à un devant les yeux du lecteur, qui ne bouge plus le regard. ';
  zip.file('p1.xhtml', xhtml('Première partie', '<h1>Première partie</h1>'));
  zip.file('c1.xhtml', xhtml('Chapitre 1', `<h2>Chapitre 1</h2><p>Début du premier chapitre. ${longue.repeat(30)}</p>`));
  zip.file('c2.xhtml', xhtml('Chapitre 2', `<h2>Chapitre 2</h2><p>Début du deuxième chapitre. ${longue.repeat(5)}</p>`));
  zip.file('p2.xhtml', xhtml('Seconde partie', '<h1>Seconde partie</h1><p>Introduction de la seconde partie.</p>'));
  zip.file('c3.xhtml', xhtml('Chapitre 3', `<h2>Chapitre 3</h2><p>Début du troisième chapitre. ${longue.repeat(5)}</p>`));
  return zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip' });
}

/** PDF en parties : signets sur deux niveaux (titres h1 et h2), une page par partie. */
async function pdfParties(navigateur) {
  const page = await navigateur.newPage();
  await page.setContent(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Le PDF en parties</title>
    <style>body{font:14px/1.5 serif;margin:0} p{text-align:justify;margin:0 0 6px} h1{font-size:28px;break-before:page}
    h1:first-of-type{break-before:auto} h2{font-size:20px;break-before:page}</style></head><body>
    <h1>Première partie</h1>
    <h2>Chapitre 1</h2>${Array.from({ length: 4 }, (_, i) => paragraphe(i + 1)).join('')}
    <h2>Chapitre 2</h2>${Array.from({ length: 4 }, (_, i) => paragraphe(i + 5)).join('')}
    <h1>Seconde partie</h1>
    <h2>Chapitre 3</h2>${Array.from({ length: 4 }, (_, i) => paragraphe(i + 9)).join('')}
    <p>Fin des parties.</p></body></html>`);
  const pdf = await page.pdf({ format: 'A5', outline: true, tagged: true, margin: { top: '50px', bottom: '50px', left: '50px', right: '50px' } });
  await page.close();
  return pdf;
}

const paragraphe = (n) => `<p>Paragraphe ${n} du chapitre. ${'Les mots défilent un par un, au centre de l’écran, et l’œil reste immobile pendant que la lecture avance. '.repeat(4)}</p>`;

async function pdfTexte(navigateur) {
  const page = await navigateur.newPage();
  await page.setContent(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Le Livre de test PDF</title>
    <style>body{font:14px/1.5 serif;margin:0} p{text-align:justify;text-indent:2em;margin:0} h1{font-size:24px;break-before:page}
    h1:first-of-type{break-before:auto} .etroit{width:9em}</style></head><body>
    <h1>Chapitre un</h1>
    <p class="etroit">Voici une phrase avec une lec-<br>ture coupée.</p>
    ${Array.from({ length: 12 }, (_, i) => paragraphe(i + 1)).join('')}
    <h1>Chapitre deux</h1>
    ${Array.from({ length: 6 }, (_, i) => paragraphe(i + 20)).join('')}
    <p>Fin du livre de test.</p></body></html>`);
  const pdf = await page.pdf({
    format: 'A5', outline: true, tagged: true, displayHeaderFooter: true,
    headerTemplate: '<div style="font-size:8px;width:100%;text-align:center">En-tête du livre d’essai</div>',
    footerTemplate: '<div style="font-size:8px;width:100%;text-align:center">Page <span class="pageNumber"></span> sur <span class="totalPages"></span></div>',
    margin: { top: '60px', bottom: '60px', left: '50px', right: '50px' },
  });
  await page.close();
  return pdf;
}

async function pdfScanne(navigateur) {
  const page = await navigateur.newPage();
  const image = fs.readFileSync(path.join(RACINE, 'icons/icone-512.png')).toString('base64');
  await page.setContent(`<html><body style="margin:0"><img src="data:image/png;base64,${image}" style="width:100%"><div style="break-before:page"></div><img src="data:image/png;base64,${image}" style="width:100%"></body></html>`);
  const pdf = await page.pdf({ format: 'A5' });
  await page.close();
  return pdf;
}

// ------------------------------------------------------------------ Phase 4 : autres formats

const LONGUE = 'Les mots passent un à un devant les yeux du lecteur, qui ne bouge plus le regard. ';

/** Texte brut à la manière du projet Gutenberg, encodé en Windows-1252, lignes coupées à 70 caractères. */
function texteGutenberg() {
  const couper = (t) => t.replace(/(.{1,70})(?:\s+|$)/gu, '$1\n').trim();
  const texte = `The Project Gutenberg eBook of Le Voyage en train

Title: Le Voyage en train
Author: Jules Essai

*** START OF THE PROJECT GUTENBERG EBOOK LE VOYAGE EN TRAIN ***




LE VOYAGE EN TRAIN


PREMIÈRE PARTIE


CHAPITRE PREMIER

LA GARE

${couper(`Le train partit à l'heure. Les voyageurs montèrent en silence, le cœur léger. ${LONGUE.repeat(6)}`).replace('voyageurs', 'voya-\ngeurs')}

${couper(`Il faisait beau sur le quai. ${LONGUE.repeat(4)}`)}


CHAPITRE II

${couper(`Le second chapitre commence ici. ${LONGUE.repeat(4)}`)}


DEUXIÈME PARTIE


CHAPITRE III

${couper(`Fin du voyage en train. ${LONGUE.repeat(3)}`)}

*** END OF THE PROJECT GUTENBERG EBOOK LE VOYAGE EN TRAIN ***

This eBook is for the use of anyone anywhere in the United States.
`;
  // Windows-1252 : « œ » est l'octet 0x9C ; le reste est du Latin-1.
  return Buffer.from(texte.replace(/\n/gu, '\r\n').replace(/œ/gu, '\u009c'), 'latin1');
}

/** Page web enregistrée : en-tête, navigation, article, encadré, pied de page. */
function pageHtml() {
  return Buffer.from(`<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><title>La Page du récit — Mon site</title>
<meta property="og:title" content="La Page du récit"><meta name="author" content="Ada Testeur">
<style>body{font-family:serif}</style><script>console.log('script de la page');</script></head>
<body><header><a href="/">Mon site</a> <a href="/connexion">Connexion</a></header>
<nav><ul><li><a href="/">Accueil</a></li><li><a href="/blog">Blog</a></li></ul></nav>
<main><article><h1>La Page du récit</h1>
<p>Chapeau de l’article, avant le premier intertitre.</p>
<h2>Premier intertitre</h2><p>Texte du premier intertitre${'<sup><a href="#n1">1</a></sup>'}. ${LONGUE.repeat(5)}</p>
<h2>Second intertitre</h2><p>Texte du second intertitre. ${LONGUE.repeat(5)}</p>
<h3>Un détail</h3><p>Fin de la page.</p></article>
<aside><p>Publicité de l’encadré.</p></aside></main>
<footer><p>© Mon site — Mentions légales</p></footer></body></html>`);
}

/** Document Word fabriqué à la main (structure d'un vrai .docx). */
async function docx() {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const p = (style, texte) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${texte}</w:t></w:r></w:p>`;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file('word/styles.xml', `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Titre"><w:name w:val="Title"/></w:style>
<w:style w:type="paragraph" w:styleId="Titre1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Titre2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="TM1"><w:name w:val="toc 1"/></w:style></w:styles>`);
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>
${p('Titre', 'Le Mémoire de Word')}
${p('TM1', 'Première partie\t3')}${p('TM1', 'Chapitre A\t3')}
${p('Titre1', 'Première partie')}
${p('Titre2', 'Chapitre A')}
${p(null, `Début du chapitre A. ${LONGUE.repeat(5)}`)}
<w:tbl><w:tr><w:tc>${p(null, 'Cellule du tableau')}</w:tc></w:tr></w:tbl>
<w:p><w:r><w:t xml:space="preserve">Texte </w:t></w:r><w:del><w:r><w:delText>supprimé </w:delText></w:r></w:del><w:r><w:t>conservé.</w:t></w:r></w:p>
${p('Titre2', 'Chapitre B')}
${p(null, `Début du chapitre B. ${LONGUE.repeat(5)}`)}
${p('Titre1', 'Seconde partie')}
${p('Titre2', 'Chapitre C')}
${p(null, `Fin du mémoire. ${LONGUE.repeat(3)}`)}
<w:sectPr/></w:body></w:document>`);
  zip.file('docProps/core.xml', `<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Le Mémoire de Word</dc:title><dc:creator>Ada Testeur</dc:creator></cp:coreProperties>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

/** Livre FB2 : sections imbriquées, notes, couverture (image en base64). */
function fb2() {
  const image = fs.readFileSync(path.join(RACINE, 'icons/icone-192.png')).toString('base64');
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
<description><title-info><genre>prose</genre><author><first-name>Ada</first-name><last-name>Testeur</last-name></author>
<book-title>Le Conte FB2</book-title><coverpage><image l:href="#couverture.png"/></coverpage><lang>fr</lang></title-info></description>
<body><title><p>Le Conte FB2</p></title>
<section><title><p>Première partie</p></title>
<section><title><p>Chapitre 1</p><p>Le départ</p></title><p>Il partit<a l:href="#n1" type="note">[1]</a> à l’aube. ${LONGUE.repeat(5)}</p>
<poem><stanza><v>Un vers,</v><v>un autre vers.</v></stanza></poem></section>
<section><title><p>Chapitre 2</p></title><p>La route fut longue. ${LONGUE.repeat(5)}</p></section></section>
<section><title><p>Seconde partie</p></title>
<section><title><p>Chapitre 3</p></title><p>Fin du conte. ${LONGUE.repeat(3)}</p></section></section></body>
<body name="notes"><section id="n1"><title><p>1</p></title><p>Une note de bas de page.</p></section></body>
<binary id="couverture.png" content-type="image/png">${image}</binary></FictionBook>`);
}

/** Source Markdown commune à pandoc (Word et FB2 « réels »). */
const MARKDOWN = `---
title: Le Récit de pandoc
author: Ada Testeur
---

# Première partie

## Chapitre 1

Début du premier chapitre. ${LONGUE.repeat(5)}

## Chapitre 2

Début du deuxième chapitre. ${LONGUE.repeat(5)}

# Seconde partie

## Chapitre 3

Fin du récit. ${LONGUE.repeat(3)}
`;

const disponible = (commande) => { try { execFileSync(commande, ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } };

/** Fichiers produits par pandoc (docx, fb2), ou {} si pandoc est absent. */
function parPandoc(dossier) {
  if (!disponible('pandoc')) return {};
  const source = path.join(dossier, 'source-pandoc.md');
  fs.writeFileSync(source, MARKDOWN);
  const sortie = {};
  for (const [cle, ext] of [['docxPandoc', 'docx'], ['fb2Pandoc', 'fb2']]) {
    const fichier = path.join(dossier, `recit-pandoc.${ext}`);
    execFileSync('pandoc', [source, '-s', '-o', fichier]);
    sortie[cle] = fichier;
  }
  fs.rmSync(source);
  return sortie;
}

/** Livres Kindle produits par Calibre à partir de l'ePub en parties, ou {} si Calibre est absent. */
function parCalibre(dossier, epubParties) {
  if (!disponible('ebook-convert')) return {};
  const source = path.join(dossier, 'source-calibre.epub');
  fs.writeFileSync(source, epubParties);
  const couverture = path.join(RACINE, 'icons/icone-512.png');
  const sortie = {};
  const convertir = (cle, nom, options) => {
    // Calibre choisit le format d'après l'extension (.mobi ou .azw3) ; le fichier est renommé ensuite.
    const produit = path.join(dossier, `${cle}${path.extname(nom) === '.azw3' ? '.azw3' : '.mobi'}`);
    execFileSync('ebook-convert', [source, produit, '--cover', couverture, ...options], { stdio: 'ignore', env: { ...process.env, QT_QPA_PLATFORM: 'offscreen' } });
    sortie[cle] = path.join(dossier, nom);
    fs.renameSync(produit, sortie[cle]);
  };
  convertir('mobi', 'parties-mobi6.mobi', ['--mobi-file-type', 'old', '--title', 'Le Kindle ancien']);
  convertir('mobiMixte', 'parties-mixte.azw', ['--mobi-file-type', 'both', '--title', 'Le Kindle mixte']);
  convertir('azw3', 'parties.azw3', ['--title', 'Le Kindle AZW3']);
  // Même livre marqué comme chiffré (octets 12-13 de l'en-tête PalmDOC) : refus « DRM ».
  const drm = Buffer.from(fs.readFileSync(sortie.mobi));
  drm.writeUInt16BE(2, drm.readUInt32BE(78) + 12);
  sortie.mobiDrm = path.join(dossier, 'protege.mobi');
  fs.writeFileSync(sortie.mobiDrm, drm);
  fs.rmSync(source);
  return sortie;
}

/** Écrit les livres d'essai dans `dossier` et renvoie leurs chemins. */
async function fabriquerLivres(navigateur, dossier) {
  const fichiers = {
    epub: ['voyage-essai.epub', await epub()],
    epubDrm: ['protege.epub', await epub({ drm: true })],
    epubCorrompu: ['abime.epub', Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(2000, 7)])],
    pdf: ['livre-test.pdf', await pdfTexte(navigateur)],
    pdfScanne: ['scanne.pdf', await pdfScanne(navigateur)],
    pdfCorrompu: ['abime.pdf', Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(3000, 65)])],
    rtf: ['lettre.rtf', Buffer.from('{\\rtf1\\ansi Une lettre au format RTF.}')],
    epubParties: ['parties.epub', await epubParties()],
    pdfParties: ['parties.pdf', await pdfParties(navigateur)],
    txt: ['voyage-en-train.txt', texteGutenberg()],
    html: ['page-du-recit.html', pageHtml()],
    docx: ['memoire.docx', await docx()],
    fb2: ['conte.fb2', fb2()],
    kfx: ['livre.kfx', Buffer.concat([Buffer.from('CONT\u0002\u0000'), Buffer.alloc(500, 3)])],
    doc: ['ancien.doc', Buffer.concat([Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]), Buffer.alloc(500)])],
  };
  const chemins = {};
  for (const [cle, [nom, contenu]] of Object.entries(fichiers)) {
    chemins[cle] = path.join(dossier, nom);
    fs.writeFileSync(chemins[cle], contenu);
  }
  Object.assign(chemins, parPandoc(dossier), parCalibre(dossier, fichiers.epubParties[1]));
  return chemins;
}

module.exports = { fabriquerLivres };
