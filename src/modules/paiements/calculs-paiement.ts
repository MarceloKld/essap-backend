/**
 * CALCULS DES PAIEMENTS : des fonctions « pures » (elles ne touchent ni la base ni le réseau).
 * C'est ce qui permet de les vérifier avec de simples exemples, sans rien démarrer.
 *
 * Principes :
 *  - tout est en CENTIMES (nombres entiers) : jamais de virgule dans les calculs ;
 *  - un frais est découpé en « lignes à payer » : une par sous-tranche, ou par tranche sans
 *    sous-tranches, ou une seule ligne « Frais entier » s'il n'y a pas de plan ;
 *  - les paiements VALIDÉS s'appliquent dans l'ordre : le premier solde la ligne 1, le suivant
 *    la ligne 2, etc. L'imputation est CALCULÉE à chaque lecture, jamais stockée : une annulation
 *    se répercute donc toute seule.
 */

const JOUR_MS = 86_400_000;

export type EtatLigne = 'SOLDEE' | 'EN_RETARD' | 'PARTIELLE' | 'A_PAYER';

export interface LigneDue {
  trancheId: string | null;
  libelle: string;
  dueCentimes: number;
  echeanceLe: Date | null;
}

export interface LigneSituation extends LigneDue {
  payeCentimes: number;
  resteCentimes: number;
  joursRetard: number;
  etat: EtatLigne;
}

export interface SituationFrais {
  totalCentimes: number;
  payeCentimes: number; // payé et VALIDÉ, imputé aux lignes
  enAttenteCentimes: number; // enregistré mais pas encore validé : « réservé »
  resteCentimes: number; // total - payé validé : c'est la dette réelle
  disponibleCentimes: number; // ce qu'on peut encore enregistrer = reste - réservé
  retardCentimes: number; // part échue et non couverte
  excedentCentimes: number; // trop-perçu (ne devrait jamais arriver : le serveur le refuse)
  etat: EtatLigne;
  lignes: LigneSituation[];
}

export interface SousTrancheArbre {
  id: string;
  numero: number;
  libelle: string;
  montantCentimes: number;
  echeanceLe: Date | null;
}
export interface TrancheArbre extends SousTrancheArbre {
  sousTranches: SousTrancheArbre[];
}

/** Découpe un frais en lignes à payer. Une sous-tranche sans date de fin prend celle de sa tranche. */
export function lignesDuFrais(totalCentimes: number, tranches: TrancheArbre[]): LigneDue[] {
  if (tranches.length === 0) {
    return [{ trancheId: null, libelle: 'Frais entier', dueCentimes: totalCentimes, echeanceLe: null }];
  }
  const lignes: LigneDue[] = [];
  for (const t of [...tranches].sort((a, b) => a.numero - b.numero)) {
    if (t.sousTranches.length === 0) {
      lignes.push({ trancheId: t.id, libelle: t.libelle, dueCentimes: t.montantCentimes, echeanceLe: t.echeanceLe });
      continue;
    }
    for (const s of [...t.sousTranches].sort((a, b) => a.numero - b.numero)) {
      lignes.push({
        trancheId: s.id,
        libelle: `${t.libelle} - ${s.libelle}`,
        dueCentimes: s.montantCentimes,
        echeanceLe: s.echeanceLe ?? t.echeanceLe,
      });
    }
  }
  return lignes;
}

/** Applique les paiements validés aux lignes, dans l'ordre, et en déduit reste, retard et état. */
export function calculerSituation(
  lignes: LigneDue[],
  payeValideCentimes: number,
  enAttenteCentimes: number,
  aujourdhui: Date,
): SituationFrais {
  const jour = aujourdhui.getTime();
  let aImputer = Math.max(0, payeValideCentimes);
  let retardCentimes = 0;

  const detail: LigneSituation[] = lignes.map((ligne) => {
    const payeCentimes = Math.min(ligne.dueCentimes, aImputer);
    aImputer -= payeCentimes;
    const resteCentimes = ligne.dueCentimes - payeCentimes;
    const echeance = ligne.echeanceLe;
    // En retard = la date de fin est STRICTEMENT passée et il reste quelque chose à payer.
    const joursRetard =
      echeance !== null && resteCentimes > 0 && echeance.getTime() < jour
        ? Math.floor((jour - echeance.getTime()) / JOUR_MS)
        : 0;
    if (joursRetard > 0) retardCentimes += resteCentimes;
    const etat: EtatLigne =
      resteCentimes === 0 ? 'SOLDEE' : joursRetard > 0 ? 'EN_RETARD' : payeCentimes > 0 ? 'PARTIELLE' : 'A_PAYER';
    return { ...ligne, payeCentimes, resteCentimes, joursRetard, etat };
  });

  const totalCentimes = lignes.reduce((somme, l) => somme + l.dueCentimes, 0);
  const payeCentimes = detail.reduce((somme, l) => somme + l.payeCentimes, 0);
  const resteCentimes = totalCentimes - payeCentimes;
  const etat: EtatLigne =
    resteCentimes === 0 ? 'SOLDEE' : retardCentimes > 0 ? 'EN_RETARD' : payeCentimes > 0 ? 'PARTIELLE' : 'A_PAYER';

  return {
    totalCentimes,
    payeCentimes,
    enAttenteCentimes,
    resteCentimes,
    disponibleCentimes: Math.max(0, resteCentimes - enAttenteCentimes),
    retardCentimes,
    excedentCentimes: Math.max(0, aImputer),
    etat,
    lignes: detail,
  };
}

/**
 * La date du jour À KINSHASA (et non celle du serveur, qui peut être en UTC), à minuit UTC :
 * c'est la forme des dates de fin enregistrées en base.
 */
export function dateDuJour(maintenant: Date = new Date(), fuseau = 'Africa/Kinshasa'): Date {
  const texte = new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).format(maintenant);
  const [annee = 0, mois = 1, jour = 1] = texte.split('-').map(Number);
  return new Date(Date.UTC(annee, mois - 1, jour));
}