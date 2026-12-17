// Livres FictionBook (.fb2, et .fb2.zip / .fbz compressés) : un seul fichier XML.
// Tourne dans la page (DOMParser), le nettoyage et le découpage se font ensuite dans le worker.
//
// Chapitres : les sections titrées. Sections imbriquées → parties et chapitres (deux niveaux) ;
// les titres plus profonds restent dans le texte. Ignorés : corps de notes, appels de note,
// images et tableaux. Couverture : l'image de coverpage (binaire en base64).

import { chargerJSZip, miniature } from './epub.js';
import { decoderTexte } from './texte.js';
import { ErreurImport } from './erreurs.js';

const espaces = (t) => (t ?? '').replace(/\s+/gu, ' ').trim();
const nomDe = (el) => (el.localName ?? '').toLowerCase();
const enfants = (el, nom) => [...el.children].filter((e) => !nom || nomDe(e) === nom);
const enfant = (el, nom) => enfants(el, nom)[0] ?? null;
const descendant = (el, nom) => (el ? [...el.getElementsByTagName('*')].find((e) => nomDe(e) === nom) ?? null : null);
const lien = (el) => el?.getAttribute('l:href') ?? el?.getAttribute('xlink:href') ?? el?.getAttribute('href')
  ?? [...(el?.attributes ?? [])].find((a) => a.localName === 'href')?.value ?? null;

