import type { Client } from './_commun.js';

interface SousLigne { libelle: string; montant: number; debut?: string; fin?: string }
interface Ligne extends SousLigne { sous?: SousLigne[] }
interface FraisDemo {
  categorie: string; libelle: string; total: number; devise: 'USD' | 'FC';
  classe?: 'L1' | 'L2' | 'L3'; plan?: Ligne[];
}

const FRAIS: FraisDemo[] = [
  { categorie: 'INSCRIPTION', libelle: "Frais d'inscription", total: 50, devise: 'USD' },
  { categorie: 'REINSCRIPTION', libelle: 'Frais de réinscription', total: 30, devise: 'USD' },
  {
    categorie: 'MINERVAL', libelle: 'Minerval L1', total: 300, devise: 'USD', classe: 'L1',
    plan: [
      { libelle: 'Tranche 1', montant: 100, debut: '2026-10-01', fin: '2026-11-30' },
      { libelle: 'Tranche 2', montant: 100, debut: '2026-12-01', fin: '2027-02-28' },
      { libelle: 'Tranche 3', montant: 100, debut: '2027-03-01', fin: '2027-05-31' },
    ],
  },
  {
    categorie: 'MINERVAL', libelle: 'Minerval L2', total: 350, devise: 'USD', classe: 'L2',
    plan: [
      { libelle: 'Tranche 1', montant: 150, debut: '2026-10-01', fin: '2026-11-30' },
      { libelle: 'Tranche 2', montant: 100, debut: '2026-12-01', fin: '2027-02-28' },
      { libelle: 'Tranche 3', montant: 100, debut: '2027-03-01', fin: '2027-05-31' },
    ],
  },
  {
    categorie: 'MINERVAL', libelle: 'Minerval L3', total: 400, devise: 'USD', classe: 'L3',
    plan: [
      { libelle: 'Tranche 1', montant: 200, debut: '2026-10-01', fin: '2026-12-31' },
      {
        libelle: 'Tranche 2', montant: 200, debut: '2027-01-01', fin: '2027-03-31',
        sous: [
          { libelle: 'Versement 1', montant: 100, fin: '2027-02-15' },
          { libelle: 'Versement 2', montant: 100, fin: '2027-03-31' },
        ],
      },
    ],
  },
  { categorie: 'STAGE', libelle: 'Frais de stage', total: 60, devise: 'USD', classe: 'L3' },
  { categorie: 'TFC', libelle: 'Frais de TFC', total: 80, devise: 'USD', classe: 'L3' },
  { categorie: 'LABO', libelle: 'Frais de laboratoire', total: 40, devise: 'USD' },
  { categorie: 'INTERNET', libelle: 'Frais internet', total: 20000, devise: 'FC' },
  { categorie: 'CARTE', libelle: "Carte d'étudiant", total: 5, devise: 'USD' },
];

const date = (texte?: string): Date | null => (texte ? new Date(texte) : null);

/** Étape B6a : frais, tranches et sous-tranches de démonstration (année active de chaque institut démo). Idempotent. */
export default async function peuplerFrais(prisma: Client): Promise<void> {
  const categories = new Map((await prisma.categorieFrais.findMany()).map((c) => [c.code, c.id]));
  let crees = 0;

  for (const codeInstitut of ['DEMO-LOCAL', 'DEMO-B']) {
    const institut = await prisma.institut.findUnique({ where: { code: codeInstitut } });
    if (!institut) continue;
    const annee = await prisma.anneeScolaire.findFirst({ where: { institutId: institut.id, estActive: true } });
    if (!annee) continue;
    const classes = await prisma.classe.findMany({ where: { institutId: institut.id, filiere: { code: 'AP' } } });

    for (const f of FRAIS) {
      const categorieId = categories.get(f.categorie);
      const classe = f.classe ? classes.find((c) => c.code === f.classe) : undefined;
      if (!categorieId || (f.classe && !classe)) continue;

      const existe = await prisma.frais.findFirst({
        where: { institutId: institut.id, anneeId: annee.id, categorieId, libelle: f.libelle, classeId: classe?.id ?? null },
      });
      if (existe) continue;

      const frais = await prisma.frais.create({
        data: {
          institutId: institut.id, anneeId: annee.id, categorieId, libelle: f.libelle, montantTotal: f.total, devise: f.devise,
          classeId: classe?.id ?? null, filiereId: classe?.filiereId ?? null,
        },
      });
      for (const [i, t] of (f.plan ?? []).entries()) {
        const racine = await prisma.tranche.create({
          data: { fraisId: frais.id, numero: i + 1, libelle: t.libelle, montant: t.montant, debutLe: date(t.debut), echeanceLe: date(t.fin) },
        });
        for (const [j, s] of (t.sous ?? []).entries()) {
          await prisma.tranche.create({
            data: {
              fraisId: frais.id, parentId: racine.id, numero: j + 1, libelle: s.libelle, montant: s.montant,
              debutLe: date(s.debut), echeanceLe: date(s.fin),
            },
          });
        }
      }
      crees++;
    }
  }
  console.log(`  ✔ Frais : ${crees} frais créés (USD et FC, plans de tranches et sous-tranches).`);
}