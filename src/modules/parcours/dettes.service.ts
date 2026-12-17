import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { reponsePaginee } from '../../common/dto/pagination.dto.js';
import { centimesVersTexte, decimalVersCentimes } from '../../common/utils/argent.js';
import { dateDuJour } from '../paiements/calculs-paiement.js';
import { resoudreClasse } from '../etudiants/etudiants.commun.js';
import {
  arbreDeTranches, equivalentEnUsd, fraisDeLEtudiant, totauxDette,
  type FraisEtudiant, type FraisImpayes, type TotauxDette, type TypeInscriptionImpayes,
} from '../tresorerie/calculs-impayes.js';
import type { ListerDettesDto } from './dto/dette.dto.js';

const nomComplet = (e: { nom: string; postnom: string | null; prenom: string | null }): string => [e.nom, e.postnom, e.prenom].filter(Boolean).join(' ');
const texteJour = (d: Date): string => d.toISOString().slice(0, 10);
const montantsDe = (t: TotauxDette) => ({
  reste: { usd: centimesVersTexte(t.resteUsd), fc: centimesVersTexte(t.resteFc) },
  retard: { usd: centimesVersTexte(t.retardUsd), fc: centimesVersTexte(t.retardFc) },
});

/** Un étudiant, dans UNE année : ses frais académiques, ce qu'il a payé, ce qu'il doit. */
export interface EvaluationAnnee {
  anneeId: number;
  etudiantId: string;
  matricule: string | null;
  nom: string;
  classe: { id: number; code: string; filiere: string };
  type: TypeInscriptionImpayes;
  frais: FraisEtudiant[];
  totaux: TotauxDette;
}

interface Debiteur {
  etudiantId: string;
  matricule: string | null;
  nom: string;
  resteUsd: number;
  resteFc: number;
  retardUsd: number;
  retardFc: number;
  annees: { anneeId: number; annee: string; classe: string; totaux: TotauxDette }[];
}

/**
 * LES DETTES : tout est CALCULÉ à partir des frais et des paiements validés (rien n'est stocké), avec les mêmes règles
 * que les reçus et le tableau de bord. Une dette est VISIBLE partout mais ne bloque JAMAIS une inscription ni une réinscription.
 */
@Injectable()
export class DettesService {
  constructor(private readonly prisma: PrismaService) {}

  // =====================================================================
  //  LE CALCUL D'UNE ANNÉE (utilisé aussi par le parcours)
  // =====================================================================
  async evaluerAnnee(institutId: number, anneeId: number, aujourdhui: Date, etudiantId?: string, instant?: Date): Promise<EvaluationAnnee[]> {
    const filtreEtudiant = etudiantId ? { etudiantId } : {};
    const [inscriptions, frais, sommes] = await Promise.all([
      this.prisma.inscription.findMany({
        where: { institutId, anneeId, annuleeLe: null, etudiant: { supprimeLe: null }, ...filtreEtudiant },
        select: {
          etudiantId: true, type: true,
          etudiant: { select: { matricule: true, nom: true, postnom: true, prenom: true } },
          classe: { select: { id: true, code: true, filiereId: true, filiere: { select: { libelle: true } } } },
        },
      }),
      this.prisma.frais.findMany({
        where: { institutId, anneeId, actif: true, categorie: { nature: 'ACADEMIQUE' } },
        select: {
          id: true, libelle: true, montantTotal: true, devise: true, classeId: true, filiereId: true,
          categorie: { select: { code: true } },
          tranches: { select: { id: true, parentId: true, numero: true, libelle: true, montant: true, echeanceLe: true } },
        },
      }),
      this.prisma.paiement.groupBy({ by: ['etudiantId', 'fraisId'], where: { institutId, anneeId, ...filtreEtudiant, ...(instant ? { valideLe: { lt: instant }, OR: [{ annuleLe: null }, { annuleLe: { gte: instant } }] } : { statut: 'VALIDE' as const }) }, _sum: { montantFrais: true } }),
    ]);

    const payeValide = new Map<string, number>();
    for (const s of sommes) payeValide.set(`${s.etudiantId}|${s.fraisId}`, s._sum.montantFrais ? decimalVersCentimes(s._sum.montantFrais) : 0);
    const fraisCalcul: FraisImpayes[] = frais.map((f) => ({
      id: f.id, libelle: f.libelle, devise: f.devise, categorie: f.categorie.code, classeId: f.classeId, filiereId: f.filiereId,
      totalCentimes: decimalVersCentimes(f.montantTotal), tranches: arbreDeTranches(f.tranches),
    }));

    return inscriptions.map((i) => {
      const fe = fraisDeLEtudiant({ etudiantId: i.etudiantId, type: i.type, classeId: i.classe.id, filiereId: i.classe.filiereId }, fraisCalcul, payeValide, aujourdhui);
      return {
        anneeId, etudiantId: i.etudiantId, matricule: i.etudiant.matricule, nom: nomComplet(i.etudiant),
        classe: { id: i.classe.id, code: i.classe.code, filiere: i.classe.filiere.libelle },
        type: i.type, frais: fe, totaux: totauxDette(fe),
      };
    });
  }

