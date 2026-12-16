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
- Phase 2 : import ePub et PDF. Phase 3 : statistiques, sauvegarde.

## Structure

```
index.html          application (une seule page)
tests.html          tests automatiques du découpage et de la lettre pivot (vert / rouge)
manifest.json       manifest PWA        sw.js       service worker (cache versionné)
css/app.css         styles              fonts/      Inter, OpenDyslexic (licence SIL OFL)
icons/              icônes (source : icone.svg)    lib/   bibliothèques tierces (phase 2)
js/
  tokenizer.js      découpage en mots (règles françaises, VERSION_TOKENIZER)
  pivot.js          calcul de la lettre pivot
  format-interne.js format commun { mots, phrases, chapitres } + durées d'affichage
  moteur.js         moteur RSVP (minutage, montée en vitesse, phrases, chapitres)
  marque-page.js    marque-page et repositionnement si le découpage change
  affichage.js      rendu du mot en trois parties     gestes.js   gestes tactiles
  reglages.js       réglages (localStorage)            db.js       IndexedDB versionnée
  livres.js         bibliothèque                       demo.js     texte de démonstration
  eveil.js          écran allumé                       miseajour.js bannière de mise à jour
  ecrans/           bibliothèque, lecture, statistiques, réglages
outils/
  verifier.cjs      contrôles + parcours complet dans Chromium (Playwright)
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
