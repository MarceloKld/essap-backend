import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { reponsePaginee } from '../../common/dto/pagination.dto.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { centimesVersTexte, convertirCentimes, decimalVersCentimes, decimalVersTexte, versCentimes, type CodeDevise } from '../../common/utils/argent.js';
import { lireDateIso, versTexteDate } from '../../common/utils/dates.js';
import { estViolationUnicite } from '../../common/utils/erreurs-prisma.js';
import { TauxChangeService } from '../taux-change/taux-change.service.js';
import { RecusService } from '../recus/recus.service.js';
import { calculerSituation, dateDuJour, lignesDuFrais, type LigneSituation, type SituationFrais, type TrancheArbre } from './calculs-paiement.js';
import type { AnnulerPaiementDto, CreerPaiementDto, GuichetDto, ListerPaiementsDto } from './dto/paiement.dto.js';

type Db = Prisma.TransactionClient; // accepte aussi bien le client normal que celui d'une transaction

const CODES_FRAIS_ENTREE = ['INSCRIPTION', 'REINSCRIPTION'];
const MS_PAR_JOUR = 86_400_000;
const DECALAGE_KINSHASA_MS = 3_600_000; // Kinshasa = UTC+1, sans heure d'été
// Tolérance d'arrondi pour un paiement dans l'AUTRE devise : 0,50 USD ou 500 FC (en centimes)
const TOLERANCE_ARRONDI: Record<CodeDevise, number> = { USD: 50, FC: 50_000 };

// ---------------------------------------------------------------------------------------
//  Outils de calcul
// ---------------------------------------------------------------------------------------

/** Minuit à Kinshasa = 23 h UTC la veille : la journée de caisse va de ce moment jusqu'à 24 h plus tard. */
function fenetreDuJour(jour: Date): { debut: Date; fin: Date } {
  const debut = new Date(jour.getTime() - DECALAGE_KINSHASA_MS);
  return { debut, fin: new Date(debut.getTime() + MS_PAR_JOUR) };
}

/**
 * Montant à demander dans l'AUTRE devise pour couvrir un reste, arrondi vers le HAUT :
 * au franc entier pour les FC, au centime pour les USD. Le taux est le nombre de FC pour 1 USD.
 */
function montantADemander(centimes: number, de: CodeDevise, vers: CodeDevise, taux: number): number {
  if (de === vers) return centimes;
  if (de === 'USD') return Math.ceil(Number(((centimes * taux) / 100).toFixed(6))) * 100;
  return Math.ceil(Number((centimes / taux).toFixed(6)));
}

const dateTexte = (d: Date | null): string | null => (d ? versTexteDate(d) : null);
const nomComplet = (e: { nom: string; postnom: string | null; prenom: string | null }): string =>
  [e.nom, e.postnom, e.prenom].filter(Boolean).join(' ');
const masquer = (numero: string): string => `****${numero.slice(-4)}`;

type DecimalLu = { toFixed(decimales?: number): string };
interface TrancheLue { id: string; parentId: string | null; numero: number; libelle: string; montant: DecimalLu; echeanceLe: Date | null }

/** Les tranches sont stockées « à plat » : on reconstruit l'arbre tranche -> sous-tranches pour le calcul. */
function arbreDeCalcul(lignes: TrancheLue[]): TrancheArbre[] {
  return lignes
    .filter((t) => t.parentId === null)
    .map((racine) => ({
      id: racine.id, numero: racine.numero, libelle: racine.libelle,
      montantCentimes: decimalVersCentimes(racine.montant), echeanceLe: racine.echeanceLe,
      sousTranches: lignes
        .filter((s) => s.parentId === racine.id)
        .map((s) => ({ id: s.id, numero: s.numero, libelle: s.libelle, montantCentimes: decimalVersCentimes(s.montant), echeanceLe: s.echeanceLe })),
    }));
}

// ---------------------------------------------------------------------------------------
//  Lecture des paiements et mise en forme
// ---------------------------------------------------------------------------------------

const CHAMPS_PAIEMENT = {
  id: true, montant: true, devise: true, montantFrais: true, mode: true, reference: true, statut: true,
  payeLe: true, valideLe: true, validePar: true, annuleLe: true, annulePar: true, motifAnnulation: true, creePar: true,
  etudiant: { select: { id: true, matricule: true, nom: true, postnom: true, prenom: true } },
  frais: { select: { id: true, libelle: true, devise: true, categorie: { select: { code: true, nature: true } } } },
  tauxChange: { select: { taux: true } },
  compteBancaire: { select: { id: true, banque: true, numeroCompte: true, devise: true } },
} satisfies Prisma.PaiementSelect;
type PaiementLu = Prisma.PaiementGetPayload<{ select: typeof CHAMPS_PAIEMENT }>;

