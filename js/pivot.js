// Calcul de la lettre pivot d'un mot (module pur).
//
// Règle : on compte les lettres et chiffres du mot (la ponctuation de début, de fin
// et les signes internes comme l'apostrophe ou le trait d'union ne comptent pas) :
//   1 lettre → 1re ; 2 à 5 → 2e ; 6 à 9 → 3e ; 10 à 13 → 4e ; 14 et plus → 5e.
// Le pivot est toujours une lettre (ou un chiffre), jamais un signe : « c'est » → « e ».

const ALPHANUM = /[\p{L}\p{N}]/u;

export function rangPivot(nbLettres) {
  if (nbLettres <= 1) return 1;
  if (nbLettres <= 5) return 2;
  if (nbLettres <= 9) return 3;
  if (nbLettres <= 13) return 4;
  return 5;
}

/** Position (en caractères, pas en unités UTF-16) de la lettre pivot. */
export function indexPivot(mot) {
  const caracteres = Array.from(mot);
  const lettres = [];
  caracteres.forEach((c, i) => { if (ALPHANUM.test(c)) lettres.push(i); });
  if (!lettres.length) return Math.max(0, Math.floor((caracteres.length - 1) / 2));
  return lettres[rangPivot(lettres.length) - 1];
}

/** Découpe un mot en trois parties : avant le pivot, pivot, après le pivot. */
export function decouperMot(mot) {
  const caracteres = Array.from(mot);
  const i = indexPivot(mot);
  return {
    avant: caracteres.slice(0, i).join(''),
    pivot: caracteres[i] ?? '',
    apres: caracteres.slice(i + 1).join(''),
  };
}

/** Nombre de lettres et chiffres (sert aussi au facteur « mot long »). */
export function nombreDeLettres(mot) {
  let n = 0;
  for (const c of mot) if (ALPHANUM.test(c)) n++;
  return n;
}
