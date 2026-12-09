// La journée de caisse va de minuit à minuit à KINSHASA (UTC+1, sans heure d'été), et non à l'heure du serveur.
const MS_PAR_JOUR = 86_400_000;
const DECALAGE_KINSHASA_MS = 3_600_000;

/** Pour un jour donné (minuit UTC), renvoie le début et la fin de la journée de Kinshasa. */
export function fenetreDuJour(jour: Date): { debut: Date; fin: Date } {
  const debut = new Date(jour.getTime() - DECALAGE_KINSHASA_MS);
  return { debut, fin: new Date(debut.getTime() + MS_PAR_JOUR) };
}