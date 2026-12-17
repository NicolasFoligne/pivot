// IndexedDB : base « pivot », schéma versionné avec migrations.
//
// Pour faire évoluer le schéma : AJOUTER une fonction à la fin de MIGRATIONS
// (ne jamais modifier une migration déjà publiée). La version de la base est
// le nombre de migrations ; chaque migration manquante est jouée dans l'ordre.

const NOM = 'pivot';

export const MIGRATIONS = [
  // v1 : livres (métadonnées), textes (format interne découpé), progression (marque-pages).
  (db) => {
    db.createObjectStore('livres', { keyPath: 'id' });
    db.createObjectStore('textes', { keyPath: 'id' });
    db.createObjectStore('progression', { keyPath: 'livreId' });
  },
  // v2 (phase 3) : stats (cumuls par jour et par livre, clé « AAAA-MM-JJ|livreId ») et
  // attendus (livres d'une sauvegarde importée, à réimporter : leur fichier n'est pas dans la sauvegarde).
  (db) => {
    db.createObjectStore('stats', { keyPath: 'cle' });
    db.createObjectStore('attendus', { keyPath: 'id' });
  },
];

export const VERSION_DB = MIGRATIONS.length;

let ouverture = null;

export function ouvrir() {
  if (ouverture) return ouverture;
  ouverture = new Promise((resoudre, rejeter) => {
    const req = indexedDB.open(NOM, VERSION_DB);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      for (let v = e.oldVersion; v < VERSION_DB; v++) MIGRATIONS[v](db, req.transaction);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); ouverture = null; };
      resoudre(db);
    };
    req.onerror = () => { ouverture = null; rejeter(req.error); };
    req.onblocked = () => console.warn('Base Pivot bloquée par un autre onglet');
  });
  return ouverture;
}

async function transaction(magasins, mode, action) {
  const db = await ouvrir();
  return new Promise((resoudre, rejeter) => {
    const tx = db.transaction(magasins, mode);
    let resultat;
    Promise.resolve(action(tx)).then((r) => { resultat = r; }, rejeter);
    tx.oncomplete = () => resoudre(resultat);
    tx.onerror = () => rejeter(tx.error);
    tx.onabort = () => rejeter(tx.error ?? new Error('Transaction annulée'));
  });
}

const enPromesse = (req) => new Promise((ok, ko) => { req.onsuccess = () => ok(req.result); req.onerror = () => ko(req.error); });

export const lire = (magasin, cle) =>
  transaction([magasin], 'readonly', (tx) => enPromesse(tx.objectStore(magasin).get(cle)));

export const tout = (magasin) =>
  transaction([magasin], 'readonly', (tx) => enPromesse(tx.objectStore(magasin).getAll()));

export const ecrire = (magasin, valeur) =>
  transaction([magasin], 'readwrite', (tx) => { tx.objectStore(magasin).put(valeur); });

export const supprimer = (magasin, cle) =>
  transaction([magasin], 'readwrite', (tx) => { tx.objectStore(magasin).delete(cle); });

/** Écrit plusieurs enregistrements dans une seule transaction : [[magasin, valeur], …]. */
export function ecrireTout(entrees) {
  const magasins = [...new Set(entrees.map(([m]) => m))];
  return transaction(magasins, 'readwrite', (tx) => {
    for (const [m, v] of entrees) tx.objectStore(m).put(v);
  });
}

/**
 * Lit puis réécrit des enregistrements dans une seule transaction :
 * pour chaque valeur, fn(ancien | undefined, valeur) donne ce qu'il faut écrire (ou null pour ne rien écrire).
 */
export function fusionner(magasin, cle, valeurs, fn) {
  return transaction([magasin], 'readwrite', (tx) => {
    const store = tx.objectStore(magasin);
    for (const v of valeurs) {
      const req = store.get(v[cle]);
      req.onsuccess = () => {
        const resultat = fn(req.result, v);
        if (resultat) store.put(resultat);
      };
    }
  });
}

/** Lit plusieurs magasins en entier dans une seule transaction (état cohérent). */
export function lireTout(magasins) {
  return transaction(magasins, 'readonly', (tx) => Promise.all(magasins.map((m) => enPromesse(tx.objectStore(m).getAll()))));
}

export function supprimerLivre(id) {
  return transaction(['livres', 'textes', 'progression'], 'readwrite', (tx) => {
    tx.objectStore('livres').delete(id);
    tx.objectStore('textes').delete(id);
    tx.objectStore('progression').delete(id);
  });
}