  // =====================================================================
  //  LA LISTE NOMINATIVE DES DÉBITEURS
  // =====================================================================
  async lister(institutId: number, f: ListerDettesDto) {
    const aujourdhui = dateDuJour();
    const annees = await this.annees(institutId, f.anneeId); // 404 si l'année n'existe pas dans cet institut
    const classe = await resoudreClasse(this.prisma, institutId, f.classeCode, f.filiereCode); // 400 si la classe est inconnue
    const taux = await this.tauxCourant(institutId);

    const parEtudiant = new Map<string, Debiteur>();
    for (const annee of annees) {
      for (const ev of await this.evaluerAnnee(institutId, annee.id, aujourdhui)) {
        if (ev.classe.id !== classe.id) continue;
        if (ev.totaux.resteUsd + ev.totaux.resteFc === 0) continue;
        const d = parEtudiant.get(ev.etudiantId) ?? { etudiantId: ev.etudiantId, matricule: ev.matricule, nom: ev.nom, resteUsd: 0, resteFc: 0, retardUsd: 0, retardFc: 0, annees: [] };
        d.resteUsd += ev.totaux.resteUsd;
        d.resteFc += ev.totaux.resteFc;
        d.retardUsd += ev.totaux.retardUsd;
        d.retardFc += ev.totaux.retardFc;
        d.annees.push({ anneeId: annee.id, annee: annee.libelle, classe: ev.classe.code, totaux: ev.totaux });
        parEtudiant.set(ev.etudiantId, d);
      }
    }

    const recherche = f.q ? f.q.toLowerCase() : null;
    const equivReste = (d: Debiteur): number => equivalentEnUsd(d.resteUsd, d.resteFc, taux);
    const equivRetard = (d: Debiteur): number => equivalentEnUsd(d.retardUsd, d.retardFc, taux);
    const retenus = [...parEtudiant.values()].filter((d) => {
      if (recherche && !`${d.matricule ?? ''} ${d.nom}`.toLowerCase().includes(recherche)) return false;
      if (f.minimum !== undefined && equivReste(d) < Math.round(f.minimum * 100)) return false;
      if (f.enRetard !== undefined && (d.retardUsd + d.retardFc > 0) !== f.enRetard) return false;
      return true;
    });

    const tri = f.tri ?? 'reste';
    retenus.sort((a, b) => {
      const ordre = tri === 'nom' ? a.nom.localeCompare(b.nom) : tri === 'retard' ? equivRetard(b) - equivRetard(a) : equivReste(b) - equivReste(a);
      return ordre || (a.matricule ?? '').localeCompare(b.matricule ?? '');
    });

    // Les totaux portent sur TOUTE la sélection (toutes les pages), par devise
    const somme = (champ: 'resteUsd' | 'resteFc' | 'retardUsd' | 'retardFc'): number => retenus.reduce((s, d) => s + d[champ], 0);
    const totaux = {
      debiteurs: retenus.length,
      resteUsd: centimesVersTexte(somme('resteUsd')), resteFc: centimesVersTexte(somme('resteFc')),
      resteEquivalentUsd: centimesVersTexte(equivalentEnUsd(somme('resteUsd'), somme('resteFc'), taux)),
      retardUsd: centimesVersTexte(somme('retardUsd')), retardFc: centimesVersTexte(somme('retardFc')),
      retardEquivalentUsd: centimesVersTexte(equivalentEnUsd(somme('retardUsd'), somme('retardFc'), taux)),
    };

    const page = retenus.slice((f.page - 1) * f.limite, f.page * f.limite).map((d) => ({
      etudiantId: d.etudiantId, matricule: d.matricule, nom: d.nom,
      resteUsd: centimesVersTexte(d.resteUsd), resteFc: centimesVersTexte(d.resteFc), resteEquivalentUsd: centimesVersTexte(equivReste(d)),
      retardUsd: centimesVersTexte(d.retardUsd), retardFc: centimesVersTexte(d.retardFc), retardEquivalentUsd: centimesVersTexte(equivRetard(d)),
      enRetard: d.retardUsd + d.retardFc > 0,
      annees: d.annees.map((a) => ({
        anneeId: a.anneeId, annee: a.annee, classe: a.classe,
        resteUsd: centimesVersTexte(a.totaux.resteUsd), resteFc: centimesVersTexte(a.totaux.resteFc),
        retardUsd: centimesVersTexte(a.totaux.retardUsd), retardFc: centimesVersTexte(a.totaux.retardFc),
      })),
    }));
    return {
      ...reponsePaginee(page, retenus.length, f.page, f.limite),
      totaux,
      fcNonConverti: taux === null && somme('resteFc') + somme('retardFc') > 0,
      annees: annees.map((a) => a.libelle),
    };
  }

