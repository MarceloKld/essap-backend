/**
 * Les textes COMMUNS aux trois formats (Excel, Word, PDF) et à l'affichage : titres, filtre en toutes lettres, dates, montants.
 * Un seul endroit : les trois fichiers disent exactement la même chose.
 */
import type { DetteAncienneListe, ListeJury } from '../types-jury.js';

const groupes = (entier: string): string => entier.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** « 1234.50 » devient « 1 234,50 » */
export function montantFr(texte: string): string {
  const [entier = '0', decimales = '00'] = texte.split('.');
  const negatif = entier.startsWith('-');
  const absolu = negatif ? entier.slice(1) : entier;
  return `${negatif ? '-' : ''}${groupes(absolu)},${decimales.padEnd(2, '0').slice(0, 2)}`;
}

/** Le pourcentage tel qu'il s'affiche : « 66,6 % » (il est déjà tronqué, 100 % seulement si tout est payé) */
export const pourcentageFr = (valeur: number): string => `${valeur.toFixed(1).replace('.', ',')} %`;

/** Date et heure de Kinshasa : « 17/12/2026 14:32 » */
export function dateHeure(quand: string | Date): string {
  const d = typeof quand === 'string' ? new Date(quand) : quand;
  const parties = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Africa/Kinshasa', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d);
  const v = (type: string): string => parties.find((p) => p.type === type)?.value ?? '';
  return `${v('day')}/${v('month')}/${v('year')} ${v('hour')}:${v('minute')}`;
}

/** « 2026-12-09 » devient « 09/12/2026 » */
export const dateFr = (jour: string): string => jour.split('-').reverse().join('/');

export const nomInstitut = (l: { institut: { nom: string; sigle: string | null } | null }): string =>
  l.institut ? (l.institut.sigle ? `${l.institut.nom} (${l.institut.sigle})` : l.institut.nom) : '';

export const titreListe = (l: ListeJury): string => `Liste pour le jury - ${l.classe.code} - ${l.anneeScolaire.libelle}`;

/** « 2025-2026 L1 : 350,00 USD ; 2024-2025 L1 : 100,00 USD + 50 000,00 FC » : toujours l'année ET la classe d'origine */
export function texteDetteAncienne(dette: DetteAncienneListe | null): string {
  if (!dette) return '';
  return dette.details
    .map((x) => `${x.annee} ${x.classe} : ${montantFr(x.resteUsd)} USD${Number(x.resteFc) > 0 ? ` + ${montantFr(x.resteFc)} FC` : ''}`)
    .join(' ; ');
}

const tauxTexte = (taux: string): string => {
  const [entier = '0', decimales = ''] = taux.split('.');
  const utiles = decimales.replace(/0+$/, '');
  return utiles ? `${groupes(entier)},${utiles}` : groupes(entier);
};

/** Le filtre appliqué, en toutes lettres, ligne par ligne : il figure en tête de chaque fichier. */
export function lignesFiltre(l: ListeJury): string[] {
  const f = l.filtre;
  const lignes: string[] = [
    ...(l.instantane
      ? [`Instantané figé le ${dateHeure(l.instantane.figeLe)}${l.instantane.figePar ? ` par ${l.instantane.figePar}` : ''} : « ${l.instantane.libelle} » (les paiements et les frais enregistrés depuis ne sont pas pris en compte)`]
      : []),
    `Classe : ${l.classe.code} - ${l.classe.filiere}`,
    `Année scolaire : ${l.anneeScolaire.libelle}`,
    l.dateReference ? `Situation arrêtée à la fin du ${dateFr(l.dateReference)}` : 'Situation actuelle',
    f.libelleStatut ? `Statut : ${f.libelleStatut}` : 'Statut : tous les étudiants',
  ];
  if (f.pourcentageMin !== null || f.pourcentageMax !== null) {
    lignes.push(
      f.pourcentageMin !== null && f.pourcentageMax !== null ? `Pourcentage payé : de ${f.pourcentageMin} % à ${f.pourcentageMax} %`
      : f.pourcentageMin !== null ? `Pourcentage payé : à partir de ${f.pourcentageMin} %`
      : `Pourcentage payé : jusqu'à ${f.pourcentageMax} %`,
    );
  }
  if (f.sexe) lignes.push(`Sexe : ${f.sexe === 'F' ? 'féminin' : 'masculin'}`);
  if (f.detteAncienne !== null) lignes.push(`Dette ancienne : ${f.detteAncienne ? 'seulement les étudiants concernés' : 'seulement les étudiants sans dette ancienne'}`);
  if (f.recherche) lignes.push(`Recherche : ${f.recherche}`);
  lignes.push(`Seuils : ${l.seuils.bas} % / ${l.seuils.moyen} % / ${l.seuils.haut} % ; en ordre à partir de ${l.seuils.ordre} %`);
  lignes.push(
    l.taux !== null ? `Montants en dollars américains (USD) ; les frais en francs (FC) sont convertis au taux de 1 USD = ${tauxTexte(l.taux)} FC`
    : l.fcNonConverti ? 'Montants en USD ; AUCUN taux de change : les frais en FC ne sont PAS comptés'
    : 'Montants en dollars américains (USD)',
  );
  return lignes;
}

/** Un nom de fichier sûr : liste-jury-L1-2026-2027.xlsx, ou ...-au-2026-12-09.xlsx pour une situation à une date */
export function nomFichierJury(
  l: { classe: { code: string }; anneeScolaire: { libelle: string }; dateReference: string | null },
  prefixe: 'liste-jury' | 'affichage',
  extension: string,
): string {
  const sain = (s: string): string => s.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return `${prefixe}-${sain(l.classe.code)}-${sain(l.anneeScolaire.libelle)}${l.dateReference ? `-au-${l.dateReference}` : ''}.${extension}`;
}