/**
 * IMPAYÉS ET ÉCHÉANCES : une fonction « pure » (ni base de données, ni réseau), donc vérifiable avec des exemples.
 *
 * Elle applique EXACTEMENT les règles des reçus et de la situation d'un étudiant :
 *  - seuls les frais ACADÉMIQUES de l'année comptent ;
 *  - le frais d'INSCRIPTION ne concerne que les nouveaux, celui de RÉINSCRIPTION que les réinscrits, aucun des deux pour un étudiant IMPORTÉ ;
 *  - seuls les paiements VALIDÉS réduisent la dette ; ils remplissent d'abord la tranche la plus ancienne ;
 *  - une tranche est en retard à partir du LENDEMAIN de sa date de fin.
 * Tout est en CENTIMES (nombres entiers).
 */
import { centimesVersTexte, convertirCentimes, type CodeDevise } from '../../common/utils/argent.js';
import { calculerSituation, lignesDuFrais, type TrancheArbre } from '../paiements/calculs-paiement.js';

const JOUR_MS = 86_400_000;

export type TypeInscriptionImpayes = 'INSCRIPTION' | 'REINSCRIPTION' | 'IMPORTE';
const CODE_ENTREE: Record<TypeInscriptionImpayes, string | null> = { INSCRIPTION: 'INSCRIPTION', REINSCRIPTION: 'REINSCRIPTION', IMPORTE: null };

export interface InscriptionImpayes { etudiantId: string; type: TypeInscriptionImpayes; classeId: number; filiereId: number }
export interface ClasseImpayes { id: number; code: string; filiere: string }
export interface FraisImpayes {
  id: string;
  libelle: string;
  devise: CodeDevise;
  categorie: string; // le code de la catégorie : INSCRIPTION, REINSCRIPTION, MINERVAL...
  classeId: number | null; // portée : une classe...
  filiereId: number | null; // ...ou toutes les classes d'une filière...
  totalCentimes: number; // ...ou (les deux vides) toutes les classes
  tranches: TrancheArbre[];
}

export interface EntreeImpayes {
  inscriptions: InscriptionImpayes[];
  classes: ClasseImpayes[];
  frais: FraisImpayes[];
  payeValide: Map<string, number>; // « etudiantId|fraisId » -> centimes payés et VALIDÉS
  aujourdhui: Date; // minuit UTC du jour (heure de Kinshasa)
  horizonJours: number; // fenêtre des échéances à venir
  tauxCourant: number | null; // FC pour 1 USD
}

export interface LigneImpayes {
  etudiants: number;
  etudiantsAvecDette: number;
  etudiantsEnRetard: number;
  resteUsd: string;
  resteFc: string;
  resteEquivalentUsd: string;
  retardUsd: string;
  retardFc: string;
  retardEquivalentUsd: string;
}
export interface ImpayesClasse extends LigneImpayes { classeId: number; classe: string }
export interface EcheanceAVenir { date: string; frais: string; ligne: string; devise: CodeDevise; etudiants: number; montant: string }
export interface SyntheseImpayes {
  horizonJours: number;
  fcNonConverti: boolean; // true : il y a des FC dus mais aucun taux pour les convertir dans les totaux « équivalent USD »
  parClasse: ImpayesClasse[];
  totaux: LigneImpayes;
  echeances: EcheanceAVenir[];
}

interface Cumul { etudiants: number; avecDette: number; enRetard: number; resteUsd: number; resteFc: number; retardUsd: number; retardFc: number }
const vide = (): Cumul => ({ etudiants: 0, avecDette: 0, enRetard: 0, resteUsd: 0, resteFc: 0, retardUsd: 0, retardFc: 0 });

function ajouter(c: Cumul, champ: 'reste' | 'retard', devise: CodeDevise, centimes: number): void {
  if (champ === 'reste') {
    if (devise === 'USD') c.resteUsd += centimes; else c.resteFc += centimes;
  } else if (devise === 'USD') c.retardUsd += centimes; else c.retardFc += centimes;
}