  // =====================================================================
  //  LE BADGE DU DG : par année, et le cumul des années précédentes
  // =====================================================================
  async resume(institutId: number) {
    const aujourdhui = dateDuJour();
    const annees = await this.annees(institutId);
    const taux = await this.tauxCourant(institutId);
    const active = annees.find((a) => a.estActive);

    const tous = new Map<string, { usd: number; fc: number }>();
    const anterieurs = new Map<string, { usd: number; fc: number }>();
    const parAnnee = [];
    for (const annee of annees) {
      let avecDette = 0;
      let enRetard = 0;
      let usd = 0;
      let fc = 0;
      for (const ev of await this.evaluerAnnee(institutId, annee.id, aujourdhui)) {
        if (ev.totaux.resteUsd + ev.totaux.resteFc === 0) continue;
        avecDette += 1;
        usd += ev.totaux.resteUsd;
        fc += ev.totaux.resteFc;
        if (ev.totaux.retardUsd + ev.totaux.retardFc > 0) enRetard += 1;
        const cumule = (m: Map<string, { usd: number; fc: number }>): void => {
          const c = m.get(ev.etudiantId) ?? { usd: 0, fc: 0 };
          c.usd += ev.totaux.resteUsd;
          c.fc += ev.totaux.resteFc;
          m.set(ev.etudiantId, c);
        };
        cumule(tous);
        if (active ? annee.dateDebut.getTime() < active.dateDebut.getTime() : !annee.estActive) cumule(anterieurs);
      }
      parAnnee.push({
        anneeId: annee.id, annee: annee.libelle, estActive: annee.estActive, estCloturee: annee.estCloturee,
        etudiantsAvecDette: avecDette, etudiantsEnRetard: enRetard,
        resteUsd: centimesVersTexte(usd), resteFc: centimesVersTexte(fc), resteEquivalentUsd: centimesVersTexte(equivalentEnUsd(usd, fc, taux)),
      });
    }
    const synthese = (m: Map<string, { usd: number; fc: number }>) => {
      const usd = [...m.values()].reduce((s, c) => s + c.usd, 0);
      const fc = [...m.values()].reduce((s, c) => s + c.fc, 0);
      return { etudiantsAvecDette: m.size, resteUsd: centimesVersTexte(usd), resteFc: centimesVersTexte(fc), resteEquivalentUsd: centimesVersTexte(equivalentEnUsd(usd, fc, taux)) };
    };
    return { annees: parAnnee, anterieures: synthese(anterieurs), total: synthese(tous), fcNonConverti: taux === null && [...tous.values()].some((c) => c.fc > 0) };
  }

  // =====================================================================
  //  UN ÉTUDIANT : sa dette, année par année, frais par frais
  // =====================================================================
  async detailEtudiant(institutId: number, etudiantId: string) {
    const etudiant = await this.prisma.etudiant.findFirst({
      where: { id: etudiantId, institutId, supprimeLe: null }, select: { id: true, matricule: true, nom: true, postnom: true, prenom: true },
    });
    if (!etudiant) throw new NotFoundException('Étudiant introuvable.');
    const aujourdhui = dateDuJour();
    const annees = await this.anneesDeLEtudiant(institutId, etudiant.id);

    const sorties = [];
    const total: TotauxDette = { resteUsd: 0, resteFc: 0, retardUsd: 0, retardFc: 0 };
    for (const annee of annees) {
      const [ev] = await this.evaluerAnnee(institutId, annee.id, aujourdhui, etudiant.id);
      if (!ev) continue;
      total.resteUsd += ev.totaux.resteUsd;
      total.resteFc += ev.totaux.resteFc;
      total.retardUsd += ev.totaux.retardUsd;
      total.retardFc += ev.totaux.retardFc;
      sorties.push({
        anneeId: annee.id, annee: annee.libelle, estActive: annee.estActive, estCloturee: annee.estCloturee,
        classe: { code: ev.classe.code, filiere: ev.classe.filiere }, type: ev.type,
        aUneDette: ev.totaux.resteUsd + ev.totaux.resteFc > 0, ...montantsDe(ev.totaux),
        frais: ev.frais.map((f) => ({
          fraisId: f.fraisId, libelle: f.libelle, categorie: f.categorie, devise: f.devise,
          total: centimesVersTexte(f.totalCentimes), paye: centimesVersTexte(f.payeCentimes), reste: centimesVersTexte(f.resteCentimes),
          retard: centimesVersTexte(f.retardCentimes), etat: f.etat,
          lignes: f.lignes.map((l) => ({
            libelle: l.libelle, du: centimesVersTexte(l.dueCentimes), paye: centimesVersTexte(l.payeCentimes), reste: centimesVersTexte(l.resteCentimes),
            echeanceLe: l.echeanceLe ? texteJour(l.echeanceLe) : null, joursRetard: l.joursRetard, etat: l.etat,
          })),
        })),
      });
    }
    return { etudiant: { id: etudiant.id, matricule: etudiant.matricule, nom: nomComplet(etudiant) }, annees: sorties, total: montantsDe(total) };
  }

