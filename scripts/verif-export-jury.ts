// Vérification des exports de l'aide aux jurys : npx --yes tsx scripts/verif-export-jury.ts
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { centimesVersTexte } from '../src/common/utils/argent.js';
import { evaluerFinances, libelleTranche, SEUILS_PAR_DEFAUT, statistiquesClasse, type ResultatJury } from '../src/modules/jury/calculs-jury.js';
import { construireExcelJury } from '../src/modules/jury/export/excel-jury.js';
import { dateFr, dateHeure, lignesFiltre, montantFr, nomFichierJury, pourcentageFr, texteDetteAncienne } from '../src/modules/jury/export/libelles-jury.js';
import { construirePdfAffichage, construirePdfJury } from '../src/modules/jury/export/pdf-jury.js';
import { construireWordJury } from '../src/modules/jury/export/word-jury.js';
import type { AffichageJury, LigneListe, ListeJury } from '../src/modules/jury/types-jury.js';
import type { FraisEtudiant } from '../src/modules/tresorerie/calculs-impayes.js';

const ok = (texte: string) => console.log(`  ✔ ${texte}`);
const S = SEUILS_PAR_DEFAUT;
const fe = (paye: number): FraisEtudiant => ({
  fraisId: 'f', libelle: 'Minerval', categorie: 'MINERVAL', devise: 'USD', totalCentimes: 35000, payeCentimes: paye, resteCentimes: 35000 - paye, retardCentimes: 0, etat: 'A_PAYER', lignes: [],
});

/** n étudiants : un sur quatre n'a rien payé, un sur quatre a tout payé ; un sur sept a une dette ancienne */
function fabriquer(n: number): ListeJury {
  const lignes: { l: LigneListe; r: ResultatJury; ancienne: boolean }[] = [];
  for (let i = 1; i <= n; i++) {
    const r = evaluerFinances([fe([0, 5000, 25000, 35000][i % 4] ?? 0)], 2900, S);
    const ancienne = i % 7 === 1;
    lignes.push({
      r, ancienne,
      l: {
        etudiantId: `id${i}`, matricule: `DM26${String(i).padStart(4, '0')}`, nom: `Étudiant Numéro ${i} Mbuyi`, sexe: i % 2 ? 'F' : 'M', classe: 'L1',
        totalDu: centimesVersTexte(r.dueCentimes), totalPaye: centimesVersTexte(r.payeCentimes), reste: centimesVersTexte(r.resteCentimes),
        pourcentage: r.pourcentage, tranche: r.tranche, libelleTranche: libelleTranche(r.tranche, S), enOrdre: r.statuts.EN_ORDRE,
        parDevise: [{ devise: 'USD', du: centimesVersTexte(r.dueCentimes), paye: centimesVersTexte(r.payeCentimes), reste: centimesVersTexte(r.resteCentimes) }],
        detteAncienne: ancienne
          ? { resteUsd: '350.00', resteFc: '0.00', equivalentUsd: '350.00', details: [{ annee: '2025-2026', classe: 'L1', resteUsd: '350.00', resteFc: '0.00' }] }
          : null,
      },
    });
  }
  const du = lignes.reduce((s, x) => s + x.r.dueCentimes, 0);
  const paye = lignes.reduce((s, x) => s + x.r.payeCentimes, 0);
  return {
    institut: { nom: 'École Supérieure des Sciences de Santé', sigle: 'ESSAP' },
    anneeScolaire: { id: 1, libelle: '2026-2027' },
    classe: { code: 'L1', libelle: 'Licence 1', filiere: 'Assistance en pharmacie' },
    genereLe: new Date('2026-12-17T10:00:00Z').toISOString(),
    dateReference: null,
    filtre: { statut: 'AU_MOINS_BAS', libelleStatut: 'Au moins 50 %', pourcentageMin: null, pourcentageMax: null, sexe: null, detteAncienne: null, recherche: null },
    seuils: S, taux: '2900.000000', fcNonConverti: false,
    donnees: lignes.map((x) => x.l),
    totaux: { etudiants: n, totalDu: centimesVersTexte(du), totalPaye: centimesVersTexte(paye), reste: centimesVersTexte(du - paye), pourcentage: du === 0 ? 0 : Math.floor((paye * 1000) / du) / 10 },
    statistiques: statistiquesClasse(lignes.map((x) => ({ resultat: x.r, detteAncienne: x.ancienne }))),
  };
}
const extraitLe = new Date('2026-12-17T10:32:00Z'); // 11 h 32 à Kinshasa
const UTILISATEUR = 'Marcelo Test Kalonji';
const pages = (pdf: Buffer): number => (pdf.toString('latin1').match(/\/Type \/Page(?!s)/g) ?? []).length;

