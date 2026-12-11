// Vérification du calcul des impayés et des échéances : npx --yes tsx scripts/verif-tresorerie.ts
import assert from 'node:assert/strict';
import type { TrancheArbre } from '../src/modules/paiements/calculs-paiement.js';
import { calculerImpayes, type EntreeImpayes, type FraisImpayes } from '../src/modules/tresorerie/calculs-impayes.js';

const ok = (texte: string) => console.log(`  ✔ ${texte}`);
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const tr = (id: string, numero: number, libelle: string, centimes: number, fin: string): TrancheArbre => ({
  id, numero, libelle, montantCentimes: centimes, echeanceLe: d(fin), sousTranches: [],
});

// Deux classes d'une même filière (10)
const classes = [{ id: 1, code: 'L1', filiere: 'Assistance en pharmacie' }, { id: 2, code: 'L2', filiere: 'Assistance en pharmacie' }];
const frais: FraisImpayes[] = [
  { id: 'insc', libelle: "Frais d'inscription", devise: 'USD', categorie: 'INSCRIPTION', classeId: null, filiereId: null, totalCentimes: 5000, tranches: [] },
  { id: 'rein', libelle: 'Frais de réinscription', devise: 'USD', categorie: 'REINSCRIPTION', classeId: null, filiereId: null, totalCentimes: 3000, tranches: [] },
  {
    id: 'min1', libelle: 'Minerval L1', devise: 'USD', categorie: 'MINERVAL', classeId: 1, filiereId: 10, totalCentimes: 30000,
    tranches: [tr('a', 1, 'Tranche 1', 10000, '2026-11-30'), tr('b', 2, 'Tranche 2', 10000, '2026-12-15'), tr('c', 3, 'Tranche 3', 10000, '2027-03-31')],
  },
  { id: 'min2', libelle: 'Minerval L2', devise: 'USD', categorie: 'MINERVAL', classeId: 2, filiereId: 10, totalCentimes: 35000, tranches: [] },
  { id: 'stage', libelle: 'Stage L2', devise: 'FC', categorie: 'STAGE', classeId: 2, filiereId: 10, totalCentimes: 29_000_000, tranches: [] }, // 290 000 FC = 100 USD à 2 900
];
const inscriptions: EntreeImpayes['inscriptions'] = [
  { etudiantId: 's1', type: 'INSCRIPTION', classeId: 1, filiereId: 10 },
  { etudiantId: 's2', type: 'INSCRIPTION', classeId: 1, filiereId: 10 },
  { etudiantId: 's3', type: 'REINSCRIPTION', classeId: 2, filiereId: 10 },
  { etudiantId: 's4', type: 'IMPORTE', classeId: 2, filiereId: 10 },
];
const paye = new Map<string, number>([
  ['s1|insc', 5000], ['s2|insc', 5000], ['s1|min1', 10000], // s1 a payé sa 1re tranche ; s2 n'a rien payé du minerval
  ['s3|rein', 3000], ['s3|min2', 35000], // s3 doit seulement son stage (en FC)
  ['s4|min2', 10000], ['s4|stage', 29_000_000], // s4 (repris) doit 250 USD de minerval
]);
const entree = (jour: string, taux: number | null = 2900, horizon = 30): EntreeImpayes => ({
  inscriptions, classes, frais, payeValide: paye, aujourdhui: d(jour), horizonJours: horizon, tauxCourant: taux,
});
const classe = (r: ReturnType<typeof calculerImpayes>, code: string) => {
  const c = r.parClasse.find((x) => x.classe.startsWith(code));
  assert.ok(c, `classe ${code} absente`);
  return c;
};

// 1. Au 10 décembre 2026 : par classe
const r = calculerImpayes(entree('2026-12-10'));
const l1 = classe(r, 'L1');
assert.deepEqual([l1.etudiants, l1.etudiantsAvecDette, l1.etudiantsEnRetard], [2, 2, 1]);
assert.deepEqual([l1.resteUsd, l1.retardUsd, l1.resteFc], ['500.00', '100.00', '0.00']);
const l2 = classe(r, 'L2');
assert.deepEqual([l2.etudiants, l2.etudiantsAvecDette, l2.etudiantsEnRetard], [2, 2, 0]);
assert.deepEqual([l2.resteUsd, l2.resteFc, l2.resteEquivalentUsd, l2.retardUsd], ['250.00', '290000.00', '350.00', '0.00']);
ok('L1 : 2 étudiants avec dette (500 $), 1 en retard (100 $) ; L2 : 250 $ et 290 000 FC (= 350 $), aucun retard');