function presenter(c: Cumul, taux: number | null): LigneImpayes {
  const equivalent = (usd: number, fc: number): number => (taux ? usd + convertirCentimes(fc, 'FC', 'USD', taux) : usd);
  return {
    etudiants: c.etudiants, etudiantsAvecDette: c.avecDette, etudiantsEnRetard: c.enRetard,
    resteUsd: centimesVersTexte(c.resteUsd), resteFc: centimesVersTexte(c.resteFc), resteEquivalentUsd: centimesVersTexte(equivalent(c.resteUsd, c.resteFc)),
    retardUsd: centimesVersTexte(c.retardUsd), retardFc: centimesVersTexte(c.retardFc), retardEquivalentUsd: centimesVersTexte(equivalent(c.retardUsd, c.retardFc)),
  };
}

export function calculerImpayes(e: EntreeImpayes): SyntheseImpayes {
  const parClasse = new Map<number, Cumul>();
  const total = vide();
  const echeances = new Map<string, { date: string; frais: string; ligne: string; devise: CodeDevise; etudiants: number; centimes: number }>();
  const aujourdhui = e.aujourdhui.getTime();
  const fin = aujourdhui + e.horizonJours * JOUR_MS;

  for (const ins of e.inscriptions) {
    const classe = parClasse.get(ins.classeId) ?? vide();
    parClasse.set(ins.classeId, classe);
    classe.etudiants += 1;
    total.etudiants += 1;
    const codeEntree = CODE_ENTREE[ins.type];
    let dette = false;
    let retard = false;

    for (const f of e.frais) {
      const concerne = f.classeId !== null ? f.classeId === ins.classeId : f.filiereId !== null ? f.filiereId === ins.filiereId : true;
      if (!concerne) continue;
      const paye = e.payeValide.get(`${ins.etudiantId}|${f.id}`) ?? 0;
      const estEntree = f.categorie === 'INSCRIPTION' || f.categorie === 'REINSCRIPTION';
      if (estEntree && f.categorie !== codeEntree && paye === 0) continue; // ce frais d'entrée n'est pas le sien

      const s = calculerSituation(lignesDuFrais(f.totalCentimes, f.tranches), paye, 0, e.aujourdhui);
      if (s.resteCentimes > 0) {
        dette = true;
        ajouter(classe, 'reste', f.devise, s.resteCentimes);
        ajouter(total, 'reste', f.devise, s.resteCentimes);
      }
      if (s.retardCentimes > 0) {
        retard = true;
        ajouter(classe, 'retard', f.devise, s.retardCentimes);
        ajouter(total, 'retard', f.devise, s.retardCentimes);
      }

      // Échéances à venir : une ligne non soldée dont la date de fin est aujourd'hui ou dans l'horizon
      for (const l of s.lignes) {
        if (l.resteCentimes === 0 || !l.echeanceLe) continue;
        const t = l.echeanceLe.getTime();
        if (t < aujourdhui || t > fin) continue;
        const date = l.echeanceLe.toISOString().slice(0, 10);
        const cle = `${date}|${f.libelle}|${l.libelle}|${f.devise}`;
        const x = echeances.get(cle) ?? { date, frais: f.libelle, ligne: l.libelle, devise: f.devise, etudiants: 0, centimes: 0 };
        x.etudiants += 1;
        x.centimes += l.resteCentimes;
        echeances.set(cle, x);
      }
    }
    if (dette) { classe.avecDette += 1; total.avecDette += 1; }
    if (retard) { classe.enRetard += 1; total.enRetard += 1; }
  }

  const libelleClasse = (id: number): string => {
    const c = e.classes.find((x) => x.id === id);
    return c ? `${c.code} - ${c.filiere}` : `Classe ${id}`;
  };
  return {
    horizonJours: e.horizonJours,
    fcNonConverti: e.tauxCourant === null && (total.resteFc > 0 || total.retardFc > 0),
    parClasse: [...parClasse.entries()]
      .map(([classeId, c]) => ({ classeId, classe: libelleClasse(classeId), ...presenter(c, e.tauxCourant) }))
      .sort((a, b) => a.classe.localeCompare(b.classe)),
    totaux: presenter(total, e.tauxCourant),
    echeances: [...echeances.values()]
      .sort((a, b) => a.date.localeCompare(b.date) || a.frais.localeCompare(b.frais) || a.ligne.localeCompare(b.ligne))
      .map((x) => ({ date: x.date, frais: x.frais, ligne: x.ligne, devise: x.devise, etudiants: x.etudiants, montant: centimesVersTexte(x.centimes) })),
  };
}