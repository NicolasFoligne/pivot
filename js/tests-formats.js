// Tests des formats ajoutés en phase 4 (texte, HTML, Word, FB2, Kindle) et de la détection du format.
// Appelé par tests.js ; les fichiers d'essai sont fabriqués ici, en mémoire (aucun livre dans le dépôt).

import { decoderTexte, typeDeTitre, paragraphesTexte, blocsTexte } from './import/texte.js';
import { blocsHtml, extraireHtml } from './import/html.js';
import { lireStyles, paragraphesDocx, blocsDocx, extraireDocx } from './import/docx.js';
import { blocsFb2, extraireFb2, analyserFb2 } from './import/fb2.js';
import { decompresserPalmDoc, tailleEnFin, lireMobi, extraireMobi } from './import/mobi.js';
import { chargerJSZip } from './import/epub.js';
import { detecterFormat } from './import/importer.js';

const utf8 = (s) => new TextEncoder().encode(s);
const octets = (...parties) => {
  const liste = parties.map((p) => (typeof p === 'string' ? utf8(p) : p instanceof Uint8Array ? p : new Uint8Array(p)));
  const sortie = new Uint8Array(liste.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of liste) { sortie.set(p, i); i += p.length; }
  return sortie;
};
const latin1 = (s) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
const u16 = (v) => [(v >> 8) & 0xFF, v & 0xFF];
const u32 = (v) => [(v >>> 24) & 0xFF, (v >>> 16) & 0xFF, (v >>> 8) & 0xFF, v & 0xFF];
const codeErreur = async (f) => { try { await f(); return 'aucune erreur'; } catch (e) { return e.code ?? String(e); } };

// ------------------------------------------------------------------ Fabrique de fichiers MOBI

/**
 * Fichier MOBI minimal. enregistrements : enregistrements de texte (déjà compressés, données de fin comprises).
 * annexes : enregistrements suivants (HUFF, CDIC…). huff : indice de HUFF parmi les annexes.
 */
function fabriquerMobi({ textes, compression = 1, longueurTexte, chiffrement = 0, drapeauxFin = 0, exth = [], nom = 'Livre', annexes = [], huff = null }) {
  const nomOctets = utf8(nom);
  const exthOctets = exth.length ? (() => {
    const entrees = exth.map(([type, valeur]) => { const v = utf8(valeur); return octets(u32(type), u32(v.length + 8), v); });
    const corps = octets(...entrees);
    const taille = 12 + corps.length;
    const bourrage = (4 - (taille % 4)) % 4;
    return octets('EXTH', u32(taille + bourrage), u32(exth.length), corps, new Uint8Array(bourrage));
  })() : new Uint8Array(0);
  const LONGUEUR_MOBI = 264;
  const entete = new Uint8Array(16 + LONGUEUR_MOBI).fill(0);
  const ecrire = (pos, valeurs) => entete.set(valeurs, pos);
  const sans = 0xFFFFFFFF;
  ecrire(0, u16(compression));
  ecrire(4, u32(longueurTexte));
  ecrire(8, u16(textes.length));
  ecrire(10, u16(4096));
  ecrire(12, u16(chiffrement));
  ecrire(16, latin1('MOBI'));
  ecrire(20, u32(LONGUEUR_MOBI));
  ecrire(24, u32(2));
  ecrire(28, u32(65001));
  ecrire(36, u32(6));
  ecrire(84, u32(16 + LONGUEUR_MOBI + exthOctets.length));
  ecrire(88, u32(nomOctets.length));
  ecrire(108, u32(sans));
  ecrire(112, u32(huff === null ? 0 : 1 + textes.length + huff));
  ecrire(116, u32(huff === null ? 0 : annexes.length - huff));
  ecrire(128, u32(exth.length ? 0x40 : 0));
  ecrire(192, u32(sans));
  ecrire(242, u16(drapeauxFin));
  ecrire(244, u32(sans));
  ecrire(248, u32(sans));
  ecrire(252, u32(sans));
  const r0 = octets(entete, exthOctets, nomOctets, new Uint8Array(4));
  const enregistrements = [r0, ...textes, ...annexes];
  const debut = 78 + 8 * enregistrements.length + 2;
  const tete = new Uint8Array(78);
  tete.set(latin1('livre-essai'), 0);
  tete.set(latin1('BOOKMOBI'), 60);
  tete.set(u16(enregistrements.length), 76);
  const liste = [];
  let pos = debut;
  enregistrements.forEach((e, k) => { liste.push(...u32(pos), 0, ...u16(0), k); pos += e.length; });
  return octets(tete, liste.map((x) => x & 0xFF), [0, 0], ...enregistrements);
}

