// Documents Word (.docx) : JSZip (décompression) + DOMParser (word/document.xml, styles, métadonnées).
// Tourne dans la page (DOMParser), le nettoyage et le découpage se font ensuite dans le worker.
//
// Chapitres : paragraphes de titre (styles « Heading n » / « Titre n », ou niveau hiérarchique
// outlineLvl). Les deux niveaux de titre les plus hauts donnent parties et chapitres ; les titres
// plus profonds restent dans le texte. Ignorés : tableaux, table des matières, légendes, texte
// supprimé (suivi des modifications), texte masqué, codes de champ, images, zones de texte, appels de note.

import { chargerJSZip } from './epub.js';
import { ErreurImport } from './erreurs.js';

const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const espaces = (t) => (t ?? '').replace(/\s+/gu, ' ').trim();
const attrW = (el, nom) => el?.getAttributeNS(NS_W, nom) ?? el?.getAttribute(`w:${nom}`) ?? null;
const enfants = (el, nom) => [...el.childNodes].filter((n) => n.nodeType === 1 && n.localName === nom);
const enfant = (el, nom) => enfants(el, nom)[0] ?? null;

// Styles qui ne sont pas du texte à lire (noms internes de Word, identiques quelle que soit la langue).
const RE_STYLE_IGNORE = /^(?:toc \d|toc heading|tm \d|caption|légende|table of figures|index \d|footnote text|endnote text)$/iu;
const RE_STYLE_META = /^(?:title|titre|subtitle|sous-titre|author|auteur|date)$/iu;
const RE_STYLE_TITRE = /^(?:heading|titre|überschrift|título|titolo)\s*(\d)$/iu;

// Éléments dont le texte n'est pas lu.
const IGNORES = new Set(['del', 'delText', 'instrText', 'drawing', 'pict', 'object', 'txbxContent', 'AlternateContent',
  'footnoteReference', 'endnoteReference', 'commentReference', 'annotationRef', 'rPr', 'pPr', 'fldData', 'moveFrom']);

/** styles.xml → Map(styleId → { nom, niveau }) (niveau de titre 1…9, hérité via basedOn). */
export function lireStyles(doc) {
  const bruts = new Map();
  if (!doc) return bruts;
  for (const s of doc.getElementsByTagNameNS(NS_W, 'style')) {
    if (attrW(s, 'type') && attrW(s, 'type') !== 'paragraph') continue;
    const id = attrW(s, 'styleId');
    const nom = attrW(enfant(s, 'name'), 'val') ?? id ?? '';
    const lvl = attrW(s.getElementsByTagNameNS(NS_W, 'outlineLvl')[0], 'val');
    bruts.set(id, { nom, lvl: lvl === null ? null : Number(lvl), base: attrW(enfant(s, 'basedOn'), 'val') });
  }
  const styles = new Map();
  for (const [id, s] of bruts) {
    let niveau = null;
    for (let x = s, n = 0; x && n < 10; x = bruts.get(x.base), n++) {
      const m = x.nom.match(RE_STYLE_TITRE);
      if (m) { niveau = Number(m[1]); break; }
      if (x.lvl !== null && x.lvl < 9) { niveau = x.lvl + 1; break; }
    }
    styles.set(id, { nom: s.nom, niveau });
  }
  return styles;
}

/** Texte d'un paragraphe (ou d'un élément en ligne) : w:t, tabulations et sauts de ligne en espaces. */
function texteDe(el) {
  let t = '';
  for (const n of el.childNodes) {
    if (n.nodeType !== 1) continue;
    const nom = n.localName;
    if (IGNORES.has(nom)) continue;
    if (nom === 'r') {
      const masque = enfant(enfant(n, 'rPr') ?? n, 'vanish');
      if (masque && !['0', 'false'].includes(attrW(masque, 'val'))) continue;
    }
    if (nom === 't') t += n.textContent;
    else if (nom === 'tab' || nom === 'br' || nom === 'cr' || nom === 'ptab') t += ' ';
    else if (nom === 'noBreakHyphen') t += '‑';
    else if (nom === 'sym') t += '';
    else t += texteDe(n);
  }
  return t;
}

/**
 * Corps du document (w:body) → éléments { niveau | null, texte, style }.
 * Les tableaux sont ignorés ; les contrôles de contenu (sdt) sont lus sauf une table des matières.
 */
