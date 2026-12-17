// Erreurs d'import : un code, et un message clair en français pour l'utilisateur.

export const MESSAGES = {
  'pdf-scanne': {
    titre: 'PDF scanné non pris en charge',
    texte: "Ce PDF ne contient pas de texte : c'est un document scanné ou composé d'images. Pivot ne peut lire que les PDF qui contiennent du texte sélectionnable (une version passée par la reconnaissance de caractères, ou OCR, conviendrait).",
  },
  drm: {
    titre: 'Livre protégé (DRM)',
    texte: "Ce livre ePub est verrouillé par des DRM (une protection numérique contre la copie). Pivot ne peut pas le lire. Cherchez une édition sans DRM : de nombreuses librairies et éditeurs en proposent.",
  },
  'mot-de-passe': {
    titre: 'PDF protégé par un mot de passe',
    texte: "Ce PDF est protégé par un mot de passe. Pivot ne peut pas l'ouvrir : enregistrez-en une copie sans mot de passe, puis importez-la.",
  },
  corrompu: {
    titre: 'Fichier illisible',
    texte: "Ce fichier semble endommagé ou incomplet : il ne peut pas être ouvert. Essayez de le télécharger ou de l'exporter à nouveau.",
  },
  format: {
    titre: 'Format non pris en charge',
    texte: 'Pivot lit les livres au format ePub (.epub) et PDF (.pdf). Choisissez un fichier de l’un de ces formats.',
  },
  vide: {
    titre: 'Aucun texte trouvé',
    texte: "Aucun texte lisible n'a été trouvé dans ce livre.",
  },
  annule: { titre: 'Import annulé', texte: "L'import a été annulé." },
  doublon: { titre: 'Déjà dans la bibliothèque', texte: 'Ce livre est déjà dans la bibliothèque.' },
  interne: {
    titre: "L'import a échoué",
    texte: "Une erreur inattendue s'est produite pendant l'import. Réessayez ; si le problème persiste, ce fichier n'est sans doute pas lisible par Pivot.",
  },
};

export class ErreurImport extends Error {
  constructor(code, details = {}) {
    super(MESSAGES[code]?.texte ?? code);
    this.name = 'ErreurImport';
    this.code = MESSAGES[code] ? code : 'interne';
    Object.assign(this, details);
  }
}
