/**
 * LES LISTES FIGÉES : des fonctions « pures » (ni base de données, ni réseau).
 * Un instantané contient la liste COMPLÈTE de la classe, telle que le serveur l'avait calculée. Pour la relire avec des filtres,
 * on reconstruit le résultat financier de chaque étudiant à partir de ses montants figés, avec la MÊME fonction que la liste en
 * direct (evaluerFinances) et les SEUILS FIGÉS : les statuts sont donc rigoureusement ceux de l'époque.
 */
import { evaluerFinances, financier, libelleStatut, statistiquesClasse, type ResultatJury, type Seuils, type StatutJury } from './calculs-jury.js';
import type { AffichageJury, LigneListe, ListeJury } from './types-jury.js';
import type { FraisEtudiant } from '../tresorerie/calculs-impayes.js';

const centimes = (texte: string): number => Math.round(Number(texte) * 100);

/** Le résultat financier d'une ligne figée : ses montants en équivalent USD sont déjà calculés, on n'y touche pas. */
export function resultatDepuisLigne(l: LigneListe, seuils: Seuils): ResultatJury {
  const du = centimes(l.totalDu);
  const paye = centimes(l.totalPaye);
  const synthetique: FraisEtudiant = {
    fraisId: 'fige', libelle: 'Frais figés', categorie: 'FIGE', devise: 'USD',
    totalCentimes: du, payeCentimes: paye, resteCentimes: du - paye, retardCentimes: 0, etat: 'A_PAYER', lignes: [],
  };
  const r = evaluerFinances([synthetique], null, seuils); // en USD, aucune conversion : les montants sont ceux de l'époque
  return { ...r, parDevise: l.parDevise.map((d) => ({ devise: d.devise, du: centimes(d.du), paye: centimes(d.paye), reste: centimes(d.reste) })) };
}

export interface FiltresFiges {
  statut?: StatutJury | undefined;
  pourcentageMin?: number | undefined;
  pourcentageMax?: number | undefined;
  sexe?: 'M' | 'F' | undefined;
  detteAncienne?: boolean | undefined;
  q?: string | undefined;
  tri?: 'nom' | 'matricule' | 'pourcentage' | 'reste' | undefined;
}

interface Decoree { ligne: LigneListe; resultat: ResultatJury }

/** La liste figée, filtrée comme la liste en direct (mêmes règles, même ordre, mêmes totaux et statistiques). */
export function assemblerListeFigee(figee: ListeJury, f: FiltresFiges): ListeJury {
  const seuils = figee.seuils;
  const toutes: Decoree[] = figee.donnees
    .filter((l) => !f.sexe || l.sexe === f.sexe)
    .map((l) => ({ ligne: l, resultat: resultatDepuisLigne(l, seuils) }));
  // Les statistiques portent sur TOUTE la classe (au sexe demandé près), avant le filtre de statut
  const statistiques = statistiquesClasse(toutes.map((x) => ({ resultat: x.resultat, detteAncienne: x.ligne.detteAncienne !== null })));

  const recherche = f.q ? f.q.trim().toLowerCase() : '';
  const retenues = toutes.filter((x) => {
    if (f.statut && !x.resultat.statuts[f.statut]) return false;
    if (f.pourcentageMin !== undefined && x.resultat.pourcentage < f.pourcentageMin) return false;
    if (f.pourcentageMax !== undefined && x.resultat.pourcentage > f.pourcentageMax) return false;
    if (f.detteAncienne !== undefined && x.ligne.detteAncienne !== null !== f.detteAncienne) return false;
    if (recherche && !`${x.ligne.matricule ?? ''} ${x.ligne.nom}`.toLowerCase().includes(recherche)) return false;
    return true;
  });

  const tri = f.tri ?? 'nom';
  retenues.sort((a, b) => {
    const ordre =
      tri === 'matricule' ? (a.ligne.matricule ?? '').localeCompare(b.ligne.matricule ?? '')
      : tri === 'pourcentage' ? a.resultat.pourcentage - b.resultat.pourcentage
      : tri === 'reste' ? b.resultat.resteCentimes - a.resultat.resteCentimes
      : 0;
    return ordre || a.ligne.nom.localeCompare(b.ligne.nom);
  });

  const total = financier(retenues.map((x) => x.resultat));
  return {
    ...figee,
    filtre: {
      statut: f.statut ?? null, libelleStatut: f.statut ? libelleStatut(f.statut, seuils) : null,
      pourcentageMin: f.pourcentageMin ?? null, pourcentageMax: f.pourcentageMax ?? null,
      sexe: f.sexe ?? null, detteAncienne: f.detteAncienne ?? null, recherche: recherche ? f.q ?? null : null,
    },
    donnees: retenues.map((x) => x.ligne),
    totaux: { etudiants: retenues.length, totalDu: total.du, totalPaye: total.paye, reste: total.reste, pourcentage: total.pourcentage },
    statistiques,
  };
}

/** La liste d'affichage d'un instantané : en ordre / non en ordre, SANS AUCUN MONTANT. */
export function assemblerAffichageFige(figee: ListeJury, sexe?: 'M' | 'F'): AffichageJury {
  const toutes: Decoree[] = figee.donnees
    .filter((l) => !sexe || l.sexe === sexe)
    .map((l) => ({ ligne: l, resultat: resultatDepuisLigne(l, figee.seuils) }));
  const nommer = (liste: Decoree[]) =>
    liste
      .map((x) => ({ matricule: x.ligne.matricule, nom: x.ligne.nom }))
      .sort((a, b) => a.nom.localeCompare(b.nom) || (a.matricule ?? '').localeCompare(b.matricule ?? ''));
  const enOrdre = nommer(toutes.filter((x) => x.resultat.statuts.EN_ORDRE));
  const nonEnOrdre = nommer(toutes.filter((x) => x.resultat.statuts.NON_EN_ORDRE));
  return {
    titre: `Étudiants en ordre et non en ordre - ${figee.classe.code} - ${figee.anneeScolaire.libelle}`,
    institut: figee.institut,
    anneeScolaire: figee.anneeScolaire,
    classe: figee.classe,
    dateReference: figee.dateReference,
    genereLe: figee.genereLe,
    seuilOrdre: figee.seuils.ordre,
    effectifs: { total: toutes.length, enOrdre: enOrdre.length, nonEnOrdre: nonEnOrdre.length },
    enOrdre,
    nonEnOrdre,
  };
}