// Livres Kindle sans DRM : MOBI (Mobipocket, « MOBI 6 »), AZW, PRC et AZW3 (KF8).
//
// Un fichier MOBI est une base Palm (PDB) : un en-tête puis des enregistrements.
// L'enregistrement 0 porte l'en-tête PalmDOC (compression, chiffrement), l'en-tête MOBI
// (encodage, index utiles) et les métadonnées EXTH (titre, auteur, couverture). Les
// enregistrements suivants contiennent le texte HTML, compressé en PalmDOC (LZ77) ou en
// HUFF/CDIC (Huffman), puis les images et les index (table des matières NCX).
//
// Fichier « mixte » (MOBI 6 + KF8) : on lit la partie MOBI 6, au HTML simple. Fichier KF8 seul
// (AZW3) : chaque fichier XHTML du livre est stocké en « squelette » suivi de ses « fragments » ;
// on les réassemble (index SKEL et FRAG) pour retrouver le texte et les positions de la table.
// La table des matières vient de l'index NCX (positions dans le texte, sur deux niveaux) ;
// à défaut, des intertitres h1–h3.
//
// Le décodage binaire est pur (testé dans tests.html) ; extraireMobi() utilise DOMParser.

import { ErreurImport } from './erreurs.js';

const lire16 = (o, i) => (o[i] << 8) | o[i + 1];
const lire32 = (o, i) => ((o[i] << 24) | (o[i + 1] << 16) | (o[i + 2] << 8) | o[i + 3]) >>> 0;
const ascii = (o, debut, fin) => String.fromCharCode(...o.subarray(debut, fin));

/** Enregistrements d'une base Palm : [{ debut, fin }]. */
export function enregistrementsPdb(o) {
  if (o.length < 78) throw new ErreurImport('corrompu');
  const n = lire16(o, 76);
  const liste = [];
  for (let k = 0; k < n; k++) {
    const debut = lire32(o, 78 + 8 * k);
    const fin = k + 1 < n ? lire32(o, 78 + 8 * (k + 1)) : o.length;
    if (debut > o.length || fin > o.length || fin < debut) throw new ErreurImport('corrompu');
    liste.push({ debut, fin });
  }
  return liste;
}

export const estMobi = (o) => o.length > 68 && ['BOOKMOBI', 'TEXtREAd'].includes(ascii(o, 60, 68));

/** Décompression PalmDOC (LZ77 simple). */
export function decompresserPalmDoc(donnees) {
  const sortie = new Uint8Array(Math.max(4096, donnees.length * 8));
  let n = 0;
  let tampon = sortie;
  const ecrire = (b) => {
    if (n >= tampon.length) { const t = new Uint8Array(tampon.length * 2); t.set(tampon); tampon = t; }
    tampon[n++] = b;
  };
  for (let i = 0; i < donnees.length;) {
    const c = donnees[i++];
    if (c >= 1 && c <= 8) {
      for (let k = 0; k < c && i < donnees.length; k++) ecrire(donnees[i++]);
    } else if (c < 0x80) {
      ecrire(c);
    } else if (c >= 0xC0) {
      ecrire(0x20); ecrire(c ^ 0x80);
    } else if (i < donnees.length) {
      const v = (c << 8) | donnees[i++];
      const distance = (v >> 3) & 0x7FF;
      const longueur = (v & 7) + 3;
      if (distance === 0 || distance > n) continue;          // référence invalide : ignorée
      for (let k = 0; k < longueur; k++) ecrire(tampon[n - distance]);
    }
  }
  return tampon.slice(0, n);
}

/**
 * Décompression HUFF/CDIC (Mobipocket) : un enregistrement HUFF (tables de codes) et des
 * enregistrements CDIC (dictionnaire de « phrases », elles-mêmes compressées ou non).
 */
