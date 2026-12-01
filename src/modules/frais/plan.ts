import { BadRequestException } from '@nestjs/common';
import { centimesVersTexte, versCentimes } from '../../common/utils/argent.js';
import { lireDateIso } from '../../common/utils/dates.js';
import type { SousTrancheDto, TrancheDto } from './dto/tranche.dto.js';

export interface LignePlan {
  libelle: string;
  montantCentimes: number;
  debutLe: Date | null;
  echeanceLe: Date | null;
}
export interface TranchePlan extends LignePlan {
  sousTranches: LignePlan[];
}

function lireDate(texte: string | undefined, libelle: string): Date | null {
  if (texte === undefined || texte === '') return null;
  const date = lireDateIso(texte);
  if (!date) throw new BadRequestException(`Date invalide pour « ${libelle} » : ${texte} (format AAAA-MM-JJ).`);
  return date;
}

function ligne(t: SousTrancheDto): LignePlan {
  const debutLe = lireDate(t.debutLe, t.libelle);
  const echeanceLe = lireDate(t.echeanceLe, t.libelle);
  if (debutLe && echeanceLe && debutLe > echeanceLe) {
    throw new BadRequestException(`« ${t.libelle} » : le début de la période ne peut pas être après la date de fin.`);
  }
  return { libelle: t.libelle, montantCentimes: versCentimes(t.montant), debutLe, echeanceLe };
}

const somme = (lignes: LignePlan[]): number => lignes.reduce((total, l) => total + l.montantCentimes, 0);

/**
 * Vérifie un plan de tranches ET le met en forme. Règles :
 *  - la somme des tranches = le montant du frais ;
 *  - une tranche a 0 sous-tranche, ou au moins 2, dont la somme = le montant de la tranche ;
 *  - les dates de fin des tranches se suivent (jamais en arrière) ;
 *  - une sous-tranche ne dépasse pas la date de fin de sa tranche.
 * Tous les calculs sont en centimes (nombres entiers).
 */
export function normaliserPlan(totalCentimes: number, tranches: TrancheDto[]): TranchePlan[] {
  if (tranches.length === 0) return [];

  const plan: TranchePlan[] = tranches.map((t) => {
    const base = ligne(t);
    const sousTranches = (t.sousTranches ?? []).map(ligne);
    if (sousTranches.length === 1) {
      throw new BadRequestException(`Tranche « ${t.libelle} » : indiquez au moins 2 sous-tranches, ou aucune.`);
    }
    if (sousTranches.length > 0) {
      if (somme(sousTranches) !== base.montantCentimes) {
        throw new BadRequestException(
          `Tranche « ${t.libelle} » : la somme des sous-tranches (${centimesVersTexte(somme(sousTranches))}) doit être égale au montant de la tranche (${centimesVersTexte(base.montantCentimes)}).`,
        );
      }
      for (const s of sousTranches) {
        if (base.echeanceLe && s.echeanceLe && s.echeanceLe > base.echeanceLe) {
          throw new BadRequestException(`Sous-tranche « ${s.libelle} » : sa date de fin dépasse celle de la tranche « ${t.libelle} ».`);
        }
      }
    }
    return { ...base, sousTranches };
  });

  if (somme(plan) !== totalCentimes) {
    throw new BadRequestException(
      `La somme des tranches (${centimesVersTexte(somme(plan))}) doit être égale au montant du frais (${centimesVersTexte(totalCentimes)}).`,
    );
  }

  let precedente: Date | null = null;
  for (const t of plan) {
    if (!t.echeanceLe) continue;
    if (precedente && t.echeanceLe < precedente) {
      throw new BadRequestException(`Tranche « ${t.libelle} » : sa date de fin ne peut pas être avant celle de la tranche précédente.`);
    }
    precedente = t.echeanceLe;
  }
  return plan;
}