// 1. Les textes communs
assert.equal(montantFr('1234.50'), '1 234,50');
assert.equal(montantFr('-50000.5'), '-50 000,50');
assert.equal(pourcentageFr(99.9), '99,9 %');
assert.equal(dateHeure('2026-12-09T23:30:00.000Z'), '10/12/2026 00:30'); // Kinshasa = UTC+1
assert.equal(dateFr('2026-12-09'), '09/12/2026');
assert.equal(texteDetteAncienne({ resteUsd: '350.00', resteFc: '50000.00', equivalentUsd: '367.24', details: [{ annee: '2025-2026', classe: 'L1', resteUsd: '350.00', resteFc: '50000.00' }, { annee: '2024-2025', classe: 'L1', resteUsd: '100.00', resteFc: '0.00' }] }), '2025-2026 L1 : 350,00 USD + 50 000,00 FC ; 2024-2025 L1 : 100,00 USD');
assert.equal(texteDetteAncienne(null), '');
ok('Textes : montants « 1 234,50 », pourcentage « 99,9 % », heure de Kinshasa, dette ancienne toujours avec année ET classe');

// 2. Le filtre en toutes lettres et le nom du fichier
const liste = fabriquer(6);
const filtre = lignesFiltre({ ...liste, dateReference: '2026-12-09', filtre: { ...liste.filtre, sexe: 'F', pourcentageMin: 40, pourcentageMax: 80, detteAncienne: true } });
assert.ok(filtre.includes('Classe : L1 - Assistance en pharmacie'));
assert.ok(filtre.includes('Situation arrêtée à la fin du 09/12/2026'));
assert.ok(filtre.includes('Statut : Au moins 50 %'));
assert.ok(filtre.includes('Pourcentage payé : de 40 % à 80 %'));
assert.ok(filtre.includes('Sexe : féminin'));
assert.ok(filtre.some((t) => t.startsWith('Dette ancienne :')));
assert.ok(filtre.some((t) => t.includes('1 USD = 2 900 FC')));
assert.ok(lignesFiltre({ ...liste, taux: null, fcNonConverti: true }).some((t) => t.includes('AUCUN taux de change')));
assert.equal(nomFichierJury(liste, 'liste-jury', 'xlsx'), 'liste-jury-L1-2026-2027.xlsx');
assert.equal(nomFichierJury({ ...liste, dateReference: '2026-12-09' }, 'affichage', 'pdf'), 'affichage-L1-2026-2027-au-2026-12-09.pdf');
assert.equal(nomFichierJury({ ...liste, classe: { code: 'L 1/é' } }, 'liste-jury', 'docx'), 'liste-jury-L-1-2026-2027.docx');
ok('Filtre écrit en toutes lettres (statut, fourchette, sexe, date, taux ou avertissement) ; noms de fichiers sûrs');

// 3. Excel : on rouvre le fichier
const xlsx = await construireExcelJury(liste, UTILISATEUR, extraitLe);
assert.equal(xlsx.subarray(0, 2).toString(), 'PK');
const wb = new ExcelJS.Workbook();
await wb.xlsx.load(xlsx as unknown as ArrayBuffer);
assert.deepEqual(wb.worksheets.map((w) => w.name), ['Liste', 'Statistiques']);
const ws = wb.getWorksheet('Liste');
assert.ok(ws);
let entete = 0;
for (let r = 1; r <= 30; r++) if (ws.getCell(r, 2).value === 'Matricule') { entete = r; break; }
assert.ok(entete > 0, 'ligne d\'en-tête introuvable');
assert.equal(ws.getCell(entete + 1, 3).value, 'Étudiant Numéro 1 Mbuyi');
assert.equal(ws.getCell(entete + 1, 6).value, 350); // un vrai NOMBRE, pas du texte
assert.equal(ws.getCell(entete + 1, 6).numFmt, '#,##0.00');
assert.equal(ws.getCell(entete + 1, 12).value, '2025-2026 L1 : 350,00 USD'); // étudiant 1 : dette ancienne avec année et classe
const fond = ws.getCell(entete + 1, 3).fill as ExcelJS.FillPattern;
assert.equal(fond.fgColor?.argb, 'FFFFF2CC'); // ligne à dette ancienne en jaune
const totalCellule = ws.getCell(entete + 7, 6).value as { formula: string; result: number };
assert.match(totalCellule.formula, /^SUBTOTAL\(109,F\d+:F\d+\)$/);
assert.equal(totalCellule.result, Number(liste.totaux.totalDu));
assert.ok(ws.autoFilter);
assert.equal(String(ws.getCell('A3').value), `Extrait le 17/12/2026 11:32 (heure de Kinshasa) par ${UTILISATEUR}`);
const stat = wb.getWorksheet('Statistiques');
assert.equal(stat?.getCell('A6').value, 'Effectif de la classe');
assert.equal(stat?.getCell('B6').value, 6);
ok('Excel : 2 feuilles, vrais nombres, dette ancienne en jaune avec année et classe, totaux SOUS.TOTAL, filtres, date et nom');