/**
 * Tables HUFF/CDIC pour une liste de phrases : les premières reçoivent des codes de 8 bits
 * (octets 0x10 à 0xFF), les suivantes des codes de 16 bits (octet de tête 0x00 à 0x0F).
 * phrases : [{ octets, brut }]. Renvoie { huff, cdic, code(r) → octets du code }.
 */
function tablesHuffman(phrases) {
  const courtes = Math.min(phrases.length, 0xF0);
  const longues = phrases.length - courtes;
  // Code court b = 0x10 + r ; r = max − b ⇒ max = b + r.
  const dict1 = [];
  for (let b = 0; b < 256; b++) {
    if (b < 0x10) dict1.push((0 << 8) | 9);                       // non terminal : codes de 16 bits
    else dict1.push(((b + (b - 0x10)) << 8) | 0x80 | 8);
  }
  // Codes longs : c = k (0…longues−1), r = M − c avec M = courtes + longues − 1.
  const dict2 = [];
  for (let l = 1; l <= 32; l++) {
    if (l === 16) dict2.push(0, courtes + longues - 1);
    else if (l > 8 && l < 16) dict2.push(2 ** l, 0);             // longueur inutilisée : jamais choisie
    else dict2.push(0, 0);
  }
  // En-tête de 24 octets : « HUFF », longueur, position de dict1, position de dict2, 8 octets libres.
  const huff = octets('HUFF', u32(24), u32(24), u32(24 + 1024), new Uint8Array(8), ...dict1.map(u32), ...dict2.map(u32));
  const offsets = [];
  const donnees = [];
  let pos = 2 * phrases.length;
  for (const p of phrases) {
    offsets.push(...u16(pos));
    donnees.push(octets(u16(p.octets.length | (p.brut ? 0x8000 : 0)), p.octets));
    pos += 2 + p.octets.length;
  }
  const cdic = octets('CDIC', u32(16), u32(phrases.length), u32(Math.ceil(Math.log2(phrases.length + 1))), offsets, ...donnees);
  const code = (r) => (r < courtes ? [0x10 + r] : u16(courtes + longues - 1 - r));
  return { huff, cdic, code };
}

// ------------------------------------------------------------------ Tests

