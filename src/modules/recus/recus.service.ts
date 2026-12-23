import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { reponsePaginee } from '../../common/dto/pagination.dto.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { centimesVersTexte, decimalVersTexte, type CodeDevise } from '../../common/utils/argent.js';
import { lireDateIso, versTexteDate } from '../../common/utils/dates.js';
import { dateDuJour } from '../paiements/calculs-paiement.js';
import type { ListerRecusDto } from './dto/recu.dto.js';

type Db = Prisma.TransactionClient;

// Même règle que PaiementsService : la journée de caisse va de minuit à minuit à Kinshasa (UTC+1).
const MS_PAR_JOUR = 86_400_000;
const DECALAGE_KINSHASA_MS = 3_600_000;
function fenetreDuJour(jour: Date): { debut: Date; fin: Date } {
  const debut = new Date(jour.getTime() - DECALAGE_KINSHASA_MS);
  return { debut, fin: new Date(debut.getTime() + MS_PAR_JOUR) };
}

const nomComplet = (e: { nom: string; postnom: string | null; prenom: string | null }): string =>
  [e.nom, e.postnom, e.prenom].filter(Boolean).join(' ');
const masquer = (numero: string): string => `****${numero.slice(-4)}`;

/** Ce que PaiementsService calcule (reste, dette, retard) et transmet pour l'instantané du reçu. */
export interface ResumeSituation {
  resteFraisCentimes: number;
  deviseFrais: CodeDevise;
  detteAcademique: { devise: CodeDevise; centimes: number }[];
  retardAcademique: { devise: CodeDevise; centimes: number }[];
}
export interface EntreeRecu {
  institutId: number;
  paiementId: string;
  acteurId: string;
  resume: ResumeSituation;
}

/** Périmètre de l'Administrateur du Budget : SES reçus, et ceux d'AUJOURD'HUI seulement. */
export interface Perimetre {
  acteurId: string;
}

const CHAMPS_RECU = {
  id: true, numero: true, snapshot: true, nombreReimpressions: true, premiereImpressionLe: true, genereLe: true, generePar: true,
  paiement: { select: { id: true, statut: true, motifAnnulation: true, annuleLe: true } },
  remplace: { select: { numero: true } }, // l'ancien reçu que celui-ci remplace (correction de paiement)
  remplacePar: { select: { numero: true } }, // le reçu qui remplace celui-ci
} satisfies Prisma.RecuSelect;
type RecuLu = Prisma.RecuGetPayload<{ select: typeof CHAMPS_RECU }>;

function presenter(r: RecuLu) {
  return {
    id: r.id,
    numero: r.numero,
    paiementId: r.paiement.id,
    emisLe: r.genereLe.toISOString(),
    emisPar: r.generePar,
    // Le reçu ne change jamais : son état « annulé » se lit sur le paiement
    annule: r.paiement.statut === 'ANNULE',
    motifAnnulation: r.paiement.motifAnnulation,
    impressions: { originalImprime: r.premiereImpressionLe !== null, duplicatas: r.nombreReimpressions },
    remplace: r.remplace ? { numero: r.remplace.numero } : null,
    remplacePar: r.remplacePar ? { numero: r.remplacePar.numero } : null,
    contenu: r.snapshot, // l'instantané, tel qu'il était au moment du paiement
  };
}

