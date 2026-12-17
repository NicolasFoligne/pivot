# Pivot — lecture rapide

Application web progressive (PWA) de lecture rapide **mot à mot** (méthode RSVP), pensée pour l'iPhone
(Safari, ajoutée à l'écran d'accueil). Chaque mot s'affiche au centre de l'écran, aligné sur sa
**lettre pivot**, qui reste toujours à la même place entre deux repères : l'œil ne bouge pas.

100 % locale : aucun serveur, aucun compte, aucune donnée envoyée. Fonctionne hors ligne.

## Fonctionnalités

- Affichage aligné sur la lettre pivot (en couleur ou non), avec réduction automatique des mots trop larges.
- Découpage adapté au français : apostrophes, guillemets « », tirets de dialogue et d'incise, nombres (« 1 250 », « 3,5 »),
  espaces insécables ; jamais de symbole affiché seul.
- Vitesse de 250 à 1000 mots/min (pas de 25), pauses de ponctuation, **montée en vitesse** (ex. 300 → 750 en 30 s).
- Commandes : tap = pause/reprise (barre d'espace sur ordinateur), reprise 5 mots en arrière, phrase précédente/suivante,
  glissements (gauche/droite : phrases ; haut/bas : vitesse ±25), chapitres, progression et temps restant.
- Réglages : police (Serif, Sans serif, Monospace, OpenDyslexic), taille, thème automatique/clair/sombre, repères,
  couleur du pivot, aperçu en direct.
- Écran gardé allumé pendant la lecture, mises à jour signalées par une bannière.
- Import de livres **ePub** et **PDF** depuis l'app Fichiers, avec barre de progression : texte nettoyé
  (en-têtes, pieds de page, numéros de page, notes de bas de page, légendes, tableaux, mots coupés, ligatures),
  chapitres tirés de la table des matières (ePub) ou des signets (PDF) sur **deux niveaux** (parties et chapitres), couverture.
- Chaque livre est identifié par l'empreinte SHA-256 du fichier : pas de double import.
- Marque-page automatique au mot près, conservé même si les règles de découpage évoluent.
- Messages clairs pour un PDF scanné, un ePub protégé par DRM, un PDF à mot de passe ou un fichier endommagé.
- Titres de chapitre affichés 1,5 s (titre de la partie au-dessus de celui du chapitre), liste des chapitres avec
  la position de chacun.
- **Statistiques** par livre et au total : temps de lecture, mots lus, vitesse moyenne réelle (pauses exclues),
  temps et mots par tranche de vitesse (250–374 … 875–1000 mots/min), historique des 30 derniers jours.
- **Sauvegarde** : export JSON (livres sans leurs fichiers, marque-pages, statistiques, réglages) et import par fusion ;
  les livres absents de l'appareil sont listés « À réimporter » et retrouvent marque-page et statistiques par leur empreinte.
- Tout fonctionne hors ligne, imports compris.

## Structure

```
index.html          application (une seule page)
tests.html          tests automatiques : découpage, lettre pivot, nettoyage, chapitres, stats, sauvegarde (vert / rouge)
manifest.json       manifest PWA        sw.js       service worker (cache versionné)
css/app.css         styles              fonts/      Inter, OpenDyslexic (licence SIL OFL)
icons/              icônes (source : icone.svg)    lib/   JSZip, pdf.js (avec leurs licences)
js/
  tokenizer.js      découpage en mots (règles françaises, VERSION_TOKENIZER)
  pivot.js          calcul de la lettre pivot
  format-interne.js format commun { mots, phrases, chapitres } + durées d'affichage
  moteur.js         moteur RSVP (minutage, montée en vitesse, phrases, chapitres)
  marque-page.js    marque-page et repositionnement si le découpage change
  affichage.js      rendu du mot en trois parties     gestes.js   gestes tactiles
  reglages.js       réglages (localStorage)            db.js       IndexedDB versionnée
  livres.js         bibliothèque, stats, sauvegarde    demo.js     texte de démonstration
  stats.js          mesure de la lecture, tranches de vitesse, totaux, historique
  sauvegarde.js     export / import JSON (validation, fusion)
  eveil.js          écran allumé                       miseajour.js bannière de mise à jour
  import/           import des livres :
    importer.js       format, empreinte SHA-256, enchaînement des étapes, enregistrement
    epub.js           JSZip + DOMParser (métadonnées, couverture, table des matières, XHTML)
    pdf.js            pdf.js : lignes positionnées de chaque page, signets, miniature
    nettoyage.js      nettoyage du texte (tous formats, et heuristiques PDF)
    travailleur.js    Web Worker : nettoyage et découpage
    erreurs.js        codes et messages d'erreur
  ecrans/           bibliothèque, lecture, statistiques, réglages
outils/
  verifier.cjs      contrôles + parcours complet dans Chromium (Playwright) : imports, statistiques,
                    export puis import de sauvegarde sur un second appareil, hors ligne
  livres-essai.cjs  fabrique des livres d'essai dans un dossier temporaire (jamais dans le dépôt)
  generer-icones.cjs  PNG à partir de icons/icone.svg
```

## Publier une mise à jour

1. Incrémenter la version dans **`sw.js`** (`VERSION`) **et** dans **`js/version.js`** (elles doivent être identiques).
2. Ajouter tout nouveau fichier à la liste `FICHIERS` de `sw.js`.
3. Si une règle de découpage change, incrémenter `VERSION_TOKENIZER` dans `js/tokenizer.js`.
4. Vérifier : `node outils/verifier.cjs` (et ouvrir `tests.html`).
5. Fusionner dans `main` : GitHub Pages publie automatiquement. Sur l'iPhone, la bannière
   « Nouvelle version disponible » apparaît ; « Mettre à jour » recharge l'application.

Ne jamais ajouter de livre (.epub, .pdf) au dépôt : il est public.
