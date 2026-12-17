// Extraction du texte d'un ePub : JSZip (décompression) + DOMParser (OPF, table des matières, XHTML).
// DOMParser n'existe pas dans un Web Worker : cette étape tourne donc dans la page, fichier par fichier,
// en rendant la main entre deux fichiers (la barre de progression reste fluide). Le nettoyage et
// le découpage se font ensuite dans le worker de Pivot.
//
// Ignorés : notes de bas de page et appels de note, tableaux, légendes et images, navigation.

import { ErreurImport } from './erreurs.js';

const NS_OPS = 'http://www.idpf.org/2007/ops';
const ALGORITHMES_POLICES = new Set([
  'http://www.idpf.org/2008/embedding',     // offuscation des polices (IDPF)
  'http://ns.adobe.com/pdf/enc#RC',         // offuscation des polices (Adobe)
]);

let jszip = null;
/** Charge JSZip (script UMD de lib/) une seule fois. */
export function chargerJSZip() {
  if (jszip) return jszip;
  jszip = globalThis.JSZip ? Promise.resolve(globalThis.JSZip) : new Promise((resoudre, rejeter) => {
    const script = document.createElement('script');
    script.src = new URL('../../lib/jszip/jszip.min.js', import.meta.url).href;
    script.onload = () => resoudre(globalThis.JSZip);
    script.onerror = () => { jszip = null; rejeter(new Error('JSZip introuvable')); };
    document.head.append(script);
  });
  return jszip;
}

const pause = () => new Promise((r) => setTimeout(r, 0));

/** Résout un chemin relatif (href) par rapport au dossier d'un fichier de l'archive. */
export function resoudreChemin(base, href) {
  const sansAncre = href.split('#')[0];
  let chemin;
  try { chemin = decodeURIComponent(sansAncre); } catch { chemin = sansAncre; }
  if (chemin.startsWith('/')) return chemin.slice(1);
  const parties = base.split('/').slice(0, -1);
  for (const p of chemin.split('/')) {
    if (p === '..') parties.pop();
    else if (p && p !== '.') parties.push(p);
  }
  return parties.join('/');
}

const ancreDe = (href) => {
  const i = href.indexOf('#');
  if (i < 0) return '';
  try { return decodeURIComponent(href.slice(i + 1)); } catch { return href.slice(i + 1); }
};

/**
 * DRM : META-INF/rights.xml (Adobe), sinf.xml (Apple), license.lcpl (Readium LCP),
 * ou encryption.xml qui chiffre autre chose que des polices.
 */
export function estProtege(fichiers, encryptionXml) {
  if (fichiers.some((f) => /^META-INF\/(rights\.xml|sinf\.xml|license\.lcpl)$/iu.test(f))) return true;
  if (!encryptionXml) return false;
  const doc = new DOMParser().parseFromString(encryptionXml, 'application/xml');
  for (const donnee of doc.getElementsByTagNameNS('*', 'EncryptedData')) {
    const methode = donnee.getElementsByTagNameNS('*', 'EncryptionMethod')[0]?.getAttribute('Algorithm') ?? '';
    const cible = donnee.getElementsByTagNameNS('*', 'CipherReference')[0]?.getAttribute('URI') ?? '';
    const police = /\.(ttf|otf|woff2?)$/iu.test(cible);
    if (!(ALGORITHMES_POLICES.has(methode) && police)) return true;
  }
  return false;
}

const typeEpub = (el) => `${el.getAttributeNS?.(NS_OPS, 'type') ?? ''} ${el.getAttribute?.('epub:type') ?? ''}`.toLowerCase();

