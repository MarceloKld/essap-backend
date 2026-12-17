// Vérification du logo dans les exports de l'aide aux jurys : npx --yes tsx scripts/verif-logo-jury.ts
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import { centimesVersTexte } from '../src/common/utils/argent.js';
import { evaluerFinances, libelleTranche, SEUILS_PAR_DEFAUT, statistiquesClasse } from '../src/modules/jury/calculs-jury.js';
import { construireExcelJury } from '../src/modules/jury/export/excel-jury.js';
import { tailleLogo, type LogoInstitut } from '../src/modules/jury/export/logo.js';
import { construirePdfAffichage, construirePdfJury } from '../src/modules/jury/export/pdf-jury.js';
import { construireWordJury } from '../src/modules/jury/export/word-jury.js';
import type { AffichageJury, ListeJury } from '../src/modules/jury/types-jury.js';
import type { FraisEtudiant } from '../src/modules/tresorerie/calculs-impayes.js';

const ok = (texte: string) => console.log(`  ✔ ${texte}`);
const S = SEUILS_PAR_DEFAUT;
const fe = (paye: number): FraisEtudiant => ({
  fraisId: 'f', libelle: 'Minerval', categorie: 'MINERVAL', devise: 'USD', totalCentimes: 35000, payeCentimes: paye, resteCentimes: 35000 - paye, retardCentimes: 0, etat: 'A_PAYER', lignes: [],
});
const resultats = [0, 17500, 35000].map((p) => evaluerFinances([fe(p)], 2900, S));
const donnees = resultats.map((r, i) => ({
  etudiantId: `id${i}`, matricule: `DM26000${i + 1}`, nom: `Étudiant ${i + 1}`, sexe: 'F', classe: 'L1',
  totalDu: centimesVersTexte(r.dueCentimes), totalPaye: centimesVersTexte(r.payeCentimes), reste: centimesVersTexte(r.resteCentimes),
  pourcentage: r.pourcentage, tranche: r.tranche, libelleTranche: libelleTranche(r.tranche, S), enOrdre: r.statuts.EN_ORDRE,
  parDevise: [{ devise: 'USD' as const, du: centimesVersTexte(r.dueCentimes), paye: centimesVersTexte(r.payeCentimes), reste: centimesVersTexte(r.resteCentimes) }],
  detteAncienne: null,
}));
const du = resultats.reduce((s, r) => s + r.dueCentimes, 0);
const paye = resultats.reduce((s, r) => s + r.payeCentimes, 0);
const liste: ListeJury = {
  institut: { nom: 'École Supérieure des Sciences de Santé', sigle: 'ESSAP' }, anneeScolaire: { id: 1, libelle: '2026-2027' },
  classe: { code: 'L1', libelle: 'Licence 1', filiere: 'Assistance en pharmacie' }, genereLe: new Date('2026-12-17T10:00:00Z').toISOString(), dateReference: null,
  filtre: { statut: null, libelleStatut: null, pourcentageMin: null, pourcentageMax: null, sexe: null, detteAncienne: null, recherche: null },
  seuils: S, taux: '2900.000000', fcNonConverti: false, donnees,
  totaux: { etudiants: 3, totalDu: centimesVersTexte(du), totalPaye: centimesVersTexte(paye), reste: centimesVersTexte(du - paye), pourcentage: Math.floor((paye * 1000) / du) / 10 },
  statistiques: statistiquesClasse(resultats.map((r) => ({ resultat: r, detteAncienne: false }))),
};
const affichage: AffichageJury = {
  titre: 'Étudiants en ordre et non en ordre - L1 - 2026-2027', institut: liste.institut, anneeScolaire: liste.anneeScolaire, classe: liste.classe,
  dateReference: null, genereLe: liste.genereLe, seuilOrdre: 100, effectifs: { total: 3, enOrdre: 1, nonEnOrdre: 2 },
  enOrdre: [{ matricule: 'DM260003', nom: 'Étudiant 3' }], nonEnOrdre: [{ matricule: 'DM260001', nom: 'Étudiant 1' }, { matricule: 'DM260002', nom: 'Étudiant 2' }],
};
const png = await sharp({ create: { width: 200, height: 100, channels: 4, background: { r: 31, g: 58, b: 95, alpha: 1 } } }).png().toBuffer();
const logo: LogoInstitut = { png, largeur: 200, hauteur: 100 };
const extraitLe = new Date('2026-12-17T10:32:00Z');
const U = 'Marcelo Test';
const contientImage = (pdf: Buffer): boolean => pdf.toString('latin1').includes('/Subtype /Image');

