import type { Client } from './_commun.js';

interface FraisPasse {
  categorie: string;
  libelle: string;
  total: number;
  classe?: 'L1';
  plan?: { libelle: string; montant: number; fin: string }[];
}

// Année passée clôturée : tout y est volontairement IMPAYÉ, pour tester les dettes.
const FRAIS_PASSES: FraisPasse[] = [
  { categorie: 'INSCRIPTION', libelle: "Frais d'inscription", total: 50 },
  { categorie: 'REINSCRIPTION', libelle: 'Frais de réinscription', total: 30 },
  {
    categorie: 'MINERVAL', libelle: 'Minerval L1', total: 300, classe: 'L1',
    plan: [
      { libelle: 'Tranche 1', montant: 100, fin: '2025-12-15' },
      { libelle: 'Tranche 2', montant: 100, fin: '2026-03-15' },
      { libelle: 'Tranche 3', montant: 100, fin: '2026-06-15' },
    ],
  },
];

/**
 * Étape B7a : une année passée clôturée (2025-2026) avec des dettes, pour DEMO-LOCAL. Idempotent.
 *  - DM250901 : repris en L1 en 2025-2026, n'a rien payé (dette : 300 USD, tout en retard)
 *  - DM250902 : inscrit en L1 en 2025-2026 (rien payé), PUIS réinscrit en L2 en 2026-2027 (rien payé non plus)
 */
export default async function peuplerDettesAnterieures(prisma: Client): Promise<void> {
  const institut = await prisma.institut.findUnique({ where: { code: 'DEMO-LOCAL' } });
  if (!institut) return;
  const active = await prisma.anneeScolaire.findFirst({ where: { institutId: institut.id, estActive: true } });
  const classes = await prisma.classe.findMany({ where: { institutId: institut.id, filiere: { code: 'AP' } } });
  const l1 = classes.find((c) => c.code === 'L1');
  const l2 = classes.find((c) => c.code === 'L2');
  if (!active || !l1 || !l2) return;
  const categories = new Map((await prisma.categorieFrais.findMany()).map((c) => [c.code, c.id]));

  const passee = await prisma.anneeScolaire.upsert({
    where: { institutId_libelle: { institutId: institut.id, libelle: '2025-2026' } },
    update: {},
    create: {
      institutId: institut.id, libelle: '2025-2026', dateDebut: new Date('2025-10-01'), dateFin: new Date('2026-07-31'),
      estActive: false, estCloturee: true, clotureLe: new Date('2026-08-15T00:00:00Z'),
    },
  });

  let fraisCrees = 0;
  for (const f of FRAIS_PASSES) {
    const categorieId = categories.get(f.categorie);
    if (!categorieId) continue;
    const existe = await prisma.frais.findFirst({
      where: { institutId: institut.id, anneeId: passee.id, categorieId, libelle: f.libelle, classeId: f.classe ? l1.id : null },
    });
    if (existe) continue;
    const frais = await prisma.frais.create({
      data: {
        institutId: institut.id, anneeId: passee.id, categorieId, libelle: f.libelle, montantTotal: f.total, devise: 'USD',
        classeId: f.classe ? l1.id : null, filiereId: f.classe ? l1.filiereId : null,
      },
    });
    for (const [i, t] of (f.plan ?? []).entries()) {
      await prisma.tranche.create({ data: { fraisId: frais.id, numero: i + 1, libelle: t.libelle, montant: t.montant, echeanceLe: new Date(t.fin) } });
    }
    fraisCrees++;
  }

  const donnees = [
    { matricule: 'DM250901', nom: 'Abondji', postnom: 'Kasongo', prenom: 'Fabrice', sexe: 'M' as const, naissance: '2001-05-14', importe: true },
    { matricule: 'DM250902', nom: 'Lufungula', postnom: 'Mbuyi', prenom: 'Odette', sexe: 'F' as const, naissance: '2002-09-30', importe: false },
  ];
  const ids = new Map<string, string>();
  for (const d of donnees) {
    const e = await prisma.etudiant.upsert({
      where: { matricule: d.matricule },
      update: {},
      create: {
        institutId: institut.id, matricule: d.matricule, nom: d.nom, postnom: d.postnom, prenom: d.prenom, sexe: d.sexe,
        dateNaissance: new Date(d.naissance), nationalite: 'Congolaise', statut: 'INSCRIT', estImporte: d.importe,
      },
    });
    ids.set(d.matricule, e.id);
  }

  const inscrire = async (matricule: string, anneeId: number, classeId: number, type: 'INSCRIPTION' | 'REINSCRIPTION' | 'IMPORTE', decision?: 'PASSAGE') => {
    const etudiantId = ids.get(matricule) as string;
    await prisma.inscription.upsert({
      where: { etudiantId_anneeId: { etudiantId, anneeId } },
      update: {},
      create: { etudiantId, anneeId, classeId, institutId: institut.id, type, ...(decision ? { decision } : {}) },
    });
  };
  await inscrire('DM250901', passee.id, l1.id, 'IMPORTE');
  await inscrire('DM250902', passee.id, l1.id, 'INSCRIPTION');
  await inscrire('DM250902', active.id, l2.id, 'REINSCRIPTION', 'PASSAGE');

  console.log(`  ✔ Dettes antérieures : année 2025-2026 (clôturée), ${fraisCrees} frais, étudiants DM250901 et DM250902.`);
}