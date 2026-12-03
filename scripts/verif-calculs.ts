// Vérification des calculs de paiement avec des exemples chiffrés : npx --yes tsx scripts/verif-calculs.ts
import assert from 'node:assert/strict';
import { convertirCentimes } from '../src/common/utils/argent.js';
import { calculerSituation, dateDuJour, lignesDuFrais, type TrancheArbre } from '../src/modules/paiements/calculs-paiement.js';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const ok = (texte: string) => console.log(`  ✔ ${texte}`);

// Minerval L3 : 400 $ = Tranche 1 (200 $) + Tranche 2 (200 $ en 2 versements de 100 $)
const planL3: TrancheArbre[] = [
  { id: 't1', numero: 1, libelle: 'Tranche 1', montantCentimes: 20000, echeanceLe: d('2026-12-31'), sousTranches: [] },
  {
    id: 't2', numero: 2, libelle: 'Tranche 2', montantCentimes: 20000, echeanceLe: d('2027-03-31'),
    sousTranches: [
      { id: 's1', numero: 1, libelle: 'Versement 1', montantCentimes: 10000, echeanceLe: d('2027-02-15') },
      { id: 's2', numero: 2, libelle: 'Versement 2', montantCentimes: 10000, echeanceLe: d('2027-03-31') },
    ],
  },
];
const lignes = lignesDuFrais(40000, planL3);

// 1. Découpage en lignes à payer
assert.deepEqual(lignes.map((l) => l.libelle), ['Tranche 1', 'Tranche 2 - Versement 1', 'Tranche 2 - Versement 2']);
ok('Le plan est découpé en 3 lignes à payer (la sous-tranche remplace sa tranche)');

// 2. 250 $ payés, avant toute échéance de la 2e tranche
let s = calculerSituation(lignes, 25000, 0, d('2027-01-10'));
assert.deepEqual(s.lignes.map((l) => l.etat), ['SOLDEE', 'PARTIELLE', 'A_PAYER']);
assert.equal(s.lignes[1]?.payeCentimes, 5000);
assert.equal(s.resteCentimes, 15000);
assert.equal(s.retardCentimes, 0);
assert.equal(s.etat, 'PARTIELLE');
ok('250 $ payés : tranche 1 soldée, versement 1 payé à moitié, reste 150 $, aucun retard');

// 3. Même frais le 1er mars 2027 avec 200 $ payés : le versement 1 (fin le 15 février) est en retard
s = calculerSituation(lignes, 20000, 0, d('2027-03-01'));
assert.equal(s.lignes[1]?.etat, 'EN_RETARD');
assert.equal(s.lignes[1]?.joursRetard, 14);
assert.equal(s.lignes[2]?.etat, 'A_PAYER');
assert.equal(s.retardCentimes, 10000);
assert.equal(s.etat, 'EN_RETARD');
ok('1er mars : le versement 1 a 14 jours de retard (100 $), le versement 2 est à venir');

// 4. Un paiement en attente « réserve » son montant sans réduire la dette réelle
s = calculerSituation(lignes, 25000, 10000, d('2027-01-10'));
assert.equal(s.resteCentimes, 15000);
assert.equal(s.disponibleCentimes, 5000);
ok('100 $ en attente : la dette reste 150 $, mais on ne peut plus enregistrer que 50 $');

// 5. Frais sans plan de tranches
s = calculerSituation(lignesDuFrais(5000, []), 2000, 0, d('2027-01-10'));
assert.equal(s.lignes.length, 1);
assert.equal(s.resteCentimes, 3000);
assert.equal(s.etat, 'PARTIELLE');
ok('Frais de 50 $ sans plan : 20 $ payés, reste 30 $');

// 6. Frais soldé, et trop-perçu détecté
s = calculerSituation(lignes, 40000, 0, d('2027-04-10'));
assert.equal(s.etat, 'SOLDEE');
assert.equal(s.retardCentimes, 0);
s = calculerSituation(lignes, 45000, 0, d('2027-04-10'));
assert.equal(s.excedentCentimes, 5000);
assert.equal(s.resteCentimes, 0);
ok('Frais soldé : plus de reste ni de retard ; un trop-perçu de 50 $ est détecté');

// 7. Conversions (le taux est le nombre de FC pour 1 USD)
assert.equal(convertirCentimes(10000, 'USD', 'FC', 2900), 29_000_000);
assert.equal(convertirCentimes(14_500_000, 'FC', 'USD', 2900), 5000);
assert.equal(convertirCentimes(100_000, 'FC', 'USD', 2900), 34);
ok('100 $ = 290 000 FC ; 145 000 FC = 50 $ ; 1 000 FC = 0,34 $ (arrondi au centime)');

// 8. La date du jour est celle de Kinshasa, pas celle du serveur
assert.equal(dateDuJour(new Date('2026-12-03T23:30:00Z')).toISOString(), '2026-12-04T00:00:00.000Z');
assert.equal(dateDuJour(new Date('2026-12-03T10:00:00Z')).toISOString(), '2026-12-03T00:00:00.000Z');
ok('23 h 30 UTC le 3 décembre = déjà le 4 décembre à Kinshasa');

console.log('\nTous les calculs sont corrects.');