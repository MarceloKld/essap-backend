import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { reponsePaginee } from '../../common/dto/pagination.dto.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { decimalVersCentimes, decimalVersTexte, versCentimes } from '../../common/utils/argent.js';
import { lireDateIso, versTexteDate } from '../../common/utils/dates.js';
import { estViolationUnicite } from '../../common/utils/erreurs-prisma.js';
import { fenetreDuJour } from '../../common/utils/jour-kinshasa.js';
import { dateDuJour } from '../paiements/calculs-paiement.js';
import type {
  CreerCategorieDepenseDto, CreerDepenseDto, ListerDepensesDto, ModifierCategorieDepenseDto,
} from './dto/depense.dto.js';

type Db = Prisma.TransactionClient;

const CATEGORIES_PAR_DEFAUT = [
  'Salaires et primes', 'Loyer et charges', 'Fournitures', 'Eau et électricité', 'Internet et communication',
  'Transport', 'Maintenance', 'Impôts et taxes', 'Autres',
];
const LIBELLE_STATUT: Record<string, string> = { EN_ATTENTE: 'en attente', VALIDEE: 'validée', REFUSEE: 'refusée', ANNULEE: 'annulée' };

const masquer = (numero: string): string => `****${numero.slice(-4)}`;

const CHAMPS_DEPENSE = {
  id: true, anneeId: true, libelle: true, beneficiaire: true, montant: true, devise: true, mode: true, reference: true,
  dateDepense: true, statut: true, creePar: true, creeLe: true, valideLe: true, validePar: true, refuseLe: true, refusePar: true,
  motifRefus: true, annuleLe: true, annulePar: true, motifAnnulation: true,
  categorie: { select: { id: true, libelle: true } },
  compteBancaire: { select: { id: true, banque: true, numeroCompte: true, devise: true } },
} satisfies Prisma.DepenseSelect;
type DepenseLue = Prisma.DepenseGetPayload<{ select: typeof CHAMPS_DEPENSE }>;

function presenter(d: DepenseLue) {
  return {
    id: d.id,
    libelle: d.libelle,
    beneficiaire: d.beneficiaire,
    categorie: d.categorie,
    montant: decimalVersTexte(d.montant),
    devise: d.devise,
    mode: d.mode,
    reference: d.reference,
    compteBancaire: d.compteBancaire
      ? { id: d.compteBancaire.id, banque: d.compteBancaire.banque, numero: masquer(d.compteBancaire.numeroCompte), devise: d.compteBancaire.devise }
      : null,
    dateDepense: versTexteDate(d.dateDepense),
    statut: d.statut,
    enregistreeLe: d.creeLe.toISOString(),
    enregistreePar: d.creePar,
    valideLe: d.valideLe ? d.valideLe.toISOString() : null,
    validePar: d.validePar,
    refuseLe: d.refuseLe ? d.refuseLe.toISOString() : null,
    refusePar: d.refusePar,
    motifRefus: d.motifRefus,
    annuleLe: d.annuleLe ? d.annuleLe.toISOString() : null,
    annulePar: d.annulePar,
    motifAnnulation: d.motifAnnulation,
  };
}

