/**
 * La forme de l'instantané enregistré dans un reçu (voir RecusService.emettre).
 * Les montants sont des TEXTES à 2 décimales (« 50.00 ») : jamais de nombres à virgule pour l'argent.
 */
type Devise = 'USD' | 'FC';

export interface SnapshotRecu {
  version: number;
  numero: string;
  emisLe: string;
  institut: {
    nom: string | null; sigle: string | null; adresse: string | null;
    telephone: string | null; telephone2: string | null; logoUrl: string | null;
  };
  etudiant: { matricule: string | null; nom: string };
  annee: string;
  classe: { code: string; libelle: string; filiere: string };
  frais: { libelle: string; categorie: string; nature: string; devise: Devise };
  paiement: {
    id: string; montant: string; devise: Devise; mode: 'ESPECES' | 'MOBILE_MONEY' | 'BANQUE';
    reference: string | null; compte: { banque: string; numero: string } | null;
    payeLe: string; valideLe: string | null;
  };
  conversion: { taux: string; montantCredite: string; deviseFrais: Devise } | null;
  situation: {
    resteFrais: string; deviseFrais: Devise;
    detteAcademique: { devise: Devise; montant: string }[];
    retardAcademique: { devise: Devise; montant: string }[];
  };
  caissier?: { nom: string } | null; // absent des reçus émis avant cette étape
  emisPar: string;
}