export class DecodeurHuffman {
  constructor(huff, cdics) {
    if (ascii(huff, 0, 4) !== 'HUFF') throw new ErreurImport('corrompu');
    const off1 = lire32(huff, 8);
    const off2 = lire32(huff, 12);
    this.dict1 = [];
    for (let k = 0; k < 256; k++) {
      const v = lire32(huff, off1 + 4 * k);
      const longueur = v & 0x1F;
      const terminal = (v & 0x80) !== 0;
      const max = Math.floor(v / 256);
      this.dict1.push([longueur, terminal, (max + 1) * 2 ** (32 - longueur) - 1]);
    }
    this.min = [0];
    this.max = [0];
    for (let l = 1; l <= 32; l++) {
      this.min.push(lire32(huff, off2 + 8 * (l - 1)) * 2 ** (32 - l));
      this.max.push((lire32(huff, off2 + 8 * (l - 1) + 4) + 1) * 2 ** (32 - l) - 1);
    }
    this.phrases = [];
    for (const cdic of cdics) {
      if (ascii(cdic, 0, 4) !== 'CDIC') throw new ErreurImport('corrompu');
      const total = lire32(cdic, 8);
      const bits = lire32(cdic, 12);
      const n = Math.min(2 ** bits, total - this.phrases.length);
      for (let k = 0; k < n; k++) {
        const off = lire16(cdic, 16 + 2 * k);
        const entete = lire16(cdic, 16 + off);
        this.phrases.push({ octets: cdic.subarray(18 + off, 18 + off + (entete & 0x7FFF)), brut: (entete & 0x8000) !== 0 });
      }
    }
  }

  decompresser(donnees, profondeur = 0) {
    if (profondeur > 32) throw new ErreurImport('corrompu');
    const d = new Uint8Array(donnees.length + 8);
    d.set(donnees);
    const morceaux = [];
    let taille = 0;
    let restants = donnees.length * 8;
    let pos = 0;
    let hi = lire32(d, 0), lo = lire32(d, 4);   // fenêtre de 64 bits
    let n = 32;
    for (;;) {
      if (n <= 0) {
        pos += 4;
        hi = lire32(d, pos); lo = lire32(d, pos + 4);
        n += 32;
      }
      const code = n === 32 ? hi : ((hi << (32 - n)) | (lo >>> n)) >>> 0;
      let [longueur, terminal, max] = this.dict1[code >>> 24];
      if (!terminal) {
        while (longueur < 32 && code < this.min[longueur]) longueur++;
        max = this.max[longueur];
      }
      n -= longueur;
      restants -= longueur;
      if (restants < 0) break;
      const r = Math.floor((max - code) / 2 ** (32 - longueur));
      const phrase = this.phrases[r];
      if (!phrase) throw new ErreurImport('corrompu');
      if (!phrase.brut) {
        phrase.octets = this.decompresser(phrase.octets, profondeur + 1);
        phrase.brut = true;
      }
      morceaux.push(phrase.octets);
      taille += phrase.octets.length;
    }
    const sortie = new Uint8Array(taille);
    let k = 0;
    for (const m of morceaux) { sortie.set(m, k); k += m.length; }
    return sortie;
  }
}

/** Taille des données ajoutées en fin d'enregistrement de texte (« trailing entries »). */
export function tailleEnFin(donnees, drapeaux) {
  let total = 0;
  const entree = (fin) => {
    let resultat = 0, decalage = 0;
    for (let i = fin - 1; i >= 0; i--) {
      const v = donnees[i];
      resultat |= (v & 0x7F) << decalage;
      decalage += 7;
      if ((v & 0x80) || decalage >= 28) break;
    }
    return resultat;
  };
  for (let f = drapeaux >> 1; f; f >>= 1) if (f & 1) total += entree(donnees.length - total);
  if (drapeaux & 1) total += (donnees[donnees.length - total - 1] & 0x3) + 1;
  return Math.min(total, donnees.length);
}

