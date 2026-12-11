import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { reponsePaginee } from '../../common/dto/pagination.dto.js';
import { centimesVersTexte, decimalVersCentimes, decimalVersTexte, type CodeDevise } from '../../common/utils/argent.js';
import { lireDateIso } from '../../common/utils/dates.js';
import { fenetreDuJour } from '../../common/utils/jour-kinshasa.js';
import { CaisseService } from '../caisse/caisse.service.js';
import { dateDuJour, type TrancheArbre } from '../paiements/calculs-paiement.js';
import { agreger, cleJour } from '../rapports/agregation.js';
import { RapportsService } from '../rapports/rapports.service.js';
import { calculerImpayes, type ClasseImpayes } from './calculs-impayes.js';
import type { ListerFluxDto, TableauDeBordDto } from './dto/tresorerie.dto.js';

const JOUR_MS = 86_400_000;
const DEVISES: CodeDevise[] = ['USD', 'FC'];
const NOMS_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const texteJour = (d: Date): string => d.toISOString().slice(0, 10);
const masquer = (numero: string): string => `****${numero.slice(-4)}`;

interface TrancheBrute {
  id: string;
  parentId: string | null;
  numero: number;
  libelle: string;
  montant: { toFixed(decimales?: number): string };
  echeanceLe: Date | null;
}

/** Les tranches sont stockées « à plat » (parent_id) : on reconstruit l'arbre tranche -> sous-tranches pour le calcul. */
function arbre(lignes: TrancheBrute[]): TrancheArbre[] {
  const triees = [...lignes].sort((a, b) => a.numero - b.numero);
  return triees
    .filter((t) => t.parentId === null)
    .map((racine) => ({
      id: racine.id, numero: racine.numero, libelle: racine.libelle, montantCentimes: decimalVersCentimes(racine.montant), echeanceLe: racine.echeanceLe,
      sousTranches: triees
        .filter((s) => s.parentId === racine.id)
        .map((s) => ({ id: s.id, numero: s.numero, libelle: s.libelle, montantCentimes: decimalVersCentimes(s.montant), echeanceLe: s.echeanceLe })),
    }));
}

interface GroupeEnAttente {
  devise: CodeDevise;
  _count: { _all: number };
  _sum: { montant: { toFixed(decimales?: number): string } | null };
}
function resumeEnAttente(groupes: GroupeEnAttente[]) {
  return {
    nombre: groupes.reduce((somme, g) => somme + g._count._all, 0),
    parDevise: groupes.map((g) => ({ devise: g.devise, nombre: g._count._all, montant: g._sum.montant ? g._sum.montant.toFixed(2) : '0.00' })),
  };
}

