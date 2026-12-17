import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { reponsePaginee } from '../../common/dto/pagination.dto.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { centimesVersTexte } from '../../common/utils/argent.js';
import { lireDateIso } from '../../common/utils/dates.js';
import { fenetreDuJour } from '../../common/utils/jour-kinshasa.js';
import { resoudreClasse } from '../etudiants/etudiants.commun.js';
import { dateDuJour } from '../paiements/calculs-paiement.js';
import { DettesService } from '../parcours/dettes.service.js';
import { equivalentEnUsd } from '../tresorerie/calculs-impayes.js';
import {
  evaluerFinances, financier, libelleStatut, libelleTranche, SEUILS_PAR_DEFAUT, statistiquesClasse, validerSeuils,
  type ResultatJury, type Seuils,
} from './calculs-jury.js';
import type { AffichageJuryDto, ListeJuryDto, ParametresJuryDto, StatistiquesJuryDto } from './dto/jury.dto.js';
import type { AffichageJury, LigneListe, ListeJury } from './types-jury.js';

const CLE_SEUILS = 'jury.seuils';
const texteJour = (d: Date): string => d.toISOString().slice(0, 10);

interface DetteAncienneAnnee { annee: string; classe: string; resteUsd: number; resteFc: number }
interface LigneJury {
  etudiantId: string;
  matricule: string | null;
  nom: string;
  sexe: string;
  classe: { id: number; code: string; filiere: string };
  resultat: ResultatJury;
  detteAncienne: DetteAncienneAnnee[];
}
interface ContexteJury {
  annee: { id: number; libelle: string; dateDebut: Date };
  seuils: Seuils;
  taux: number | null;
  instant: Date | undefined; // la fin du jour de référence (instantané), ou rien : la situation actuelle
  aujourdhui: Date; // la date de calcul des retards
  dateReference: string | null;
}

/**
 * AIDE AUX JURYS : prépare les listes dont le jury a besoin. Aucune note, aucune décision : ces données sont réservées
 * au futur module de délibération. Toutes les situations sont CALCULÉES (rien n'est stocké) avec les règles des reçus.
 */