  // =====================================================================
  //  LE GUICHET : juste ce qu'il faut à l'Administrateur du Budget pour encaisser
  // =====================================================================
  async guichet(institutId: number, matricule: string) {
    const etudiant = await this.prisma.etudiant.findFirst({
      where: { institutId, matricule, supprimeLe: null }, select: { id: true, matricule: true, nom: true, postnom: true, prenom: true },
    });
    if (!etudiant) throw new NotFoundException('Étudiant introuvable.');
    const aujourdhui = dateDuJour();
    const annees = await this.anneesDeLEtudiant(institutId, etudiant.id);

    const lignes = [];
    const total: TotauxDette = { resteUsd: 0, resteFc: 0, retardUsd: 0, retardFc: 0 };
    for (const annee of annees) {
      const [ev] = await this.evaluerAnnee(institutId, annee.id, aujourdhui, etudiant.id);
      if (!ev || ev.totaux.resteUsd + ev.totaux.resteFc === 0) continue; // seulement les années où il DOIT de l'argent
      total.resteUsd += ev.totaux.resteUsd;
      total.resteFc += ev.totaux.resteFc;
      total.retardUsd += ev.totaux.retardUsd;
      total.retardFc += ev.totaux.retardFc;
      lignes.push({
        anneeId: annee.id, annee: annee.libelle, estActive: annee.estActive, estCloturee: annee.estCloturee, classe: ev.classe.code,
        resteUsd: centimesVersTexte(ev.totaux.resteUsd), resteFc: centimesVersTexte(ev.totaux.resteFc),
        retardUsd: centimesVersTexte(ev.totaux.retardUsd), retardFc: centimesVersTexte(ev.totaux.retardFc),
      });
    }
    return {
      etudiant: { matricule: etudiant.matricule, nom: nomComplet(etudiant) },
      aDesDettes: lignes.length > 0,
      total: montantsDe(total),
      annees: lignes,
    };
  }

  // =====================================================================
  //  OUTILS
  // =====================================================================
  private async annees(institutId: number, anneeId?: number) {
    const champs = { id: true, libelle: true, dateDebut: true, estActive: true, estCloturee: true } satisfies Prisma.AnneeScolaireSelect;
    if (anneeId !== undefined) {
      const a = await this.prisma.anneeScolaire.findFirst({ where: { id: anneeId, institutId }, select: champs });
      if (!a) throw new NotFoundException('Année scolaire introuvable.');
      return [a];
    }
    return this.prisma.anneeScolaire.findMany({ where: { institutId }, select: champs, orderBy: { dateDebut: 'asc' } });
  }

  private anneesDeLEtudiant(institutId: number, etudiantId: string) {
    return this.prisma.anneeScolaire.findMany({
      where: { institutId, inscriptions: { some: { etudiantId, annuleeLe: null } } },
      select: { id: true, libelle: true, dateDebut: true, estActive: true, estCloturee: true },
      orderBy: { dateDebut: 'asc' },
    });
  }

  private async tauxCourant(institutId: number): Promise<number | null> {
    const t = await this.prisma.tauxChange.findFirst({
      where: { institutId, deviseSource: 'USD', deviseCible: 'FC', valideDepuis: { lte: new Date() } }, orderBy: { valideDepuis: 'desc' }, select: { taux: true },
    });
    return t ? Number(t.taux.toFixed(6)) : null;
  }
}