/** Le centile (« rang le plus proche ») : centile([1..100], 95) vaut 95. Une liste vide donne 0. */
export function centile(valeurs: number[], p: number): number {
  if (valeurs.length === 0) return 0;
  const tries = [...valeurs].sort((a, b) => a - b);
  const rang = Math.min(tries.length - 1, Math.max(0, Math.ceil((p / 100) * tries.length) - 1));
  return tries[rang] ?? 0;
}