// 1. Dimensions : le logo n'est jamais déformé
assert.deepEqual(tailleLogo(logo, 86, 62), { largeur: 86, hauteur: 43 });
assert.deepEqual(tailleLogo({ largeur: 100, hauteur: 200 }, 86, 62), { largeur: 31, hauteur: 62 });
ok('Taille du logo : 200x100 dans 86x62 donne 86x43 ; un logo haut reste proportionné (31x62)');

// 2. Excel
const avec = new ExcelJS.Workbook();
await avec.xlsx.load((await construireExcelJury(liste, U, extraitLe, logo)) as unknown as ArrayBuffer);
const wsAvec = avec.getWorksheet('Liste');
assert.ok(wsAvec);
assert.equal(wsAvec.getImages().length, 1);
assert.match(String(wsAvec.getCell('C1').value), /ESSAP/);
assert.equal(wsAvec.getCell('A1').value, null);
assert.match(String(wsAvec.getCell('C4').value), /Classe : L1/);
assert.equal((wsAvec.views[0] as { ySplit?: number }).ySplit, 6);
assert.equal(wsAvec.getCell(6, 2).value, 'Matricule');
assert.equal(wsAvec.getCell(7, 3).value, 'Étudiant 1');
const sans = new ExcelJS.Workbook();
await sans.xlsx.load((await construireExcelJury(liste, U, extraitLe)) as unknown as ArrayBuffer);
const wsSans = sans.getWorksheet('Liste');
assert.ok(wsSans);
assert.equal(wsSans.getImages().length, 0);
assert.match(String(wsSans.getCell('A1').value), /ESSAP/);
assert.equal(wsSans.getCell(6, 2).value, 'Matricule');
ok('Excel : avec logo, 1 image et le texte commence en colonne C ; sans logo, aucune image et le texte reste en A ; 6 lignes figées');

// 3. Word
const docxAvec = await construireWordJury(liste, U, extraitLe, logo);
const docxSans = await construireWordJury(liste, U, extraitLe);
assert.equal(docxAvec.subarray(0, 2).toString(), 'PK');
try {
  const JSZip = (await import('jszip')).default;
  const media = async (b: Buffer): Promise<string[]> => Object.keys((await JSZip.loadAsync(b)).files).filter((n) => n.startsWith('word/media/'));
  assert.ok((await media(docxAvec)).length >= 1, 'image absente du Word');
  assert.equal((await media(docxSans)).length, 0);
  ok('Word : avec logo, une image est dans le document ; sans logo, aucune');
} catch (erreur) {
  if (erreur instanceof Error && /Cannot find|ERR_MODULE_NOT_FOUND/.test(erreur.message)) ok('Word : archives valides (contrôle de l\'image ignoré : jszip indisponible)');
  else throw erreur;
}

// 4. PDF de la liste et PDF d'affichage
assert.equal(contientImage(await construirePdfJury(liste, U, extraitLe, logo)), true);
assert.equal(contientImage(await construirePdfJury(liste, U, extraitLe)), false);
assert.equal(contientImage(await construirePdfAffichage(affichage, U, extraitLe, logo)), true);
assert.equal(contientImage(await construirePdfAffichage(affichage, U, extraitLe)), false);
ok('PDF de la liste et PDF d\'affichage : le logo y est quand il est fourni, et seulement alors');

console.log('\nLe logo est correctement intégré aux quatre exports.');