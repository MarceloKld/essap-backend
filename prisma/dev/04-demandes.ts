import type { Client } from './_commun.js';

interface DemandeDemo {
  reference: string;
  nom: string; postnom: string; prenom: string;
  sexe: 'M' | 'F';
  naissance: string;
  telephone: string;
  classe: 'L1' | 'L2';
  type: 'INSCRIPTION' | 'REINSCRIPTION';
  statut: 'EN_ATTENTE' | 'REFUSEE';
  doublon?: 'mukendi' | 'banza';
  matriculeActuel?: string;
  motifRefus?: string;
}

const DEMANDES: DemandeDemo[] = [
  { reference: 'D-DEMO01', nom: 'Lukombe', postnom: 'Tshala', prenom: 'Aimée', sexe: 'F', naissance: '2005-08-12', telephone: '+243800000201', classe: 'L1', type: 'INSCRIPTION', statut: 'EN_ATTENTE' },
  { reference: 'D-DEMO02', nom: 'Kitenge', postnom: 'Ilunga', prenom: 'Joël', sexe: 'M', naissance: '2004-12-03', telephone: '+243800000202', classe: 'L1', type: 'INSCRIPTION', statut: 'EN_ATTENTE' },
  // Même identité que l'étudiante DM260001 : le SGAC verra « doublon possible »
  { reference: 'D-DEMO03', nom: 'Mukendi', postnom: 'Kabeya', prenom: 'Grace', sexe: 'F', naissance: '2004-03-15', telephone: '+243800000203', classe: 'L1', type: 'INSCRIPTION', statut: 'EN_ATTENTE', doublon: 'mukendi' },
  { reference: 'D-DEMO04', nom: 'Mbayo', postnom: 'Kalala', prenom: 'Trésor', sexe: 'M', naissance: '2003-02-27', telephone: '+243800000204', classe: 'L2', type: 'INSCRIPTION', statut: 'REFUSEE', motifRefus: 'Pièces non conformes (démonstration)' },
  // Réinscription d'une étudiante existante (DM260003)
  { reference: 'D-DEMO05', nom: 'Banza', postnom: 'Mwamba', prenom: 'Sarah', sexe: 'F', naissance: '2005-07-21', telephone: '+243800000205', classe: 'L2', type: 'REINSCRIPTION', statut: 'EN_ATTENTE', doublon: 'banza', matriculeActuel: 'DM260003' },
];

/**
 * Étape B5c : demandes d'inscription en ligne de démonstration (institut DEMO-LOCAL).
 * Les références sont FIXES : on peut relancer sans créer de doublons.
 */
export default async function peuplerDemandes(prisma: Client): Promise<void> {
  const institut = await prisma.institut.findUnique({ where: { code: 'DEMO-LOCAL' } });
  if (!institut) return;
  const annee = await prisma.anneeScolaire.findFirst({ where: { institutId: institut.id, estActive: true } });
  const classes = await prisma.classe.findMany({
    where: { institutId: institut.id, code: { in: ['L1', 'L2'] }, filiere: { code: 'AP' } },
  });
  const idClasse = (code: string): number | undefined => classes.find((c) => c.code === code)?.id;
  if (!annee || idClasse('L1') === undefined || idClasse('L2') === undefined) return;

  const mukendi = await prisma.etudiant.findFirst({ where: { institutId: institut.id, matricule: 'DM260001' } });
  const banza = await prisma.etudiant.findFirst({ where: { institutId: institut.id, matricule: 'DM260003' } });

  for (const d of DEMANDES) {
    const doublonId = d.doublon === 'mukendi' ? (mukendi?.id ?? null) : d.doublon === 'banza' ? (banza?.id ?? null) : null;
    await prisma.demandeInscription.upsert({
      where: { reference: d.reference },
      update: {},
      create: {
        reference: d.reference, institutId: institut.id, anneeId: annee.id, classeId: idClasse(d.classe) as number,
        typeDemande: d.type, statut: d.statut,
        nom: d.nom, postnom: d.postnom, prenom: d.prenom, sexe: d.sexe, dateNaissance: new Date(d.naissance),
        lieuNaissance: 'Kinshasa', nationalite: 'Congolaise', etatCivil: 'CELIBATAIRE',
        telephone: d.telephone, adresse: 'Kinshasa (démonstration)',
        dernierDiplome: "Diplôme d'État", anneeObtention: 2024, etablissementOrigine: 'Lycée de démonstration', villePaysOrigine: 'Kinshasa / RDC',
        matriculeActuel: d.matriculeActuel ?? null, doublonEtudiantId: doublonId,
        motifRefus: d.motifRefus ?? null, traiteeLe: d.statut === 'REFUSEE' ? new Date() : null,
      },
    });
  }
  console.log(`  ✔ Demandes d'inscription : ${DEMANDES.length} demandes de démonstration (D-DEMO01 à D-DEMO05).`);
}