/** En-têtes PalmDOC, MOBI et EXTH de l'enregistrement 0. */
export function lireEntete(o, enr) {
  const r0 = o.subarray(enr[0].debut, enr[0].fin);
  const entete = {
    compression: lire16(r0, 0),
    longueurTexte: lire32(r0, 4),
    nbTexte: lire16(r0, 8),
    chiffrement: lire16(r0, 12),
    exth: new Map(),
  };
  if (ascii(r0, 16, 20) !== 'MOBI') return { ...entete, mobi: false };   // PalmDOC simple (TEXtREAd)
  const longueur = lire32(r0, 20);
  const champ = (offset) => (16 + longueur >= offset + 4 ? lire32(r0, offset) : 0xFFFFFFFF);
  Object.assign(entete, {
    mobi: true,
    encodage: lire32(r0, 28),
    version: lire32(r0, 36),
    nomDebut: lire32(r0, 84),
    nomLongueur: lire32(r0, 88),
    premiereImage: champ(108),
    huffDebut: champ(112),
    huffNombre: champ(116),
    drapeauxExth: champ(128),
    fdst: champ(192),
    drapeauxFin: 16 + longueur >= 244 ? lire16(r0, 242) : 0,
    ncx: champ(244),
    fragments: champ(248),
    squelettes: champ(252),
  });
  if (entete.drapeauxExth !== 0xFFFFFFFF && (entete.drapeauxExth & 0x40)) {
    const debut = 16 + longueur;
    if (ascii(r0, debut, debut + 4) === 'EXTH') {
      const nb = lire32(r0, debut + 8);
      let p = debut + 12;
      for (let k = 0; k < nb && p + 8 <= r0.length; k++) {
        const type = lire32(r0, p);
        const taille = lire32(r0, p + 4);
        if (taille < 8) break;
        if (!entete.exth.has(type)) entete.exth.set(type, []);
        entete.exth.get(type).push(r0.subarray(p + 8, p + taille));
        p += taille;
      }
    }
  }
  return entete;
}

// ------------------------------------------------------------------ Index (NCX)

function valeurVariable(o, i) {
  let valeur = 0, lus = 0;
  for (;;) {
    const v = o[i + lus++];
    valeur = (valeur << 7) | (v & 0x7F);
    if (v & 0x80 || i + lus >= o.length) return [lus, valeur];
  }
}

const nbBits = (x) => { let n = 0; for (; x; x >>= 1) n += x & 1; return n; };

function teteIndx(d) {
  if (ascii(d, 0, 4) !== 'INDX') throw new Error('INDX attendu');
  return { longueur: lire32(d, 4), debut: lire32(d, 20), nombre: lire32(d, 24), nbCtoc: lire32(d, 52) };
}

/** Lit un index Mobipocket : [{ texte, balises: { n° → [valeurs] } }] et ses chaînes (CTOC). */
export function lireIndex(o, enr, premier) {
  const d0 = o.subarray(enr[premier].debut, enr[premier].fin);
  const tete = teteIndx(d0);
  const chaines = new Map();
  for (let j = 0; j < tete.nbCtoc; j++) {
    const c = o.subarray(enr[premier + tete.nombre + 1 + j].debut, enr[premier + tete.nombre + 1 + j].fin);
    for (let p = 0; p < c.length && c[p] !== 0;) {
      const [lus, longueur] = valeurVariable(c, p);
      chaines.set(j * 0x10000 + p, c.subarray(p + lus, p + lus + longueur));
      p += lus + longueur;
    }
  }
  // Table des balises (TAGX)
  let octetsControle = 0;
  const balises = [];
  const t = tete.longueur;
  if (ascii(d0, t, t + 4) === 'TAGX') {
    const fin = lire32(d0, t + 4);
    octetsControle = lire32(d0, t + 8);
    for (let i = 12; i < fin; i += 4) balises.push([d0[t + i], d0[t + i + 1], d0[t + i + 2], d0[t + i + 3]]);
  }
  const entrees = [];
  for (let k = premier + 1; k <= premier + tete.nombre; k++) {
    const d = o.subarray(enr[k].debut, enr[k].fin);
    const h = teteIndx(d);
    const positions = [];
    for (let j = 0; j < h.nombre; j++) positions.push(lire16(d, h.debut + 4 + 2 * j));
    positions.push(h.debut);
    for (let j = 0; j < h.nombre; j++) {
      const debut = positions[j];
      const lg = d[debut];
      const texte = ascii(d, debut + 1, debut + 1 + lg);
      entrees.push({ texte, balises: lireBalises(d, debut + 1 + lg, octetsControle, balises) });
    }
  }
  return { entrees, chaines };
}