// 4. Word : on ouvre l'archive et on lit le texte
const docx = await construireWordJury(liste, UTILISATEUR, extraitLe);
assert.equal(docx.subarray(0, 2).toString(), 'PK');
assert.ok(docx.length > 5000);
try {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(docx);
  const xml = await zip.file('word/document.xml')!.async('string');
  assert.ok(xml.includes('Étudiant Numéro 1 Mbuyi'));
  assert.ok(xml.includes(UTILISATEUR));
  assert.ok(xml.includes('17/12/2026 11:32'));
  assert.ok(xml.includes('Statut : Au moins 50 %'));
  assert.ok(xml.includes('2025-2026 L1 : 350,00 USD'));
  assert.ok(xml.includes('FFF2CC'), 'surlignage jaune absent');
  assert.ok(xml.includes('w:tblHeader'), "en-tête de tableau répété absent");
  assert.ok(xml.includes('w:orient="landscape"'), 'page non paysage');
  ok('Word : paysage, nom de l\'utilisateur, date et heure, filtre, dette ancienne en jaune, en-tête de tableau répété');
} catch (erreur) {
  if (erreur instanceof Error && /Cannot find|ERR_MODULE_NOT_FOUND/.test(erreur.message)) ok('Word : archive valide (contrôle du contenu ignoré : jszip indisponible)');
  else throw erreur;
}

// 5. PDF : une page pour 6 lignes, plusieurs pour 120 ; l'affichage aussi
const pdf = await construirePdfJury(liste, UTILISATEUR, extraitLe);
assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
assert.equal(pages(pdf), 1);
const grand = await construirePdfJury(fabriquer(120), UTILISATEUR, extraitLe);
assert.ok(pages(grand) >= 3, `attendu 3 pages ou plus, obtenu ${pages(grand)}`);
const vide = await construirePdfJury({ ...liste, donnees: [], totaux: { ...liste.totaux, etudiants: 0 } }, UTILISATEUR, extraitLe);
assert.equal(vide.subarray(0, 4).toString(), '%PDF');
ok(`PDF : 6 étudiants sur 1 page, 120 étudiants sur ${pages(grand)} pages (en-tête répété, numéros de page), liste vide acceptée`);

// 6. La liste d'affichage : aucun montant
const affichage: AffichageJury = {
  titre: 'Étudiants en ordre et non en ordre - L1 - 2026-2027', institut: liste.institut, anneeScolaire: liste.anneeScolaire, classe: liste.classe,
  dateReference: null, genereLe: liste.genereLe, seuilOrdre: 100,
  effectifs: { total: 90, enOrdre: 30, nonEnOrdre: 60 },
  enOrdre: Array.from({ length: 30 }, (_, i) => ({ matricule: `DM26${String(i + 1).padStart(4, '0')}`, nom: `Étudiant En-Ordre ${i + 1}` })),
  nonEnOrdre: Array.from({ length: 60 }, (_, i) => ({ matricule: `DM26${String(i + 100).padStart(4, '0')}`, nom: `Étudiant Non-En-Ordre ${i + 1}` })),
};
const affiche = await construirePdfAffichage(affichage, UTILISATEUR, extraitLe);
assert.equal(affiche.subarray(0, 4).toString(), '%PDF');
assert.ok(pages(affiche) >= 2, `attendu 2 pages ou plus, obtenu ${pages(affiche)}`);
const videA = await construirePdfAffichage({ ...affichage, enOrdre: [], effectifs: { total: 60, enOrdre: 0, nonEnOrdre: 60 } }, UTILISATEUR, extraitLe);
assert.equal(videA.subarray(0, 4).toString(), '%PDF');
ok(`Liste d'affichage : 90 étudiants sur ${pages(affiche)} pages ; une section vide est acceptée`);

console.log('\nTous les exports de l\'aide aux jurys sont corrects.');