import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { centimesVersTexte } from '../../common/utils/argent.js';
import { versTexteDate } from '../../common/utils/dates.js';
import { urlPhotoSignee } from '../medias/urls-medias.js';
import { dateDuJour } from '../paiements/calculs-paiement.js';
import { DettesService } from './dettes.service.js';

const nomComplet = (e: { nom: string; postnom: string | null; prenom: string | null }): string => [e.nom, e.postnom, e.prenom].filter(Boolean).join(' ');

/** Le parcours d'un étudiant : année par année, sa classe, la décision, son statut et sa situation financière. */
@Injectable()
export class ParcoursService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dettes: DettesService,
  ) {}

  async parcours(institutId: number, etudiantId: string) {
    const etudiant = await this.prisma.etudiant.findFirst({
      where: { id: etudiantId, institutId, supprimeLe: null },
      select: { id: true, matricule: true, nom: true, postnom: true, prenom: true, sexe: true, dateNaissance: true, statut: true, photoCle: true },
    });
    if (!etudiant) throw new NotFoundException('Étudiant introuvable.');

    const [inscriptions, statuts] = await Promise.all([
      this.prisma.inscription.findMany({
        where: { etudiantId, institutId },
        orderBy: { annee: { dateDebut: 'asc' } },
        select: {
          anneeId: true, type: true, decision: true, dateInscription: true, annuleeLe: true,
          classe: { select: { code: true, libelle: true, filiere: { select: { libelle: true } } } },
          annee: { select: { libelle: true, estActive: true, estCloturee: true } },
        },
      }),
      this.prisma.statutAnnuel.findMany({ where: { etudiantId }, select: { anneeId: true, etat: true } }),
    ]);

    const aujourdhui = dateDuJour();
    const annees = [];
    let resteUsd = 0;
    let resteFc = 0;
    for (const ins of inscriptions) {
      let finances = null;
      if (!ins.annuleeLe) {
        const [ev] = await this.dettes.evaluerAnnee(institutId, ins.anneeId, aujourdhui, etudiantId);
        if (ev) {
          const somme = (devise: 'USD' | 'FC', champ: 'totalCentimes' | 'payeCentimes' | 'resteCentimes' | 'retardCentimes'): number =>
            ev.frais.filter((f) => f.devise === devise).reduce((s, f) => s + f[champ], 0);
          resteUsd += ev.totaux.resteUsd;
          resteFc += ev.totaux.resteFc;
          finances = {
            parDevise: (['USD', 'FC'] as const).map((devise) => ({
              devise, du: centimesVersTexte(somme(devise, 'totalCentimes')), paye: centimesVersTexte(somme(devise, 'payeCentimes')),
              reste: centimesVersTexte(somme(devise, 'resteCentimes')), retard: centimesVersTexte(somme(devise, 'retardCentimes')),
            })),
          };
        }
      }
      annees.push({
        anneeId: ins.anneeId, annee: ins.annee.libelle, estActive: ins.annee.estActive, estCloturee: ins.annee.estCloturee,
        classe: { code: ins.classe.code, libelle: ins.classe.libelle, filiere: ins.classe.filiere.libelle },
        type: ins.type, decision: ins.decision, dateInscription: versTexteDate(ins.dateInscription), annulee: ins.annuleeLe !== null,
        statutAnnuel: statuts.find((s) => s.anneeId === ins.anneeId)?.etat ?? null,
        finances,
      });
    }

    const valides = annees.filter((a) => !a.annulee);
    return {
      etudiant: {
        id: etudiant.id, matricule: etudiant.matricule, nom: nomComplet(etudiant), sexe: etudiant.sexe,
        dateNaissance: versTexteDate(etudiant.dateNaissance), statut: etudiant.statut, photoMiniatureUrl: urlPhotoSignee(etudiant.photoCle, 'miniature'),
      },
      annees,
      resume: {
        anneesSuivies: valides.length,
        redoublements: valides.filter((a) => a.decision === 'REDOUBLEMENT').length,
        abandons: valides.filter((a) => a.statutAnnuel === 'ABANDON').length,
        derniereClasse: valides.length > 0 ? valides[valides.length - 1]?.classe.code ?? null : null,
        detteTotale: { usd: centimesVersTexte(resteUsd), fc: centimesVersTexte(resteFc) },
      },
    };
  }
}