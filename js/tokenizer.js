// Découpage du texte en mots affichables (règles typographiques françaises).
// Module pur : utilisable dans la page, dans un Web Worker et dans tests.html.
//
// Incrémenter VERSION_TOKENIZER à CHAQUE changement de règle de découpage :
// les marque-pages enregistrés avec une autre version sont repositionnés
// en recherchant les mots qui les entourent (voir marque-page.js).

export const VERSION_TOKENIZER = 1;

const FINE = '\u202F';          // espace fine insécable
const INSECABLE = '\u00A0';     // espace insécable

const ALPHANUM = /[\p{L}\p{N}]/u;
// Espaces qui séparent les mots (les espaces insécables séparent aussi :
// les règles ci-dessous recollent ce qui doit l'être).
const ESPACES = /[\s\u00A0\u202F\u2007\u2000-\u200A\u3000]+/u;

// Ponctuation ouvrante : rattachée au mot SUIVANT.
const OUVRANTS = new Set(['«', '“', '‘', '„', '‹', '(', '[', '{', '¿', '¡']);
// Ponctuation fermante : rattachée au mot PRÉCÉDENT.
const FERMANTS = new Set(['»', '”', '’', '›', ')', ']', '}', ',', '.', ';', ':', '!', '?', '…', '%', '‰', '€', '$', '£', '°', '/']);
// Symboles isolés qui annoncent ce qui suit (puces, renvois).
const ANNONCES = new Set(['•', '·', '§', '#', '№', '*', '†', '‡', '→', '–', '—', '-']);
const TIRETS = /^(?:—|–|-{1,2})$/u;

// Espace utilisée pour recoller un signe à son mot.
const AVANT_FERMANT = { '»': FINE, ';': FINE, ':': FINE, '!': FINE, '?': FINE, '%': FINE, '‰': FINE, '€': FINE, '$': FINE, '£': FINE, '›': FINE };
const APRES_OUVRANT = { '«': FINE, '‹': FINE };

const contientAlphanum = (s) => ALPHANUM.test(s);

/** Ponctuation qui termine une phrase (après retrait des signes fermants). */
export function finitUnePhrase(mot) {
  const coeur = mot.replace(/[»”’›)\]}\s\u00A0\u202F—–]+$/u, '');
  return /(?:[.!?…]|\.\.\.)$/u.test(coeur);
}

function categorie(signe) {
  const premiers = Array.from(signe);
  if (premiers.every((c) => OUVRANTS.has(c))) return 'ouvrant';
  if (premiers.every((c) => FERMANTS.has(c))) return 'fermant';
  if (premiers.every((c) => ANNONCES.has(c))) return 'annonce';
  return 'fermant';
}

/**
 * Découpe un paragraphe en mots affichables.
 * - « l'homme », « aujourd'hui » : un seul mot (l'apostrophe ne sépare pas) ;
 * - « », “ ”, ( ), —, :, ;, ?, !, … sont recollés au mot voisin (jamais seuls) ;
 * - tirets de dialogue (début de paragraphe ou après une fin de phrase) : collés au mot suivant ;
 *   tirets d'incise : le premier ouvre (collé au mot suivant), le second ferme (collé au précédent) ;
 * - nombres : « 1 250 » (espace normale, insécable ou fine) forme un seul mot ; « 3,5 » aussi.
 */
export function segmenter(paragraphe) {
  const brut = paragraphe.normalize('NFC').split(ESPACES).filter(Boolean);
  const mots = [];
  let enAttente = '';        // signes ouvrants à placer devant le prochain mot
  let inciseOuverte = false;
  let precedentBrut = '';    // dernier élément brut rencontré

  const coller = (signe, espace) => {
    if (enAttente) { enAttente += signe + espace; return; }
    if (mots.length) { mots[mots.length - 1] += espace + signe; return; }
    enAttente = signe + (espace || FINE);   // rien avant : on le garde pour le mot suivant
  };

  for (const element of brut) {
    if (contientAlphanum(element)) {
      const precedent = mots[mots.length - 1];
      if (!enAttente && precedent !== undefined
          && /^[^\p{L}\p{N}]*\d{1,3}(?:\u202F\d{3})*$/u.test(precedent)
          && /^\d{3}(?:[.,]\d+)?[^\p{L}\p{N}]*$/u.test(element)) {
        mots[mots.length - 1] = precedent + FINE + element;   // 1 250 → « 1 250 »
      } else {
        mots.push(enAttente + element);
        enAttente = '';
      }
      if (finitUnePhrase(element)) inciseOuverte = false;
      precedentBrut = element;
      continue;
    }

    // Élément sans lettre ni chiffre : un signe à recoller.
    if (TIRETS.test(element)) {
      const dialogue = !precedentBrut || (finitUnePhrase(precedentBrut) && !inciseOuverte);
      if (dialogue || !inciseOuverte) {
        enAttente += element + INSECABLE;
        if (!dialogue) inciseOuverte = true;
      } else {
        coller(element, INSECABLE);
        inciseOuverte = false;
      }
    } else {
      const type = categorie(element);
      if (type === 'ouvrant') {
        enAttente += element + (APRES_OUVRANT[Array.from(element)[0]] ?? '');
      } else if (type === 'annonce') {
        enAttente += element + INSECABLE;
      } else {
        coller(element, AVANT_FERMANT[Array.from(element)[0]] ?? '');
        if (finitUnePhrase(element)) inciseOuverte = false;
      }
    }
    precedentBrut = element;
  }

  if (enAttente && mots.length) {
    mots[mots.length - 1] += INSECABLE + enAttente.replace(/[\u00A0\u202F]+$/u, '');
  }
  // Un paragraphe sans aucun mot (« * * * ») ne produit rien : jamais de symbole seul.
  return mots;
}

const ABREVIATIONS = /^(?:\p{Lu}|M|MM|Mme|Mmes|Mlle|Mlles|Me|Dr|Pr|St|Ste|cf|p|pp|vol|chap|av|apr|J\.-C|n°|no)\.$/u;

/** Le mot peut-il commencer une phrase (majuscule, chiffre, guillemet ou tiret de dialogue) ? */
function peutCommencer(mot) {
  if (/^[«“‘—–-]/u.test(mot)) return true;
  const premier = mot.match(ALPHANUM);
  return !!premier && (premier[0] !== premier[0].toLowerCase() || /\p{N}/u.test(premier[0]));
}

/** Fin de phrase entre deux mots consécutifs ? */
export function finDePhraseEntre(mot, suivant) {
  if (!finitUnePhrase(mot)) return false;
  const coeur = mot.replace(/^[^\p{L}\p{N}]+/u, '').replace(/[»”’›)\]}\s\u00A0\u202F—–]+$/u, '');
  if (ABREVIATIONS.test(coeur)) return false;
  return peutCommencer(suivant);
}