/** Texte d'un élément en ligne, sans les appels de note ni les images. */
function texteEnLigne(el) {
  let t = '';
  for (const n of el.childNodes) {
    if (n.nodeType === 3 || n.nodeType === 4) t += n.data;
    else if (n.nodeType === 1) {
      const nom = nomDe(n);
      if (nom === 'image') continue;
      if (nom === 'a' && (n.getAttribute('type') === 'note' || /^#/u.test(lien(n) ?? '') && /^[\[(]?\s*\d{1,3}\s*[\])]?$|^[*†‡]+$/u.test(n.textContent.trim()))) continue;
      t += texteEnLigne(n);
    }
  }
  return t;
}

/** Titre d'une section : ses paragraphes joints par « — ». */
const texteTitre = (titre) => enfants(titre).map((p) => espaces(texteEnLigne(p))).filter(Boolean).join(' — ');

/** Une section a-t-elle des sous-sections titrées ? */
const aSousSections = (section) => enfants(section, 'section').some((s) => enfant(s, 'title') || aSousSections(s));

/** Corps (body) → blocs. Profondeur des sections : 1 et 2 → chapitres ; au-delà, titres gardés comme paragraphes. */
export function blocsFb2(corps) {
  const blocs = [];
  let bloc = null;
  const paragraphe = (texte) => {
    const t = espaces(texte);
    if (!t) return;
    if (!bloc) { bloc = { titre: null, paragraphes: [] }; blocs.push(bloc); }
    bloc.paragraphes.push(t);
  };
  // Les sections de premier niveau sont des parties si l'une d'elles contient des sections titrées.
  let premieres = enfants(corps, 'section');
  // Une section unique sans titre qui enveloppe tout le livre : on l'ignore.
  while (premieres.length === 1 && !enfant(premieres[0], 'title') && enfants(premieres[0], 'section').length) {
    premieres = enfants(premieres[0], 'section');
  }
  const deuxNiveaux = premieres.some(aSousSections);
  const lire = (el, profondeur) => {
    for (const n of enfants(el)) {
      const nom = nomDe(n);
      if (nom === 'title') {
        const titre = texteTitre(n);
        if (profondeur >= 1 && profondeur <= (deuxNiveaux ? 2 : 1) && n === enfant(el, 'title')) {
          bloc = { titre: titre || null, paragraphes: [], ...(deuxNiveaux && profondeur === 2 ? { niveau: 2 } : {}) };
          blocs.push(bloc);
        } else paragraphe(titre);
      } else if (nom === 'section') {
        lire(n, profondeur + 1);
      } else if (['p', 'subtitle', 'v', 'text-author'].includes(nom)) {
        paragraphe(texteEnLigne(n));
      } else if (['poem', 'stanza', 'cite', 'epigraph'].includes(nom)) {
        lire(n, Infinity);
      }
      // image, table, empty-line, annotation : ignorés.
    }
  };
  // Titre du corps (titre du livre) : non lu ; épigraphes de tête : lues.
  for (const n of enfants(corps)) {
    if (nomDe(n) === 'epigraph') lire(n, Infinity);
  }
  for (const s of premieres) lire(s, 1);
  return blocs.filter((b) => b.paragraphes.length || b.titre);
}

/** Encodage déclaré dans la déclaration XML. */
export function encodageXml(octets) {
  const debut = new TextDecoder('latin1').decode(octets.subarray(0, 200));
  return debut.match(/<\?xml[^>]*encoding\s*=\s*["']([\w-]+)["']/iu)?.[1] ?? null;
}

const ENTITES = { nbsp: '\u00A0', laquo: '«', raquo: '»', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', shy: '' };

/** Texte FB2 → document XML, ou null. Un FB2 mal formé (« & » isolé, entités HTML) est corrigé puis relu. */
export function analyserFb2(texte) {
  const lire = (t) => {
    const doc = new DOMParser().parseFromString(t, 'application/xml');
    return doc.getElementsByTagName('parsererror').length ? null : doc;
  };
  return lire(texte) ?? lire(texte
    .replace(/&(\w+);/gu, (m, nom) => (['amp', 'lt', 'gt', 'quot', 'apos'].includes(nom) ? m : ENTITES[nom] ?? ''))
    .replace(/&(?!#?\w+;)/gu, '&amp;'));
}

/** Métadonnées : { titre, auteur, idCouverture }. */
export function metaFb2(doc) {
  const info = descendant(doc.documentElement, 'title-info');
  const titre = espaces(descendant(info, 'book-title')?.textContent) || null;
  const auteurs = info ? enfants(info, 'author').map((a) => {
    const champ = (n) => espaces(enfant(a, n)?.textContent);
    return [champ('first-name'), champ('middle-name'), champ('last-name')].filter(Boolean).join(' ') || champ('nickname');
  }).filter(Boolean) : [];
  const image = descendant(descendant(info, 'coverpage'), 'image');
  return { titre, auteur: auteurs.join(', ') || null, idCouverture: lien(image)?.replace(/^#/u, '') ?? null };
}

function base64(texte) {
  const brut = atob(texte.replace(/\s+/gu, ''));
  const o = new Uint8Array(brut.length);
  for (let i = 0; i < brut.length; i++) o[i] = brut.charCodeAt(i);
  return o;
}

/** octets : Uint8Array (.fb2, ou archive zip contenant un .fb2). Renvoie { titre, auteur, couverture, blocs }. */
export async function extraireFb2(octets, { progression = () => {} } = {}) {
  if (octets[0] === 0x50 && octets[1] === 0x4b) {
    const JSZip = await chargerJSZip();
    let zip;
    try { zip = await JSZip.loadAsync(octets); } catch (e) { throw new ErreurImport('corrompu', { cause: e }); }
    const nom = Object.keys(zip.files).find((n) => /\.fb2$/iu.test(n));
    if (!nom) throw new ErreurImport('corrompu');
    octets = await zip.file(nom).async('uint8array');
  }
  const doc = analyserFb2(decoderTexte(octets, { indice: encodageXml(octets) }));
  if (!doc) throw new ErreurImport('corrompu');
  const racine = doc.documentElement;
  const corps = enfants(racine, 'body');
  const lisibles = corps.filter((b) => !/notes?|comments?/iu.test(b.getAttribute('name') ?? ''));
  if (!lisibles.length) throw new ErreurImport('corrompu');
  progression(0.4);
  const blocs = lisibles.flatMap(blocsFb2);
  progression(0.7);
  const { titre, auteur, idCouverture } = metaFb2(doc);
  let couverture = null;
  if (idCouverture) {
    const binaire = [...racine.getElementsByTagName('*')].find((e) => nomDe(e) === 'binary' && e.getAttribute('id') === idCouverture);
    if (binaire) {
      try { couverture = await miniature(base64(binaire.textContent), binaire.getAttribute('content-type') ?? 'image/jpeg'); } catch { couverture = null; }
    }
  }
  progression(1);
  return { titre, auteur, couverture, blocs };
}