function presenterPaiement(p: PaiementLu) {
  return {
    id: p.id,
    etudiant: { id: p.etudiant.id, matricule: p.etudiant.matricule, nom: nomComplet(p.etudiant) },
    frais: { id: p.frais.id, libelle: p.frais.libelle, categorie: p.frais.categorie.code, nature: p.frais.categorie.nature },
    montant: decimalVersTexte(p.montant),
    devise: p.devise,
    montantFrais: decimalVersTexte(p.montantFrais), // ce qui a réellement soldé le frais
    deviseFrais: p.frais.devise,
    taux: p.tauxChange ? p.tauxChange.taux.toFixed(6) : null,
    mode: p.mode,
    reference: p.reference,
    compteBancaire: p.compteBancaire
      ? { id: p.compteBancaire.id, banque: p.compteBancaire.banque, numero: masquer(p.compteBancaire.numeroCompte), devise: p.compteBancaire.devise }
      : null,
    statut: p.statut,
    payeLe: p.payeLe.toISOString(),
    valideLe: p.valideLe ? p.valideLe.toISOString() : null,
    annuleLe: p.annuleLe ? p.annuleLe.toISOString() : null,
    motifAnnulation: p.motifAnnulation,
    enregistrePar: p.creePar,
    validePar: p.validePar,
    annulePar: p.annulePar,
  };
}

const presenterLigne = (l: LigneSituation) => ({
  libelle: l.libelle,
  du: centimesVersTexte(l.dueCentimes),
  paye: centimesVersTexte(l.payeCentimes),
  reste: centimesVersTexte(l.resteCentimes),
  echeanceLe: dateTexte(l.echeanceLe),
  joursRetard: l.joursRetard,
  etat: l.etat,
});

interface FraisAvecSituation {
  id: string;
  libelle: string;
  devise: CodeDevise;
  categorie: { code: string; nature: string };
  situation: SituationFrais;
}

function presenterFraisComplet(f: FraisAvecSituation) {
  const s = f.situation;
  return {
    fraisId: f.id, libelle: f.libelle, categorie: f.categorie.code, nature: f.categorie.nature, devise: f.devise,
    total: centimesVersTexte(s.totalCentimes), paye: centimesVersTexte(s.payeCentimes), enAttente: centimesVersTexte(s.enAttenteCentimes),
    reste: centimesVersTexte(s.resteCentimes), disponible: centimesVersTexte(s.disponibleCentimes),
    retard: centimesVersTexte(s.retardCentimes), etat: s.etat, lignes: s.lignes.map(presenterLigne),
  };
}

/** Vue GUICHET (Administrateur du Budget) : le strict nécessaire pour encaisser. Ni historique, ni totaux de paiements. */
function presenterFraisGuichet(f: FraisAvecSituation, taux: number | null) {
  const s = f.situation;
  const autre: CodeDevise = f.devise === 'USD' ? 'FC' : 'USD';
  const prochaine = s.lignes.find((l) => l.resteCentimes > 0);
  return {
    fraisId: f.id, libelle: f.libelle, categorie: f.categorie.code, nature: f.categorie.nature, devise: f.devise,
    total: centimesVersTexte(s.totalCentimes), reste: centimesVersTexte(s.resteCentimes), disponible: centimesVersTexte(s.disponibleCentimes),
    etat: s.etat,
    prochaineEcheance: prochaine
      ? { libelle: prochaine.libelle, echeanceLe: dateTexte(prochaine.echeanceLe), reste: centimesVersTexte(prochaine.resteCentimes) }
      : null,
    // Ce qu'il faut demander si l'étudiant paie dans l'autre devise (arrondi vers le haut : le frais est bien soldé)
    resteAutreDevise:
      taux !== null && s.disponibleCentimes > 0
        ? { devise: autre, montant: centimesVersTexte(montantADemander(s.disponibleCentimes, f.devise, autre, taux)) }
        : null,
  };
}

