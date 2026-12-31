import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import { centimesVersTexte, decimalVersTexte } from '../../common/utils/argent.js';
import { dureeVerrouillageMinutes, egalEnTempsConstant } from '../../common/utils/securite.js';
import { dateDuJour } from '../paiements/calculs-paiement.js';
import { DettesService } from '../parcours/dettes.service.js';
import { choisirAnnee, etatDuRecu, initiales, masquerMatricule, prochainesEcheances, statutPortail } from './calculs-portail.js';
import { VerificationRecuService } from './verification-recu.service.js';
import { ChargeService } from '../charge/charge.service.js';
import { urlPhotoSignee } from '../medias/urls-medias.js';

/** Le même message dans TOUS les cas d'échec : l'étudiant et le visiteur ne peuvent pas deviner pourquoi. */
const MESSAGE_ECHEC = 'Matricule ou date de naissance incorrect, ou compte temporairement verrouillé.';
const nomComplet = (e: { nom: string; postnom: string | null; prenom: string | null }): string => [e.nom, e.postnom, e.prenom].filter(Boolean).join(' ');
const jourTexte = (d: Date): string => d.toISOString().slice(0, 10);

export interface Identite { etudiantId: string; institutId: number }

/**
 * LE PORTAIL ÉTUDIANT : la situation financière et les reçus d'un étudiant, en TEXTE SEULEMENT (aucune image : le logo est une adresse).
 * Deux portes pour les mêmes données : le portail PUBLIC (matricule + date de naissance à chaque requête, sans session) et l'espace
 * étudiant CONNECTÉ (jeton de la connexion étudiant).
 */
