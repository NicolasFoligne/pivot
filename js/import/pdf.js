// Extraction du texte d'un PDF avec pdf.js (Mozilla).
// L'analyse du fichier se fait dans le Web Worker de pdf.js (lib/pdfjs/pdf.worker.min.js) ;
// ici on ne fait que regrouper les morceaux de texte en lignes positionnées.
// Le nettoyage (en-têtes, notes, césures…) se fait ensuite dans le worker de Pivot (nettoyage.js).

import { ErreurImport } from './erreurs.js';

const URL_PDFJS = new URL('../../lib/pdfjs/pdf.min.js', import.meta.url).href;
const URL_WORKER = new URL('../../lib/pdfjs/pdf.worker.min.js', import.meta.url).href;

let pdfjs = null;
async function chargerPdfjs() {
  if (!pdfjs) {
    pdfjs = await import(URL_PDFJS);
    pdfjs.GlobalWorkerOptions.workerSrc = URL_WORKER;
  }
  return pdfjs;
}

/**
 * Regroupe les éléments de texte d'une page (ordre du flux PDF, qui suit en général l'ordre de lecture)
 * en lignes : { segments: [{ texte, x, largeur, taille, y }], y, taille, x, xFin }.
 */
export function construireLignes(elements, hauteur) {
  const lignes = [];
  let ligne = null;
  let finDeLigne = false;
  for (const e of elements) {
    if (typeof e.str !== 'string') continue;
    const [a, b, c, d, x, yBase] = e.transform;
    const taille = Math.hypot(c, d) || Math.hypot(a, b) || e.height || 10;
    const y = hauteur - yBase;
    if (!e.str.length) { if (e.hasEOL) finDeLigne = true; continue; }
    const segment = { texte: e.str, x, largeur: e.width ?? 0, taille, y };
    const nouvelle = !ligne || finDeLigne
      || Math.abs(y - ligne.y) > 0.5 * Math.max(taille, ligne.taille)
      || x < ligne.xFin - 2 * taille;                   // retour en arrière : autre colonne ou autre ligne
    if (nouvelle) {
      ligne = { segments: [segment], y, taille, x, xFin: x + segment.largeur };
      lignes.push(ligne);
    } else {
      ligne.segments.push(segment);
      if (taille > ligne.taille) { ligne.taille = taille; ligne.y = y; }
      ligne.x = Math.min(ligne.x, x);
      ligne.xFin = Math.max(ligne.xFin, x + segment.largeur);
    }
    finDeLigne = !!e.hasEOL;
  }
  return lignes;
}

async function signets(doc) {
  try {
    const plan = await doc.getOutline();
    if (!plan?.length) return [];
    // Un seul signet racine (souvent le titre du livre) : on prend ses enfants.
    const racines = plan.length === 1 && plan[0].items?.length ? plan[0].items : plan;
    const page = async (item) => {
      try {
        const dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest;
        if (!Array.isArray(dest)) return null;
        return typeof dest[0] === 'number' ? dest[0] + 1 : (await doc.getPageIndex(dest[0])) + 1;
      } catch { return null; }      // signet sans destination valide : ignoré
    };
    // Deux niveaux : parties puis chapitres.
    const chapitres = [];
    for (const item of racines) {
      const p = await page(item);
      if (p) chapitres.push({ titre: (item.title ?? '').trim(), page: p });
      for (const sous of item.items ?? []) {
        const ps = await page(sous);
        if (ps) chapitres.push({ titre: (sous.title ?? '').trim(), page: ps, niveau: 2 });
      }
    }
    return chapitres.filter((c) => c.titre);
  } catch {
    return [];
  }
}

/** Miniature JPEG (data URL) d'une page, servant de couverture ; null en cas d'échec. */
async function miniaturePage(page) {
  try {
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 160 / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.min(Math.round(viewport.height), 320);
    const contexte = canvas.getContext('2d');
    contexte.fillStyle = '#ffffff';
    contexte.fillRect(0, 0, canvas.width, canvas.height);
    const rendu = page.render({ canvasContext: contexte, viewport });
    const delai = new Promise((_, rejeter) => setTimeout(() => { rendu.cancel?.(); rejeter(new Error('délai')); }, 5000));
    await Promise.race([rendu.promise, delai]);
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch {
    return null;
  }
}

function nettoyerMeta(valeur) {
  const v = typeof valeur === 'string' ? valeur.replace(/^Microsoft Word - /u, '').replace(/\.(docx?|odt|rtf|pages)$/iu, '').trim() : '';
  return v && !/^(untitled|sans titre|document\d*)$/iu.test(v) ? v : null;
}

/**
 * octets : Uint8Array (transféré à pdf.js). progression(0..1).
 * Renvoie { titre, auteur, couverture, pages, chapitres }.
 */
export async function extrairePdf(octets, { progression = () => {}, signal } = {}) {
  const lib = await chargerPdfjs();
  const tache = lib.getDocument({
    data: octets,
    isEvalSupported: false,
    useWasm: false,
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    stopAtErrors: false,
    verbosity: 0,
  });
  let doc;
  try {
    doc = await tache.promise;
  } catch (e) {
    await tache.destroy().catch(() => {});
    if (e?.name === 'PasswordException') throw new ErreurImport('mot-de-passe');
    throw new ErreurImport('corrompu', { cause: e });
  }
  try {
    const meta = await doc.getMetadata().catch(() => null);
    const chapitres = await signets(doc);
    const pages = [];
    let couverture = null;
    for (let n = 1; n <= doc.numPages; n++) {
      if (signal?.aborted) throw new ErreurImport('annule');
      const page = await doc.getPage(n);
      const { width: largeur, height: hauteur } = page.getViewport({ scale: 1 });
      if (n === 1) couverture = await miniaturePage(page);
      const contenu = await page.getTextContent();
      pages.push({ numero: n, hauteur, largeur, lignes: construireLignes(contenu.items, hauteur) });
      page.cleanup();
      progression(n / doc.numPages);
    }
    return {
      titre: nettoyerMeta(meta?.info?.Title),
      auteur: nettoyerMeta(meta?.info?.Author),
      couverture,
      pages,
      chapitres,
    };
  } catch (e) {
    if (e instanceof ErreurImport) throw e;
    throw new ErreurImport('corrompu', { cause: e });
  } finally {
    await tache.destroy().catch(() => {});
  }
}
