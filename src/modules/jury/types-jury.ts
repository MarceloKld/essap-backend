/**
 * Les données d'une liste pour le jury : ce que renvoie la liste, et ce que reçoivent les exports (Excel, Word, PDF).
 * Les montants sont des TEXTES à 2 décimales (« 350.00 ») : jamais de nombres à virgule pour l'argent.
 */
import type { Seuils, StatsClasse, StatutJury, Tranche } from './calculs-jury.js';

export interface DetteAncienneListe {
  resteUsd: string;
  resteFc: string;
  equivalentUsd: string;
  details: { annee: string; classe: string; resteUsd: string; resteFc: string }[]; // TOUJOURS avec l'année et la classe d'origine
}

export interface LigneListe {
  etudiantId: string;
  matricule: string | null;
  nom: string;
  sexe: string;
  classe: string;
  totalDu: string; // équivalent USD
  totalPaye: string;
  reste: string;
  pourcentage: number;
  tranche: Tranche;
  libelleTranche: string;
  enOrdre: boolean;
  parDevise: { devise: 'USD' | 'FC'; du: string; paye: string; reste: string }[];
  detteAncienne: DetteAncienneListe | null;
}

export interface FiltreListe {
  statut: StatutJury | null;
  libelleStatut: string | null;
  pourcentageMin: number | null;
  pourcentageMax: number | null;
  sexe: 'M' | 'F' | null;
  detteAncienne: boolean | null;
  recherche: string | null;
}

export interface ListeJury {
  institut: { nom: string; sigle: string | null } | null;
  anneeScolaire: { id: number; libelle: string };
  classe: { code: string; libelle: string; filiere: string };
  genereLe: string;
  dateReference: string | null;
  filtre: FiltreListe;
  seuils: Seuils;
  taux: string | null;
  fcNonConverti: boolean;
  /** Renseigné seulement pour la liste d'un instantané figé */
  instantane?: { id: string; libelle: string; figeLe: string; figePar: string | null } | null;
  donnees: LigneListe[]; // TOUTES les lignes retenues (la pagination se fait à la sortie)
  totaux: { etudiants: number; totalDu: string; totalPaye: string; reste: string; pourcentage: number };
  statistiques: StatsClasse;
}

export interface AffichageJury {
  titre: string;
  institut: { nom: string; sigle: string | null } | null;
  anneeScolaire: { id: number; libelle: string };
  classe: { code: string; libelle: string; filiere: string };
  dateReference: string | null;
  genereLe: string;
  seuilOrdre: number;
  effectifs: { total: number; enOrdre: number; nonEnOrdre: number };
  enOrdre: { matricule: string | null; nom: string }[];
  nonEnOrdre: { matricule: string | null; nom: string }[];
}