/** Élément à ignorer (notes, tableaux, légendes, images…) ? */
function aIgnorer(el, nom) {
  if (['script', 'style', 'head', 'title', 'table', 'figcaption', 'caption', 'nav', 'svg', 'math', 'img', 'image',
    'rt', 'rp', 'noscript', 'iframe', 'object', 'video', 'audio', 'button', 'input', 'select', 'textarea', 'template'].includes(nom)) return true;
  const type = typeEpub(el);
  const role = (el.getAttribute('role') ?? '').toLowerCase();
  const classe = (el.getAttribute('class') ?? '').toLowerCase();
  if (/\b(foot|end|rear)?notes?\b|\bnoteref\b|\bfootnotes\b|\bendnotes\b/u.test(type)) return true;
  if (/doc-(footnote|endnote|endnotes|noteref|backlink)/u.test(role)) return true;
  if (/(^|[\s_-])(foot|end)notes?($|[\s_-])|(^|\s)noteref($|\s)/u.test(classe)) return true;
  if (el.hidden || /display\s*:\s*none/iu.test(el.getAttribute('style') ?? '')) return true;
  const texte = el.textContent.trim();
  // Appel de note : <sup><a href="#n1">1</a></sup>, <a href="notes.xhtml#n1">[1]</a>
  if (nom === 'sup' && el.querySelector('a') && /^[\[(]?\s*(\d{1,3}|[*†‡]+|[ivx]{1,4})\s*[\])]?$/iu.test(texte)) return true;
  if (nom === 'a' && (/#/.test(el.getAttribute('href') ?? '') || el.hasAttribute('filepos') || el.getAttribute('type') === 'note')
    && /^[\[(]\s*\d{1,3}\s*[\])]$|^\d{1,3}$|^[*†‡]+$/u.test(texte)
    && (el.closest('sup') || /^[\[(]/u.test(texte) || el.parentElement?.localName === 'sup' || el.getAttribute('type') === 'note')) return true;
  // Liste de liens (sommaire intégré au texte) : au moins 3 entrées, presque tout le texte est dans des liens.
  if ((nom === 'ol' || nom === 'ul') && estListeDeLiens(el, texte)) return true;
  return false;
}

function estListeDeLiens(liste, texte) {
  const items = [...liste.querySelectorAll('li')];
  if (items.length < 3 || !items.every((li) => li.querySelector('a'))) return false;
  const sansEspaces = (t) => t.replace(/\s+/gu, '').length;
  const lie = [...liste.querySelectorAll('a')].reduce((n, a) => n + sansEspaces(a.textContent), 0);
  return lie >= 0.75 * sansEspaces(texte);
}

const BLOCS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'ul', 'ol', 'dl', 'dd', 'dt', 'blockquote', 'pre',
  'section', 'article', 'header', 'footer', 'main', 'figure', 'hr', 'address', 'center', 'body', 'tr', 'td', 'th']);
const TITRES = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

const RE_TITRE_SOMMAIRE = /^(?:table des mati[eè]res|table|sommaire|table of contents|contents|index)\s*:?$/iu;
const normaliserTitre = (t) => (t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const egalTitre = (a, b) => !!normaliserTitre(a) && normaliserTitre(a) === normaliserTitre(b);
function memeTitre(a, b) {
  const x = normaliserTitre(a), y = normaliserTitre(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}

/**
 * Parcourt un document XHTML et ajoute ses paragraphes aux blocs.
 * etat : { blocs, bloc } (bloc courant) ; ancres : Map(id → [{ titre, niveau }]) pour ce fichier
 * (une simple chaîne est acceptée comme titre de niveau 1).
 * Un intertitre (h1…h6) identique au titre d'un chapitre qui vient de commencer (y compris
 * la partie qui l'englobe) n'est pas répété ; ni un premier paragraphe qui lui est strictement égal
 * (titres mis en forme sans h1…h6, comme dans les MOBI).
 * racine : élément à parcourir (par défaut le corps du document).
 */
export function extraireParagraphes(doc, etat, ancres = new Map(), { racine } = {}) {
  let tampon = '';
  let titreEnCours = false;
  etat.titresRecents ??= [];
  const ouvrir = (entrees) => {
    vider();
    const liste = Array.isArray(entrees) ? entrees : [{ titre: entrees, niveau: 1 }];
    for (const { titre, niveau } of liste) {
      etat.bloc = { titre, paragraphes: [], ...(niveau > 1 ? { niveau } : {}) };
      etat.blocs.push(etat.bloc);
      if (titre) etat.titresRecents.push(titre);
    }
  };
  function vider() {
    const texte = tampon.replace(/[ \t\n\r\f]+/gu, ' ').trim();
    tampon = '';
    if (!texte) return;
    if (!etat.bloc) { etat.bloc = { titre: null, paragraphes: [] }; etat.blocs.push(etat.bloc); }
    if (!etat.bloc.paragraphes.length && etat.titresRecents.some((t) => (titreEnCours ? memeTitre(texte, t) : egalTitre(texte, t)))) return;
    etat.bloc.paragraphes.push(texte);
    etat.titresRecents = [];
  }
  function parcourir(noeud) {
    for (const enfant of noeud.childNodes) {
      if (enfant.nodeType === 3 || enfant.nodeType === 4) { tampon += enfant.data; continue; }
      if (enfant.nodeType !== 1) continue;
      const nom = enfant.localName.toLowerCase();
      const id = enfant.getAttribute('id');
      if (id && ancres.has(id)) { ouvrir(ancres.get(id)); ancres.delete(id); }
      if (aIgnorer(enfant, nom)) {
        // Sommaire intégré (liste de liens ignorée) : son titre (« Table des matières »…) ne se lit pas non plus.
        if (nom === 'ol' || nom === 'ul') {
          vider();
          const paragraphes = etat.bloc?.paragraphes;
          if (paragraphes?.length && RE_TITRE_SOMMAIRE.test(paragraphes.at(-1))) paragraphes.pop();
        }
        continue;
      }
      if (nom === 'br') { tampon += ' '; continue; }
      const bloc = BLOCS.has(nom);
      if (bloc) vider();
      const titre = TITRES.has(nom);
      if (titre) titreEnCours = true;
      parcourir(enfant);
      if (bloc) vider();
      if (titre) titreEnCours = false;
    }
  }
  const corps = racine ?? doc.body ?? doc.getElementsByTagNameNS('*', 'body')[0] ?? doc.documentElement;
  if (ancres.has('')) { ouvrir(ancres.get('')); ancres.delete(''); }
  parcourir(corps);
  vider();
  // Ancres jamais rencontrées (id absent) : chapitre ignoré.
}

function analyserXml(texte, type = 'application/xml') {
  const doc = new DOMParser().parseFromString(texte, type);
  return doc.getElementsByTagName('parsererror').length ? null : doc;
}

function analyserXhtml(texte) {
  return analyserXml(texte, 'application/xhtml+xml') ?? new DOMParser().parseFromString(texte, 'text/html');
}

const parNom = (doc, nom) => [...doc.getElementsByTagNameNS('*', nom)];

/**
 * Table des matières : [{ titre, fichier, ancre, niveau }] dans l'ordre de lecture,
 * sur deux niveaux (ex. parties puis chapitres). S'il n'y a qu'une entrée racine (souvent
 * le titre du livre), on part de ses enfants.
 */
function tableDesMatieres(manifeste, spineToc, lire) {
  const nav = [...manifeste.values()].find((i) => i.proprietes.includes('nav'));
  const ncx = (spineToc && manifeste.get(spineToc)) || [...manifeste.values()].find((i) => i.type === 'application/x-dtbncx+xml');
  const nettoyer = (t) => (t ?? '').replace(/\s+/gu, ' ').trim();
  return (async () => {
    if (nav) {
      const doc = analyserXhtml(await lire(nav.chemin));
      if (doc) {
        const navs = [...doc.getElementsByTagNameNS('*', 'nav')];
        const toc = navs.find((n) => /\btoc\b/u.test(typeEpub(n))) ?? navs[0];
        const enfants = (parent) => {
          const liste = parent && [...parent.children].find((e) => e.localName === 'ol');
          return liste ? [...liste.children].filter((e) => e.localName === 'li') : [];
        };
        let items = enfants(toc);
        if (items.length === 1 && enfants(items[0]).length) items = enfants(items[0]);
        const entree = (li, niveau) => {
          const a = [...li.children].find((e) => e.localName === 'a' || e.localName === 'span');
          const href = a?.getAttribute('href');
          const titre = nettoyer(a?.textContent);
          return href && titre ? { titre, fichier: resoudreChemin(nav.chemin, href), ancre: ancreDe(href), niveau } : null;
        };
        const entrees = [];
        for (const li of items) {
          entrees.push(entree(li, 1));
          for (const sous of enfants(li)) entrees.push(entree(sous, 2));
        }
        if (entrees.some(Boolean)) return entrees.filter(Boolean);
      }
    }
    if (ncx) {
      const doc = analyserXml(await lire(ncx.chemin));
      const carte = doc && parNom(doc, 'navMap')[0];
      if (carte) {
        const points = (parent) => [...parent.children].filter((e) => e.localName === 'navPoint');
        let racines = points(carte);
        if (racines.length === 1 && points(racines[0]).length) racines = points(racines[0]);
        const entree = (p, niveau) => {
          const titre = nettoyer(parNom(p, 'text')[0]?.textContent);
          const src = parNom(p, 'content')[0]?.getAttribute('src');
          return titre && src ? { titre, fichier: resoudreChemin(ncx.chemin, src), ancre: ancreDe(src), niveau } : null;
        };
        const entrees = [];
        for (const p of racines) {
          entrees.push(entree(p, 1));
          for (const sous of points(p)) entrees.push(entree(sous, 2));
        }
        return entrees.filter(Boolean);
      }
    }
    return [];
  })();
}

/** Miniature JPEG (data URL) d'une image de couverture, ou null. */
export async function miniature(octets, type) {
  try {
    const url = URL.createObjectURL(new Blob([octets], { type }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const largeur = 160;
      const hauteur = Math.round((img.naturalHeight / img.naturalWidth) * largeur) || 240;
      const canvas = document.createElement('canvas');
      canvas.width = largeur;
      canvas.height = Math.min(hauteur, 320);
      canvas.getContext('2d').drawImage(img, 0, 0, largeur, hauteur);
      return canvas.toDataURL('image/jpeg', 0.82);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

/**
 * octets : Uint8Array. Renvoie { titre, auteur, couverture, blocs }.
 * Erreurs : corrompu, drm.
 */
export async function extraireEpub(octets, { progression = () => {}, signal } = {}) {
  const JSZip = await chargerJSZip();
  let zip;
  try { zip = await JSZip.loadAsync(octets); } catch (e) { throw new ErreurImport('corrompu', { cause: e }); }

  const fichiers = Object.keys(zip.files);
  const lire = async (chemin) => {
    const f = zip.file(chemin) ?? zip.file(fichiers.find((n) => n.toLowerCase() === chemin.toLowerCase()) ?? '');
    if (!f) throw new ErreurImport('corrompu');
    return f.async('string');
  };
  const encryption = zip.file('META-INF/encryption.xml') ? await zip.file('META-INF/encryption.xml').async('string') : null;
  if (estProtege(fichiers, encryption)) throw new ErreurImport('drm');

  try {
    const conteneur = analyserXml(await lire('META-INF/container.xml'));
    const cheminOpf = conteneur && parNom(conteneur, 'rootfile')[0]?.getAttribute('full-path');
    if (!cheminOpf) throw new ErreurImport('corrompu');
    const opf = analyserXml(await lire(cheminOpf));
    if (!opf) throw new ErreurImport('corrompu');

    const titre = parNom(opf, 'title')[0]?.textContent.trim() || null;
    const auteurs = parNom(opf, 'creator').map((e) => e.textContent.trim()).filter(Boolean);
    const manifeste = new Map(parNom(opf, 'item').map((i) => [i.getAttribute('id'), {
      chemin: resoudreChemin(cheminOpf, i.getAttribute('href') ?? ''),
      type: i.getAttribute('media-type') ?? '',
      proprietes: (i.getAttribute('properties') ?? '').split(/\s+/u),
      id: i.getAttribute('id') ?? '',
    }]));
    const spine = parNom(opf, 'spine')[0];
    const lecture = parNom(opf, 'itemref')
      .filter((r) => r.getAttribute('linear') !== 'no')
      .map((r) => manifeste.get(r.getAttribute('idref')))
      .filter((i) => i && /x?html|xml/u.test(i.type));
    if (!lecture.length) throw new ErreurImport('corrompu');

    // Couverture : EPUB 3 (cover-image), EPUB 2 (<meta name="cover">), sinon une image nommée « cover ».
    const idCouverture = parNom(opf, 'meta').find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content');
    const images = [...manifeste.values()].filter((i) => i.type.startsWith('image/'));
    const couvertureItem = images.find((i) => i.proprietes.includes('cover-image'))
      ?? (idCouverture && (manifeste.get(idCouverture) ?? images.find((i) => i.chemin.endsWith(idCouverture))))
      ?? images.find((i) => /cover|couverture/iu.test(i.id + i.chemin));
    let couverture = null;
    if (couvertureItem?.type.startsWith('image/') && zip.file(couvertureItem.chemin)) {
      couverture = await miniature(await zip.file(couvertureItem.chemin).async('uint8array'), couvertureItem.type);
    }

    const toc = await tableDesMatieres(manifeste, spine?.getAttribute('toc'), lire);
    const ancresParFichier = new Map();
    for (const e of toc) {
      if (!ancresParFichier.has(e.fichier)) ancresParFichier.set(e.fichier, new Map());
      const ancres = ancresParFichier.get(e.fichier);
      // Une partie et son premier chapitre peuvent pointer au même endroit : on garde les deux.
      if (!ancres.has(e.ancre)) ancres.set(e.ancre, []);
      ancres.get(e.ancre).push({ titre: e.titre, niveau: e.niveau });
    }

    const etat = { blocs: [], bloc: null };
    for (let i = 0; i < lecture.length; i++) {
      if (signal?.aborted) throw new ErreurImport('annule');
      const item = lecture[i];
      const doc = analyserXhtml(await lire(item.chemin));
      let ancres = ancresParFichier.get(item.chemin) ?? new Map();
      if (!toc.length) {
        // Pas de table des matières : un chapitre par fichier, titré par son premier intertitre.
        const h = doc.querySelector?.('h1, h2, h3');
        ancres = new Map([['', [{ titre: h ? h.textContent.replace(/\s+/gu, ' ').trim() : null, niveau: 1 }]]]);
      }
      extraireParagraphes(doc, etat, ancres);
      progression((i + 1) / lecture.length);
      await pause();
    }
    return { titre, auteur: auteurs.join(', ') || null, couverture, blocs: etat.blocs };
  } catch (e) {
    if (e instanceof ErreurImport) throw e;
    throw new ErreurImport('corrompu', { cause: e });
  }
}
