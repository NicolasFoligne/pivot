// Nettoyage du texte extrait des livres (module pur : Web Worker et tests.html).
//
// Pour tous les formats : ligatures, césures conditionnelles, caractères invisibles, espaces multiples.
// Pour le PDF, à partir des lignes positionnées de chaque page :
//   en-têtes et pieds de page répétés, numéros de page, notes de bas de page (petite police en bas de page),
//   appels de note en exposant, légendes (« Figure 3 : … »), tableaux, mots coupés en fin de ligne,
//   puis reconstitution des paragraphes.
//
// Une ligne PDF : { segments: [{ texte, x, largeur, taille, y }], y, taille, x, xFin }
//   y = distance de la ligne de base au HAUT de la page ; taille = corps du texte (pt).
// Une page PDF : { numero, hauteur, largeur, lignes: [...] }

const LIGATURES = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st' };
const RE_LIGATURES = /[ﬀ-ﬆ]/gu;
// Césure conditionnelle, espaces et jonctions de largeur nulle, marque d'ordre, caractères de contrôle.
const RE_INVISIBLES = /[\u00AD\u200B-\u200D\u2060\uFEFF\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu;
// Espaces « ordinaires » (les insécables \u00A0, \u202F et \u2007 sont conservées).
const RE_ESPACES = /[ \t\n\r\u2000-\u2006\u2008-\u200A\u205F\u3000]+/gu;

/** Nettoyage commun à tous les formats. */
export function nettoyerParagraphe(texte) {
  return (texte ?? '')
    .normalize('NFC')
    .replace(RE_LIGATURES, (l) => LIGATURES[l] ?? l)
    .replace(RE_INVISIBLES, '')
    .replace(RE_ESPACES, ' ')
    .replace(/ ?([\u00A0\u202F\u2007]) ?/gu, '$1')   // « mot  \u00A0 ? » → « mot\u00A0? »
    .replace(/([\u00A0\u202F\u2007])[\u00A0\u202F\u2007]+/gu, '$1')
    .trim();
}

/** Nettoie des blocs [{ titre, paragraphes }] (ePub) ; retire les paragraphes vides. */
export function nettoyerBlocs(blocs) {
  return blocs
    .map((b) => ({ ...b, titre: b.titre ? nettoyerParagraphe(b.titre) : null, paragraphes: b.paragraphes.map(nettoyerParagraphe).filter(Boolean) }))
    // Un chapitre sans texte est gardé s'il a un titre : c'est peut-être une partie qui englobe
    // les chapitres suivants (construireTexte décide).
    .filter((b) => b.paragraphes.length || (b.titre && !b.navigation));
}

// ------------------------------------------------------------------ Mots coupés

// Seconds éléments de mots composés : « peut-|être », « lui-|même », « va-t-|il » gardent leur trait d'union.
const SECONDS_ELEMENTS = new Set(('même mêmes être ci là dire t il ils elle elles on je tu nous vous le la les moi toi lui leur leurs '
  + 'y en ce delà deçà dessus dessous dedans dehors devant derrière bas haut mère mères père pères fils fille filles '
  + 'sœur sœurs frère frères parents uns unes unes autres').split(' '));
// Premiers éléments fréquents : « grand-|mère », « arrière-|plan », « porte-|monnaie »…
const PREMIERS_ELEMENTS = new Set(('grand grands grande grandes demi mi semi arrière avant après porte garde chef belle beau beaux '
  + 'petit petite petits petites nouveau nouvelle ex vice sous sans non quasi tout toute rendez va laissez abat cache coupe '
  + 'chou timbre arc après-midi c\'est-à').split(' '));

/**
 * Recolle un mot coupé en fin de ligne : « lec- » + « ture » → « lecture ».
 * Garde le trait d'union des mots composés (« peut-être », « Jean-Pierre », « grand-mère »).
 * Renvoie le texte joint, ou null si `gauche` ne finit pas par une coupure.
 */
export function joindreCesure(gauche, droite) {
  const fin = gauche.match(/(\p{L}+)-$/u);
  const debut = droite.match(/^(\p{L}+)/u);
  if (!fin || !debut) return null;
  const premier = fin[1].toLowerCase();
  const second = debut[1];
  const garder = second[0] !== second[0].toLowerCase()       // majuscule : Jean-Pierre
    || SECONDS_ELEMENTS.has(second.toLowerCase())
    || PREMIERS_ELEMENTS.has(premier)
    || /-t$/u.test(gauche.slice(0, -1));                      // « a-t- » + « il »
  return gauche.slice(0, garder ? undefined : -1) + droite;
}

/** Coupures restées au milieu d'une ligne : « lec- ture » → « lecture ». */
export function recollerCesures(texte) {
  return texte.replace(/(\S*\p{L})- +(\p{L}\S*)/gu, (tout, g, d) => {
    if (/^(et|ou)$/u.test(d.match(/^\p{L}+/u)?.[0] ?? '')) return tout;   // « pré- et post- »
    return joindreCesure(`${g}-`, d) ?? tout;
  });
}

// ------------------------------------------------------------------ PDF : lignes

const mediane = (valeurs) => {
  if (!valeurs.length) return 0;
  const v = [...valeurs].sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)];
};