@Injectable()
export class PaiementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly taux: TauxChangeService,
    private readonly recus: RecusService,
  ) {}

  // =====================================================================
  //  ENREGISTRER UN PAIEMENT
  // =====================================================================
  async creer(acteur: PayloadAcces, institutId: number, cle: string, dto: CreerPaiementDto, ctx: ContexteRequete) {
    // 1. Double-clic : la même clé renvoie le paiement déjà créé (à condition que la demande soit identique)
    const deja = await this.paiementParCle(institutId, cle);
    if (deja) return { ...presenterPaiement(this.verifierRejeu(deja, dto)), dejaEnregistre: true };

    this.verifierMode(dto);

    // 2. Les éléments de la demande
    const etudiant = await this.prisma.etudiant.findFirst({
      where: { institutId, matricule: dto.matricule, supprimeLe: null },
      select: { id: true, matricule: true },
    });
    if (!etudiant) throw new NotFoundException('Étudiant introuvable.');

    const frais = await this.prisma.frais.findFirst({
      where: { id: dto.fraisId, institutId, actif: true },
      select: {
        id: true, libelle: true, devise: true, anneeId: true, classeId: true, filiereId: true,
        annee: { select: { estCloturee: true } }, categorie: { select: { code: true } },
      },
    });
    if (!frais) throw new NotFoundException('Frais introuvable ou désactivé.');
    // Une année clôturée reste PAYABLE : la dette d'une année passée doit pouvoir être réglée (seul le montant restant dû limite le paiement).

    if (dto.compteBancaireId) {
      const compte = await this.prisma.compteBancaire.findFirst({
        where: { id: dto.compteBancaireId, institutId, actif: true },
        select: { devise: true },
      });
      if (!compte) throw new BadRequestException('Compte bancaire introuvable ou désactivé.');
      if (compte.devise !== dto.devise) {
        throw new BadRequestException(`Le compte choisi est en ${compte.devise} : le paiement doit être fait dans cette devise.`);
      }
    }

    if (dto.reference) {
      const doublon = await this.prisma.paiement.findFirst({
        where: { institutId, mode: dto.mode, reference: dto.reference, statut: { not: 'ANNULE' } },
        select: { id: true },
      });
      if (doublon) throw new ConflictException('Cette référence est déjà enregistrée pour un autre paiement.');
    }

    // 3. Le taux du jour (seulement si le paiement n'est pas dans la devise du frais)
    const conversion = dto.devise !== frais.devise;
    const tauxJour = conversion ? await this.taux.tauxA(institutId, new Date()) : null;
    if (conversion && !tauxJour) {
      throw new ConflictException("Aucun taux de change n'est défini : le DG ou l'Administrateur du Budget doit d'abord en fixer un.");
    }
    const tauxNombre = tauxJour ? Number(tauxJour.taux.toFixed(6)) : null;

    try {
      const paiement = await this.prisma.$transaction(async (tx) => {
        const inscription = await tx.inscription.findFirst({
          where: { etudiantId: etudiant.id, anneeId: frais.anneeId, institutId, annuleeLe: null },
          select: { id: true, classe: { select: { id: true, filiereId: true } } },
        });
        if (!inscription) throw new ConflictException("Cet étudiant n'est pas inscrit pour l'année de ce frais.");
        if (!this.fraisConcerne(frais, inscription.classe)) throw new ConflictException('Ce frais ne concerne pas la classe de cet étudiant.');

        // Verrou : deux paiements simultanés pour le même étudiant s'exécutent l'un après l'autre
        await tx.$queryRaw`SELECT id FROM inscriptions WHERE id = ${inscription.id}::uuid FOR UPDATE`;

        const situation = await this.situationEtudiant(tx, institutId, etudiant.id, frais.anneeId);
        const cible = situation?.frais.find((f) => f.id === frais.id);
        if (!situation || !cible) {
          throw new ConflictException("Ce frais ne s'applique pas à cet étudiant (frais d'inscription d'un autre type ?).");
        }

        // Règle d'inscription : les frais d'entrée d'abord, en une seule fois
        const estEntree = frais.categorie.code === situation.codeEntree;
        if (!estEntree && !situation.inscriptionValidee) {
          throw new ConflictException("Les frais d'inscription doivent d'abord être soldés avant tout autre paiement.");
        }

        const disponible = cible.situation.disponibleCentimes;
        if (disponible === 0) throw new ConflictException('Ce frais est déjà soldé, ou entièrement couvert par des paiements en attente.');

        // Ce qui solde réellement le frais, dans la devise du frais
        const recu = versCentimes(dto.montant);
        let credite = conversion && tauxNombre !== null ? convertirCentimes(recu, dto.devise, frais.devise, tauxNombre) : recu;
        if (credite < 1) throw new BadRequestException('Montant trop faible : il ne représente pas un centime du frais.');

        if (credite > disponible) {
          const surplus = credite - disponible;
          if (!conversion || surplus > TOLERANCE_ARRONDI[frais.devise]) {
            const aDemander = conversion && tauxNombre !== null ? montantADemander(disponible, frais.devise, dto.devise, tauxNombre) : disponible;
            throw new ConflictException(
              `Montant trop élevé : il reste ${centimesVersTexte(disponible)} ${frais.devise} à payer pour ce frais (soit ${centimesVersTexte(aDemander)} ${dto.devise}).`,
            );
          }
          credite = disponible; // simple écart d'arrondi de conversion : le frais est crédité du reste exact
        }
        if (estEntree && credite !== disponible) {
          const aDemander = conversion && tauxNombre !== null ? montantADemander(disponible, frais.devise, dto.devise, tauxNombre) : disponible;
          throw new BadRequestException(
            `Les frais d'inscription se paient en une seule fois : ${centimesVersTexte(disponible)} ${frais.devise} (soit ${centimesVersTexte(aDemander)} ${dto.devise}).`,
          );
        }

        const maintenant = new Date();
        const immediat = dto.mode === 'ESPECES' && dto.validerImmediatement !== false;
        const cree = await tx.paiement.create({
          data: {
            institutId, anneeId: frais.anneeId, etudiantId: etudiant.id, inscriptionId: inscription.id, fraisId: frais.id,
            montant: recu / 100, devise: dto.devise, tauxChangeId: tauxJour ? tauxJour.id : null, montantFrais: credite / 100,
            compteBancaireId: dto.compteBancaireId ?? null, mode: dto.mode, reference: dto.reference ?? null,
            statut: immediat ? 'VALIDE' : 'EN_ATTENTE', payeLe: maintenant,
            valideLe: immediat ? maintenant : null, validePar: immediat ? acteur.sub : null,
            cleIdempotence: cle, creePar: acteur.sub,
          },
          select: CHAMPS_PAIEMENT,
        });
        if (immediat) {
          await this.ecrireMouvement(tx, {
            institutId, anneeId: frais.anneeId, sens: 'ENTREE', type: 'ENCAISSEMENT', montant: decimalVersTexte(cree.montant),
            devise: dto.devise, mode: dto.mode, compteBancaireId: dto.compteBancaireId ?? null, paiementId: cree.id,
            libelle: `Encaissement ${frais.libelle} - ${etudiant.matricule ?? ''}`, operationLe: maintenant, creePar: acteur.sub,
          });
        }
        if (immediat) await this.emettreRecu(tx, institutId, cree.id, acteur.sub);
        return cree;
      });

      await this.audit.enregistrer({
        action: 'PAIEMENT_ENREGISTRE', utilisateurId: acteur.sub, institutId, entite: 'paiements', entiteId: paiement.id,
        details: {
          matricule: dto.matricule, frais: paiement.frais.libelle, montant: decimalVersTexte(paiement.montant), devise: paiement.devise,
          montantFrais: decimalVersTexte(paiement.montantFrais), mode: paiement.mode, statut: paiement.statut,
        },
        ...ctx,
      });
      return { ...presenterPaiement(paiement), dejaEnregistre: false };
    } catch (erreur) {
      if (estViolationUnicite(erreur)) {
        // Soit une course sur la même clé (on renvoie le paiement déjà créé), soit une référence déjà utilisée
        const existant = await this.paiementParCle(institutId, cle);
        if (existant) return { ...presenterPaiement(this.verifierRejeu(existant, dto)), dejaEnregistre: true };
        throw new ConflictException('Cette référence est déjà enregistrée pour un autre paiement.');
      }
      throw erreur;
    }
  }

  // =====================================================================
  //  VALIDER, ANNULER
  // =====================================================================
  async valider(acteur: PayloadAcces, institutId: number, id: string, ctx: ContexteRequete) {
    const paiement = await this.prisma.$transaction(async (tx) => {
      const base = await tx.paiement.findFirst({ where: { id, institutId }, select: { inscriptionId: true } });
      if (!base) throw new NotFoundException('Paiement introuvable.');
      await tx.$queryRaw`SELECT id FROM inscriptions WHERE id = ${base.inscriptionId}::uuid FOR UPDATE`;

      const p = await tx.paiement.findFirstOrThrow({ where: { id, institutId }, select: CHAMPS_PAIEMENT });
      if (p.statut !== 'EN_ATTENTE') throw new ConflictException(`Ce paiement est déjà ${p.statut === 'VALIDE' ? 'validé' : 'annulé'}.`);

      const maintenant = new Date();
      await tx.paiement.update({ where: { id }, data: { statut: 'VALIDE', valideLe: maintenant, validePar: acteur.sub } });
      await this.ecrireMouvement(tx, {
        institutId, anneeId: await this.anneeDuPaiement(tx, id), sens: 'ENTREE', type: 'ENCAISSEMENT', montant: decimalVersTexte(p.montant),
        devise: p.devise, mode: p.mode, compteBancaireId: p.compteBancaire ? p.compteBancaire.id : null, paiementId: id,
        libelle: `Encaissement ${p.frais.libelle} - ${p.etudiant.matricule ?? ''}`, operationLe: maintenant, creePar: acteur.sub,
      });
      await this.emettreRecu(tx, institutId, id, acteur.sub);
      return tx.paiement.findFirstOrThrow({ where: { id }, select: CHAMPS_PAIEMENT });
    });

    await this.audit.enregistrer({
      action: 'PAIEMENT_VALIDE', utilisateurId: acteur.sub, institutId, entite: 'paiements', entiteId: id,
      details: { montant: decimalVersTexte(paiement.montant), devise: paiement.devise, mode: paiement.mode }, ...ctx,
    });
    return presenterPaiement(paiement);
  }

  /** valideAttendu = false : annule un paiement EN ATTENTE (Budget). true : annule un paiement VALIDÉ (Super Admin). */
  async annuler(acteur: PayloadAcces, institutId: number, id: string, dto: AnnulerPaiementDto, valideAttendu: boolean, ctx: ContexteRequete) {
    const paiement = await this.prisma.$transaction(async (tx) => {
      const base = await tx.paiement.findFirst({ where: { id, institutId }, select: { inscriptionId: true } });
      if (!base) throw new NotFoundException('Paiement introuvable.');
      await tx.$queryRaw`SELECT id FROM inscriptions WHERE id = ${base.inscriptionId}::uuid FOR UPDATE`;

      const p = await tx.paiement.findFirstOrThrow({ where: { id, institutId }, select: CHAMPS_PAIEMENT });
      if (p.statut === 'ANNULE') throw new ConflictException('Ce paiement est déjà annulé.');
      if (!valideAttendu && p.statut === 'VALIDE') {
        throw new ConflictException("Un paiement validé ne peut être annulé que par le Super Admin (POST /paiements/:id/annulation-validee), en attendant le circuit de validation.");
      }
      if (valideAttendu && p.statut === 'EN_ATTENTE') {
        throw new ConflictException("Ce paiement n'est pas encore validé : utilisez POST /paiements/:id/annuler.");
      }

      const maintenant = new Date();
      await tx.paiement.update({ where: { id }, data: { statut: 'ANNULE', annuleLe: maintenant, annulePar: acteur.sub, motifAnnulation: dto.motif } });
      if (p.statut === 'VALIDE') {
        // Le journal ne s'efface jamais : on ajoute la ligne INVERSE (contre-passation)
        await this.ecrireMouvement(tx, {
          institutId, anneeId: await this.anneeDuPaiement(tx, id), sens: 'SORTIE', type: 'ANNULATION_ENCAISSEMENT', montant: decimalVersTexte(p.montant),
          devise: p.devise, mode: p.mode, compteBancaireId: p.compteBancaire ? p.compteBancaire.id : null, paiementId: id,
          libelle: `Annulation ${p.frais.libelle} - ${p.etudiant.matricule ?? ''}`, operationLe: maintenant, creePar: acteur.sub,
        });
      }
      return { avant: p.statut, apres: await tx.paiement.findFirstOrThrow({ where: { id }, select: CHAMPS_PAIEMENT }) };
    });

    await this.audit.enregistrer({
      action: 'PAIEMENT_ANNULE', utilisateurId: acteur.sub, institutId, entite: 'paiements', entiteId: id,
      details: { motif: dto.motif, statutAvant: paiement.avant, montant: decimalVersTexte(paiement.apres.montant), devise: paiement.apres.devise }, ...ctx,
    });
    return presenterPaiement(paiement.apres);
  }

  // =====================================================================
  //  LECTURES
  // =====================================================================
  /** Vue guichet : pour UN étudiant, ce qu'il faut pour encaisser. */
  async guichet(institutId: number, q: GuichetDto) {
    const etudiant = await this.prisma.etudiant.findFirst({
      where: { institutId, matricule: q.matricule, supprimeLe: null },
      select: { id: true, matricule: true, nom: true, postnom: true, prenom: true },
    });
    if (!etudiant) throw new NotFoundException('Étudiant introuvable.');
    const annee = await this.lireAnnee(institutId, q.anneeId);
    const situation = await this.situationEtudiant(this.prisma, institutId, etudiant.id, annee.id);
    if (!situation) throw new NotFoundException(`Cet étudiant n'est pas inscrit pour ${annee.libelle}.`);

    const tauxJour = await this.taux.tauxA(institutId, new Date());
    const tauxNombre = tauxJour ? Number(tauxJour.taux.toFixed(6)) : null;
    return {
      etudiant: { matricule: etudiant.matricule, nom: nomComplet(etudiant) },
      annee: annee.libelle,
      classe: situation.inscription.classe.code,
      typeInscription: situation.inscription.type,
      inscriptionValidee: situation.inscriptionValidee,
      tauxCourant: tauxNombre !== null ? tauxNombre.toFixed(6) : null,
      frais: situation.frais.map((f) => presenterFraisGuichet(f, tauxNombre)),
    };
  }

  /** Situation complète (Super Admin, DG, SGAC) : dû, payé, reste, retards, tranches, historique. */
  async situation(institutId: number, etudiantId: string, anneeId?: number) {
    const etudiant = await this.prisma.etudiant.findFirst({
      where: { id: etudiantId, institutId, supprimeLe: null },
      select: { id: true, matricule: true, nom: true, postnom: true, prenom: true },
    });
    if (!etudiant) throw new NotFoundException('Étudiant introuvable.');
    const annee = await this.lireAnnee(institutId, anneeId);
    const situation = await this.situationEtudiant(this.prisma, institutId, etudiant.id, annee.id);
    if (!situation) throw new NotFoundException(`Cet étudiant n'est pas inscrit pour ${annee.libelle}.`);

    // Totaux par nature (académique ou annexe) et par devise : on ne mélange jamais les devises
    const totaux = new Map<string, { nature: string; devise: CodeDevise; du: number; paye: number; enAttente: number; reste: number; retard: number }>();
    for (const f of situation.frais) {
      const cle = `${f.categorie.nature}|${f.devise}`;
      const t = totaux.get(cle) ?? { nature: f.categorie.nature, devise: f.devise, du: 0, paye: 0, enAttente: 0, reste: 0, retard: 0 };
      t.du += f.situation.totalCentimes;
      t.paye += f.situation.payeCentimes;
      t.enAttente += f.situation.enAttenteCentimes;
      t.reste += f.situation.resteCentimes;
      t.retard += f.situation.retardCentimes;
      totaux.set(cle, t);
    }
    const historique = await this.prisma.paiement.findMany({
      where: { etudiantId: etudiant.id, anneeId: annee.id },
      select: CHAMPS_PAIEMENT, orderBy: { payeLe: 'desc' }, take: 200,
    });
    return {
      etudiant: { id: etudiant.id, matricule: etudiant.matricule, nom: nomComplet(etudiant) },
      annee: annee.libelle,
      classe: situation.inscription.classe.code,
      typeInscription: situation.inscription.type,
      inscriptionValidee: situation.inscriptionValidee,
      frais: situation.frais.map(presenterFraisComplet),
      totaux: [...totaux.values()].map((t) => ({
        nature: t.nature, devise: t.devise, du: centimesVersTexte(t.du), paye: centimesVersTexte(t.paye),
        enAttente: centimesVersTexte(t.enAttente), reste: centimesVersTexte(t.reste), retard: centimesVersTexte(t.retard),
      })),
      historique: historique.map(presenterPaiement),
    };
  }

  async lister(institutId: number, f: ListerPaiementsDto) {
    const filtres: Prisma.PaiementWhereInput[] = [];
    if (f.statut) filtres.push({ statut: f.statut });
    if (f.mode) filtres.push({ mode: f.mode });
    if (f.devise) filtres.push({ devise: f.devise });
    if (f.fraisId) filtres.push({ fraisId: f.fraisId });
    if (f.compteBancaireId) filtres.push({ compteBancaireId: f.compteBancaireId });
    if (f.du) filtres.push({ payeLe: { gte: fenetreDuJour(this.lireJour(f.du)).debut } });
    if (f.au) filtres.push({ payeLe: { lt: fenetreDuJour(this.lireJour(f.au)).fin } });
    if (f.q) {
      filtres.push({
        OR: [
          { etudiant: { matricule: { contains: f.q, mode: 'insensitive' } } },
          { etudiant: { nom: { contains: f.q, mode: 'insensitive' } } },
          { etudiant: { postnom: { contains: f.q, mode: 'insensitive' } } },
          { etudiant: { prenom: { contains: f.q, mode: 'insensitive' } } },
          { reference: { contains: f.q, mode: 'insensitive' } },
        ],
      });
    }
    const where: Prisma.PaiementWhereInput = { institutId, AND: filtres };
    const [total, lignes] = await this.prisma.$transaction([
      this.prisma.paiement.count({ where }),
      this.prisma.paiement.findMany({ where, select: CHAMPS_PAIEMENT, orderBy: { payeLe: 'desc' }, skip: (f.page - 1) * f.limite, take: f.limite }),
    ]);
    return reponsePaginee(lignes.map(presenterPaiement), total, f.page, f.limite);
  }

  async detail(institutId: number, id: string) {
    const p = await this.prisma.paiement.findFirst({ where: { id, institutId }, select: CHAMPS_PAIEMENT });
    if (!p) throw new NotFoundException('Paiement introuvable.');
    return presenterPaiement(p);
  }

  /** Les entrées de l'Administrateur du Budget : SES encaissements d'aujourd'hui. */
  mesEntrees(acteur: PayloadAcces, institutId: number) {
    return this.journalDuJour(institutId, dateDuJour(), acteur.sub);
  }

  /** Le journal de toute l'institution pour une date (Super Admin, DG, SGAC). */
  journal(institutId: number, date?: string) {
    return this.journalDuJour(institutId, date ? this.lireJour(date) : dateDuJour());
  }

  // =====================================================================
  //  OUTILS PRIVÉS
  // =====================================================================
  /**
   * Le journal d'une journée est lu dans le JOURNAL DE CAISSE (source unique de vérité) :
   * encaissements (entrées) et annulations (sorties). Les paiements en attente ne sont pas encore de l'argent en caisse.
   */
  private async journalDuJour(institutId: number, jour: Date, acteurId?: string) {
    const { debut, fin } = fenetreDuJour(jour);
    const filtreActeur = acteurId ? { creePar: acteurId } : {};
    const [mouvements, enAttente] = await Promise.all([
      this.prisma.mouvementCaisse.findMany({
        where: { institutId, operationLe: { gte: debut, lt: fin }, ...filtreActeur },
        orderBy: { operationLe: 'desc' },
        take: 500,
        select: {
          id: true, sens: true, type: true, montant: true, devise: true, mode: true, operationLe: true, libelle: true,
          paiement: { select: { id: true, reference: true, etudiant: { select: { matricule: true, nom: true, postnom: true, prenom: true } }, frais: { select: { libelle: true } } } },
        },
      }),
      this.prisma.paiement.findMany({ where: { institutId, statut: 'EN_ATTENTE', ...filtreActeur }, select: CHAMPS_PAIEMENT, orderBy: { payeLe: 'asc' }, take: 200 }),
    ]);

    const parMode = new Map<string, { devise: CodeDevise; mode: string; entrees: number; sorties: number }>();
    const parDevise = new Map<CodeDevise, number>();
    for (const m of mouvements) {
      const cents = decimalVersCentimes(m.montant);
      const cle = `${m.devise}|${m.mode}`;
      const t = parMode.get(cle) ?? { devise: m.devise, mode: m.mode, entrees: 0, sorties: 0 };
      if (m.sens === 'ENTREE') t.entrees += cents; else t.sorties += cents;
      parMode.set(cle, t);
      parDevise.set(m.devise, (parDevise.get(m.devise) ?? 0) + (m.sens === 'ENTREE' ? cents : -cents));
    }
    return {
      date: versTexteDate(jour),
      parDevise: [...parDevise.entries()].map(([devise, net]) => ({ devise, net: centimesVersTexte(net) })),
      totaux: [...parMode.values()].map((t) => ({
        devise: t.devise, mode: t.mode, entrees: centimesVersTexte(t.entrees), sorties: centimesVersTexte(t.sorties), net: centimesVersTexte(t.entrees - t.sorties),
      })),
      lignes: mouvements.map((m) => ({
        id: m.id, sens: m.sens, type: m.type, montant: decimalVersTexte(m.montant), devise: m.devise, mode: m.mode,
        operationLe: m.operationLe.toISOString(), libelle: m.libelle,
        paiement: m.paiement
          ? { id: m.paiement.id, reference: m.paiement.reference, matricule: m.paiement.etudiant.matricule, etudiant: nomComplet(m.paiement.etudiant), frais: m.paiement.frais.libelle }
          : null,
      })),
      enAttente: { nombre: enAttente.length, paiements: enAttente.map(presenterPaiement) },
    };
  }

  /**
   * La situation d'un étudiant pour une année : pour chaque frais qui le concerne, ce qui est dû, payé, en attente,
   * le reste et les retards. Les frais d'entrée (inscription ou réinscription) dépendent du TYPE de son inscription.
   */
  private async situationEtudiant(db: Db, institutId: number, etudiantId: string, anneeId: number) {
    const inscription = await db.inscription.findFirst({
      where: { etudiantId, anneeId, institutId, annuleeLe: null },
      select: { id: true, type: true, classe: { select: { id: true, code: true, filiereId: true } } },
    });
    if (!inscription) return null;

    const sommes = await db.paiement.groupBy({
      by: ['fraisId', 'statut'],
      where: { etudiantId, anneeId, statut: { in: ['VALIDE', 'EN_ATTENTE'] } },
      _sum: { montantFrais: true },
    });
    const total = (fraisId: string, statut: 'VALIDE' | 'EN_ATTENTE'): number =>
      sommes
        .filter((s) => s.fraisId === fraisId && s.statut === statut)
        .reduce((somme, s) => somme + (s._sum.montantFrais ? decimalVersCentimes(s._sum.montantFrais) : 0), 0);

    const classe = inscription.classe;
    const lignes = await db.frais.findMany({
      where: {
        institutId, anneeId,
        OR: [
          { actif: true, OR: [{ classeId: classe.id }, { classeId: null, filiereId: classe.filiereId }, { classeId: null, filiereId: null }] },
          { id: { in: [...new Set(sommes.map((s) => s.fraisId))] } }, // un frais désactivé garde sa situation s'il a des paiements
        ],
      },
      orderBy: [{ categorie: { nature: 'asc' } }, { id: 'asc' }],
      select: {
        id: true, libelle: true, montantTotal: true, devise: true,
        categorie: { select: { code: true, nature: true } },
        tranches: { select: { id: true, parentId: true, numero: true, libelle: true, montant: true, echeanceLe: true } },
      },
    });

    const codeEntree = inscription.type === 'INSCRIPTION' ? 'INSCRIPTION' : inscription.type === 'REINSCRIPTION' ? 'REINSCRIPTION' : null;
    const aujourdhui = dateDuJour();
    const frais: FraisAvecSituation[] = lignes
      .map((f) => ({
        id: f.id, libelle: f.libelle, devise: f.devise, categorie: f.categorie,
        situation: calculerSituation(
          lignesDuFrais(decimalVersCentimes(f.montantTotal), arbreDeCalcul(f.tranches)),
          total(f.id, 'VALIDE'), total(f.id, 'EN_ATTENTE'), aujourdhui,
        ),
      }))
      // Un frais d'inscription n'est proposé que si c'est celui du type d'inscription de l'étudiant (ou s'il a déjà été payé)
      .filter((f) => !CODES_FRAIS_ENTREE.includes(f.categorie.code) || f.categorie.code === codeEntree || f.situation.payeCentimes + f.situation.enAttenteCentimes > 0);

    const inscriptionValidee =
      codeEntree === null || frais.filter((f) => f.categorie.code === codeEntree).every((f) => f.situation.resteCentimes === 0);
    return { inscription, codeEntree, inscriptionValidee, frais };
  }

  /**
   * Émet le reçu d'un paiement VALIDÉ, dans la MÊME transaction que la validation :
   * il n'existe donc jamais de paiement validé sans reçu. Le reçu garde « l'instantané » du reste à payer.
   */
  private async emettreRecu(tx: Db, institutId: number, paiementId: string, acteurId: string): Promise<void> {
    const p = await tx.paiement.findFirstOrThrow({ where: { id: paiementId, institutId }, select: { etudiantId: true, anneeId: true, fraisId: true } });
    const situation = await this.situationEtudiant(tx, institutId, p.etudiantId, p.anneeId);
    const frais = situation?.frais.find((f) => f.id === p.fraisId);
    const parDevise = (champ: 'resteCentimes' | 'retardCentimes') => {
      const totaux = new Map<CodeDevise, number>();
      for (const f of situation?.frais ?? []) {
        if (f.categorie.nature !== 'ACADEMIQUE') continue; // seuls les frais académiques comptent comme dette
        totaux.set(f.devise, (totaux.get(f.devise) ?? 0) + f.situation[champ]);
      }
      return [...totaux.entries()].map(([devise, centimes]) => ({ devise, centimes }));
    };
    await this.recus.emettre(tx, {
      institutId, paiementId, acteurId,
      resume: {
        resteFraisCentimes: frais?.situation.resteCentimes ?? 0,
        deviseFrais: frais?.devise ?? 'USD',
        detteAcademique: parDevise('resteCentimes'),
        retardAcademique: parDevise('retardCentimes'),
      },
    });
  }

  private fraisConcerne(frais: { classeId: number | null; filiereId: number | null }, classe: { id: number; filiereId: number }): boolean {
    if (frais.classeId !== null) return frais.classeId === classe.id;
    if (frais.filiereId !== null) return frais.filiereId === classe.filiereId;
    return true;
  }

  private verifierMode(dto: CreerPaiementDto): void {
    if (dto.mode === 'ESPECES') {
      if (dto.reference) throw new BadRequestException("Un paiement en espèces n'a pas de référence.");
      if (dto.compteBancaireId) throw new BadRequestException("Un paiement en espèces n'utilise pas de compte bancaire.");
    } else if (dto.mode === 'BANQUE') {
      if (!dto.reference) throw new BadRequestException('Indiquez le numéro du bordereau.');
      if (!dto.compteBancaireId) throw new BadRequestException('Indiquez le compte bancaire utilisé.');
    } else {
      if (!dto.reference) throw new BadRequestException('Indiquez la référence de la transaction mobile money.');
      if (dto.compteBancaireId) throw new BadRequestException("Le mobile money n'utilise pas de compte bancaire.");
    }
    if (dto.mode !== 'ESPECES' && dto.validerImmediatement === true) {
      throw new BadRequestException('Seuls les paiements en espèces peuvent être validés immédiatement.');
    }
  }

  private paiementParCle(institutId: number, cle: string) {
    return this.prisma.paiement.findFirst({ where: { institutId, cleIdempotence: cle }, select: CHAMPS_PAIEMENT });
  }

  /** Une clé déjà utilisée n'est acceptée que pour la MÊME demande : sinon c'est une erreur du client. */
  private verifierRejeu(existant: PaiementLu, dto: CreerPaiementDto): PaiementLu {
    const identique =
      existant.etudiant.matricule === dto.matricule && existant.frais.id === dto.fraisId &&
      decimalVersCentimes(existant.montant) === versCentimes(dto.montant) && existant.devise === dto.devise;
    if (!identique) throw new ConflictException('Cette clé « Idempotency-Key » a déjà servi pour une autre demande : générez-en une nouvelle.');
    return existant;
  }

  private async anneeDuPaiement(tx: Db, id: string): Promise<number> {
    const p = await tx.paiement.findFirstOrThrow({ where: { id }, select: { anneeId: true } });
    return p.anneeId;
  }

  private ecrireMouvement(
    tx: Db,
    m: {
      institutId: number; anneeId: number; sens: 'ENTREE' | 'SORTIE'; type: 'ENCAISSEMENT' | 'ANNULATION_ENCAISSEMENT';
      montant: string; devise: CodeDevise; mode: 'ESPECES' | 'MOBILE_MONEY' | 'BANQUE'; compteBancaireId: string | null;
      paiementId: string; libelle: string; operationLe: Date; creePar: string;
    },
  ) {
    return tx.mouvementCaisse.create({ data: { ...m, libelle: m.libelle.slice(0, 200) } });
  }

  private async lireAnnee(institutId: number, anneeId?: number) {
    const annee = await this.prisma.anneeScolaire.findFirst({
      where: anneeId ? { id: anneeId, institutId } : { institutId, estActive: true },
      select: { id: true, libelle: true },
    });
    if (!annee) throw new NotFoundException(anneeId ? 'Année scolaire introuvable.' : "Aucune année scolaire active : précisez l'année (anneeId).");
    return annee;
  }

  private lireJour(texte: string): Date {
    const d = lireDateIso(texte);
    if (!d) throw new BadRequestException(`Date invalide : ${texte} (format AAAA-MM-JJ).`);
    return d;
  }
}