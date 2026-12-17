import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { reponsePaginee } from '../../common/dto/pagination.dto.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { lireDateIso } from '../../common/utils/dates.js';
import { fenetreDuJour } from '../../common/utils/jour-kinshasa.js';
import type { AffichageJuryDto, ListeJuryDto } from './dto/jury.dto.js';
import type { ListerExportsDto } from './dto/export.dto.js';
import { construireExcelJury } from './export/excel-jury.js';
import { nomFichierJury } from './export/libelles-jury.js';
import { construirePdfAffichage, construirePdfJury } from './export/pdf-jury.js';
import { construireWordJury } from './export/word-jury.js';
import { LogoInstitutService } from './export/logo-institut.service.js';
import { JuryService } from './jury.service.js';
import type { AffichageJury, ListeJury } from './types-jury.js';

export type FormatExport = 'xlsx' | 'docx' | 'pdf';

const TYPES: Record<FormatExport, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};
const LIMITE_LIGNES = 5000; // une classe en compte quelques centaines : au-delà, c'est une erreur de filtre

export interface FichierExporte { tampon: Buffer; nomFichier: string; type: string }

/** Une ligne du journal des exports : qui, quand, quoi, avec quel filtre. */
export interface ExportTrace {
  id: string;
  creeLe: string;
  utilisateur: { nomUtilisateur: string; nom: string } | null;
  type: string | null; // LISTE ou AFFICHAGE
  instantane: string | null; // le nom de l'instantané figé, si l'export en vient
  format: string | null;
  fichier: string | null;
  annee: string | null;
  classe: string | null;
  dateReference: string | null;
  filtre: { statut: string | null; pourcentageMin: number | null; pourcentageMax: number | null; sexe: string | null; detteAncienne: boolean | null; recherche: string | null };
  lignes: number | null;
  adresseIp: string | null;
}

/**
 * LES EXPORTS : Excel, Word, PDF, et la liste d'affichage. Chaque fichier est généré À LA VOLÉE (jamais stocké) avec la date et
 * l'heure d'extraction, le filtre appliqué et le NOM de l'utilisateur. Chaque export est TRACÉ dans le journal d'audit.
 */