/** Texte d'une ligne à partir de ses segments (espace ajoutée si l'écart le justifie). */
export function texteDeLigne(ligne) {
  let texte = '';
  let precedent = null;
  for (const s of ligne.segments) {
    if (precedent && !/\s$/u.test(texte) && !/^\s/u.test(s.texte)) {
      const ecart = s.x - (precedent.x + precedent.largeur);
      if (ecart > 0.15 * Math.min(s.taille, precedent.taille)) texte += ' ';
    }
    texte += s.texte;
    precedent = s;
  }
  return texte.replace(/\s+/gu, ' ').trim();
}

/** Retire les appels de note en exposant (« mot¹ », « mot* ») : petits chiffres ou symboles surélevés. */
export function retirerAppelsDeNote(ligne) {
  const corps = Math.max(...ligne.segments.map((s) => s.taille));
  const base = ligne.segments.find((s) => s.taille === corps)?.y ?? ligne.y;
  const segments = ligne.segments.filter((s) => !(
    s.taille <= 0.8 * corps
    && base - s.y > 0.2 * corps
    && /^\s*(?:\d{1,3}|[*†‡]+|\(\d{1,3}\)|\[\d{1,3}\])\s*$/u.test(s.texte)));
  return segments.length === ligne.segments.length ? ligne : { ...ligne, segments };
}

const signature = (texte) => texte.toLowerCase().replace(/\d+/gu, '#').replace(/\b[ivxlcdm]+\b/gu, '#').replace(/[\s\p{P}]+/gu, ' ').trim();

const RE_NUMERO_PAGE = /^[\s\-–—([]*(?:p\.|page|pages)?\s*(?:\d{1,4}|[ivxlcdm]{1,7})(?:\s*(?:\/|sur|of|de)\s*\d{1,4})?[\s\-–—)\]]*$/iu;
const RE_LEGENDE = /^(?:figure|fig\.|tableau|table|illustration|image|photo|photographie|graphique|schéma|carte|planche|source)\s*(?:n°\s*)?[\dIVXivx]*(?:\.\d+)?\s*[.:–—-]/iu;
const RE_DEBUT_NOTE = /^(?:\d{1,3}|[*†‡]+|\(\d{1,3}\)|\[\d{1,3}\])(?:[\s.)]|\p{Lu})/u;

/** Ligne de tableau : au moins 3 cellules séparées par de grands blancs. */
function estLigneDeTableau(ligne) {
  let cellules = 1;
  for (let i = 1; i < ligne.segments.length; i++) {
    const a = ligne.segments[i - 1], b = ligne.segments[i];
    if (!b.texte.trim()) continue;
    if (b.x - (a.x + a.largeur) > 1.5 * Math.max(a.taille, b.taille)) cellules++;
  }
  return cellules >= 3;
}

/**
 * Supprime de chaque page les en-têtes, pieds de page, numéros de page, notes de bas de page,
 * légendes et tableaux. Renvoie de nouvelles pages (lignes avec .texte calculé).
 */