@Injectable()
export class TresorerieService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rapports: RapportsService,
    private readonly caisse: CaisseService,
  ) {}

  // =====================================================================
  //  TABLEAU DE BORD
  // =====================================================================
  async tableauDeBord(institutId: number, q: TableauDeBordDto) {
    const horizon = q.jours ?? 30;
    const aujourdhui = dateDuJour();
    const cleAuj = texteJour(aujourdhui);
    const premierDuMois = new Date(Date.UTC(aujourdhui.getUTCFullYear(), aujourdhui.getUTCMonth(), 1));
    const il14 = new Date(aujourdhui.getTime() - 13 * JOUR_MS);
    const debutFenetre = premierDuMois.getTime() < il14.getTime() ? premierDuMois : il14;

    const [chargement, soldes, annee, ligneTaux, paiementsEnAttente, depensesEnAttente, derniere] = await Promise.all([
      // UNE seule lecture du journal couvre « aujourd'hui », « le mois » et « les 14 derniers jours »
      this.rapports.charger(institutId, this.rapports.periodeJours(debutFenetre, aujourdhui)),
      this.caisse.soldes(institutId),
      this.prisma.anneeScolaire.findFirst({ where: { institutId, estActive: true }, select: { id: true, libelle: true } }),
      this.prisma.tauxChange.findFirst({
        where: { institutId, deviseSource: 'USD', deviseCible: 'FC', valideDepuis: { lte: new Date() } },
        orderBy: { valideDepuis: 'desc' }, select: { taux: true, valideDepuis: true },
      }),
      this.prisma.paiement.groupBy({ by: ['devise'], where: { institutId, statut: 'EN_ATTENTE' }, _sum: { montant: true }, _count: { _all: true } }),
      this.prisma.depense.groupBy({ by: ['devise'], where: { institutId, statut: 'EN_ATTENTE' }, _sum: { montant: true }, _count: { _all: true } }),
      this.prisma.clotureCaisse.findFirst({ where: { institutId }, orderBy: { jour: 'desc' }, select: { jour: true } }),
    ]);
    const { operations, tauxA, institut } = chargement;

    // Les mêmes calculs que les rapports, sur des tranches du même journal : le tableau de bord ne peut pas les contredire
    const premiereCleMois = texteJour(premierDuMois);
    const cles14 = Array.from({ length: 14 }, (_, i) => texteJour(new Date(il14.getTime() + i * JOUR_MS)));
    const jour = agreger(operations.filter((o) => cleJour(o.quand) === cleAuj), tauxA, null, []);
    const mois = agreger(operations.filter((o) => cleJour(o.quand) >= premiereCleMois), tauxA, null, []);
    const flux = agreger(operations.filter((o) => cleJour(o.quand) >= cles14[0]!), tauxA, 'jour', cles14);

    const tauxCourant = ligneTaux ? Number(ligneTaux.taux.toFixed(6)) : null;
    const impayes = annee ? await this.impayes(institutId, annee.id, aujourdhui, horizon, tauxCourant) : null;

    const joursDepuis = derniere ? Math.round((aujourdhui.getTime() - derniere.jour.getTime()) / JOUR_MS) : null;
    return {
      institut,
      date: cleAuj,
      genereLe: new Date().toISOString(),
      anneeScolaire: annee,
      taux: { courant: ligneTaux ? ligneTaux.taux.toFixed(6) : null, depuis: ligneTaux ? ligneTaux.valideDepuis.toISOString() : null },
      soldes,
      aujourdhui: { operations: jour.operations, parDevise: jour.parDevise, consolide: jour.consolide },
      moisEnCours: {
        libelle: `${(NOMS_MOIS[aujourdhui.getUTCMonth()] ?? '').replace(/^./, (c) => c.toUpperCase())} ${aujourdhui.getUTCFullYear()}`,
        du: premiereCleMois, au: cleAuj,
        operations: mois.operations, operationsSansTaux: mois.operationsSansTaux, parDevise: mois.parDevise, consolide: mois.consolide,
        recettesParMode: mois.recettes.parMode, depensesParMode: mois.depenses.parMode,
      },
      flux14Jours: flux.evolution,
      impayes,
      alertes: {
        soldesNegatifs: soldes.poches.filter((p) => p.negatif),
        paiementsEnAttente: resumeEnAttente(paiementsEnAttente),
        depensesEnAttente: resumeEnAttente(depensesEnAttente),
        derniereCloture: { jour: derniere ? texteJour(derniere.jour) : null, joursDepuis },
        clotureEnRetard: joursDepuis === null ? true : joursDepuis > 1, // la veille doit être clôturée
        operationsSansTaux: mois.operationsSansTaux,
      },
    };
  }

  /** Charge l'année active (inscrits, frais académiques, paiements validés) et applique le calcul pur. */
  private async impayes(institutId: number, anneeId: number, aujourdhui: Date, horizon: number, taux: number | null) {
    const [inscriptions, frais, sommes] = await Promise.all([
      this.prisma.inscription.findMany({
        where: { institutId, anneeId, annuleeLe: null },
        select: { etudiantId: true, type: true, classe: { select: { id: true, code: true, filiereId: true, filiere: { select: { libelle: true } } } } },
      }),
      this.prisma.frais.findMany({
        where: { institutId, anneeId, actif: true, categorie: { nature: 'ACADEMIQUE' } },
        select: {
          id: true, libelle: true, montantTotal: true, devise: true, classeId: true, filiereId: true,
          categorie: { select: { code: true } },
          tranches: { select: { id: true, parentId: true, numero: true, libelle: true, montant: true, echeanceLe: true } },
        },
      }),
      this.prisma.paiement.groupBy({ by: ['etudiantId', 'fraisId'], where: { institutId, anneeId, statut: 'VALIDE' }, _sum: { montantFrais: true } }),
    ]);

    const classes = new Map<number, ClasseImpayes>();
    for (const i of inscriptions) classes.set(i.classe.id, { id: i.classe.id, code: i.classe.code, filiere: i.classe.filiere.libelle });
    const payeValide = new Map<string, number>();
    for (const s of sommes) payeValide.set(`${s.etudiantId}|${s.fraisId}`, s._sum.montantFrais ? decimalVersCentimes(s._sum.montantFrais) : 0);

    return calculerImpayes({
      inscriptions: inscriptions.map((i) => ({ etudiantId: i.etudiantId, type: i.type, classeId: i.classe.id, filiereId: i.classe.filiereId })),
      classes: [...classes.values()],
      frais: frais.map((f) => ({
        id: f.id, libelle: f.libelle, devise: f.devise, categorie: f.categorie.code, classeId: f.classeId, filiereId: f.filiereId,
        totalCentimes: decimalVersCentimes(f.montantTotal), tranches: arbre(f.tranches),
      })),
      payeValide, aujourdhui, horizonJours: horizon, tauxCourant: taux,
    });
  }

  // =====================================================================
  //  FLUX : le journal de caisse, avec filtres, pagination et totaux de la sélection
  // =====================================================================
  async flux(institutId: number, f: ListerFluxDto) {
    const filtres: Prisma.MouvementCaisseWhereInput[] = [];
    if (f.type) filtres.push({ type: f.type });
    if (f.sens) filtres.push({ sens: f.sens });
    if (f.mode) filtres.push({ mode: f.mode });
    if (f.devise) filtres.push({ devise: f.devise });
    if (f.compteBancaireId) filtres.push({ compteBancaireId: f.compteBancaireId });
    if (f.du) filtres.push({ operationLe: { gte: fenetreDuJour(this.lireJour(f.du)).debut } });
    if (f.au) filtres.push({ operationLe: { lt: fenetreDuJour(this.lireJour(f.au)).fin } });
    if (f.q) filtres.push({ libelle: { contains: f.q, mode: 'insensitive' } });
    const where: Prisma.MouvementCaisseWhereInput = { institutId, AND: filtres };

    const [total, lignes, groupes] = await Promise.all([
      this.prisma.mouvementCaisse.count({ where }),
      this.prisma.mouvementCaisse.findMany({
        where,
        select: {
          id: true, operationLe: true, sens: true, type: true, montant: true, devise: true, mode: true, libelle: true,
          compteBancaire: { select: { id: true, banque: true, numeroCompte: true } },
          paiement: { select: { id: true, reference: true } },
          depense: { select: { id: true, reference: true } },
        },
        orderBy: { operationLe: 'desc' },
        skip: (f.page - 1) * f.limite,
        take: f.limite,
      }),
      this.prisma.mouvementCaisse.groupBy({ by: ['devise', 'sens'], where, _sum: { montant: true } }),
    ]);

    // Les totaux portent sur TOUTE la sélection (toutes les pages), par devise : on ne mélange jamais les devises
    const totaux = DEVISES.map((devise) => {
      const somme = (sens: 'ENTREE' | 'SORTIE'): number =>
        groupes.filter((g) => g.devise === devise && g.sens === sens).reduce((s, g) => s + (g._sum.montant ? decimalVersCentimes(g._sum.montant) : 0), 0);
      return { devise, entrees: centimesVersTexte(somme('ENTREE')), sorties: centimesVersTexte(somme('SORTIE')), net: centimesVersTexte(somme('ENTREE') - somme('SORTIE')) };
    });

    const reponse = reponsePaginee(
      lignes.map((m) => ({
        id: m.id,
        operationLe: m.operationLe.toISOString(),
        sens: m.sens,
        type: m.type,
        montant: decimalVersTexte(m.montant),
        devise: m.devise,
        mode: m.mode,
        libelle: m.libelle,
        compte: m.compteBancaire ? { id: m.compteBancaire.id, banque: m.compteBancaire.banque, numero: masquer(m.compteBancaire.numeroCompte) } : null,
        paiementId: m.paiement ? m.paiement.id : null,
        depenseId: m.depense ? m.depense.id : null,
        reference: m.paiement ? m.paiement.reference : m.depense ? m.depense.reference : null,
      })),
      total, f.page, f.limite,
    );
    return { ...reponse, totaux };
  }

  private lireJour(texte: string): Date {
    const d = lireDateIso(texte);
    if (!d) throw new BadRequestException(`Date invalide : ${texte} (format AAAA-MM-JJ).`);
    return d;
  }
}