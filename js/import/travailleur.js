// Web Worker de Pivot : nettoyage du texte extrait et découpage en mots (format interne).
// Messages reçus :
//   { type: 'pdf',  pages, chapitres }   lignes positionnées de chaque page (voir nettoyage.js)
//   { type: 'epub', blocs }              paragraphes bruts par chapitre
// Messages envoyés : { type: 'progression', valeur } puis { type: 'resultat', blocs, texte }
//                    ou { type: 'erreur', code, message }.

import { blocsPdf, nettoyerBlocs, caracteresPdf } from './nettoyage.js';
import { construireTexte } from '../format-interne.js';

self.onmessage = ({ data }) => {
  try {
    let blocs;
    if (data.type === 'pdf') {
      if (caracteresPdf(data.pages) < Math.max(40, 15 * data.pages.length)) {
        self.postMessage({ type: 'erreur', code: 'pdf-scanne' });
        return;
      }
      blocs = nettoyerBlocs(blocsPdf(data.pages, data.chapitres));
    } else {
      blocs = nettoyerBlocs(data.blocs);
    }
    self.postMessage({ type: 'progression', valeur: 0.5 });
    const texte = construireTexte(blocs);
    if (!texte.mots.length) {
      self.postMessage({ type: 'erreur', code: 'vide' });
      return;
    }
    self.postMessage({ type: 'resultat', blocs, texte });
  } catch (e) {
    self.postMessage({ type: 'erreur', code: 'interne', message: String(e?.message ?? e) });
  }
};