export function paragraphesDocx(corps, styles = new Map()) {
  const sortie = [];
  const parcourir = (el) => {
    for (const n of el.childNodes) {
      if (n.nodeType !== 1) continue;
      const nom = n.localName;
      if (nom === 'p') {
        const pPr = enfant(n, 'pPr');
        const idStyle = attrW(enfant(pPr ?? n, 'pStyle'), 'val');
        const style = styles.get(idStyle) ?? { nom: idStyle ?? '', niveau: null };
        if (RE_STYLE_IGNORE.test(style.nom)) continue;
        const lvl = attrW(enfant(pPr ?? n, 'outlineLvl'), 'val');
        const niveau = lvl !== null && Number(lvl) < 9 ? Number(lvl) + 1 : style.niveau;
        const texte = espaces(texteDe(n));
        if (texte) sortie.push({ niveau, texte, style: style.nom });
      } else if (nom === 'sdt') {
        const galerie = n.getElementsByTagNameNS(NS_W, 'docPartGallery')[0];
        if (/table of contents/iu.test(attrW(galerie, 'val') ?? '')) continue;
        const contenu = enfant(n, 'sdtContent');
        if (contenu) parcourir(contenu);
      } else if (['customXml', 'smartTag', 'ins', 'moveTo', 'body'].includes(nom)) {
        parcourir(n);
      }
      // tbl, sectPr, bookmarkStart… : ignorés.
    }
  };
  parcourir(corps);
  return sortie;
}

/** Éléments → { titre (style Titre), blocs } : les deux niveaux de titre les plus hauts font les chapitres. */
export function blocsDocx(elements) {
  let titre = null;
  const lus = [];
  for (const e of elements) {
    if (RE_STYLE_META.test(e.style)) {
      if (/^(?:title|titre)$/iu.test(e.style) && !titre) titre = e.texte;
      continue;
    }
    lus.push(e);
  }
  const niveaux = [...new Set(lus.filter((e) => e.niveau).map((e) => e.niveau))].sort((a, b) => a - b).slice(0, 2);
  const blocs = [];
  let bloc = null;
  for (const e of lus) {
    const n = e.niveau ? niveaux.indexOf(e.niveau) : -1;
    if (n >= 0) {
      bloc = { titre: e.texte, paragraphes: [], ...(niveaux.length > 1 && n === 1 ? { niveau: 2 } : {}) };
      blocs.push(bloc);
    } else {
      if (!bloc) { bloc = { titre: null, paragraphes: [] }; blocs.push(bloc); }
      bloc.paragraphes.push(e.texte);
    }
  }
  return { titre, blocs };
}

const analyser = (texte) => {
  if (!texte) return null;
  const doc = new DOMParser().parseFromString(texte, 'application/xml');
  return doc.getElementsByTagName('parsererror').length ? null : doc;
};

/** octets : Uint8Array. Renvoie { titre, auteur, couverture, blocs }. Erreurs : corrompu, vide. */
export async function extraireDocx(octets, { progression = () => {} } = {}) {
  const JSZip = await chargerJSZip();
  let zip;
  try { zip = await JSZip.loadAsync(octets); } catch (e) { throw new ErreurImport('corrompu', { cause: e }); }
  const lire = (chemin) => zip.file(chemin)?.async('string') ?? Promise.resolve(null);
  const principal = analyser(await lire('word/document.xml'));
  const corps = principal?.getElementsByTagNameNS(NS_W, 'body')[0];
  if (!corps) throw new ErreurImport('corrompu');
  progression(0.4);
  const styles = lireStyles(analyser(await lire('word/styles.xml')));
  const { titre: titreStyle, blocs } = blocsDocx(paragraphesDocx(corps, styles));
  progression(0.8);
  const coeur = analyser(await lire('docProps/core.xml'));
  const dc = (nom) => espaces(coeur?.getElementsByTagNameNS('*', nom)[0]?.textContent) || null;
  const titreMeta = dc('title')?.replace(/^Microsoft Word\s*-\s*/u, '').replace(/\.docx?$/iu, '') || null;
  progression(1);
  return { titre: titreMeta ?? titreStyle, auteur: dc('creator'), couverture: null, blocs };
}