@Injectable()
export class PortailService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dettes: DettesService,
    private readonly verification: VerificationRecuService,
    private readonly charge: ChargeService,
  ) {}

  // =====================================================================
  //  L'IDENTITÉ (portail public) : même contrôle et même verrouillage que la connexion étudiant
  // =====================================================================
  async identifier(matricule: string, dateNaissance: string, ctx: ContexteRequete): Promise<Identite> {
    // Au plus 30 requêtes par minute pour un même matricule, d'où qu'elles viennent
    this.charge.limiterMatricule(matricule);
    const etudiant = await this.prisma.etudiant.findFirst({
      where: { matricule, supprimeLe: null },
      select: {
        id: true, institutId: true, dateNaissance: true,
        compte: { select: { id: true, actif: true, verrouilleJusqua: true, tentativesEchouees: true } },
      },
    });
    const compte = etudiant ? etudiant.compte : null;
    if (!etudiant || !compte || !compte.actif || (compte.verrouilleJusqua !== null && compte.verrouilleJusqua > new Date())) {
      // Un matricule inconnu n'est PAS écrit dans l'audit : un balayage de matricules inonderait le journal
      if (etudiant) {
        await this.audit.enregistrer({
          action: 'PORTAIL_ACCES_REFUSE', institutId: etudiant.institutId, entite: 'etudiants', entiteId: etudiant.id,
          details: { motif: 'COMPTE_INDISPONIBLE' }, ...ctx,
        });
      }
      throw new UnauthorizedException(MESSAGE_ECHEC);
    }

    if (!egalEnTempsConstant(jourTexte(etudiant.dateNaissance), dateNaissance)) {
      const maj = await this.prisma.compteEtudiant.update({ where: { id: compte.id }, data: { tentativesEchouees: { increment: 1 } }, select: { tentativesEchouees: true } });
      const minutes = dureeVerrouillageMinutes(maj.tentativesEchouees);
      if (minutes > 0) {
        await this.prisma.compteEtudiant.update({ where: { id: compte.id }, data: { verrouilleJusqua: new Date(Date.now() + minutes * 60_000) } });
      }
      await this.audit.enregistrer({
        action: 'PORTAIL_ACCES_ECHOUE', institutId: etudiant.institutId, entite: 'etudiants', entiteId: etudiant.id,
        details: { tentatives: maj.tentativesEchouees, verrouillageMinutes: minutes }, ...ctx,
      });
      throw new UnauthorizedException(MESSAGE_ECHEC);
    }

    // Une consultation réussie n'écrit rien (sauf pour remettre le compteur à zéro) : le portail doit tenir la charge
    if (compte.tentativesEchouees > 0) {
      await this.prisma.compteEtudiant.update({ where: { id: compte.id }, data: { tentativesEchouees: 0, verrouilleJusqua: null } });
    }
    return { etudiantId: etudiant.id, institutId: etudiant.institutId };
  }

  // =====================================================================
  //  LA SITUATION FINANCIÈRE
  // =====================================================================
  async situation(identite: Identite, anneeDemandee?: number) {
    // Mémoire courte AVEC VERSION : un nouveau paiement change la version, donc il est visible aussitôt. Les calculs identiques
    // simultanés sont fusionnés, et le nombre de calculs en parallèle est borné par la file d'attente.
    const version = await this.versionEtudiant(identite.etudiantId);
    return this.charge.memoire.obtenir(`situation:${identite.etudiantId}:${anneeDemandee ?? 'defaut'}`, version, this.charge.ttlSituationMs, () =>
      this.charge.derriereLaFile(() => this.calculerSituation(identite, anneeDemandee)),
    );
  }

  /**
   * La « version » des données d'un étudiant : la date du jour (les retards en dépendent), le nombre de ses paiements, la dernière
   * modification de l'un d'eux, la dernière modification de sa fiche (photo). Une seule petite requête indexée.
   */
  private async versionEtudiant(etudiantId: string): Promise<string> {
    const [r] = await this.prisma.$queryRaw<{ nb: number; dernier: Date | string | null; fiche: Date | string | null }[]>`
      SELECT (SELECT count(*)::int FROM paiements WHERE etudiant_id = ${etudiantId}::uuid) AS nb,
             (SELECT max(modifie_le) FROM paiements WHERE etudiant_id = ${etudiantId}::uuid) AS dernier,
             (SELECT modifie_le FROM etudiants WHERE id = ${etudiantId}::uuid) AS fiche`;
    const instant = (v: Date | string | null | undefined): number => (v ? new Date(v).getTime() : 0);
    return `${jourTexte(dateDuJour())}|${r ? r.nb : 0}|${instant(r?.dernier)}|${instant(r?.fiche)}`;
  }

  private async calculerSituation(identite: Identite, anneeDemandee?: number) {
    const { etudiantId, institutId } = identite;
    const [etudiant, institut, inscriptions] = await Promise.all([
      this.prisma.etudiant.findFirst({ where: { id: etudiantId, institutId }, select: { matricule: true, nom: true, postnom: true, prenom: true, photoCle: true } }),
      this.prisma.institut.findFirst({ where: { id: institutId }, select: { code: true, nom: true, sigle: true, logoUrl: true, adresse: true, telephone: true, telephone2: true } }),
      this.prisma.inscription.findMany({
        where: { etudiantId, institutId, annuleeLe: null },
        select: {
          anneeId: true,
          annee: { select: { libelle: true, estActive: true, estCloturee: true, dateDebut: true } },
          classe: { select: { code: true, libelle: true, filiere: { select: { libelle: true } } } },
        },
        orderBy: { annee: { dateDebut: 'desc' } },
      }),
    ]);
    if (!etudiant) throw new NotFoundException('Étudiant introuvable.');

    const annees = inscriptions.map((i) => ({
      anneeId: i.anneeId, annee: i.annee.libelle, estActive: i.annee.estActive, estCloturee: i.annee.estCloturee, dateDebut: i.annee.dateDebut, classe: i.classe,
    }));
    const entete = {
      genereLe: new Date().toISOString(),
      institut,
      etudiant: {
        matricule: etudiant.matricule,
        nom: nomComplet(etudiant),
        // La photo vient de Cloudinary : le navigateur la télécharge DIRECTEMENT, notre serveur ne la transporte pas (aucun quota consommé)
        photoUrl: etudiant.photoCle ? urlPhotoSignee(etudiant.photoCle, 'normale') : null,
        photoMiniatureUrl: etudiant.photoCle ? urlPhotoSignee(etudiant.photoCle, 'miniature') : null,
        photoManquante: etudiant.photoCle === null,
      },
      annees: annees.map((a) => ({ anneeId: a.anneeId, annee: a.annee, estActive: a.estActive, estCloturee: a.estCloturee, classe: a.classe.code })),
    };

    const choisie = choisirAnnee(annees, anneeDemandee);
    if (anneeDemandee !== undefined && !choisie) throw new NotFoundException('Année introuvable pour cet étudiant.');
    if (!choisie) {
      return { ...entete, annee: null, statut: null, totaux: null, dettesAnterieures: [], echeances: [], frais: [], paiements: [] };
    }

    const aujourdhui = dateDuJour();
    const [ev] = await this.dettes.evaluerAnnee(institutId, choisie.anneeId, aujourdhui, etudiantId);

    // Les dettes des années PRÉCÉDENTES, avec l'année et la classe où chacune est née
    const dettesAnterieures: { anneeId: number; annee: string; classe: string; resteUsd: string; resteFc: string }[] = [];
    for (const a of annees.filter((x) => x.dateDebut.getTime() < choisie.dateDebut.getTime())) {
      const [e2] = await this.dettes.evaluerAnnee(institutId, a.anneeId, aujourdhui, etudiantId);
      if (e2 && e2.totaux.resteUsd + e2.totaux.resteFc > 0) {
        dettesAnterieures.push({
          anneeId: a.anneeId, annee: a.annee, classe: a.classe.code, resteUsd: centimesVersTexte(e2.totaux.resteUsd), resteFc: centimesVersTexte(e2.totaux.resteFc),
        });
      }
    }

    const paiements = await this.prisma.paiement.findMany({
      where: { institutId, etudiantId, anneeId: choisie.anneeId, statut: 'VALIDE' },
      orderBy: [{ payeLe: 'desc' }, { creeLe: 'desc' }],
      take: 200,
      select: {
        montant: true, devise: true, montantFrais: true, mode: true, payeLe: true,
        frais: { select: { libelle: true, devise: true } },
        recus: { where: { statut: 'VALIDE' }, select: { id: true, numero: true }, take: 1 },
      },
    });

    const fraisEtudiant = ev ? ev.frais : [];
    const totaux = ev ? ev.totaux : { resteUsd: 0, resteFc: 0, retardUsd: 0, retardFc: 0 };
    return {
      ...entete,
      annee: {
        anneeId: choisie.anneeId, annee: choisie.annee, estActive: choisie.estActive, estCloturee: choisie.estCloturee,
        classe: { code: choisie.classe.code, libelle: choisie.classe.libelle, filiere: choisie.classe.filiere.libelle },
        type: ev ? ev.type : null,
      },
      statut: statutPortail(totaux),
      totaux: {
        resteUsd: centimesVersTexte(totaux.resteUsd), resteFc: centimesVersTexte(totaux.resteFc),
        retardUsd: centimesVersTexte(totaux.retardUsd), retardFc: centimesVersTexte(totaux.retardFc),
      },
      dettesAnterieures,
      echeances: prochainesEcheances(fraisEtudiant, aujourdhui).map((x) => ({
        frais: x.frais, tranche: x.tranche, echeanceLe: x.echeanceLe, joursRestants: x.joursRestants, reste: centimesVersTexte(x.resteCentimes), devise: x.devise,
      })),
      frais: fraisEtudiant.map((f) => ({
        libelle: f.libelle, categorie: f.categorie, devise: f.devise,
        total: centimesVersTexte(f.totalCentimes), paye: centimesVersTexte(f.payeCentimes), reste: centimesVersTexte(f.resteCentimes), retard: centimesVersTexte(f.retardCentimes),
        etat: f.etat,
        tranches: f.lignes.map((l) => ({
          libelle: l.libelle, du: centimesVersTexte(l.dueCentimes), paye: centimesVersTexte(l.payeCentimes), reste: centimesVersTexte(l.resteCentimes),
          echeanceLe: l.echeanceLe ? jourTexte(l.echeanceLe) : null, joursRetard: l.joursRetard, etat: l.etat,
        })),
      })),
      paiements: paiements.map((p) => {
        const recu = p.recus[0];
        return {
          date: p.payeLe.toISOString(), frais: p.frais.libelle, montant: decimalVersTexte(p.montant), devise: p.devise,
          creditee: decimalVersTexte(p.montantFrais), deviseFrais: p.frais.devise, mode: p.mode, recu: recu ? { id: recu.id, numero: recu.numero } : null,
        };
      }),
    };
  }

  // =====================================================================
  //  LE REÇU NUMÉRIQUE : les données du reçu, que le front affiche (HTML/CSS) et que le navigateur imprime
  // =====================================================================
  async recu(identite: Identite, recuId: string) {
    const version = await this.versionEtudiant(identite.etudiantId);
    return this.charge.memoire.obtenir(`recu:${identite.etudiantId}:${recuId}`, version, this.charge.ttlSituationMs, () => this.calculerRecu(identite, recuId));
  }

  private async calculerRecu(identite: Identite, recuId: string) {
    const r = await this.prisma.recu.findFirst({
      where: { id: recuId, paiement: { etudiantId: identite.etudiantId, institutId: identite.institutId } }, // un étudiant ne lit QUE ses reçus
      select: {
        numero: true, snapshot: true,
        paiement: {
          select: {
            statut: true, motifAnnulation: true,
            institut: { select: { nom: true, sigle: true, logoUrl: true } },
            etudiant: { select: { photoCle: true } },
          },
        },
        remplace: { select: { numero: true } },
        remplacePar: { select: { numero: true } },
      },
    });
    if (!r) throw new NotFoundException('Reçu introuvable.');
    return {
      numero: r.numero,
      mention: 'COPIE NUMÉRIQUE',
      etat: etatDuRecu(r.paiement.statut, r.remplacePar !== null),
      motifAnnulation: r.paiement.statut === 'ANNULE' ? r.paiement.motifAnnulation : null,
      remplace: r.remplace ? r.remplace.numero : null,
      remplacePar: r.remplacePar ? r.remplacePar.numero : null,
      verification: { code: this.verification.coder(r.numero) },
      // Le logo et la photo de l'étudiant : des adresses (le navigateur les télécharge chez Cloudinary)
      institut: { nom: r.paiement.institut.nom, sigle: r.paiement.institut.sigle, logoUrl: r.paiement.institut.logoUrl },
      photo: r.paiement.etudiant.photoCle
        ? { url: urlPhotoSignee(r.paiement.etudiant.photoCle, 'normale'), miniature: urlPhotoSignee(r.paiement.etudiant.photoCle, 'miniature') }
        : null,
      contenu: r.snapshot,
    };
  }

  // =====================================================================
  //  LA VÉRIFICATION PUBLIQUE : sans connexion, mais avec le code signé du reçu
  // =====================================================================
  async verifier(numero: string, code: string) {
    // La MÊME réponse pour un numéro mal écrit, un code faux ou un reçu inconnu : aucune piste pour parcourir les reçus
    const introuvable = (): NotFoundException => new NotFoundException('Reçu introuvable ou code invalide.');
    if (!/^R-[A-Z0-9]{3,12}-\d{6}$/.test(numero) || !this.verification.verifier(numero, code)) throw introuvable();

    const r = await this.prisma.recu.findFirst({
      where: { numero },
      select: {
        numero: true, genereLe: true,
        paiement: {
          select: {
            statut: true, montant: true, devise: true,
            frais: { select: { libelle: true } },
            etudiant: { select: { matricule: true, nom: true, postnom: true, prenom: true } },
            institut: { select: { nom: true, sigle: true } },
          },
        },
        remplace: { select: { numero: true } },
        remplacePar: { select: { numero: true } },
      },
    });
    if (!r) throw introuvable();
    return {
      authentique: true,
      numero: r.numero,
      institut: { nom: r.paiement.institut.nom, sigle: r.paiement.institut.sigle },
      emisLe: r.genereLe.toISOString(),
      etat: etatDuRecu(r.paiement.statut, r.remplacePar !== null),
      remplacePar: r.remplacePar ? r.remplacePar.numero : null,
      remplace: r.remplace ? r.remplace.numero : null,
      frais: r.paiement.frais.libelle,
      montant: decimalVersTexte(r.paiement.montant),
      devise: r.paiement.devise,
      etudiant: { matricule: masquerMatricule(r.paiement.etudiant.matricule), initiales: initiales(nomComplet(r.paiement.etudiant)) },
    };
  }
}