function lireBalises(d, debut, octetsControle, table) {
  const trouvees = [];
  let controle = 0;
  let p = debut + octetsControle;
  for (const [balise, parEntree, masque, fin] of table) {
    if (fin === 1) { controle++; continue; }
    const octet = d[debut + controle];
    let valeur = octet & masque;
    if (!valeur) continue;
    if (valeur === masque) {
      if (nbBits(masque) > 1) {
        const [lus, v] = valeurVariable(d, p);
        p += lus;
        trouvees.push([balise, null, v, parEntree]);
      } else {
        trouvees.push([balise, 1, null, parEntree]);
      }
    } else {
      let m = masque;
      while (!(m & 1)) { m >>= 1; valeur >>= 1; }
      trouvees.push([balise, valeur, null, parEntree]);
    }
  }
  const resultat = {};
  for (const [balise, nombre, octets, parEntree] of trouvees) {
    const valeurs = [];
    if (nombre !== null) {
      for (let k = 0; k < nombre * parEntree; k++) { const [lus, v] = valeurVariable(d, p); p += lus; valeurs.push(v); }
    } else {
      for (let lus = 0; lus < octets;) { const [l, v] = valeurVariable(d, p); p += l; lus += l; valeurs.push(v); }
    }
    resultat[balise] = valeurs;
  }
  return resultat;
}

/**
 * Table des matières (index NCX) : [{ titre, position, niveau }] sur deux niveaux.
 * position = décalage en octets dans le texte décompressé.
 */
export function tableNcx(o, enr, entete, decoder) {
  if (entete.ncx === 0xFFFFFFFF || !enr[entete.ncx]) return [];
  try {
    const { entrees, chaines } = lireIndex(o, enr, entete.ncx);
    const brutes = entrees.map((e) => ({
      position: e.balises[1]?.[0],
      titre: chaines.has(e.balises[3]?.[0]) ? decoder(chaines.get(e.balises[3][0])).replace(/\s+/gu, ' ').trim() : '',
      profondeur: e.balises[4]?.[0] ?? 0,
    })).filter((e) => e.titre && Number.isFinite(e.position));
    let minimum = Math.min(...brutes.map((e) => e.profondeur));
    // Une seule entrée racine (souvent le titre du livre) : on part de ses enfants.
    if (brutes.filter((e) => e.profondeur === minimum).length === 1 && brutes.some((e) => e.profondeur > minimum)) minimum++;
    return brutes.filter((e) => e.profondeur === minimum || e.profondeur === minimum + 1)
      .map((e) => ({ titre: e.titre, position: e.position, niveau: e.profondeur === minimum ? 1 : 2 }));
  } catch {
    return [];   // index illisible : les intertitres prendront le relais
  }
}

/**
 * KF8 : texte brut = squelette 1, ses fragments, squelette 2, ses fragments… Chaque fragment
 * est réinséré dans son squelette (position « insertpos »). Les positions de la table des
 * matières sont exprimées dans le texte ainsi réassemblé.
 */
export function reassemblerKf8(o, enr, entete, brut) {
  if (entete.squelettes === 0xFFFFFFFF || entete.fragments === 0xFFFFFFFF) return brut;
  try {
    const squelettes = lireIndex(o, enr, entete.squelettes).entrees
      .map((e) => ({ nbFragments: e.balises[1]?.[0] ?? 0, debut: e.balises[6]?.[0], longueur: e.balises[6]?.[1] }));
    const fragments = lireIndex(o, enr, entete.fragments).entrees
      .map((e) => ({ insertion: parseInt(e.texte, 10), longueur: e.balises[6]?.[1] }));
    const parties = [];
    let f = 0;
    for (const sq of squelettes) {
      let partie = brut.subarray(sq.debut, sq.debut + sq.longueur);
      let base = sq.debut + sq.longueur;
      for (let k = 0; k < sq.nbFragments; k++, f++) {
        const fr = fragments[f];
        const morceau = brut.subarray(base, base + fr.longueur);
        const i = Math.min(Math.max(0, fr.insertion - sq.debut), partie.length);
        const nouvelle = new Uint8Array(partie.length + morceau.length);
        nouvelle.set(partie.subarray(0, i));
        nouvelle.set(morceau, i);
        nouvelle.set(partie.subarray(i), i + morceau.length);
        partie = nouvelle;
        base += fr.longueur;
      }
      parties.push(partie);
    }
    const total = parties.reduce((a, p) => a + p.length, 0);
    const sortie = new Uint8Array(total);
    let p = 0;
    for (const partie of parties) { sortie.set(partie, p); p += partie.length; }
    return sortie;
  } catch {
    return brut;   // index illisible : le texte brut reste lisible dans l'ordre
  }
}