export async function testsFormats(section, cas) {
  // ----- Texte
  section('Format texte (.txt)');
  cas('encodage : UTF-8', decoderTexte(utf8('café')), 'café');
  cas('encodage : Windows-1252 (Latin-1)', decoderTexte(latin1('caf\u00e9 \u009c')), 'café œ');
  cas('encodage : UTF-16 avec BOM', decoderTexte(new Uint8Array([0xFF, 0xFE, 0x61, 0, 0xE9, 0])), 'aé');
  cas('encodage : UTF-8 avec BOM', decoderTexte(new Uint8Array([0xEF, 0xBB, 0xBF, 0x63, 0xC3, 0xA9])), 'cé');
  cas('titres reconnus', ['Chapitre 1', 'CHAPITRE PREMIER', 'XII', 'Prologue', 'Première partie', 'Livre II'].map(typeDeTitre), [2, 2, 2, 2, 1, 1]);
  cas('phrases ordinaires : pas des titres', ['Il était une fois.', 'Chapitre 1, dit-il,', 'Livre ouvert sur la table, il lisait.'].map(typeDeTitre), [0, 0, 0]);
  cas('paragraphes : lignes vides, lignes coupées recollées',
    paragraphesTexte('Le train partit. Les voya-\ngeurs montèrent\nen silence.\n\nIl faisait beau.'),
    ['Le train partit. Les voyageurs montèrent en silence.', 'Il faisait beau.']);
  cas('paragraphes : retraits de première ligne',
    paragraphesTexte('    Premier paragraphe qui\ncontinue ici.\n    Second paragraphe\nqui continue.\n    Troisième.'),
    ['Premier paragraphe qui continue ici.', 'Second paragraphe qui continue.', 'Troisième.']);
  cas('paragraphes : une ligne = un paragraphe', paragraphesTexte('Ligne un.\nLigne deux.\nLigne trois.'), ['Ligne un.', 'Ligne deux.', 'Ligne trois.']);
  {
    const livre = blocsTexte(`The Project Gutenberg eBook of Le Voyage\r\n\r\nTitle: Le Voyage\r\nAuthor: Jules Essai\r\n\r\n`
      + `*** START OF THE PROJECT GUTENBERG EBOOK LE VOYAGE ***\r\n\r\nLE VOYAGE\r\n\r\nPREMIÈRE PARTIE\r\n\r\nCHAPITRE PREMIER\r\n\r\nLA GARE\r\n\r\n`
      + `Le train partit à l'heure.\r\n\r\nCHAPITRE II\r\n\r\nLe second chapitre.\r\n\r\nDEUXIÈME PARTIE\r\n\r\nChapitre 3. La mer\r\n\r\nFin.\r\n\r\n`
      + `*** END OF THE PROJECT GUTENBERG EBOOK LE VOYAGE ***\r\n\r\nLicence du projet.`);
    cas('Gutenberg : titre, auteur, licence retirée, parties et chapitres', livre, {
      titre: 'Le Voyage', auteur: 'Jules Essai', blocs: [
        { titre: 'PREMIÈRE PARTIE', paragraphes: [] },
        { titre: 'CHAPITRE PREMIER — LA GARE', paragraphes: ["Le train partit à l'heure."], niveau: 2 },
        { titre: 'CHAPITRE II', paragraphes: ['Le second chapitre.'], niveau: 2 },
        { titre: 'DEUXIÈME PARTIE', paragraphes: [] },
        { titre: 'Chapitre 3. La mer', paragraphes: ['Fin.'], niveau: 2 },
      ],
    });
  }
  cas('texte sans chapitres : un seul bloc', blocsTexte('Un.\n\nDeux.').blocs, [{ titre: null, paragraphes: ['Un.', 'Deux.'] }]);

  // ----- HTML
  section('Format HTML');
  {
    const page = `<!DOCTYPE html><html><head><meta charset="windows-1252"><title>Titre de l'onglet</title>
<meta property="og:title" content="Le Récit"><meta name="author" content="Ada Testeur"></head><body>
<header><a href="index.html">Mon site</a></header><nav><ul><li><a href="accueil.html">Accueil</a></li></ul></nav>
<article><h1>Le Récit</h1><p>Introduction.</p><h2>Partie A</h2><h3>Chapitre 1</h3><p>Texte un<sup><a href="#n1">1</a></sup>.</p>
<h3>Chapitre 2</h3><p>Texte deux.</p><h4>Détail</h4><p>Sous-section.</p><script>var x = 1;</script>
<table><tr><td>Cellule</td></tr></table></article><aside>Publicité</aside><footer>© Site</footer></body></html>`;
    const r = await extraireHtml(latin1(page));
    cas('page web : article seul, titres sur deux niveaux, h1 = titre du livre', r, {
      titre: 'Le Récit', auteur: 'Ada Testeur', couverture: null, blocs: [
        { titre: null, paragraphes: ['Introduction.'] },
        { titre: 'Partie A', paragraphes: [] },
        { titre: 'Chapitre 1', paragraphes: ['Texte un.'], niveau: 2 },
        { titre: 'Chapitre 2', paragraphes: ['Texte deux.', 'Détail', 'Sous-section.'], niveau: 2 },
      ],
    });
    const doc = new DOMParser().parseFromString('<body><h2>Un</h2><p>A.</p><h2>Deux</h2><p>B.</p></body>', 'text/html');
    cas('intertitres d’un seul niveau', blocsHtml(doc).blocs, [{ titre: 'Un', paragraphes: ['A.'] }, { titre: 'Deux', paragraphes: ['B.'] }]);
    const sommaire = new DOMParser().parseFromString('<body><h2>Un</h2><p>A.</p><p><b>Table of Contents</b></p><ul><li><a href="#a">Un</a><ul><li><a href="#b">Sous</a></li></ul></li><li><a href="#c">Deux</a></li></ul><p>Fin.</p></body>', 'text/html');
    cas('sommaire intégré : liste de liens et son titre ignorés', blocsHtml(sommaire).blocs, [{ titre: 'Un', paragraphes: ['A.', 'Fin.'] }]);
  }

  // ----- Word
  section('Format Word (.docx)');
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const styles = `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}>
<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Titre"><w:name w:val="Title"/></w:style>
<w:style w:type="paragraph" w:styleId="Titre1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Titre2"><w:name w:val="heading 2"/></w:style>
<w:style w:type="paragraph" w:styleId="MonChapitre"><w:name w:val="Mon chapitre"/><w:basedOn w:val="Titre2"/></w:style>
<w:style w:type="paragraph" w:styleId="Titre3"><w:name w:val="heading 3"/></w:style>
<w:style w:type="paragraph" w:styleId="TM1"><w:name w:val="toc 1"/></w:style>
<w:style w:type="paragraph" w:styleId="Lgende"><w:name w:val="caption"/></w:style></w:styles>`;
  const p = (style, contenu) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${contenu}</w:p>`;
  const r = (t) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
  const documentXml = `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>
${p('Titre', r('Mon roman'))}
${p('TM1', r('Première partie ........ 1'))}
${p(null, r('Avant-propos du roman.'))}
${p('Titre1', r('Première partie'))}
${p('MonChapitre', r('Chapitre 1'))}
${p(null, `${r('Il était')}<w:r><w:tab/></w:r>${r('une')}<w:del><w:r><w:delText>supprimé</w:delText></w:r></w:del><w:ins><w:r><w:t xml:space="preserve"> fois</w:t></w:r></w:ins>${r('.')}<w:r><w:footnoteReference w:id="1"/></w:r>`)}
${p(null, `<w:hyperlink><w:r><w:t>Lien</w:t></w:r></w:hyperlink><w:r><w:br/></w:r>${r('à la ligne.')}<w:r><w:rPr><w:vanish/></w:rPr><w:t>caché</w:t></w:r>`)}
${p(null, `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r('Champ')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`)}
<w:tbl><w:tr><w:tc>${p(null, r('Cellule'))}</w:tc></w:tr></w:tbl>
${p('Lgende', r('Figure 1 : légende'))}
${p('Titre3', r('Sous-titre profond'))}
${p(null, r('Suite.'))}
<w:p><w:pPr><w:outlineLvl w:val="1"/></w:pPr>${r('Chapitre 2')}</w:p>
${p(null, `<w:r><w:drawing><w:t>image</w:t></w:drawing></w:r>${r('Fin.')}`)}
<w:sectPr/></w:body></w:document>`;
  {
    const lire = (t) => new DOMParser().parseFromString(t, 'application/xml');
    const st = lireStyles(lire(styles));
    cas('styles : titres par nom, outlineLvl, héritage (basedOn)',
      ['Titre1', 'Titre2', 'MonChapitre', 'Titre3', 'Normal'].map((id) => st.get(id).niveau), [1, 2, 2, 3, null]);
    const corps = lire(documentXml).getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'body')[0];
    cas('document : titre, parties, chapitres ; table des matières, tableau, légende, texte supprimé ou masqué ignorés',
      blocsDocx(paragraphesDocx(corps, st)), {
        titre: 'Mon roman',
        blocs: [
          { titre: null, paragraphes: ['Avant-propos du roman.'] },
          { titre: 'Première partie', paragraphes: [] },
          { titre: 'Chapitre 1', paragraphes: ['Il était une fois.', 'Lien à la ligne.', 'Champ', 'Sous-titre profond', 'Suite.'], niveau: 2 },
          { titre: 'Chapitre 2', paragraphes: ['Fin.'], niveau: 2 },
        ],
      });
    const JSZip = await chargerJSZip();
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types/>');
    zip.file('word/document.xml', documentXml);
    zip.file('word/styles.xml', styles);
    zip.file('docProps/core.xml', `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Microsoft Word - Roman.docx</dc:title><dc:creator>Ada Testeur</dc:creator></cp:coreProperties>`);
    const fichier = await zip.generateAsync({ type: 'uint8array' });
    const x = await extraireDocx(fichier);
    cas('fichier .docx complet : métadonnées et chapitres', [x.titre, x.auteur, x.blocs.map((b) => b.titre)], ['Roman', 'Ada Testeur', [null, 'Première partie', 'Chapitre 1', 'Chapitre 2']]);
    cas('format : .docx détecté', detecterFormat('roman.docx', fichier), 'docx');
    cas('fichier .docx sans document → illisible', await codeErreur(async () => {
      const z = new JSZip(); z.file('autre.xml', '<a/>');
      await extraireDocx(await z.generateAsync({ type: 'uint8array' }));
    }), 'corrompu');
  }

  // ----- FB2
  section('Format FB2');
  {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const fb2 = `<?xml version="1.0" encoding="ISO-8859-1"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
<description><title-info><author><first-name>Ada</first-name><last-name>Testeur</last-name></author>
<book-title>Le Conte</book-title><coverpage><image l:href="#couv.png"/></coverpage></title-info></description>
<body><title><p>Le Conte</p></title><epigraph><p>Une épigraphe.</p><text-author>Un sage</text-author></epigraph>
<section><title><p>Première partie</p></title>
  <section><title><p>Chapitre 1</p><p>Le départ</p></title><p>Il partit<a l:href="#n1" type="note">[1]</a> tôt.</p><empty-line/>
    <section><title><p>Scène</p></title><p>Détail.</p></section>
    <poem><title><p>Chanson</p></title><stanza><v>Vers un,</v><v>vers deux.</v></stanza></poem>
    <image l:href="#img"/><table><tr><td>Cellule</td></tr></table><subtitle>* * *</subtitle><cite><p>Citation.</p></cite></section>
  <section><title><p>Chapitre 2</p></title><p>Fin &amp; suite.</p></section>
</section></body>
<body name="notes"><section id="n1"><title><p>1</p></title><p>Une note.</p></section></body>
<binary id="couv.png" content-type="image/png">${png}</binary></FictionBook>`;
    const fichier = latin1(fb2);
    const x = await extraireFb2(fichier);
    cas('FB2 : métadonnées, couverture, parties et chapitres, notes ignorées', [x.titre, x.auteur, x.couverture?.startsWith('data:image/jpeg'), x.blocs], [
      'Le Conte', 'Ada Testeur', true, [
        { titre: null, paragraphes: ['Une épigraphe.', 'Un sage'] },
        { titre: 'Première partie', paragraphes: [] },
        { titre: 'Chapitre 1 — Le départ', paragraphes: ['Il partit tôt.', 'Scène', 'Détail.', 'Chanson', 'Vers un,', 'vers deux.', '* * *', 'Citation.'], niveau: 2 },
        { titre: 'Chapitre 2', paragraphes: ['Fin & suite.'], niveau: 2 },
      ]]);
    const simple = analyserFb2('<FictionBook><body><section><title><p>Un</p></title><p>A &nbsp;B & C</p></section><section><title><p>Deux</p></title><p>D.</p></section></body></FictionBook>');
    cas('FB2 mal formé (« & » isolé, entité HTML) : corrigé ; un seul niveau',
      blocsFb2(simple.getElementsByTagName('body')[0]), [{ titre: 'Un', paragraphes: ['A B & C'] }, { titre: 'Deux', paragraphes: ['D.'] }]);
    cas('format : FB2 détecté', detecterFormat('conte.fb2', fichier), 'fb2');
    const JSZip = await chargerJSZip();
    const zip = new JSZip();
    zip.file('conte.fb2', fichier);
    const fbz = await zip.generateAsync({ type: 'uint8array' });
    cas('FB2 compressé (.fb2.zip) : détecté et lu', [detecterFormat('conte.fb2.zip', fbz), (await extraireFb2(fbz)).titre], ['fb2', 'Le Conte']);
  }

  // ----- Kindle
  section('Format Kindle (MOBI, AZW, AZW3)');
  {
    // PalmDOC : littéraux, « espace + lettre », référence arrière, échappement d'octets.
    const compresse = [0x4C, 0x65, 0x80 ^ 0x63, 0x68, 0x61, 0x74, 0x2E, 0x80 ^ 0x4C, 0x65, 0x80, 0x4B, 0x02, 0xC3, 0xA9];
    cas('décompression PalmDOC', new TextDecoder().decode(decompresserPalmDoc(new Uint8Array(compresse))), 'Le chat. Le chat.é');
    cas('données de fin d’enregistrement (multioctet + entrée)', tailleEnFin(new Uint8Array([0x61, 0x62, 0xA9, 0x01, 0x7, 0x7, 0x83]), 0b11), 5);

    const html1 = '<html><head><guide><reference type="toc" title="Sommaire" filepos=0000000XXX /></guide></head><body>';
    const sommaire = '<p>Sommaire</p><p><a filepos=0000000100>Chapitre 1</a></p><p><a filepos=0000000200>Chapitre 2</a></p><mbp:pagebreak/>';
    let html = `${html1}${sommaire}<h2>Chapitre 1</h2><p>Premier caf`;
    html = html.replace('XXX', String(utf8(html1).length).padStart(3, '0'));
    const suite = 'é du matin.</p><mbp:pagebreak/><h2>Chapitre 2</h2><p>Il pleut.</p></body></html>';
    const a = utf8(html), b = utf8(suite);
    // Deux enregistrements de texte (le mot « café » est à cheval), chacun suivi d'un octet multioctet et d'une entrée de fin.
    const t1 = octets(a, [0x00], [0x7, 0x7, 0x83]);
    const t2 = octets(b, [0x00], [0x81]);
    const mobi = fabriquerMobi({
      textes: [t1, t2], longueurTexte: a.length + b.length, drapeauxFin: 0b11, nom: 'Nom interne',
      exth: [[100, 'Ada Testeur'], [503, 'Le Livre Kindle']],
    });
    const lu = lireMobi(mobi);
    cas('MOBI : titre (EXTH 503), auteur (EXTH 100), texte réassemblé', [lu.titre, lu.auteur, lu.html.includes('Premier café du matin.')], ['Le Livre Kindle', 'Ada Testeur', true]);
    const x = await extraireMobi(mobi);
    cas('MOBI : page de sommaire retirée, chapitres par intertitres', x.blocs, [
      { titre: 'Chapitre 1', paragraphes: ['Premier café du matin.'] },
      { titre: 'Chapitre 2', paragraphes: ['Il pleut.'] },
    ]);
    cas('format : MOBI détecté (signature BOOKMOBI)', detecterFormat('livre.azw3', mobi), 'mobi');
    cas('MOBI chiffré (DRM) → refusé', await codeErreur(() => extraireMobi(fabriquerMobi({ textes: [utf8('<p>x</p>')], longueurTexte: 8, chiffrement: 2 }))), 'drm');
    cas('MOBI à la compression inconnue → illisible', await codeErreur(() => extraireMobi(fabriquerMobi({ textes: [utf8('<p>x</p>')], longueurTexte: 8, compression: 9 }))), 'corrompu');

    // HUFF/CDIC : phrases littérales, une phrase elle-même compressée, codes de 8 et de 16 bits.
    const phrases = ['<p>', '</p>', 'Bonjour', ' ', 'le monde', '.'].map((t) => ({ octets: utf8(t), brut: true }));
    for (let k = 0; k < 250; k++) phrases.push({ octets: utf8(`[${k}]`), brut: true });   // remplissage : force des codes de 16 bits
    phrases.push({ octets: utf8(' Au revoir'), brut: true });                           // indice 256 : code de 16 bits
    const premiere = tablesHuffman(phrases);
    // Phrase 257 : « <p>Bonjour » compressée (suite de codes), décompressée à la demande.
    phrases.push({ octets: new Uint8Array([...premiere.code(0), ...premiere.code(2)]), brut: false });
    const { huff, cdic, code } = tablesHuffman(phrases);
    const suiteCodes = [257, 3, 4, 5, 256, 5, 1].flatMap(code);
    const texteHuff = new Uint8Array(suiteCodes);
    const mobiHuff = fabriquerMobi({ textes: [texteHuff], compression: 17480, longueurTexte: 100, annexes: [huff, cdic], huff: 0 });
    cas('décompression HUFF/CDIC (codes de 8 et 16 bits, phrase récursive)', lireMobi(mobiHuff).html, '<p>Bonjour le monde. Au revoir.</p>');
  }

  // ----- Détection du format
  section('Détection du format');
  const zipAvec = async (fichiers) => {
    const JSZip = await chargerJSZip();
    const z = new JSZip();
    for (const [nom, contenu] of fichiers) z.file(nom, contenu, { compression: 'STORE' });
    return z.generateAsync({ type: 'uint8array' });
  };
  cas('ePub (fichier mimetype en tête)', detecterFormat('livre.zip', await zipAvec([['mimetype', 'application/epub+zip'], ['META-INF/container.xml', '<c/>']])), 'epub');
  cas('OpenDocument (.odt) → non pris en charge', detecterFormat('texte.odt', await zipAvec([['mimetype', 'application/vnd.oasis.opendocument.text']])), 'inconnu');
  const pdb = (type) => octets(new Uint8Array(60), latin1(type), new Uint8Array(40));
  cas('ancien PalmDOC (TEXtREAd) → Kindle', detecterFormat('livre.prc', pdb('TEXtREAd')), 'mobi');
  cas('Kindle KFX → message dédié', detecterFormat('livre.azw', latin1('CONT\u0002\u0000junk')), 'kfx');
  cas('KFX protégé (DRMION) → message dédié', detecterFormat('livre.kfx', latin1('\u00eaDRMION\u00ee....')), 'kfx');
  const ole = latin1('\u00d0\u00cf\u0011\u00e0\u00a1\u00b1\u001a\u00e1');
  cas('ancien Word (.doc) → message dédié', detecterFormat('lettre.doc', ole), 'doc');
  cas('Word chiffré (.docx protégé) → mot de passe', detecterFormat('secret.docx', ole), 'mot-de-passe');
  cas('RTF → non pris en charge', detecterFormat('lettre.rtf', latin1('{\\rtf1\\ansi bonjour}')), 'inconnu');
  cas('HTML par la signature', detecterFormat('page', utf8('<!DOCTYPE html><html><body>x</body></html>')), 'html');
  cas('HTML par l’extension', detecterFormat('page.htm', utf8('<p>x</p>')), 'html');
  cas('texte par l’extension', detecterFormat('notes.txt', utf8('bonjour')), 'txt');
  cas('.mobi qui n’en est pas un → illisible', detecterFormat('livre.mobi', utf8('bonjour')), 'corrompu');
  cas('image → non pris en charge', detecterFormat('photo.jpg', new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0])), 'inconnu');
}