@Injectable()
export class RecusService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // =====================================================================
  //  ÉMISSION : appelée par PaiementsService DANS SA transaction
  // =====================================================================
  async emettre(tx: Db, e: EntreeRecu): Promise<{ id: string; numero: string }> {
    // Déjà émis ? (jamais deux reçus valides pour un même paiement)
    const existant = await tx.recu.findFirst({ where: { paiementId: e.paiementId, statut: 'VALIDE' }, select: { id: true, numero: true } });
    if (existant) return existant;

    const p = await tx.paiement.findFirstOrThrow({
      where: { id: e.paiementId, institutId: e.institutId },
      select: {
        id: true, montant: true, devise: true, montantFrais: true, mode: true, reference: true, payeLe: true, valideLe: true,
        etudiant: { select: { matricule: true, nom: true, postnom: true, prenom: true } },
        annee: { select: { libelle: true } },
        inscription: { select: { classe: { select: { code: true, libelle: true, filiere: { select: { libelle: true } } } } } },
        frais: { select: { libelle: true, devise: true, categorie: { select: { code: true, nature: true } } } },
        tauxChange: { select: { taux: true } },
        compteBancaire: { select: { banque: true, numeroCompte: true } },
      },
    });

    // En-tête : lecture TOLÉRANTE de l'institut (on prend les champs connus, les autres restent vides).
    // La partie 2 la remplacera par une lecture exacte, une fois le modèle de l'institut vérifié.
    const institut = (await tx.institut.findFirstOrThrow({ where: { id: e.institutId } })) as unknown as Record<string, unknown>;
    const texte = (cle: string): string | null => {
      const v = institut[cle];
      return typeof v === 'string' && v.trim() !== '' ? v : null;
    };

    // Le nom de l'Administrateur du Budget qui encaisse est gardé dans l'instantané.
    const caissier = await tx.utilisateur.findFirst({ where: { id: e.acteurId }, select: { nom: true, postnom: true, prenom: true } });

    // Numéro : R-<préfixe de l'institut><année sur 2 chiffres>-<compteur sur 6 chiffres>.
    // Le préfixe est celui des matricules de l'institut (les lettres du début du matricule).
    const maintenant = new Date();
    const annee = dateDuJour(maintenant).getUTCFullYear();
    const prefixe = /^[A-Z]+/.exec(p.etudiant.matricule ?? '')?.[0] ?? 'R';
    const lignes = await tx.$queryRaw<{ dernier: number }[]>`
      INSERT INTO sequences_recu (institut_id, annee, dernier) VALUES (${e.institutId}::int, ${annee}::int, 1)
      ON CONFLICT (institut_id, annee) DO UPDATE SET dernier = sequences_recu.dernier + 1
      RETURNING dernier`;
    const suite = Number(lignes[0]?.dernier);
    if (!Number.isInteger(suite) || suite < 1) throw new Error('Impossible de réserver un numéro de reçu.');
    const numero = `R-${prefixe}${String(annee % 100).padStart(2, '0')}-${String(suite).padStart(6, '0')}`;

    const conversion =
      p.devise !== p.frais.devise && p.tauxChange
        ? { taux: p.tauxChange.taux.toFixed(6), montantCredite: decimalVersTexte(p.montantFrais), deviseFrais: p.frais.devise }
        : null;

    const snapshot = {
      version: 1,
      numero,
      emisLe: maintenant.toISOString(),
      institut: {
        nom: texte('nom'), sigle: texte('sigle'), adresse: texte('adresse'),
        telephone: texte('telephone'), telephone2: texte('telephone2'), logoUrl: texte('logoUrl'),
      },
      etudiant: { matricule: p.etudiant.matricule, nom: nomComplet(p.etudiant) },
      annee: p.annee.libelle,
      classe: { code: p.inscription.classe.code, libelle: p.inscription.classe.libelle, filiere: p.inscription.classe.filiere.libelle },
      frais: { libelle: p.frais.libelle, categorie: p.frais.categorie.code, nature: p.frais.categorie.nature, devise: p.frais.devise },
      paiement: {
        id: p.id,
        montant: decimalVersTexte(p.montant),
        devise: p.devise,
        mode: p.mode,
        reference: p.reference,
        compte: p.compteBancaire ? { banque: p.compteBancaire.banque, numero: masquer(p.compteBancaire.numeroCompte) } : null,
        payeLe: p.payeLe.toISOString(),
        valideLe: p.valideLe ? p.valideLe.toISOString() : null,
      },
      conversion,
      // Reste à payer APRÈS ce paiement. Seuls les frais ACADÉMIQUES comptent comme dette.
      situation: {
        resteFrais: centimesVersTexte(e.resume.resteFraisCentimes),
        deviseFrais: e.resume.deviseFrais,
        detteAcademique: e.resume.detteAcademique.map((d) => ({ devise: d.devise, montant: centimesVersTexte(d.centimes) })),
        retardAcademique: e.resume.retardAcademique.map((d) => ({ devise: d.devise, montant: centimesVersTexte(d.centimes) })),
      },
      caissier: caissier ? { nom: nomComplet(caissier) } : null,
      emisPar: e.acteurId,
    };

    return tx.recu.create({
      data: { numero, paiementId: e.paiementId, snapshot: snapshot as unknown as Prisma.InputJsonValue, generePar: e.acteurId },
      select: { id: true, numero: true },
    });
  }

  // =====================================================================
  //  LECTURES
  // =====================================================================
  /** Administrateur du Budget : SES reçus d'aujourd'hui. */
  async mesRecusDuJour(acteur: PayloadAcces, institutId: number, paiementId?: string) {
    const where: Prisma.RecuWhereInput = {
      paiement: { institutId },
      ...this.filtrePerimetre({ acteurId: acteur.sub }),
      ...(paiementId ? { paiementId } : {}),
    };
    const lignes = await this.prisma.recu.findMany({ where, select: CHAMPS_RECU, orderBy: { genereLe: 'desc' }, take: 200 });
    return { date: versTexteDate(dateDuJour()), recus: lignes.map(presenter) };
  }

  async lister(institutId: number, f: ListerRecusDto) {
    const filtres: Prisma.RecuWhereInput[] = [];
    if (f.paiementId) filtres.push({ paiementId: f.paiementId });
    if (f.du) filtres.push({ genereLe: { gte: fenetreDuJour(this.lireJour(f.du)).debut } });
    if (f.au) filtres.push({ genereLe: { lt: fenetreDuJour(this.lireJour(f.au)).fin } });
    if (f.q) {
      filtres.push({
        OR: [
          { numero: { contains: f.q, mode: 'insensitive' } },
          { paiement: { etudiant: { matricule: { contains: f.q, mode: 'insensitive' } } } },
          { paiement: { etudiant: { nom: { contains: f.q, mode: 'insensitive' } } } },
          { paiement: { etudiant: { postnom: { contains: f.q, mode: 'insensitive' } } } },
          { paiement: { etudiant: { prenom: { contains: f.q, mode: 'insensitive' } } } },
        ],
      });
    }
    const where: Prisma.RecuWhereInput = { paiement: { institutId }, AND: filtres };
    const [total, lignes] = await this.prisma.$transaction([
      this.prisma.recu.count({ where }),
      this.prisma.recu.findMany({ where, select: CHAMPS_RECU, orderBy: { genereLe: 'desc' }, skip: (f.page - 1) * f.limite, take: f.limite }),
    ]);
    return reponsePaginee(lignes.map(presenter), total, f.page, f.limite);
  }

  async detail(institutId: number, id: string, perimetre?: Perimetre) {
    return presenter(await this.lire(institutId, id, perimetre));
  }

  // =====================================================================
  //  IMPRESSION : ORIGINAL la première fois, puis DUPLICATA n° 1, 2, 3...
  // =====================================================================
  async imprimer(acteur: PayloadAcces, institutId: number, id: string, perimetre: Perimetre | undefined, ctx: ContexteRequete) {
    const recu = await this.lire(institutId, id, perimetre);

    let mention: string;
    let numeroDuplicata: number | null = null;
    if (recu.paiement.statut === 'ANNULE') {
      // Un paiement annulé ne s'imprime plus comme valide : filigrane ANNULÉ, aucun compteur
      mention = 'ANNULÉ';
    } else {
      // Le premier qui passe obtient l'ORIGINAL (mise à jour atomique : deux clics simultanés ne donnent qu'un original)
      const premiere = await this.prisma.recu.updateMany({ where: { id, premiereImpressionLe: null }, data: { premiereImpressionLe: new Date() } });
      if (premiere.count === 1) {
        mention = 'ORIGINAL';
      } else {
        const maj = await this.prisma.recu.update({ where: { id }, data: { nombreReimpressions: { increment: 1 } }, select: { nombreReimpressions: true } });
        numeroDuplicata = maj.nombreReimpressions;
        mention = `DUPLICATA n°${numeroDuplicata}`;
      }
    }

    await this.audit.enregistrer({
      action: 'RECU_IMPRIME', utilisateurId: acteur.sub, institutId, entite: 'recus', entiteId: id,
      details: { numero: recu.numero, mention }, ...ctx,
    });
    return { mention, numeroDuplicata, recu: presenter(await this.lire(institutId, id, perimetre)) };
  }

  // =====================================================================
  //  OUTILS PRIVÉS
  // =====================================================================
  private filtrePerimetre(perimetre?: Perimetre): Prisma.RecuWhereInput {
    if (!perimetre) return {};
    const { debut, fin } = fenetreDuJour(dateDuJour());
    return { generePar: perimetre.acteurId, genereLe: { gte: debut, lt: fin } };
  }

  private async lire(institutId: number, id: string, perimetre?: Perimetre): Promise<RecuLu> {
    const recu = await this.prisma.recu.findFirst({
      where: { id, paiement: { institutId }, ...this.filtrePerimetre(perimetre) },
      select: CHAMPS_RECU,
    });
    if (!recu) throw new NotFoundException('Reçu introuvable.');
    return recu;
  }

  private lireJour(texte: string): Date {
    const d = lireDateIso(texte);
    if (!d) throw new BadRequestException(`Date invalide : ${texte} (format AAAA-MM-JJ).`);
    return d;
  }
}