export function filtrerPagesPdf(pages) {
  const avecTexte = pages.map((p) => ({
    ...p,
    lignes: p.lignes.map(retirerAppelsDeNote).map((l) => ({ ...l, texte: texteDeLigne(l) })).filter((l) => l.texte),
  }));

  // Corps du texte : taille la plus fréquente, pondérée par la longueur.
  const tailles = [];
  for (const p of avecTexte) for (const l of p.lignes) for (let i = 0; i < Math.min(l.texte.length, 200); i += 10) tailles.push(Math.round(l.taille * 2) / 2);
  const corps = mediane(tailles) || 10;

  // En-têtes et pieds de page : les 2 lignes les plus hautes et les 2 plus basses de la page
  // (d'après leur position : beaucoup de logiciels les écrivent à la fin du flux), si elles se répètent.
  const nbPages = avecTexte.filter((p) => p.lignes.length).length;
  const seuil = Math.max(2, Math.ceil(0.3 * nbPages));
  for (const p of avecTexte) {
    const ys = p.lignes.map((l) => l.y).sort((a, b) => a - b);
    p.yHaut = ys[Math.min(1, ys.length - 1)];
    p.yBas = ys[Math.max(0, ys.length - 2)];
  }
  const enMarge = (p, l) => {
    const h = p.hauteur || 800;
    return (l.y <= p.yHaut && l.y < 0.15 * h) || (l.y >= p.yBas && l.y > 0.85 * h);
  };
  const compte = new Map();
  for (const p of avecTexte) {
    const vues = new Set();
    p.lignes.forEach((l) => { if (enMarge(p, l)) vues.add(signature(l.texte)); });
    for (const s of vues) compte.set(s, (compte.get(s) ?? 0) + 1);
  }

  return avecTexte.map((p) => {
    // Lignes triées de haut en bas pour juger des marges.
    let lignes = p.lignes
      .filter((l) => !(enMarge(p, l) && (RE_NUMERO_PAGE.test(l.texte) || (nbPages >= 2 && compte.get(signature(l.texte)) >= seuil))));

    // Notes de bas de page : lignes les plus basses de la page, en petite police, dont le bloc commence
    // par un appel de note (« 1. », « * »…). Recherche sur une copie triée par position verticale.
    const parHauteur = [...lignes].sort((a, b) => a.y - b.y);
    let debutNotes = parHauteur.length;
    while (debutNotes > 0 && parHauteur[debutNotes - 1].taille <= 0.85 * corps) debutNotes--;
    if (debutNotes < parHauteur.length) {
      const bloc = parHauteur.slice(debutNotes);
      const premiereNote = bloc.findIndex((l) => RE_DEBUT_NOTE.test(l.texte));
      if (premiereNote >= 0 && bloc[premiereNote].y > 0.45 * (p.hauteur || 800)) {
        const notes = new Set(bloc.slice(premiereNote));
        lignes = lignes.filter((l) => !notes.has(l));
      }
    }

    // Légendes : « Figure 2 : … » et les petites lignes qui suivent.
    const gardees = [];
    for (let i = 0; i < lignes.length; i++) {
      const l = lignes[i];
      if (RE_LEGENDE.test(l.texte)) {
        while (i + 1 < lignes.length && lignes[i + 1].taille <= 0.9 * corps && !RE_LEGENDE.test(lignes[i + 1].texte)) i++;
        continue;
      }
      gardees.push(l);
    }

    // Tableaux : au moins 2 lignes consécutives à 3 cellules ou plus.
    const tableau = gardees.map(estLigneDeTableau);
    lignes = gardees.filter((_, i) => !(tableau[i] && (tableau[i - 1] || tableau[i + 1])));
    return { ...p, lignes, corps };
  });
}

/**
 * Reconstitue les paragraphes d'un PDF filtré : [{ texte, page }] (page = numéro de la 1re ligne).
 * Nouveau paragraphe : grand espace vertical, retrait de première ligne, tiret de dialogue,
 * ligne précédente courte terminée par une ponctuation finale, changement net de taille (titre).
 */