@Injectable()
export class DepensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // =====================================================================
  //  CATÉGORIES (propres à chaque institut)
  // =====================================================================
  /** Les 9 catégories par défaut sont créées au premier accès (sans doublon, même si deux requêtes arrivent ensemble). */
  private async assurerCategories(institutId: number): Promise<void> {
    if ((await this.prisma.categorieDepense.count({ where: { institutId } })) === 0) {
      await this.prisma.categorieDepense.createMany({
        data: CATEGORIES_PAR_DEFAUT.map((libelle) => ({ institutId, libelle })),
        skipDuplicates: true,
      });
    }
  }

  async categories(institutId: number) {
    await this.assurerCategories(institutId);
    return this.prisma.categorieDepense.findMany({
      where: { institutId }, orderBy: { id: 'asc' }, select: { id: true, libelle: true, actif: true },
    });
  }

  async creerCategorie(acteur: PayloadAcces, institutId: number, dto: CreerCategorieDepenseDto, ctx: ContexteRequete) {
    await this.assurerCategories(institutId); // on ajoute à la liste par défaut, on ne la remplace pas
    try {
      const c = await this.prisma.categorieDepense.create({ data: { institutId, libelle: dto.libelle }, select: { id: true, libelle: true, actif: true } });
      await this.audit.enregistrer({
        action: 'CATEGORIE_DEPENSE_CREEE', utilisateurId: acteur.sub, institutId, entite: 'categories_depense', entiteId: String(c.id),
        details: { libelle: dto.libelle }, ...ctx,
      });
      return c;
    } catch (erreur) {
      if (estViolationUnicite(erreur)) throw new ConflictException('Cette catégorie existe déjà.');
      throw erreur;
    }
  }

  async modifierCategorie(acteur: PayloadAcces, institutId: number, id: number, dto: ModifierCategorieDepenseDto, ctx: ContexteRequete) {
    if (dto.libelle === undefined && dto.actif === undefined) throw new BadRequestException('Aucune modification fournie.');
    const avant = await this.prisma.categorieDepense.findFirst({ where: { id, institutId }, select: { id: true, libelle: true, actif: true } });
    if (!avant) throw new NotFoundException('Catégorie introuvable.');
    try {
      const apres = await this.prisma.categorieDepense.update({
        where: { id },
        data: { ...(dto.libelle !== undefined ? { libelle: dto.libelle } : {}), ...(dto.actif !== undefined ? { actif: dto.actif } : {}) },
        select: { id: true, libelle: true, actif: true },
      });
      await this.audit.enregistrer({
        action: 'CATEGORIE_DEPENSE_MODIFIEE', utilisateurId: acteur.sub, institutId, entite: 'categories_depense', entiteId: String(id), avant, apres, ...ctx,
      });
      return apres;
    } catch (erreur) {
      if (estViolationUnicite(erreur)) throw new ConflictException('Une autre catégorie porte déjà ce nom.');
      throw erreur;
    }
  }

  // =====================================================================
  //  ENREGISTRER UNE DÉPENSE (Administrateur du Budget)
  // =====================================================================
  async creer(acteur: PayloadAcces, institutId: number, cle: string, dto: CreerDepenseDto, ctx: ContexteRequete) {
    // Double-clic : la même clé renvoie la dépense déjà créée (à condition que la demande soit identique)
    const deja = await this.parCle(institutId, cle);
    if (deja) return { ...presenter(this.verifierRejeu(deja, dto)), dejaEnregistree: true };

    this.verifierMode(dto);
    await this.assurerCategories(institutId);
    const categorie = await this.prisma.categorieDepense.findFirst({ where: { id: dto.categorieId, institutId, actif: true }, select: { id: true } });
    if (!categorie) throw new BadRequestException('Catégorie inconnue ou désactivée (voir GET /depenses/categories).');

    if (dto.compteBancaireId) {
      const compte = await this.prisma.compteBancaire.findFirst({ where: { id: dto.compteBancaireId, institutId, actif: true }, select: { devise: true } });
      if (!compte) throw new BadRequestException('Compte bancaire introuvable ou désactivé.');
      if (compte.devise !== dto.devise) throw new BadRequestException(`Le compte choisi est en ${compte.devise} : la dépense doit être dans cette devise.`);
    }

    const aujourdhui = dateDuJour();
    let date = aujourdhui;
    if (dto.dateDepense) {
      const lue = lireDateIso(dto.dateDepense);
      if (!lue) throw new BadRequestException(`Date invalide : ${dto.dateDepense}.`);
      if (lue.getTime() > aujourdhui.getTime()) throw new BadRequestException('La date de la dépense ne peut pas être dans le futur.');
      date = lue;
    }
    const annee = await this.prisma.anneeScolaire.findFirst({ where: { institutId, estActive: true }, select: { id: true } });

    try {
      const cree = await this.prisma.depense.create({
        data: {
          institutId, anneeId: annee ? annee.id : null, categorieId: categorie.id, libelle: dto.libelle, beneficiaire: dto.beneficiaire,
          montant: versCentimes(dto.montant) / 100, devise: dto.devise, mode: dto.mode, compteBancaireId: dto.compteBancaireId ?? null,
          reference: dto.reference ?? null, dateDepense: date, cleIdempotence: cle, creePar: acteur.sub,
        },
        select: CHAMPS_DEPENSE,
      });
      await this.audit.enregistrer({
        action: 'DEPENSE_ENREGISTREE', utilisateurId: acteur.sub, institutId, entite: 'depenses', entiteId: cree.id,
        details: { libelle: dto.libelle, beneficiaire: dto.beneficiaire, montant: decimalVersTexte(cree.montant), devise: cree.devise, mode: cree.mode }, ...ctx,
      });
      return { ...presenter(cree), dejaEnregistree: false };
    } catch (erreur) {
      if (estViolationUnicite(erreur)) {
        const existant = await this.parCle(institutId, cle);
        if (existant) return { ...presenter(this.verifierRejeu(existant, dto)), dejaEnregistree: true };
        throw new ConflictException('Une dépense active existe déjà avec cette référence pour ce bénéficiaire.');
      }
      throw erreur;
    }
  }

  // =====================================================================
  //  VALIDER, REFUSER (DG) / ANNULER (Budget : la sienne en attente ; Super Admin : une validée)
  // =====================================================================
  async valider(acteur: PayloadAcces, institutId: number, id: string, ctx: ContexteRequete) {
    const depense = await this.prisma.$transaction(async (tx) => {
      await this.verrouiller(tx, institutId, id);
      const d = await tx.depense.findFirstOrThrow({ where: { id, institutId }, select: CHAMPS_DEPENSE });
      if (d.statut !== 'EN_ATTENTE') throw new ConflictException(`Cette dépense est déjà ${LIBELLE_STATUT[d.statut]}.`);

      const maintenant = new Date();
      await tx.depense.update({ where: { id }, data: { statut: 'VALIDEE', valideLe: maintenant, validePar: acteur.sub } });
      // L'argent sort de la caisse AU MOMENT DE LA VALIDATION : une seule ligne SORTIE, garantie par la base
      await this.ecrireMouvement(tx, institutId, d, 'SORTIE', 'DEPENSE', 'Dépense', maintenant, acteur.sub);
      return tx.depense.findFirstOrThrow({ where: { id }, select: CHAMPS_DEPENSE });
    });
    await this.audit.enregistrer({
      action: 'DEPENSE_VALIDEE', utilisateurId: acteur.sub, institutId, entite: 'depenses', entiteId: id,
      details: { montant: decimalVersTexte(depense.montant), devise: depense.devise }, ...ctx,
    });
    return presenter(depense);
  }

  async refuser(acteur: PayloadAcces, institutId: number, id: string, motif: string, ctx: ContexteRequete) {
    const depense = await this.prisma.$transaction(async (tx) => {
      await this.verrouiller(tx, institutId, id);
      const d = await tx.depense.findFirstOrThrow({ where: { id, institutId }, select: CHAMPS_DEPENSE });
      if (d.statut !== 'EN_ATTENTE') throw new ConflictException(`Cette dépense est déjà ${LIBELLE_STATUT[d.statut]}.`);
      await tx.depense.update({ where: { id }, data: { statut: 'REFUSEE', refuseLe: new Date(), refusePar: acteur.sub, motifRefus: motif } });
      return tx.depense.findFirstOrThrow({ where: { id }, select: CHAMPS_DEPENSE });
    });
    await this.audit.enregistrer({ action: 'DEPENSE_REFUSEE', utilisateurId: acteur.sub, institutId, entite: 'depenses', entiteId: id, details: { motif }, ...ctx });
    return presenter(depense);
  }

  /** parSuperAdmin = false : le Budget annule SA dépense EN ATTENTE. true : le Super Admin annule une dépense VALIDÉE (ligne inverse). */
  async annuler(acteur: PayloadAcces, institutId: number, id: string, motif: string, parSuperAdmin: boolean, ctx: ContexteRequete) {
    const resultat = await this.prisma.$transaction(async (tx) => {
      await this.verrouiller(tx, institutId, id);
      const d = await tx.depense.findFirst({ where: { id, institutId, ...(parSuperAdmin ? {} : { creePar: acteur.sub }) }, select: CHAMPS_DEPENSE });
      if (!d) throw new NotFoundException('Dépense introuvable.');

      if (parSuperAdmin) {
        if (d.statut !== 'VALIDEE') throw new ConflictException(`Cette route annule une dépense validée : celle-ci est ${LIBELLE_STATUT[d.statut]}.`);
      } else if (d.statut === 'VALIDEE') {
        throw new ConflictException('Une dépense validée ne peut être annulée que par le Super Admin (POST /depenses/:id/annulation-validee).');
      } else if (d.statut !== 'EN_ATTENTE') {
        throw new ConflictException(`Cette dépense est déjà ${LIBELLE_STATUT[d.statut]}.`);
      }

      const maintenant = new Date();
      await tx.depense.update({ where: { id }, data: { statut: 'ANNULEE', annuleLe: maintenant, annulePar: acteur.sub, motifAnnulation: motif } });
      if (d.statut === 'VALIDEE') {
        // Le journal ne s'efface jamais : on ajoute la ligne INVERSE (l'argent revient en caisse)
        await this.ecrireMouvement(tx, institutId, d, 'ENTREE', 'ANNULATION_DEPENSE', 'Annulation dépense', maintenant, acteur.sub);
      }
      return { avant: d.statut, apres: await tx.depense.findFirstOrThrow({ where: { id }, select: CHAMPS_DEPENSE }) };
    });
    await this.audit.enregistrer({
      action: 'DEPENSE_ANNULEE', utilisateurId: acteur.sub, institutId, entite: 'depenses', entiteId: id,
      details: { motif, statutAvant: resultat.avant, montant: decimalVersTexte(resultat.apres.montant), devise: resultat.apres.devise }, ...ctx,
    });
    return presenter(resultat.apres);
  }

  // =====================================================================
  //  LECTURES
  // =====================================================================
  async lister(institutId: number, f: ListerDepensesDto) {
    const filtres: Prisma.DepenseWhereInput[] = [];
    if (f.statut) filtres.push({ statut: f.statut });
    if (f.categorieId) filtres.push({ categorieId: f.categorieId });
    if (f.mode) filtres.push({ mode: f.mode });
    if (f.devise) filtres.push({ devise: f.devise });
    if (f.du) filtres.push({ dateDepense: { gte: this.lireJour(f.du) } });
    if (f.au) filtres.push({ dateDepense: { lte: this.lireJour(f.au) } });
    if (f.q) {
      filtres.push({
        OR: [
          { libelle: { contains: f.q, mode: 'insensitive' } },
          { beneficiaire: { contains: f.q, mode: 'insensitive' } },
          { reference: { contains: f.q, mode: 'insensitive' } },
        ],
      });
    }
    const where: Prisma.DepenseWhereInput = { institutId, AND: filtres };
    const [total, lignes] = await this.prisma.$transaction([
      this.prisma.depense.count({ where }),
      this.prisma.depense.findMany({ where, select: CHAMPS_DEPENSE, orderBy: [{ dateDepense: 'desc' }, { creeLe: 'desc' }], skip: (f.page - 1) * f.limite, take: f.limite }),
    ]);
    return reponsePaginee(lignes.map(presenter), total, f.page, f.limite);
  }

  async detail(institutId: number, id: string) {
    const d = await this.prisma.depense.findFirst({ where: { id, institutId }, select: CHAMPS_DEPENSE });
    if (!d) throw new NotFoundException('Dépense introuvable.');
    return presenter(d);
  }

  /** Administrateur du Budget : ses dépenses en attente de validation (toutes dates) et celles enregistrées aujourd'hui. */
  async mesDepenses(acteur: PayloadAcces, institutId: number) {
    const { debut, fin } = fenetreDuJour(dateDuJour());
    const [enAttente, duJour] = await Promise.all([
      this.prisma.depense.findMany({ where: { institutId, creePar: acteur.sub, statut: 'EN_ATTENTE' }, select: CHAMPS_DEPENSE, orderBy: { creeLe: 'asc' }, take: 200 }),
      this.prisma.depense.findMany({ where: { institutId, creePar: acteur.sub, creeLe: { gte: debut, lt: fin } }, select: CHAMPS_DEPENSE, orderBy: { creeLe: 'desc' }, take: 200 }),
    ]);
    return { date: versTexteDate(dateDuJour()), enAttente: enAttente.map(presenter), duJour: duJour.map(presenter) };
  }

  /** Le « badge » du DG : combien de dépenses attendent sa validation, pour quel montant (par devise : on ne mélange jamais). */
  async resume(institutId: number) {
    const groupes = await this.prisma.depense.groupBy({
      by: ['devise'], where: { institutId, statut: 'EN_ATTENTE' }, _sum: { montant: true }, _count: { _all: true },
    });
    return {
      enAttente: groupes.reduce((somme, g) => somme + g._count._all, 0),
      parDevise: groupes.map((g) => ({ devise: g.devise, nombre: g._count._all, montant: g._sum.montant ? decimalVersTexte(g._sum.montant) : '0.00' })),
    };
  }

  // =====================================================================
  //  OUTILS PRIVÉS
  // =====================================================================
  private verifierMode(dto: CreerDepenseDto): void {
    if (dto.mode === 'BANQUE') {
      if (!dto.compteBancaireId) throw new BadRequestException('Indiquez le compte bancaire utilisé.');
    } else {
      if (dto.compteBancaireId) throw new BadRequestException("Seule une dépense par banque utilise un compte bancaire.");
      if (dto.mode === 'MOBILE_MONEY' && !dto.reference) throw new BadRequestException('Indiquez la référence de la transaction mobile money.');
    }
  }

  private parCle(institutId: number, cle: string) {
    return this.prisma.depense.findFirst({ where: { institutId, cleIdempotence: cle }, select: CHAMPS_DEPENSE });
  }

  /** Une clé déjà utilisée n'est acceptée que pour la MÊME demande : sinon c'est une erreur du client. */
  private verifierRejeu(existant: DepenseLue, dto: CreerDepenseDto): DepenseLue {
    const identique =
      existant.categorie.id === dto.categorieId && existant.devise === dto.devise &&
      decimalVersCentimes(existant.montant) === versCentimes(dto.montant) &&
      existant.beneficiaire === dto.beneficiaire && existant.libelle === dto.libelle;
    if (!identique) throw new ConflictException('Cette clé « Idempotency-Key » a déjà servi pour une autre demande : générez-en une nouvelle.');
    return existant;
  }

  /** Deux validations ou annulations simultanées de la même dépense s'exécutent l'une après l'autre. */
  private async verrouiller(tx: Db, institutId: number, id: string): Promise<void> {
    const lignes = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM depenses WHERE id = ${id}::uuid AND institut_id = ${institutId}::int FOR UPDATE`;
    if (lignes.length === 0) throw new NotFoundException('Dépense introuvable.');
  }

  private ecrireMouvement(
    tx: Db, institutId: number, d: DepenseLue, sens: 'ENTREE' | 'SORTIE', type: 'DEPENSE' | 'ANNULATION_DEPENSE',
    prefixe: string, operationLe: Date, creePar: string,
  ) {
    return tx.mouvementCaisse.create({
      data: {
        institutId, anneeId: d.anneeId, sens, type, montant: decimalVersTexte(d.montant), devise: d.devise, mode: d.mode,
        compteBancaireId: d.compteBancaire ? d.compteBancaire.id : null, depenseId: d.id,
        libelle: `${prefixe} - ${d.libelle} (${d.beneficiaire})`.slice(0, 200), operationLe, creePar,
      },
    });
  }

  private lireJour(texte: string): Date {
    const d = lireDateIso(texte);
    if (!d) throw new BadRequestException(`Date invalide : ${texte} (format AAAA-MM-JJ).`);
    return d;
  }
}