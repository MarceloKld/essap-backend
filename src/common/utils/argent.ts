/**
 * L'argent ne se calcule JAMAIS avec des nombres à virgule (0,1 + 0,2 ne fait pas 0,3 en informatique).
 * On travaille en CENTIMES (nombres entiers) : 99,99 devient 9999.
 */
export const versCentimes = (montant: number): number => Math.round(montant * 100);
export const centimesVersTexte = (centimes: number): string => (centimes / 100).toFixed(2);

// Prisma renvoie les montants de la base sous forme de « Decimal » : on les transforme en texte ou en centimes.
type Decimal = { toFixed(decimales?: number): string };
export const decimalVersTexte = (valeur: Decimal): string => valeur.toFixed(2);
export const decimalVersCentimes = (valeur: Decimal): number => Math.round(Number(valeur.toFixed(2)) * 100);