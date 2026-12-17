# Pivot — référence projet

> À tenir à jour à chaque évolution d'une règle. Cahier des charges complet : voir l'historique de la
> conversation de lancement (phases 1 à 3) ; décisions prises avec l'utilisateur ci-dessous.

PWA de lecture rapide RSVP, interface en français, utilisée sur iPhone (Safari, écran d'accueil).
HTML/CSS/JS natifs (modules ES), sans framework ni build, servie par GitHub Pages sous `/pivot/` :
**uniquement des chemins relatifs**. 100 % locale (IndexedDB + localStorage), hors ligne via le service worker.
Bibliothèques tierces copiées dans `lib/` avec leur licence (JSZip + DOMParser pour l'ePub — pas epub.js —, pdf.js) : voir `lib/LISEZMOI.md`.
Dépôt public : jamais de livre de test (.epub, .pdf) ni de donnée personnelle.

## Méthode

- Travail par phases ; à la fin de chaque phase : pousser, donner l'URL et une courte liste de points à tester sur iPhone,
  puis **attendre le feu vert** avant la phase suivante.
- Livraison : branche de travail → pull request vers `main` → l'utilisateur fusionne → GitHub Pages publie.
- Avant de rendre la main : `node outils/verifier.cjs [dossier-captures]` tout vert (contrôles statiques, tests.html,
  parcours Chromium écran iPhone, hors ligne, aucune erreur JS/HTTP).
- Code, identifiants et commentaires en français.

## Décisions validées par l'utilisateur (avant la phase 1)

- **Durée d'affichage** : 60 000 / vitesse ms, allongée si « Pauses de ponctuation » (activé par défaut) :
  fin de phrase ×2, virgule / point-virgule / deux-points ×1,5, mot de plus de 12 lettres ×1,3 (cumulable).
  La vitesse affichée est la consigne ; la vitesse réelle des statistiques sera donc plus basse.
- **Montée en vitesse** : repart de la vitesse de départ après chaque pause. Pendant une montée, −/+, curseur et
  glissements verticaux modifient la **vitesse cible**.
- **Gestes** : glisser à gauche = phrase précédente, à droite = phrase suivante, vers le haut = +25, vers le bas = −25
  (un cran tous les 40 px). Actifs en lecture et à la pause.
- **Thème** : Automatique (suit l'iPhone, par défaut), Clair, Sombre.
- **Polices** : Inter et OpenDyslexic incluses dans `fonts/` (woff2, graisse normale, licence OFL).
- **Écran allumé** : Screen Wake Lock ; si l'API manque ou refuse, on ne fait rien (pas de vidéo muette).
- Texte de démonstration original (`js/demo.js`), 2 chapitres.

## Règles d'implémentation

- **Lettre pivot** : on compte les lettres et chiffres (`\p{L}\p{N}`) ; ponctuation de début/fin et signes internes
  (apostrophe, trait d'union) ne comptent pas et ne sont jamais pivot. 1 → 1re ; 2–5 → 2e ; 6–9 → 3e ; 10–13 → 4e ; 14+ → 5e.
- **Alignement** : `.mot-pivot` (la lettre) est en absolu sur `--position-pivot` (38 %) avec `translateX(-50%)` ;
  avant/après sont accrochés de part et d'autre. Mot trop large : taille réduite pour ce mot seulement (`affichage.js`).
- **Découpage** (`tokenizer.js`, `VERSION_TOKENIZER` à incrémenter à chaque changement de règle) : signes ouvrants
  collés au mot suivant, fermants au précédent ; « » ; : ! ? % € recollés avec une espace fine insécable ; tiret de
  dialogue (début de paragraphe ou après une fin de phrase) collé au mot suivant ; tirets d'incise alternés ouvrant/fermant ;
  nombres « 1 250 » fusionnés (groupe de 1 à 3 chiffres suivi de groupes de 3) ; paragraphe sans mot (« * * * ») ignoré.
  Début de phrase : après . ! ? … si le mot suivant commence par une majuscule, un chiffre, un guillemet ou un tiret ;
  pas après les abréviations (M., Mme, Dr, initiales…). Chaque paragraphe commence une phrase.
- **Format interne** (`format-interne.js`) : les analyseurs produisent des blocs `[{ titre, paragraphes[] }]` ;
  `construireTexte` donne `{ mots, phrases, chapitres, versionTokenizer }`. Les blocs sont stockés avec le texte
  (magasin `textes`) pour redécouper sans le fichier si le tokenizer change.
- **Moteur** (`moteur.js`) : requestAnimationFrame + performance.now ; chaque échéance part de la précédente
  (compense la dérive), recalage si retard > durée d'un mot. Titre de chapitre 1,5 s. Reprise après pause : 5 mots en
  arrière, sans remonter avant le début du chapitre ; pas de recul après un déplacement explicite (phrase, chapitre).
  Phrase précédente : début de la phrase en cours, ou de la précédente si on est sur son premier mot.
- **Marque-page** (`marque-page.js`) : index, version du tokenizer, 10 mots de contexte, nombre de mots ; si la version
  diffère, recherche du contexte (mots normalisés sans ponctuation), sinon position proportionnelle. Enregistré à la pause,
  toutes les 5 s de lecture, à chaque déplacement à la pause et quand l'application passe en arrière-plan.
- **IndexedDB** (`db.js`, base `pivot`) : migrations dans `MIGRATIONS` (ne jamais modifier une migration publiée) ;
  v1 : `livres`, `textes`, `progression` ; v2 : `stats`, `attendus`. **localStorage** : `pivot.reglages`, `pivot.dernierLivre`, `pivot.premierLancement`.
- `navigator.storage.persist()` au premier lancement.
- **Mises à jour** : `VERSION` identique dans `sw.js` et `js/version.js` ; tout fichier dans `FICHIERS` de `sw.js` ;
  bannière « Nouvelle version disponible » → message `activer` → `skipWaiting` → rechargement.
- Zone de lecture : `touch-action: none`, `overscroll-behavior: none`, zones sûres (`env(safe-area-inset-*)`),
  barre d'onglets et contrôles masqués pendant la lecture, réaffichés à la pause.

## Import des livres (phase 2, v0.2.0)

- **Répartition des tâches** : `DOMParser` (imposé pour l'ePub) et `document` (requis par pdf.js 6) n'existent pas
  dans un Web Worker. Donc : ePub décompressé (JSZip) et analysé (DOMParser) dans la page, fichier par fichier en rendant
  la main ; PDF analysé par pdf.js **dans son propre Web Worker** (`lib/pdfjs/pdf.worker.min.js`), la page ne fait que
  regrouper les morceaux de texte en lignes ; puis **nettoyage et découpage dans le worker de Pivot**
  (`js/import/travailleur.js`). Mesuré : ePub de 180 000 mots en 0,3 s, aucun blocage de l'interface > 5 ms.
- **pdf.js** : version *legacy* (polyfills pour Safari, ex. `Map.getOrInsertComputed`), fichiers renommés en `.js`
  (type MIME garanti sur GitHub Pages). Options : `isEvalSupported: false`, `useWasm: false`, `disableFontFace: true`.
  Fermeture par `loadingTask.destroy()` (`doc.destroy` n'existe plus en v6). Pas de cmaps ni de polices standard
  (inutiles pour le texte des PDF courants) : à ajouter si un PDF donne du texte illisible.
- **Identifiant** : SHA-256 du fichier (hex) ; un fichier déjà présent est refusé (« Déjà dans la bibliothèque », bouton Ouvrir).
  Format détecté par signature (`%PDF-`, `PK\3\4`), puis extension.
- **Erreurs** (`js/import/erreurs.js`) : `pdf-scanne` (moins de 15 caractères par page en moyenne, minimum 40), `drm`
  (rights.xml, sinf.xml, license.lcpl, ou encryption.xml qui chiffre autre chose que des polices offusquées),
  `mot-de-passe`, `corrompu`, `format`, `vide`, `annule`, `doublon`, `interne`. Affichées dans une feuille.
- **ePub** : métadonnées `dc:title` / `dc:creator` ; couverture (`cover-image`, `<meta name="cover">`, image nommée
  cover) réduite en JPEG 160 px (data URL dans `livres`) ; chapitres = table des matières EPUB 3 (nav) ou NCX, niveau
  principal (ses enfants s'il n'y a qu'une entrée racine), ancres comprises ; sans table : un chapitre par fichier titré
  par son premier h1–h3. Spine `linear="no"` ignoré. Ignorés : notes (`epub:type` note/footnote/endnote/noteref, rôles
  `doc-*`, classes footnote/endnote), appels de note (`<sup><a>1</a></sup>`, `[1]`), tableaux, légendes, images, nav.
  Un intertitre identique au titre du chapitre qui commence n'est pas répété.
- **PDF** (`js/import/nettoyage.js`) : lignes = éléments pdf.js dans l'ordre du flux (suit les colonnes), regroupés par
  ligne de base. En-têtes / pieds : parmi les 2 lignes les plus hautes ou les plus basses **par position** (souvent
  écrites en fin de flux), dans les 15 % du haut ou du bas, répétées sur ≥ 30 % des pages, ou numéros de page.
  Notes : lignes les plus basses en police ≤ 85 % du corps, à partir d'un appel (« 1. », « * »). Appels en exposant
  (petits chiffres surélevés) retirés. Légendes « Figure / Tableau / Illustration… n : » et leur suite en petite police.
  Tableaux : ≥ 2 lignes consécutives d'au moins 3 cellules. Paragraphes : grand interligne, retrait, tiret de dialogue,
  ligne précédente courte (par rapport au 90e centile des fins de ligne du document) finie par une ponctuation, changement
  de taille. Césures : « lec- » + « ture » recollés, trait d'union gardé si majuscule, second élément courant (être,
  même, ci, là, il…) ou premier élément courant (grand, arrière, porte…). Chapitres = signets (niveau principal) ;
  sans signets et plus de 10 pages : repères « Pages 1 à 10 »… marqués `navigation` (pas de pause de titre).
  Couverture = miniature de la page 1.
- **Stockage** : `textes` garde les blocs nettoyés (redécoupage sans le fichier si le tokenizer change) ; le fichier
  d'origine n'est pas conservé. `persist()` redemandé après chaque import si le stockage n'est pas encore persistant.
- **Mise à jour** : la page ne se recharge sur `controllerchange` que si l'utilisateur a touché « Mettre à jour »
  (à la première visite, `clients.claim()` provoquait un rechargement inattendu).
- Tests : `tests.html` (nettoyage PDF, extraction ePub, DRM, SHA-256, format) ; `outils/verifier.cjs` importe de vrais
  fichiers fabriqués par `outils/livres-essai.cjs` dans un dossier temporaire.

## Phase 3 (v0.3.0) — décisions validées par l'utilisateur

- **Chapitres sur deux niveaux** (parties puis chapitres) : table des matières ePub (nav ou NCX) et signets PDF.
  Blocs et chapitres portent `niveau: 2` pour un sous-chapitre (absent = 1). Une partie sans texte propre est gardée
  et commence au même mot que son premier chapitre ; un titre sans texte qui n'englobe rien (« Couverture ») est ignoré
  (`construireTexte`). Pause de titre unique de 1,5 s : titre de la partie (petit, au-dessus) + titre du chapitre
  (`titresA`) ; en-tête à la pause « Partie · Chapitre » (`cheminChapitre`). Intertitres égaux au titre du chapitre
  ou de sa partie non répétés (ePub et PDF). PDF : la première ligne d'une page de signet ouvre un paragraphe, sauf
  si la page précédente finit au milieu d'une phrase. Les livres importés avant la v0.3.0 gardent un seul niveau.
  Liste des chapitres : sous-chapitres en retrait, position en %, chapitre en cours signalé et visible.
- **Statistiques** (`js/stats.js`, magasin `stats`, clé `AAAA-MM-JJ|livreId`) : temps réel d'affichage de chaque mot
  pendant la lecture ; arrêt à la pause, au titre de chapitre (non compté) et à la fin ; plafond 150 % de la durée
  prévue + 50 ms ; un mot interrompu avant la moitié de sa durée compte dans le temps mais pas dans les mots.
  Tranche = vitesse instantanée du mot arrondie (montée comprise). Mots relus (recul de 5 mots) recomptés.
  Écriture à chaque pause, toutes les 5 s de lecture et en arrière-plan. **Conservées quand on supprime un livre**
  (« supprimé » dans la liste par livre ; rattachées s'il est réimporté). Historique : barres = temps lu par jour
  (couleur `--accent`, validée en clair et en sombre), le jour touché est détaillé (temps, mots, vitesse moyenne).
- **Sauvegarde** (`js/sauvegarde.js`, format 1) : `{ application: 'pivot', format, version, date, reglages, livres
  (sans couverture ni texte), marquePages, stats }`. Export : fichier préparé puis feuille « Enregistrer ou partager… »
  (Web Share avec fichier, si disponible) et « Télécharger le fichier ». Import **par fusion** : réglages remplacés ;
  marque-page le plus récent (`maj`) par livre ; stats : pour un même jour et un même livre, la mesure la plus longue
  (import idempotent) ; livres absents → magasin `attendus` (« À réimporter » dans la bibliothèque, retirés à
  l'import du même fichier). Le texte de démonstration est recréé s'il était dans la sauvegarde.
- **IndexedDB v2** : magasins `stats` et `attendus`.
- Hors ligne vérifié par `outils/verifier.cjs` : tests.html, import PDF (pdf.js + worker) et ePub, lecture, stats, export.

## État des phases

- **Phase 1** (v0.1.0) : architecture, format interne, écrans et navigation, moteur, découpage, vitesse et montée,
  commandes et gestes, Réglages, tests.html, service worker, manifest, icônes ; texte de démonstration.
- **Phase 2** (v0.2.0) : import ePub/PDF, nettoyage, SHA-256, bibliothèque (couverture, auteur, % lu, suppression), marque-page, erreurs claires.
- **Phase 3** (v0.3.0) : chapitres sur deux niveaux, statistiques (tranches de vitesse, 30 jours), export/import de sauvegarde, hors ligne complet.
