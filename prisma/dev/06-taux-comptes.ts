import type { Client } from './_commun.js';

const TAUX = [
  { depuis: '2026-09-01T00:00:00Z', taux: 2800 },
  { depuis: '2026-10-01T00:00:00Z', taux: 2850 },
];

interface CompteDemo {
  banque: string; intitule: string; numero: string; devise: 'USD' | 'FC';
  agence?: string; swift?: string; visible: boolean;
}
const COMPTES: Record<string, CompteDemo[]> = {
  'DEMO-LOCAL': [
    { banque: 'Rawbank', intitule: 'ESSAP - Compte en dollars', numero: '05100-51001-00012345678-90', devise: 'USD', agence: 'Gombe', swift: 'RAWBCDKX', visible: true },
    { banque: 'Equity BCDC', intitule: 'ESSAP - Compte en francs', numero: '00011-22233-44455566677-88', devise: 'FC', visible: false },
  ],
  'DEMO-B': [
    { banque: 'Rawbank', intitule: 'Institut B - Compte en dollars', numero: '05100-51001-00098765432-10', devise: 'USD', agence: 'Limete', swift: 'RAWBCDKX', visible: true },
  ],
};

/** Étape B6b : historique des taux de change et comptes bancaires de démonstration. Idempotent. */
export default async function peuplerTauxComptes(prisma: Client): Promise<void> {
  let taux = 0;
  let comptes = 0;
  for (const codeInstitut of ['DEMO-LOCAL', 'DEMO-B']) {
    const institut = await prisma.institut.findUnique({ where: { code: codeInstitut } });
    if (!institut) continue;

    for (const t of TAUX) {
      const existe = await prisma.tauxChange.findFirst({
        where: { institutId: institut.id, deviseSource: 'USD', deviseCible: 'FC', valideDepuis: new Date(t.depuis) },
      });
      if (existe) continue;
      await prisma.tauxChange.create({
        data: { institutId: institut.id, deviseSource: 'USD', deviseCible: 'FC', taux: t.taux, valideDepuis: new Date(t.depuis) },
      });
      taux++;
    }

    for (const c of COMPTES[codeInstitut] ?? []) {
      const existe = await prisma.compteBancaire.findFirst({
        where: { institutId: institut.id, banque: c.banque, numeroCompte: c.numero },
      });
      if (existe) continue;
      await prisma.compteBancaire.create({
        data: {
          institutId: institut.id, banque: c.banque, intitule: c.intitule, numeroCompte: c.numero, devise: c.devise,
          agence: c.agence ?? null, swift: c.swift ?? null, visibleEtudiants: c.visible,
        },
      });
      comptes++;
    }
  }
  console.log(`  ✔ Finances : ${taux} taux de change et ${comptes} comptes bancaires créés.`);
}