// ------------------------------------------------------------------ Lecture complète

export const decodeurPour = (encodage) => {
  const d = new TextDecoder(encodage === 65001 ? 'utf-8' : 'windows-1252');
  return (octets) => d.decode(octets);
};

/**
 * Décode un livre MOBI / AZW3. Renvoie { titre, auteur, couverture: { octets, type } | null,
 * html (texte avec ancres « pivot-ncx-k » aux entrées de la table des matières), toc, kf8 }.
 */
export function lireMobi(o) {
  if (!estMobi(o)) throw new ErreurImport('format');
  const enr = enregistrementsPdb(o);
  if (!enr.length) throw new ErreurImport('corrompu');
  const entete = lireEntete(o, enr);
  if (entete.chiffrement !== 0) throw new ErreurImport('drm');
  const decoder = decodeurPour(entete.encodage);

  // Texte : enregistrements 1 à nbTexte, données de fin retirées, puis décompression.
  let decompresser;
  if (entete.compression === 1) decompresser = (d) => d;
  else if (entete.compression === 2) decompresser = decompresserPalmDoc;
  else if (entete.compression === 17480) {
    const huff = o.subarray(enr[entete.huffDebut].debut, enr[entete.huffDebut].fin);
    const cdics = [];
    for (let k = 1; k < entete.huffNombre; k++) cdics.push(o.subarray(enr[entete.huffDebut + k].debut, enr[entete.huffDebut + k].fin));
    const huffman = new DecodeurHuffman(huff, cdics);
    decompresser = (d) => huffman.decompresser(d);
  } else throw new ErreurImport('corrompu');

  const morceaux = [];
  let taille = 0;
  for (let k = 1; k <= entete.nbTexte && k < enr.length; k++) {
    let d = o.subarray(enr[k].debut, enr[k].fin);
    if (entete.mobi) d = d.subarray(0, d.length - tailleEnFin(d, entete.drapeauxFin));
    const m = decompresser(d);
    morceaux.push(m);
    taille += m.length;
  }
  let texte = new Uint8Array(taille);
  let p = 0;
  for (const m of morceaux) { texte.set(m, p); p += m.length; }
  if (entete.longueurTexte && entete.longueurTexte < texte.length) texte = texte.subarray(0, entete.longueurTexte);

  const kf8 = entete.mobi && entete.version >= 8;
  if (kf8 && entete.fdst !== 0xFFFFFFFF && enr[entete.fdst]) {
    // KF8 : le texte contient plusieurs « flux » (XHTML, puis CSS, SVG…) ; seul le premier nous intéresse.
    const f = o.subarray(enr[entete.fdst].debut, enr[entete.fdst].fin);
    if (ascii(f, 0, 4) === 'FDST' && lire32(f, 8) > 0) {
      const debut = lire32(f, 12), fin = lire32(f, 16);
      if (fin > debut && fin <= texte.length) texte = texte.subarray(debut, fin);
    }
  }

  if (kf8) texte = reassemblerKf8(o, enr, entete, texte);

  // Métadonnées
  const exth = (type) => entete.exth.get(type) ?? [];
  const nom = entete.mobi ? decoder(o.subarray(enr[0].debut + entete.nomDebut, enr[0].debut + entete.nomDebut + entete.nomLongueur)) : ascii(o, 0, 32).replace(/\0.*$/su, '');
  const titre = (exth(503)[0] ? decoder(exth(503)[0]) : nom).trim() || null;
  const auteur = exth(100).map((a) => decoder(a).trim()).filter(Boolean).join(', ') || null;
  let couverture = null;
  if (exth(201)[0]?.length >= 4 && entete.premiereImage !== 0xFFFFFFFF) {
    const k = entete.premiereImage + lire32(exth(201)[0], 0);
    if (enr[k]) {
      const image = o.subarray(enr[k].debut, enr[k].fin);
      const type = image[0] === 0xFF && image[1] === 0xD8 ? 'image/jpeg'
        : ascii(image, 1, 4) === 'PNG' ? 'image/png' : ascii(image, 0, 3) === 'GIF' ? 'image/gif' : null;
      if (type) couverture = { octets: image, type };
    }
  }

  // Table des matières : ancres insérées aux positions de l'index NCX.
  const toc = entete.mobi ? tableNcx(o, enr, entete, decoder) : [];
  const ancrees = toc.filter((e) => e.position <= texte.length)
    .map((e, k) => ({ ...e, ancre: `pivot-ncx-${k}` }));
  // MOBI 6 : page de sommaire désignée par le « guide » (retirée à l'extraction).
  const guide = !kf8 && decoder(texte.subarray(0, 4096)).match(/<reference[^>]*type="?toc"?[^>]*filepos="?0*(\d+)/iu);
  const marques = [...ancrees];
  if (guide && Number(guide[1]) < texte.length) marques.push({ position: Number(guide[1]), ancre: 'pivot-sommaire' });
  marques.sort((a, b) => a.position - b.position);
  const parties = [];
  let precedent = 0;
  for (const e of marques) {
    let pos = e.position;
    // Position au milieu d'une balise : on recule jusqu'au « < » qui l'ouvre.
    const ouvrant = texte.lastIndexOf(0x3C, pos - 1);
    const fermant = texte.lastIndexOf(0x3E, pos - 1);
    if (ouvrant > fermant) pos = ouvrant;
    pos = Math.max(pos, precedent);
    parties.push(decoder(texte.subarray(precedent, pos)), `<a id="${e.ancre}"></a>`);
    precedent = pos;
  }
  parties.push(decoder(texte.subarray(precedent)));
  return { titre, auteur, couverture, html: parties.join(''), toc: ancrees, kf8 };
}

/**
 * Retire la page de sommaire d'un MOBI 6 : de son ancre au saut de page (ou au chapitre) suivant.
 * Sans fin repérable, rien n'est retiré (mieux vaut un sommaire lu qu'un livre tronqué).
 */
export function retirerSommaire(doc) {
  const debut = doc.getElementById('pivot-sommaire');
  if (!debut) return;
  const apres = (e) => debut.compareDocumentPosition(e) & 4; // Node.DOCUMENT_POSITION_FOLLOWING
  const fin = [...doc.getElementsByTagName('mbp:pagebreak')].find(apres)
    ?? [...doc.querySelectorAll('[id^="pivot-ncx-"]')].find(apres);
  if (!fin) { debut.remove(); return; }
  const plage = doc.createRange();
  plage.setStartBefore(debut);
  plage.setEndBefore(fin);
  plage.deleteContents();
}

/** Extraction complète (dans la page : DOMParser). */
export async function extraireMobi(octets, { progression = () => {} } = {}) {
  let livre;
  try {
    livre = lireMobi(octets);
  } catch (e) {
    if (e instanceof ErreurImport) throw e;
    throw new ErreurImport('corrompu', { cause: e });
  }
  progression(0.5);
  const { blocsHtml } = await import('./html.js');
  const { miniature } = await import('./epub.js');
  const doc = new DOMParser().parseFromString(livre.html, 'text/html');
  retirerSommaire(doc);
  const { blocs } = blocsHtml(doc, { toc: livre.toc });
  progression(0.9);
  const couverture = livre.couverture ? await miniature(livre.couverture.octets, livre.couverture.type) : null;
  return { titre: livre.titre, auteur: livre.auteur, couverture, blocs, kf8: livre.kf8 };
}