@Injectable()
export class JuryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dettes: DettesService,
  ) {}

  // =====================================================================
  //  SEUILS PARAMÉTRABLES (propres à chaque institut)
  // =====================================================================
  async lireSeuils(institutId: number): Promise<Seuils> {
    const p = await this.prisma.parametre.findUnique({ where: { institutId_cle: { institutId, cle: CLE_SEUILS } }, select: { valeur: true } });
    const v = p?.valeur;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const o = v as Record<string, unknown>;
      const s: Seuils = { bas: Number(o['bas']), moyen: Number(o['moyen']), haut: Number(o['haut']), ordre: Number(o['ordre']) };
      if (validerSeuils(s) === null) return s;
    }
    return { ...SEUILS_PAR_DEFAUT };
  }

  async parametres(institutId: number) {
    return { seuils: await this.lireSeuils(institutId), parDefaut: { ...SEUILS_PAR_DEFAUT } };
  }

  async modifierSeuils(acteur: PayloadAcces, institutId: number, dto: ParametresJuryDto, ctx: ContexteRequete) {
    const seuils: Seuils = { bas: dto.bas, moyen: dto.moyen, haut: dto.haut, ordre: dto.ordre };
    const erreur = validerSeuils(seuils);
    if (erreur) throw new BadRequestException(erreur);
    const avant = await this.lireSeuils(institutId);
    await this.prisma.parametre.upsert({
      where: { institutId_cle: { institutId, cle: CLE_SEUILS } },
      update: { valeur: { ...seuils }, modifiePar: acteur.sub },
      create: { institutId, cle: CLE_SEUILS, valeur: { ...seuils }, description: "Seuils des listes d'aide aux jurys (pourcentage de frais académiques payés)", modifiePar: acteur.sub },
    });
    await this.audit.enregistrer({
      action: 'JURY_SEUILS_MODIFIES', utilisateurId: acteur.sub, institutId, entite: 'parametres', entiteId: CLE_SEUILS,
      details: { bas: seuils.bas, moyen: seuils.moyen, haut: seuils.haut, ordre: seuils.ordre, avantBas: avant.bas, avantMoyen: avant.moyen, avantHaut: avant.haut, avantOrdre: avant.ordre },
      ...ctx,
    });
    return { seuils, parDefaut: { ...SEUILS_PAR_DEFAUT } };
  }

  // =====================================================================
  //  LA LISTE (une classe, une année) : COMPLÈTE pour les exports, paginée pour l'écran
  // =====================================================================
  async listeComplete(institutId: number, q: ListeJuryDto): Promise<ListeJury> {
    const ctx = await this.contexte(institutId, q.anneeId, q.dateReference);
    const classe = await this.classe(institutId, q.classeCode, q.filiereCode);
    const base = await this.lignes(institutId, ctx, classe.id, q.sexe);
    // Les statistiques portent sur TOUTE la classe (au sexe demandé près), avant le filtre de statut : les pourcentages ont ainsi un sens
    const statistiques = statistiquesClasse(base.map((l) => ({ resultat: l.resultat, detteAncienne: l.detteAncienne.length > 0 })));

    const recherche = q.q ? q.q.trim().toLowerCase() : '';
    const retenues = base.filter((l) => {
      if (q.statut && !l.resultat.statuts[q.statut]) return false;
      if (q.pourcentageMin !== undefined && l.resultat.pourcentage < q.pourcentageMin) return false;
      if (q.pourcentageMax !== undefined && l.resultat.pourcentage > q.pourcentageMax) return false;
      if (q.detteAncienne !== undefined && l.detteAncienne.length > 0 !== q.detteAncienne) return false;
      if (recherche && !`${l.matricule ?? ''} ${l.nom}`.toLowerCase().includes(recherche)) return false;
      return true;
    });

    const tri = q.tri ?? 'nom';
    retenues.sort((a, b) => {
      const ordre =
        tri === 'matricule' ? (a.matricule ?? '').localeCompare(b.matricule ?? '')
        : tri === 'pourcentage' ? a.resultat.pourcentage - b.resultat.pourcentage
        : tri === 'reste' ? b.resultat.resteCentimes - a.resultat.resteCentimes
        : 0;
      return ordre || a.nom.localeCompare(b.nom);
    });

    const f = financier(retenues.map((l) => l.resultat));
    const institut = await this.prisma.institut.findFirst({ where: { id: institutId }, select: { nom: true, sigle: true } });
    return {
      institut,
      anneeScolaire: { id: ctx.annee.id, libelle: ctx.annee.libelle },
      classe: { code: classe.code, libelle: classe.libelle, filiere: classe.filiere.libelle },
      genereLe: new Date().toISOString(),
      dateReference: ctx.dateReference,
      filtre: {
        statut: q.statut ?? null, libelleStatut: q.statut ? libelleStatut(q.statut, ctx.seuils) : null,
        pourcentageMin: q.pourcentageMin ?? null, pourcentageMax: q.pourcentageMax ?? null,
        sexe: q.sexe ?? null, detteAncienne: q.detteAncienne ?? null, recherche: recherche ? q.q ?? null : null,
      },
      seuils: ctx.seuils,
      taux: ctx.taux !== null ? ctx.taux.toFixed(6) : null,
      fcNonConverti: base.some((l) => l.resultat.fcNonConverti),
      donnees: retenues.map((l) => this.presenter(l, ctx)),
      totaux: { etudiants: retenues.length, totalDu: f.du, totalPaye: f.paye, reste: f.reste, pourcentage: f.pourcentage },
      statistiques,
    };
  }

  async liste(institutId: number, q: ListeJuryDto) {
    const { donnees, ...reste } = await this.listeComplete(institutId, q);
    return { ...reste, ...reponsePaginee(donnees.slice((q.page - 1) * q.limite, q.page * q.limite), donnees.length, q.page, q.limite) };
  }

  // =====================================================================
  //  STATISTIQUES PAR CLASSE
  // =====================================================================
  async statistiques(institutId: number, q: StatistiquesJuryDto) {
    const ctx = await this.contexte(institutId, q.anneeId, q.dateReference);
    const classe = q.classeCode ? await this.classe(institutId, q.classeCode, q.filiereCode) : null;
    const lignes = await this.lignes(institutId, ctx, classe ? classe.id : undefined, q.sexe);

    const groupes = new Map<number, { classe: { id: number; code: string; filiere: string }; lignes: LigneJury[] }>();
    for (const l of lignes) {
      const g = groupes.get(l.classe.id) ?? { classe: l.classe, lignes: [] };
      g.lignes.push(l);
      groupes.set(l.classe.id, g);
    }
    const versStat = (liste: LigneJury[]) => liste.map((l) => ({ resultat: l.resultat, detteAncienne: l.detteAncienne.length > 0 }));
    const institut = await this.prisma.institut.findFirst({ where: { id: institutId }, select: { nom: true, sigle: true } });
    return {
      institut,
      anneeScolaire: { id: ctx.annee.id, libelle: ctx.annee.libelle },
      dateReference: ctx.dateReference,
      genereLe: new Date().toISOString(),
      seuils: ctx.seuils,
      filtre: { classe: classe ? classe.code : null, sexe: q.sexe ?? null },
      fcNonConverti: lignes.some((l) => l.resultat.fcNonConverti),
      parClasse: [...groupes.values()]
        .map((g) => ({ classeId: g.classe.id, classe: g.classe.code, filiere: g.classe.filiere, ...statistiquesClasse(versStat(g.lignes)) }))
        .sort((a, b) => a.classe.localeCompare(b.classe)),
      total: statistiquesClasse(versStat(lignes)),
    };
  }

  // =====================================================================
  //  LA LISTE D'AFFICHAGE : en ordre / non en ordre, SANS AUCUN MONTANT
  // =====================================================================
  async affichage(institutId: number, q: AffichageJuryDto): Promise<AffichageJury> {
    const ctx = await this.contexte(institutId, q.anneeId, q.dateReference);
    const classe = await this.classe(institutId, q.classeCode, q.filiereCode);
    const lignes = await this.lignes(institutId, ctx, classe.id, q.sexe);
    const nommer = (liste: LigneJury[]) =>
      liste.map((l) => ({ matricule: l.matricule, nom: l.nom })).sort((a, b) => a.nom.localeCompare(b.nom) || (a.matricule ?? '').localeCompare(b.matricule ?? ''));
    const enOrdre = nommer(lignes.filter((l) => l.resultat.statuts.EN_ORDRE));
    const nonEnOrdre = nommer(lignes.filter((l) => l.resultat.statuts.NON_EN_ORDRE));
    const institut = await this.prisma.institut.findFirst({ where: { id: institutId }, select: { nom: true, sigle: true } });
    return {
      titre: `Étudiants en ordre et non en ordre - ${classe.code} - ${ctx.annee.libelle}`,
      institut,
      anneeScolaire: { id: ctx.annee.id, libelle: ctx.annee.libelle },
      classe: { code: classe.code, libelle: classe.libelle, filiere: classe.filiere.libelle },
      dateReference: ctx.dateReference,
      genereLe: new Date().toISOString(),
      seuilOrdre: ctx.seuils.ordre,
      effectifs: { total: lignes.length, enOrdre: enOrdre.length, nonEnOrdre: nonEnOrdre.length },
      enOrdre,
      nonEnOrdre,
    };
  }

  // =====================================================================
  //  OUTILS PRIVÉS
  // =====================================================================
  /** L'année, les seuils, le taux, et l'instant de référence (si une date est demandée). */
  private async contexte(institutId: number, anneeId: number, dateReference?: string): Promise<ContexteJury> {
    const annee = await this.prisma.anneeScolaire.findFirst({ where: { id: anneeId, institutId }, select: { id: true, libelle: true, dateDebut: true } });
    if (!annee) throw new NotFoundException('Année scolaire introuvable.');

    let instant: Date | undefined;
    let aujourdhui = dateDuJour();
    let jourTexte: string | null = null;
    if (dateReference) {
      const jour = lireDateIso(dateReference);
      if (!jour) throw new BadRequestException(`Date invalide : ${dateReference} (format AAAA-MM-JJ).`);
      if (jour.getTime() > aujourdhui.getTime()) throw new BadRequestException('La date de référence ne peut pas être dans le futur.');
      instant = fenetreDuJour(jour).fin; // la fin de ce jour, à Kinshasa
      aujourdhui = jour;
      jourTexte = texteJour(jour);
    }
    const seuils = await this.lireSeuils(institutId);
    const ligneTaux = await this.prisma.tauxChange.findFirst({
      where: { institutId, deviseSource: 'USD', deviseCible: 'FC', valideDepuis: { lte: instant ?? new Date() } }, orderBy: { valideDepuis: 'desc' }, select: { taux: true },
    });
    return { annee, seuils, taux: ligneTaux ? Number(ligneTaux.taux.toFixed(6)) : null, instant, aujourdhui, dateReference: jourTexte };
  }

  private async classe(institutId: number, code: string, filiereCode?: string) {
    const c = await resoudreClasse(this.prisma, institutId, code, filiereCode);
    const detail = await this.prisma.classe.findFirst({ where: { id: c.id }, select: { id: true, code: true, libelle: true, filiere: { select: { code: true, libelle: true } } } });
    if (!detail) throw new NotFoundException('Classe introuvable.');
    return detail;
  }

  /** Les étudiants de l'année (d'une classe, ou de toutes) avec leur situation financière et leurs dettes d'années précédentes. */
  private async lignes(institutId: number, ctx: ContexteJury, classeId?: number, sexe?: string): Promise<LigneJury[]> {
    let evaluations = await this.dettes.evaluerAnnee(institutId, ctx.annee.id, ctx.aujourdhui, undefined, ctx.instant);
    if (classeId !== undefined) evaluations = evaluations.filter((e) => e.classe.id === classeId);
    if (evaluations.length === 0) return [];

    const ids = new Set(evaluations.map((e) => e.etudiantId));
    const sexes = new Map(
      (await this.prisma.etudiant.findMany({ where: { id: { in: [...ids] } }, select: { id: true, sexe: true } })).map((e) => [e.id, e.sexe as string]),
    );

    // Les dettes des années PRÉCÉDENTES, avec l'année et la classe où chaque dette est née
    const anterieures = await this.prisma.anneeScolaire.findMany({
      where: { institutId, dateDebut: { lt: ctx.annee.dateDebut } }, select: { id: true, libelle: true }, orderBy: { dateDebut: 'asc' },
    });
    const anciennes = new Map<string, DetteAncienneAnnee[]>();
    for (const a of anterieures) {
      for (const ev of await this.dettes.evaluerAnnee(institutId, a.id, ctx.aujourdhui, undefined, ctx.instant)) {
        if (!ids.has(ev.etudiantId) || ev.totaux.resteUsd + ev.totaux.resteFc === 0) continue;
        const liste = anciennes.get(ev.etudiantId) ?? [];
        liste.push({ annee: a.libelle, classe: ev.classe.code, resteUsd: ev.totaux.resteUsd, resteFc: ev.totaux.resteFc });
        anciennes.set(ev.etudiantId, liste);
      }
    }

    return evaluations
      .filter((e) => !sexe || sexes.get(e.etudiantId) === sexe)
      .map((e) => ({
        etudiantId: e.etudiantId, matricule: e.matricule, nom: e.nom, sexe: sexes.get(e.etudiantId) ?? '', classe: e.classe,
        resultat: evaluerFinances(e.frais, ctx.taux, ctx.seuils), detteAncienne: anciennes.get(e.etudiantId) ?? [],
      }));
  }

  private presenter(l: LigneJury, ctx: ContexteJury): LigneListe {
    const r = l.resultat;
    const usd = l.detteAncienne.reduce((s, a) => s + a.resteUsd, 0);
    const fc = l.detteAncienne.reduce((s, a) => s + a.resteFc, 0);
    return {
      etudiantId: l.etudiantId, matricule: l.matricule, nom: l.nom, sexe: l.sexe, classe: l.classe.code,
      totalDu: centimesVersTexte(r.dueCentimes), totalPaye: centimesVersTexte(r.payeCentimes), reste: centimesVersTexte(r.resteCentimes),
      pourcentage: r.pourcentage, tranche: r.tranche, libelleTranche: libelleTranche(r.tranche, ctx.seuils), enOrdre: r.statuts.EN_ORDRE,
      parDevise: r.parDevise.map((d) => ({ devise: d.devise, du: centimesVersTexte(d.du), paye: centimesVersTexte(d.paye), reste: centimesVersTexte(d.reste) })),
      detteAncienne:
        l.detteAncienne.length === 0
          ? null
          : {
              resteUsd: centimesVersTexte(usd), resteFc: centimesVersTexte(fc), equivalentUsd: centimesVersTexte(equivalentEnUsd(usd, fc, ctx.taux)),
              details: l.detteAncienne.map((a) => ({ annee: a.annee, classe: a.classe, resteUsd: centimesVersTexte(a.resteUsd), resteFc: centimesVersTexte(a.resteFc) })),
            },
    };
  }
}