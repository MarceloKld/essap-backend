import { randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { lireDateIso } from '../../common/utils/dates.js';
import { estViolationUnicite } from '../../common/utils/erreurs-prisma.js';
import {
  resoudreClasse, telephoneOuErreur, verifierAnneeObtention, verifierNaissance,
} from '../etudiants/etudiants.commun.js';
import { CaptchaService } from './captcha.service.js';
import type { DemandeEnLigneDto } from './dto/demande-en-ligne.dto.js';

const MAX_PAR_TELEPHONE_PAR_JOUR = 3;
const MAX_PAR_IP_PAR_JOUR = 20;
const ALPHABET_REFERENCE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans caractères qui se ressemblent
const IP_LOCALES = ['::1', '127.0.0.1', '::ffff:127.0.0.1'];

const genererReference = (): string =>
  'D-' + Array.from({ length: 6 }, () => ALPHABET_REFERENCE[randomInt(ALPHABET_REFERENCE.length)]).join('');

/** Tout ce que le PUBLIC peut faire, sans compte. Aucune donnée sensible n'est jamais renvoyée. */
@Injectable()
export class InscriptionPubliqueService {
  private readonly enProduction: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly captcha: CaptchaService,
    config: ConfigService,
  ) {
    this.enProduction = config.get<string>('NODE_ENV') === 'production';
  }

  // =====================================================================
  //  LE FORMULAIRE : établissement, année, filières et classes
  // =====================================================================
  async infos(codeInstitut: string) {
    const institut = await this.trouverInstitut(codeInstitut);
    const [annee, filieres] = await Promise.all([
      this.prisma.anneeScolaire.findFirst({
        where: { institutId: institut.id, estActive: true, estCloturee: false },
        select: { libelle: true },
      }),
      this.prisma.filiere.findMany({
        where: { institutId: institut.id, actif: true },
        orderBy: { id: 'asc' },
        select: {
          code: true, libelle: true,
          classes: { where: { actif: true }, orderBy: { ordre: 'asc' }, select: { code: true, libelle: true } },
        },
      }),
    ]);
    const ouvert = annee !== null && filieres.some((f) => f.classes.length > 0);
    return {
      ouvert,
      message: ouvert ? null : 'Les inscriptions en ligne ne sont pas ouvertes pour le moment.',
      institut: {
        nom: institut.nom, sigle: institut.sigle, logoUrl: institut.logoUrl,
        adresse: institut.adresse, telephone: institut.telephone, telephone2: institut.telephone2,
      },
      annee: annee?.libelle ?? null,
      filieres,
    };
  }

  // =====================================================================
  //  ENVOYER UNE DEMANDE
  // =====================================================================
  async soumettre(codeInstitut: string, dto: DemandeEnLigneDto, ctx: ContexteRequete) {
    // 0) Champ piège : seul un robot le remplit. On répond « succès » SANS RIEN ENREGISTRER (le robot ne sait pas qu'il a échoué).
    if (dto.siteWeb) return { reference: genererReference(), statut: 'EN_ATTENTE' as const, message: this.messageRecu(null) };

    // 1) Petite question anti-robots
    this.captcha.verifier(dto.captchaJeton, dto.captchaReponse);

    // 2) Établissement ouvert ? année active ? classe valide ?
    const institut = await this.trouverInstitut(codeInstitut);
    const annee = await this.prisma.anneeScolaire.findFirst({
      where: { institutId: institut.id, estActive: true, estCloturee: false },
      select: { id: true },
    });
    if (!annee) throw new ConflictException('Les inscriptions en ligne ne sont pas ouvertes pour le moment.');
    const classe = await resoudreClasse(this.prisma, institut.id, dto.classeCode, dto.filiereCode);

    // 3) Données valides
    const naissance = verifierNaissance(dto.dateNaissance);
    verifierAnneeObtention(dto.anneeObtention);
    const telephone = telephoneOuErreur(dto.telephone, 'Téléphone');
    if (!telephone) throw new BadRequestException('Le numéro de téléphone est obligatoire.');
    const telephoneUrgence = telephoneOuErreur(dto.contactUrgenceTelephone, "Téléphone du contact d'urgence");

    // 4) Limites par téléphone et par IP
    await this.limiter(institut.id, telephone, ctx.adresseIp);

    // 5) La même personne a-t-elle déjà une demande EN ATTENTE ?
    const memeIdentite = {
      dateNaissance: naissance,
      nom: { equals: dto.nom, mode: 'insensitive' as const },
      postnom: dto.postnom ? { equals: dto.postnom, mode: 'insensitive' as const } : null,
      prenom: dto.prenom ? { equals: dto.prenom, mode: 'insensitive' as const } : null,
    };
    const dejaEnAttente = await this.prisma.demandeInscription.findFirst({
      where: { institutId: institut.id, statut: 'EN_ATTENTE', ...memeIdentite },
      select: { id: true },
    });
    if (dejaEnAttente) {
      throw new ConflictException("Une demande est déjà en cours pour cette personne. Présentez-vous à l'établissement pour la finaliser.");
    }

    // 6) Étudiant déjà connu ? On NE le dit PAS au public : on le signale seulement au SGAC.
    const connu = dto.matriculeActuel
      ? await this.prisma.etudiant.findFirst({
          where: { institutId: institut.id, matricule: dto.matriculeActuel, supprimeLe: null },
          select: { id: true },
        })
      : await this.prisma.etudiant.findFirst({
          where: { institutId: institut.id, supprimeLe: null, ...memeIdentite },
          select: { id: true },
        });

    // 7) Enregistrement (la référence est tirée au hasard ; en cas de collision très rare, on recommence)
    for (let essai = 0; essai < 5; essai++) {
      const reference = genererReference();
      try {
        const demande = await this.prisma.demandeInscription.create({
          data: {
            reference, institutId: institut.id, anneeId: annee.id, classeId: classe.id,
            typeDemande: dto.typeDemande ?? 'INSCRIPTION',
            nom: dto.nom, postnom: dto.postnom ?? null, prenom: dto.prenom ?? null, sexe: dto.sexe,
            dateNaissance: naissance, lieuNaissance: dto.lieuNaissance ?? null, nationalite: dto.nationalite ?? null,
            etatCivil: dto.etatCivil ?? null, telephone, email: dto.email ?? null, adresse: dto.adresse ?? null,
            contactUrgenceNom: dto.contactUrgenceNom ?? null, contactUrgenceTelephone: telephoneUrgence,
            dernierDiplome: dto.dernierDiplome ?? null, anneeObtention: dto.anneeObtention ?? null,
            etablissementOrigine: dto.etablissementOrigine ?? null, villePaysOrigine: dto.villePaysOrigine ?? null,
            matriculeActuel: dto.matriculeActuel ?? null,
            doublonEtudiantId: connu?.id ?? null,
            adresseIp: ctx.adresseIp, appareil: ctx.appareil,
          },
          select: { id: true },
        });
        await this.audit.enregistrer({
          action: 'DEMANDE_INSCRIPTION_RECUE', institutId: institut.id, entite: 'demandes_inscription', entiteId: demande.id,
          details: { reference, classe: classe.code }, ...ctx,
        });
        return { reference, statut: 'EN_ATTENTE' as const, message: this.messageRecu(institut.sigle) };
      } catch (erreur) {
        if (!estViolationUnicite(erreur)) throw erreur;
      }
    }
    throw new ConflictException('Impossible de enregistrer la demande pour le moment. Réessayez.');
  }

  // =====================================================================
  //  SUIVRE SA DEMANDE : référence + date de naissance
  // =====================================================================
  async suivre(codeInstitut: string, reference: string, dateNaissance: string) {
    const institut = await this.trouverInstitut(codeInstitut);
    const date = lireDateIso(dateNaissance);
    const demande = date
      ? await this.prisma.demandeInscription.findFirst({
          where: { institutId: institut.id, reference, dateNaissance: date },
          select: { reference: true, statut: true, creeLe: true, etudiant: { select: { matricule: true } } },
        })
      : null;
    // Même réponse pour « référence inconnue » et « mauvaise date » : on ne révèle rien.
    if (!demande) throw new NotFoundException('Aucune demande trouvée avec ces informations.');

    const sigle = institut.sigle ?? "l'établissement";
    if (demande.statut === 'FINALISEE') {
      return {
        reference: demande.reference, statut: demande.statut, creeLe: demande.creeLe,
        matricule: demande.etudiant?.matricule ?? null,
        message: "Votre inscription est finalisée. Connectez-vous avec votre matricule et votre date de naissance.",
      };
    }
    return {
      reference: demande.reference, statut: demande.statut, creeLe: demande.creeLe, matricule: null,
      message:
        demande.statut === 'REFUSEE'
          ? `Votre demande n'a pas pu être acceptée. Présentez-vous à ${sigle === "l'établissement" ? sigle : `l'${sigle}`} pour en savoir plus.`
          : this.messageRecu(institut.sigle),
    };
  }

  // =====================================================================
  //  OUTILS PRIVÉS
  // =====================================================================
  private messageRecu(sigle: string | null): string {
    return `Votre demande est bien reçue. Veuillez passer à l'${sigle ?? 'établissement'} pour finaliser l'opération.`;
  }

  /** L'établissement est identifié par son CODE (celui choisi par le Super Admin). Inconnu ou désactivé : 404. */
  private async trouverInstitut(code: string) {
    const normalise = code.trim().toUpperCase();
    const introuvable = new NotFoundException('Établissement introuvable.');
    if (!/^[A-Z0-9-]{3,20}$/.test(normalise)) throw introuvable;
    const institut = await this.prisma.institut.findFirst({
      where: { code: normalise, actif: true, supprimeLe: null },
      select: { id: true, nom: true, sigle: true, logoUrl: true, adresse: true, telephone: true, telephone2: true },
    });
    if (!institut) throw introuvable;
    return institut;
  }

  /** Anti-abus : trop de demandes pour un même téléphone ou une même IP en 24 heures. */
  private async limiter(institutId: number, telephone: string, adresseIp: string | null): Promise<void> {
    const depuis = new Date(Date.now() - 24 * 3_600_000);
    const parTelephone = await this.prisma.demandeInscription.count({ where: { institutId, telephone, creeLe: { gte: depuis } } });
    if (parTelephone >= MAX_PAR_TELEPHONE_PAR_JOUR) {
      throw new HttpException('Trop de demandes pour ce numéro. Présentez-vous à l’établissement.', HttpStatus.TOO_MANY_REQUESTS);
    }
    // En développement, la machine locale n'est pas limitée (les tests envoient plusieurs demandes).
    const locale = adresseIp !== null && IP_LOCALES.includes(adresseIp);
    if (adresseIp && (this.enProduction || !locale)) {
      const parIp = await this.prisma.demandeInscription.count({ where: { adresseIp, creeLe: { gte: depuis } } });
      if (parIp >= MAX_PAR_IP_PAR_JOUR) {
        throw new HttpException('Trop de demandes depuis cette connexion. Réessayez demain.', HttpStatus.TOO_MANY_REQUESTS);
      }
    }
  }
}