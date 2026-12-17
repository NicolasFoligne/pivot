// Fabrique des livres d'essai dans un dossier TEMPORAIRE (jamais dans le dépôt, qui est public) :
// ePub correct, ePub protégé par DRM, ePub corrompu, PDF texte (en-têtes, pieds de page, signets,
// mot coupé), PDF scanné (une image sans texte), PDF corrompu ; ePub et PDF en parties et chapitres
// (table des matières et signets sur deux niveaux).
// Utilisé par outils/verifier.cjs.

const fs = require('fs');
const path = require('path');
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

/** Écrit les livres d'essai dans `dossier` et renvoie leurs chemins. */
async function fabriquerLivres(navigateur, dossier) {
  const fichiers = {
    epub: ['voyage-essai.epub', await epub()],
    epubDrm: ['protege.epub', await epub({ drm: true })],
    epubCorrompu: ['abime.epub', Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(2000, 7)])],
    pdf: ['livre-test.pdf', await pdfTexte(navigateur)],
    pdfScanne: ['scanne.pdf', await pdfScanne(navigateur)],
    pdfCorrompu: ['abime.pdf', Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(3000, 65)])],
    texte: ['notes.txt', Buffer.from('Un simple fichier texte.')],
    epubParties: ['parties.epub', await epubParties()],
    pdfParties: ['parties.pdf', await pdfParties(navigateur)],
  };
  const chemins = {};
  for (const [cle, [nom, contenu]] of Object.entries(fichiers)) {
    chemins[cle] = path.join(dossier, nom);
    fs.writeFileSync(chemins[cle], contenu);
  }
  return chemins;
}

module.exports = { fabriquerLivres };