// 2. Les frais d'entrée : jamais de réinscription pour un nouveau, jamais d'inscription pour un réinscrit, rien pour un repris
assert.equal(l1.resteUsd, '500.00'); // 200 + 300 : si la réinscription (30 $) était comptée, on aurait 560
assert.equal(l2.resteUsd, '250.00'); // s3 ne doit pas l'inscription (50 $), s4 (repris) ne doit rien à l'entrée
ok("Frais d'entrée : le nouveau ne doit pas la réinscription, le réinscrit pas l'inscription, le repris aucun des deux");

// 3. Totaux
assert.deepEqual([r.totaux.etudiants, r.totaux.etudiantsAvecDette, r.totaux.etudiantsEnRetard], [4, 4, 1]);
assert.deepEqual([r.totaux.resteUsd, r.totaux.resteFc, r.totaux.resteEquivalentUsd], ['750.00', '290000.00', '850.00']);
assert.deepEqual([r.totaux.retardUsd, r.totaux.retardEquivalentUsd], ['100.00', '100.00']);
assert.equal(r.fcNonConverti, false);
ok('Totaux : 4 étudiants, 750 $ + 290 000 FC dus, soit 850 $ en équivalent USD, 100 $ en retard');

// 4. Échéances à 30 jours : la tranche 2 (15 décembre) de 2 étudiants ; la tranche 1 est déjà en retard, la tranche 3 est trop loin
assert.equal(r.echeances.length, 1);
assert.deepEqual(r.echeances[0], { date: '2026-12-15', frais: 'Minerval L1', ligne: 'Tranche 2', devise: 'USD', etudiants: 2, montant: '200.00' });
ok('Échéances à 30 jours : seule la tranche 2 (15/12), 2 étudiants, 200 $ ; la tranche 1 est en retard, la 3 trop loin');

// 5. Horizon de 120 jours : la tranche 3 apparaît, dans l'ordre des dates
const longue = calculerImpayes(entree('2026-12-10', 2900, 120));
assert.deepEqual(longue.echeances.map((x) => [x.date, x.ligne, x.montant]), [['2026-12-15', 'Tranche 2', '200.00'], ['2027-03-31', 'Tranche 3', '200.00']]);
ok('Horizon de 120 jours : les tranches 2 et 3, triées par date');

// 6. Le jour même de la date de fin, ce n'est PAS encore un retard
const jourJ = calculerImpayes(entree('2026-12-15'));
assert.equal(classe(jourJ, 'L1').retardUsd, '100.00'); // seulement la tranche 1 de s2
assert.equal(classe(jourJ, 'L1').etudiantsEnRetard, 1);
assert.equal(jourJ.echeances[0]?.date, '2026-12-15');
assert.equal(jourJ.echeances[0]?.montant, '200.00');
ok("Le 15 décembre (jour de la date de fin) : pas de retard, la tranche 2 est « à payer aujourd'hui »");

// 7. Le lendemain, le retard commence
const lendemain = calculerImpayes(entree('2026-12-16'));
assert.deepEqual([classe(lendemain, 'L1').retardUsd, classe(lendemain, 'L1').etudiantsEnRetard], ['300.00', 2]);
assert.equal(lendemain.echeances.length, 0);
ok('Le 16 décembre : 300 $ en retard (s1 : 100, s2 : 200), 2 étudiants en retard, plus aucune échéance proche');

// 8. Sans taux de change : les FC ne sont pas convertis, et on le signale
const sansTaux = calculerImpayes(entree('2026-12-10', null));
assert.equal(classe(sansTaux, 'L2').resteEquivalentUsd, '250.00');
assert.equal(sansTaux.totaux.resteEquivalentUsd, '750.00');
assert.equal(sansTaux.fcNonConverti, true);
ok("Sans taux : les 290 000 FC ne sont pas comptés dans l'équivalent USD, et fcNonConverti passe à true");

// 9. Aucun inscrit
const vide = calculerImpayes({ ...entree('2026-12-10'), inscriptions: [] });
assert.equal(vide.parClasse.length, 0);
assert.equal(vide.totaux.etudiants, 0);
assert.equal(vide.totaux.resteEquivalentUsd, '0.00');
assert.equal(vide.echeances.length, 0);
ok('Aucun inscrit : tout à zéro');

console.log('\nTous les calculs des impayés sont corrects.');