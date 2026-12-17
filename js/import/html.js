// Pages HTML (.html, .htm) et texte HTML des livres Kindle : paragraphes et chapitres.
//
// Chapitres : la table des matières fournie (ancres insérées dans un MOBI) ou, à défaut, les
// intertitres h1–h6 : un h1 unique en tête est le titre du livre ; les deux niveaux d'intertitres
// suivants donnent parties et chapitres. Une page web est débarrassée de ce qui n'est pas le texte
// (navigation, en-tête et pied de page du site, encadrés, formulaires) ; on lit l'article s'il y en a un.

import { extraireParagraphes } from './epub.js';
import { decoderTexte } from './texte.js';
import { ErreurImport } from './erreurs.js';

const espaces = (t) => (t ?? '').replace(/\s+/gu, ' ').trim();

/** Intertitres servant de chapitres : Map(id → [{ titre, niveau }]) et titre du livre éventuel. */
export function chapitresParIntertitres(racine) {
  const titres = [...racine.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter((h) => espaces(h.textContent));
  let titreLivre = null;
  const h1 = titres.filter((h) => h.localName === 'h1');
  if (h1.length === 1 && titres[0] === h1[0] && titres.length > 1) {
    titreLivre = espaces(h1[0].textContent);
    titres.shift();
  }
  const niveaux = [...new Set(titres.map((h) => Number(h.localName[1])))].sort().slice(0, 2);
  const ancres = new Map();
  let k = 0;
  for (const h of titres) {
    const n = niveaux.indexOf(Number(h.localName[1]));
    if (n < 0) continue;
    h.setAttribute('id', `pivot-titre-${k++}`);
    ancres.set(h.getAttribute('id'), [{ titre: espaces(h.textContent), niveau: niveaux.length > 1 ? n + 1 : 1 }]);
  }
  return { ancres, titreLivre };
}

/**
 * Document HTML → blocs du format interne.
 * toc : [{ titre, niveau, ancre }] (ancres déjà présentes dans le document) ; sinon intertitres.
 */
export function blocsHtml(doc, { toc = [], racine = doc.body ?? doc.documentElement } = {}) {
  let ancres;
  let titreLivre = null;
  const presentes = toc.filter((e) => doc.getElementById(e.ancre));
  if (presentes.length) {
    ancres = new Map(presentes.map((e) => [e.ancre, [{ titre: e.titre, niveau: e.niveau }]]));
  } else {
    ({ ancres, titreLivre } = chapitresParIntertitres(racine));
    // Le titre du livre (h1 unique en tête) n'est pas lu comme du texte.
    if (titreLivre) racine.querySelector('h1')?.remove();
  }
  const etat = { blocs: [], bloc: null };
  extraireParagraphes(doc, etat, ancres, { racine });
  return { blocs: etat.blocs.filter((b) => b.paragraphes.length || b.titre), titreLivre };
}

const A_RETIRER = 'script, style, noscript, template, nav, header, footer, aside, form, button, iframe, '
  + '[role="navigation"], [role="banner"], [role="contentinfo"], [role="complementary"], [role="search"], [aria-hidden="true"], '
  + '.mw-editsection, .noprint';

/** Encodage déclaré dans les premiers octets d'une page HTML (meta charset). */
export function encodageDeclare(octets) {
  const debut = new TextDecoder('latin1').decode(octets.subarray(0, 4096));
  return debut.match(/<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/iu)?.[1] ?? null;
}

/** Page HTML enregistrée → { titre, auteur, couverture, blocs }. */
export async function extraireHtml(octets, { progression = () => {} } = {}) {
  const texte = decoderTexte(octets, { indice: encodageDeclare(octets) });
  const doc = new DOMParser().parseFromString(texte, 'text/html');
  const meta = (nom) => espaces(doc.querySelector(`meta[name="${nom}"], meta[property="${nom}"]`)?.getAttribute('content')) || null;
  doc.querySelectorAll(A_RETIRER).forEach((e) => e.remove());
  const articles = doc.querySelectorAll('article');
  const racine = (articles.length === 1 ? articles[0] : null) ?? doc.querySelector('main, [role="main"]') ?? doc.body;
  if (!racine) throw new ErreurImport('vide');
  progression(0.5);
  const { blocs, titreLivre } = blocsHtml(doc, { racine });
  progression(1);
  return {
    titre: meta('og:title') ?? (espaces(doc.title) || titreLivre),
    auteur: meta('author') ?? meta('article:author'),
    couverture: null,
    blocs,
  };
}