@Injectable()
export class JuryExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly jury: JuryService,
    private readonly logos: LogoInstitutService,
  ) {}

  async liste(acteur: PayloadAcces, institutId: number, q: ListeJuryDto, format: FormatExport, ctx: ContexteRequete): Promise<FichierExporte> {
    const liste = await this.jury.listeComplete(institutId, q);
    if (liste.donnees.length > LIMITE_LIGNES) throw new BadRequestException(`Trop de lignes (plus de ${LIMITE_LIGNES}) : précisez le filtre.`);
    const extraitLe = new Date();
    const par = await this.nomUtilisateur(acteur.sub);

    const tampon =
      format === 'xlsx' ? await construireExcelJury(liste, par, extraitLe, await this.logos.charger(institutId))
      : format === 'docx' ? await construireWordJury(liste, par, extraitLe, await this.logos.charger(institutId))
      : await construirePdfJury(liste, par, extraitLe, await this.logos.charger(institutId));
    const nomFichier = nomFichierJury(liste, 'liste-jury', format);

    await this.audit.enregistrer({
      action: 'JURY_EXPORT', utilisateurId: acteur.sub, institutId, entite: 'jury_exports', entiteId: `${liste.classe.code}-${liste.anneeScolaire.libelle}`,
      details: {
        type: 'LISTE', format, fichier: nomFichier, annee: liste.anneeScolaire.libelle, classe: liste.classe.code, dateReference: liste.dateReference,
        statut: liste.filtre.statut, pourcentageMin: liste.filtre.pourcentageMin, pourcentageMax: liste.filtre.pourcentageMax, sexe: liste.filtre.sexe,
        detteAncienne: liste.filtre.detteAncienne, recherche: liste.filtre.recherche, lignes: liste.donnees.length,
      },
      ...ctx,
    });
    return { tampon, nomFichier, type: TYPES[format] };
  }

  /** Exporte une liste DÉJÀ CONSTRUITE (celle d'un instantané figé) : mêmes fichiers, même traçabilité, avec le nom de l'instantané. */
  async listeFigee(acteur: PayloadAcces, institutId: number, liste: ListeJury, format: FormatExport, instantane: { id: string; libelle: string }, ctx: ContexteRequete): Promise<FichierExporte> {
    const extraitLe = new Date();
    const par = await this.nomUtilisateur(acteur.sub);
    const logo = await this.logos.charger(institutId);
    const tampon =
      format === 'xlsx' ? await construireExcelJury(liste, par, extraitLe, logo)
      : format === 'docx' ? await construireWordJury(liste, par, extraitLe, logo)
      : await construirePdfJury(liste, par, extraitLe, logo);
    const nomFichier = this.nomInstantane(nomFichierJury(liste, 'liste-jury', format), instantane.libelle, format);

    await this.audit.enregistrer({
      action: 'JURY_EXPORT', utilisateurId: acteur.sub, institutId, entite: 'jury_exports', entiteId: `${liste.classe.code}-${liste.anneeScolaire.libelle}`,
      details: {
        type: 'LISTE', format, fichier: nomFichier, annee: liste.anneeScolaire.libelle, classe: liste.classe.code, dateReference: liste.dateReference,
        statut: liste.filtre.statut, pourcentageMin: liste.filtre.pourcentageMin, pourcentageMax: liste.filtre.pourcentageMax, sexe: liste.filtre.sexe,
        detteAncienne: liste.filtre.detteAncienne, recherche: liste.filtre.recherche, lignes: liste.donnees.length,
        instantane: instantane.libelle, instantaneId: instantane.id,
      },
      ...ctx,
    });
    return { tampon, nomFichier, type: TYPES[format] };
  }

  /** La liste d'affichage d'un instantané figé (PDF), tracée comme les autres exports. */
  async affichageFige(acteur: PayloadAcces, institutId: number, affichage: AffichageJury, sexe: 'M' | 'F' | null, instantane: { id: string; libelle: string }, ctx: ContexteRequete): Promise<FichierExporte> {
    const extraitLe = new Date();
    const par = await this.nomUtilisateur(acteur.sub);
    const tampon = await construirePdfAffichage(affichage, par, extraitLe, await this.logos.charger(institutId));
    const nomFichier = this.nomInstantane(nomFichierJury(affichage, 'affichage', 'pdf'), instantane.libelle, 'pdf');

    await this.audit.enregistrer({
      action: 'JURY_EXPORT', utilisateurId: acteur.sub, institutId, entite: 'jury_exports', entiteId: `${affichage.classe.code}-${affichage.anneeScolaire.libelle}`,
      details: {
        type: 'AFFICHAGE', format: 'pdf', fichier: nomFichier, annee: affichage.anneeScolaire.libelle, classe: affichage.classe.code, dateReference: affichage.dateReference,
        statut: null, pourcentageMin: null, pourcentageMax: null, sexe, detteAncienne: null, recherche: null, lignes: affichage.effectifs.total,
        instantane: instantane.libelle, instantaneId: instantane.id,
      },
      ...ctx,
    });
    return { tampon, nomFichier, type: TYPES.pdf };
  }

  /** liste-jury-L1-2026-2027.xlsx devient liste-jury-L1-2026-2027-instantane-Veille-de-la-deliberation.xlsx */
  private nomInstantane(nom: string, libelle: string, extension: string): string {
    const sain = libelle.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    return nom.replace(new RegExp(`\\.${extension}$`), `-instantane-${sain}.${extension}`);
  }

  async affichagePdf(acteur: PayloadAcces, institutId: number, q: AffichageJuryDto, ctx: ContexteRequete): Promise<FichierExporte> {
    const affichage = await this.jury.affichage(institutId, q);
    const extraitLe = new Date();
    const par = await this.nomUtilisateur(acteur.sub);
    const tampon = await construirePdfAffichage(affichage, par, extraitLe, await this.logos.charger(institutId));
    const nomFichier = nomFichierJury(affichage, 'affichage', 'pdf');

    await this.audit.enregistrer({
      action: 'JURY_EXPORT', utilisateurId: acteur.sub, institutId, entite: 'jury_exports', entiteId: `${affichage.classe.code}-${affichage.anneeScolaire.libelle}`,
      details: {
        type: 'AFFICHAGE', format: 'pdf', fichier: nomFichier, annee: affichage.anneeScolaire.libelle, classe: affichage.classe.code, dateReference: affichage.dateReference,
        statut: null, pourcentageMin: null, pourcentageMax: null, sexe: q.sexe ?? null, detteAncienne: null, recherche: null, lignes: affichage.effectifs.total,
      },
      ...ctx,
    });
    return { tampon, nomFichier, type: TYPES.pdf };
  }

  // =====================================================================
  //  LE JOURNAL DES EXPORTS : qui, quand, quel filtre
  // =====================================================================
  async historique(institutId: number, f: ListerExportsDto) {
    const filtres: Prisma.JournalAuditWhereInput[] = [{ institutId, action: 'JURY_EXPORT' }];
    if (f.format) filtres.push({ details: { path: ['format'], equals: f.format } });
    if (f.du) filtres.push({ creeLe: { gte: fenetreDuJour(this.lireJour(f.du)).debut } });
    if (f.au) filtres.push({ creeLe: { lt: fenetreDuJour(this.lireJour(f.au)).fin } });
    const where: Prisma.JournalAuditWhereInput = { AND: filtres };

    const [total, lignes] = await Promise.all([
      this.prisma.journalAudit.count({ where }),
      this.prisma.journalAudit.findMany({
        where,
        select: {
          id: true, creeLe: true, details: true, adresseIp: true,
          utilisateur: { select: { nomUtilisateur: true, nom: true, postnom: true, prenom: true } },
        },
        orderBy: [{ creeLe: 'desc' }, { id: 'desc' }],
        skip: (f.page - 1) * f.limite,
        take: f.limite,
      }),
    ]);

    const traces = lignes.map((e): ExportTrace => {
      const d = (e.details && typeof e.details === 'object' && !Array.isArray(e.details) ? e.details : {}) as Record<string, unknown>;
      const texte = (cle: string): string | null => (typeof d[cle] === 'string' ? (d[cle] as string) : null);
      const nombre = (cle: string): number | null => (typeof d[cle] === 'number' ? (d[cle] as number) : null);
      const booleen = (cle: string): boolean | null => (typeof d[cle] === 'boolean' ? (d[cle] as boolean) : null);
      return {
        id: String(e.id), // l'identifiant est un grand nombre : on le renvoie en texte
        creeLe: e.creeLe.toISOString(),
        utilisateur: e.utilisateur ? { nomUtilisateur: e.utilisateur.nomUtilisateur, nom: [e.utilisateur.nom, e.utilisateur.postnom, e.utilisateur.prenom].filter(Boolean).join(' ') } : null,
        type: texte('type'), format: texte('format'), fichier: texte('fichier'), annee: texte('annee'), classe: texte('classe'), dateReference: texte('dateReference'), instantane: texte('instantane'),
        filtre: {
          statut: texte('statut'), pourcentageMin: nombre('pourcentageMin'), pourcentageMax: nombre('pourcentageMax'),
          sexe: texte('sexe'), detteAncienne: booleen('detteAncienne'), recherche: texte('recherche'),
        },
        lignes: nombre('lignes'),
        adresseIp: e.adresseIp,
      };
    });
    return reponsePaginee(traces, total, f.page, f.limite);
  }

  // =====================================================================
  //  OUTILS PRIVÉS
  // =====================================================================
  /** Le nom de l'utilisateur qui extrait : il est imprimé sur le fichier. */
  private async nomUtilisateur(id: string): Promise<string> {
    const u = await this.prisma.utilisateur.findFirst({ where: { id }, select: { nom: true, postnom: true, prenom: true, nomUtilisateur: true } });
    if (!u) return 'Utilisateur inconnu';
    return [u.nom, u.postnom, u.prenom].filter(Boolean).join(' ') || u.nomUtilisateur;
  }

  private lireJour(texte: string): Date {
    const d = lireDateIso(texte);
    if (!d) throw new BadRequestException(`Date invalide : ${texte} (format AAAA-MM-JJ).`);
    return d;
  }
}