/** coupures : pages où commence un chapitre (signet) : leur première ligne ouvre un paragraphe. */
export function paragraphesPdf(pages, { coupures = new Set() } = {}) {
  const paragraphes = [];
  let courant = null;
  let precedente = null;   // { ligne, page }
  // Fin de ligne « pleine » : 90e centile sur tout le document (une page presque vide ne fausse rien).
  const fins = pages.flatMap((p) => p.lignes.map((l) => l.xFin)).sort((a, b) => a - b);
  const finTypique = fins.length ? fins[Math.floor(0.9 * (fins.length - 1))] : 0;

  const fermer = () => {
    if (courant) {
      const texte = nettoyerParagraphe(recollerCesures(courant.texte));
      if (texte) paragraphes.push({ texte, page: courant.page });
    }
    courant = null;
  };

  for (const p of pages) {
    if (!p.lignes.length) continue;
    const corps = p.corps ?? mediane(p.lignes.map((l) => l.taille));
    const marge = mediane(p.lignes.map((l) => Math.round(l.x)));
    const ecarts = [];
    for (let i = 1; i < p.lignes.length; i++) {
      const e = p.lignes[i].y - p.lignes[i - 1].y;
      if (e > 0) ecarts.push(e);
    }
    const interligne = mediane(ecarts) || corps * 1.3;

    p.lignes.forEach((ligne, rang) => {
      const texte = ligne.texte;
      const titre = ligne.taille > 1.15 * corps;
      // Début d'une page de chapitre : nouveau paragraphe, sauf si la page précédente finit
      // visiblement au milieu d'une phrase (ligne pleine sans ponctuation finale).
      const suite = precedente && precedente.ligne.xFin >= finTypique - 2.5 * corps && !/[.!?…»:]$/u.test(precedente.ligne.texte);
      let nouveau = !courant || (rang === 0 && coupures.has(p.numero) && !suite);
      if (!nouveau && precedente) {
        const memePage = precedente.page === p.numero;
        const prec = precedente.ligne;
        const ecart = memePage ? ligne.y - prec.y : 0;
        const retrait = ligne.x > marge + 0.8 * corps && Math.abs(prec.x - marge) < 0.8 * corps;
        const precCourte = prec.xFin < finTypique - 2.5 * corps && /[.!?…»:]$/u.test(prec.texte);
        nouveau = (memePage && ecart > 1.6 * interligne)
          || retrait
          || /^[—–]/u.test(texte)
          || precCourte
          || titre !== precedente.titre;
      }
      if (nouveau) {
        fermer();
        courant = { texte, page: p.numero };
      } else {
        courant.texte = joindreCesure(courant.texte, texte) ?? `${courant.texte} ${texte}`;
      }
      precedente = { ligne, page: p.numero, titre };
    });
  }
  fermer();
  return paragraphes;
}

/**
 * PDF complet → blocs du format interne.
 * chapitres : [{ titre, page }] (signets du PDF) ; à défaut, repères de navigation toutes les 10 pages.
 */
export function blocsPdf(pages, chapitres = []) {
  const nbPages = pages.length ? Math.max(...pages.map((p) => p.numero)) : 0;
  let decoupage = [...chapitres].filter((c) => c.titre && c.page >= 1).sort((a, b) => a.page - b.page);
  const paragraphes = paragraphesPdf(filtrerPagesPdf(pages), { coupures: new Set(decoupage.map((c) => c.page)) });
  if (!decoupage.length && nbPages > 10) {
    decoupage = [];
    for (let debut = 1; debut <= nbPages; debut += 10) {
      decoupage.push({ titre: `Pages ${debut} à ${Math.min(nbPages, debut + 9)}`, page: debut, navigation: true });
    }
  }
  const blocs = [];
  let bloc = { titre: null, paragraphes: [] };
  let titresRecents = [];
  let i = 0;
  for (const par of paragraphes) {
    while (i < decoupage.length && decoupage[i].page <= par.page) {
      if (bloc.paragraphes.length || bloc.titre) blocs.push(bloc);
      const c = decoupage[i];
      bloc = { titre: c.titre, paragraphes: [], ...(c.navigation ? { navigation: true } : {}), ...(c.niveau > 1 ? { niveau: c.niveau } : {}) };
      if (!c.navigation) titresRecents.push(c.titre);
      i++;
    }
    // Le titre du chapitre (et celui de la partie qui l'englobe) est déjà affiché par le lecteur.
    if (!bloc.paragraphes.length && titresRecents.some((t) => memeTitre(par.texte, t))) continue;
    bloc.paragraphes.push(par.texte);
    titresRecents = [];
  }
  blocs.push(bloc);
  // Chapitres situés après le dernier paragraphe : ignorés.
  return blocs.filter((b) => b.paragraphes.length || (b.titre && !b.navigation));
}

const normaliserTitre = (t) => (t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const memeTitre = (a, b) => !!normaliserTitre(a) && normaliserTitre(a) === normaliserTitre(b);

/** Nombre de caractères visibles : sert à repérer un PDF scanné (sans couche texte). */
export function caracteresPdf(pages) {
  let n = 0;
  for (const p of pages) for (const l of p.lignes) for (const s of l.segments) n += s.texte.replace(/\s/gu, '').length;
  return n;
}
