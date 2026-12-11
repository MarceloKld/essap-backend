import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ContexteRequete } from '../auth/auth.types.js';
import type { PayloadAcces } from '../../common/types/jeton-acces.js';
import { decimalVersCentimes } from '../../common/utils/argent.js';
import { lireDateIso } from '../../common/utils/dates.js';
import { fenetreDuJour } from '../../common/utils/jour-kinshasa.js';
import { dateDuJour } from '../paiements/calculs-paiement.js';
import { agreger, type LigneOperation, type Serie, type TauxA } from './agregation.js';
import type { AnnuelDto, JournalierDto, MensuelDto } from './dto/rapport.dto.js';
import { construireExcel } from './excel-rapport.js';

const LIMITE_OPERATIONS = 50_000; // au-delà, on demande une période plus courte (protège la mémoire du serveur)
const JOUR_MS = 86_400_000;
const NOMS_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export interface Periode {
  type: 'JOURNALIER' | 'MENSUEL' | 'ANNUEL' | 'PERSONNALISEE';
  libelle: string;
  du: string; // premier jour (inclus), AAAA-MM-JJ
  au: string; // dernier jour (inclus), AAAA-MM-JJ
  debut: Date; // début de l'intervalle, à Kinshasa
  fin: Date; // fin (exclue) de l'intervalle
  serie: Serie;
  cles: string[]; // les jours ou les mois de la période
  anneeScolaire?: { id: number; libelle: string };
}

const texteJour = (d: Date): string => d.toISOString().slice(0, 10);
const frJour = (d: Date): string => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;

function listeJours(du: Date, au: Date): string[] {
  const cles: string[] = [];
  for (let t = du.getTime(); t <= au.getTime(); t += JOUR_MS) cles.push(texteJour(new Date(t)));
  return cles;
}
function listeMois(du: Date, au: Date): string[] {
  const cles: string[] = [];
  let annee = du.getUTCFullYear();
  let mois = du.getUTCMonth();
  while (annee < au.getUTCFullYear() || (annee === au.getUTCFullYear() && mois <= au.getUTCMonth())) {
    cles.push(`${annee}-${String(mois + 1).padStart(2, '0')}`);
    mois += 1;
    if (mois > 11) { mois = 0; annee += 1; }
  }
  return cles;
}

const CHAMPS_MOUVEMENT = {
  id: true, sens: true, type: true, montant: true, devise: true, mode: true, operationLe: true, libelle: true,
  paiement: {
    select: {
      reference: true,
      etudiant: { select: { matricule: true, nom: true, postnom: true, prenom: true } },
      frais: { select: { libelle: true, categorie: { select: { libelle: true, nature: true } } } },
      inscription: { select: { classe: { select: { code: true, filiere: { select: { libelle: true } } } } } },
      tauxChange: { select: { taux: true } },
    },
  },
  depense: { select: { beneficiaire: true, reference: true, categorie: { select: { libelle: true } } } },
} satisfies Prisma.MouvementCaisseSelect;

