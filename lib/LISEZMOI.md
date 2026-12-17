# lib/

Bibliothèques tierces copiées dans le dépôt (jamais chargées depuis un CDN), chacune avec sa licence.

| Dossier  | Bibliothèque | Version | Licence | Fichiers d'origine (npm) |
|----------|--------------|---------|---------|--------------------------|
| `jszip/` | JSZip        | 3.10.2  | MIT (ou GPLv3, au choix) — `jszip/LICENCE.md` | `jszip/dist/jszip.min.js` |
| `pdfjs/` | pdf.js (Mozilla) | 6.5.438 | Apache 2.0 — `pdfjs/LICENCE.txt` | `pdfjs-dist/legacy/build/pdf.min.mjs` → `pdf.min.js`, `pdf.worker.min.mjs` → `pdf.worker.min.js` (renommés en .js pour le type MIME) |

Version « legacy » de pdf.js : compatible avec davantage de versions de Safari.
Pour mettre à jour : `npm pack <paquet>`, recopier les mêmes fichiers, incrémenter la version de l'application.
