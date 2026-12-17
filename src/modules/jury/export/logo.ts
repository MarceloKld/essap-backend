/** Le logo de l'institut, prêt à être posé dans un fichier : un PNG et ses dimensions d'origine. */
export interface LogoInstitut {
  png: Buffer;
  largeur: number;
  hauteur: number;
}

/** La taille d'affichage dans une boîte (largeurMax x hauteurMax) SANS déformer le logo. */
export function tailleLogo(logo: { largeur: number; hauteur: number }, largeurMax: number, hauteurMax: number): { largeur: number; hauteur: number } {
  const echelle = Math.min(largeurMax / logo.largeur, hauteurMax / logo.hauteur);
  return { largeur: Math.max(1, Math.round(logo.largeur * echelle)), hauteur: Math.max(1, Math.round(logo.hauteur * echelle)) };
}