@Injectable()
export class RapportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // =====================================================================
  //  PÉRIODES
  // =====================================================================
  periodeJour(date?: string): Periode {
    const jour = date ? this.lireJour(date) : dateDuJour();
    return {
      type: 'JOURNALIER', libelle: `Journée du ${frJour(jour)}`, du: texteJour(jour), au: texteJour(jour),
      debut: fenetreDuJour(jour).debut, fin: fenetreDuJour(jour).fin, serie: null, cles: [],
    };
  }

  /** Une période libre (de jour à jour, bornes incluses) : sert au tableau de bord de trésorerie. */
  periodeJours(du: Date, au: Date): Periode {
    return {
      type: 'PERSONNALISEE', libelle: `Du ${frJour(du)} au ${frJour(au)}`, du: texteJour(du), au: texteJour(au),
      debut: fenetreDuJour(du).debut, fin: fenetreDuJour(au).fin, serie: 'jour', cles: listeJours(du, au),
    };
  }

  periodeMois(q: MensuelDto): Periode {
    const [anneeTexte = '', moisTexte = ''] = q.mois.split('-');
    const annee = Number(anneeTexte);
    const mois = Number(moisTexte);
    if (annee < 2000 || annee > 2100) throw new BadRequestException('Année hors limites (2000 à 2100).');
    const premier = new Date(Date.UTC(annee, mois - 1, 1));
    const dernier = new Date(Date.UTC(annee, mois, 0));
    return {
      type: 'MENSUEL', libelle: `${(NOMS_MOIS[mois - 1] ?? '').replace(/^./, (c) => c.toUpperCase())} ${annee}`, du: texteJour(premier), au: texteJour(dernier),
      debut: fenetreDuJour(premier).debut, fin: fenetreDuJour(dernier).fin, serie: 'jour', cles: listeJours(premier, dernier),
    };
  }

  async periodeAnnee(institutId: number, q: AnnuelDto): Promise<Periode> {
    if (q.annee !== undefined && q.anneeScolaireId !== undefined) throw new BadRequestException("Indiquez soit l'année civile (annee), soit l'année scolaire (anneeScolaireId), pas les deux.");
    if (q.annee !== undefined) {
      const premier = new Date(Date.UTC(q.annee, 0, 1));
      const dernier = new Date(Date.UTC(q.annee, 11, 31));
      return {
        type: 'ANNUEL', libelle: `Année civile ${q.annee}`, du: texteJour(premier), au: texteJour(dernier),
        debut: fenetreDuJour(premier).debut, fin: fenetreDuJour(dernier).fin, serie: 'mois', cles: listeMois(premier, dernier),
      };
    }
    const annee = await this.prisma.anneeScolaire.findFirst({
      where: q.anneeScolaireId !== undefined ? { id: q.anneeScolaireId, institutId } : { institutId, estActive: true },
      select: { id: true, libelle: true, dateDebut: true, dateFin: true },
    });
    if (!annee) throw new NotFoundException(q.anneeScolaireId !== undefined ? 'Année scolaire introuvable.' : "Aucune année scolaire active : précisez annee ou anneeScolaireId.");
    return {
      type: 'ANNUEL', libelle: `Année scolaire ${annee.libelle}`, du: texteJour(annee.dateDebut), au: texteJour(annee.dateFin),
      debut: fenetreDuJour(annee.dateDebut).debut, fin: fenetreDuJour(annee.dateFin).fin, serie: 'mois', cles: listeMois(annee.dateDebut, annee.dateFin),
      anneeScolaire: { id: annee.id, libelle: annee.libelle },
    };
  }

  // =====================================================================
  //  LE RAPPORT (JSON)
  // =====================================================================
  async rapport(institutId: number, p: Periode) {
    const { operations, tauxA, institut } = await this.charger(institutId, p);
    return {
      institut,
      periode: this.meta(p),
      genereLe: new Date().toISOString(),
      ...agreger(operations, tauxA, p.serie, p.cles),
    };
  }

  // =====================================================================
  //  L'EXPORT EXCEL
  // =====================================================================
  async exporter(acteur: PayloadAcces, institutId: number, p: Periode, ctx: ContexteRequete) {
    const { operations, tauxA, institut } = await this.charger(institutId, p);
    const tampon = await construireExcel({
      institut, periode: this.meta(p), genereLe: new Date(), rapport: agreger(operations, tauxA, p.serie, p.cles), operations, tauxA,
    });
    await this.audit.enregistrer({
      action: 'RAPPORT_EXPORTE', utilisateurId: acteur.sub, institutId, entite: 'rapports', entiteId: p.type,
      details: { periode: p.type, du: p.du, au: p.au, operations: operations.length }, ...ctx,
    });
    const nom =
      p.type === 'JOURNALIER' ? `rapport-journalier-${p.du}` : p.type === 'MENSUEL' ? `rapport-mensuel-${p.du.slice(0, 7)}` : `rapport-annuel-${p.anneeScolaire?.libelle ?? p.du.slice(0, 4)}`;
    return { tampon, nomFichier: `${nom}.xlsx` };
  }

  // =====================================================================
  //  OUTILS PRIVÉS
  // =====================================================================
  private meta(p: Periode) {
    return { type: p.type, libelle: p.libelle, du: p.du, au: p.au, ...(p.anneeScolaire ? { anneeScolaire: p.anneeScolaire } : {}) };
  }

  /** Lit le journal de caisse de la période, et l'historique des taux pour convertir les FC en USD. */
  private async charger(institutId: number, p: Periode) {
    const [institut, lignes, taux] = await Promise.all([
      this.prisma.institut.findFirst({ where: { id: institutId }, select: { nom: true, sigle: true } }),
      this.prisma.mouvementCaisse.findMany({
        where: { institutId, operationLe: { gte: p.debut, lt: p.fin } },
        select: CHAMPS_MOUVEMENT,
        orderBy: { operationLe: 'asc' },
        take: LIMITE_OPERATIONS + 1,
      }),
      this.prisma.tauxChange.findMany({
        where: { institutId, deviseSource: 'USD', deviseCible: 'FC' }, orderBy: { valideDepuis: 'asc' }, select: { taux: true, valideDepuis: true },
      }),
    ]);
    if (!institut) throw new NotFoundException('Institut introuvable.');
    if (lignes.length > LIMITE_OPERATIONS) {
      throw new BadRequestException(`Période trop large (plus de ${LIMITE_OPERATIONS} opérations) : choisissez une période plus courte.`);
    }

    const historique = taux.map((t) => ({ depuis: t.valideDepuis.getTime(), taux: Number(t.taux.toFixed(6)) }));
    const tauxA: TauxA = (quand) => {
      let trouve: number | null = null;
      for (const h of historique) {
        if (h.depuis <= quand.getTime()) trouve = h.taux;
        else break;
      }
      return trouve;
    };

    const operations = lignes.map((m): LigneOperation => {
      const paiement = m.paiement;
      const depense = m.depense;
      return {
        id: m.id,
        quand: m.operationLe,
        sens: m.sens,
        type: m.type,
        devise: m.devise,
        mode: m.mode,
        centimes: decimalVersCentimes(m.montant),
        tauxPaiement: paiement?.tauxChange ? Number(paiement.tauxChange.taux.toFixed(6)) : null,
        categorie: paiement ? paiement.frais.categorie.libelle : depense ? depense.categorie.libelle : null,
        natureFrais: paiement ? paiement.frais.categorie.nature : null,
        classe: paiement ? paiement.inscription.classe.code : null,
        filiere: paiement ? paiement.inscription.classe.filiere.libelle : null,
        matricule: paiement ? paiement.etudiant.matricule : null,
        etudiant: paiement ? [paiement.etudiant.nom, paiement.etudiant.postnom, paiement.etudiant.prenom].filter(Boolean).join(' ') : null,
        frais: paiement ? paiement.frais.libelle : null,
        beneficiaire: depense ? depense.beneficiaire : null,
        libelle: m.libelle,
        reference: paiement ? paiement.reference : depense ? depense.reference : null,
      };
    });
    return { operations, tauxA, institut };
  }

  private lireJour(texte: string): Date {
    const d = lireDateIso(texte);
    if (!d) throw new BadRequestException(`Date invalide : ${texte} (format AAAA-MM-JJ).`);
    return d;
  }
}