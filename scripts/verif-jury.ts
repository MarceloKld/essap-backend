// Vérification des calculs de l'aide aux jurys : npx --yes tsx scripts/verif-jury.ts
import assert from 'node:assert/strict';
import type { FraisEtudiant } from '../src/modules/tresorerie/calculs-impayes.js';
import {
  evaluerFinances, financier, libelleStatut, libelleTranche, SEUILS_PAR_DEFAUT, statistiquesClasse, validerSeuils, type Seuils,
} from '../src/modules/jury/calculs-jury.js';

const ok = (texte: string) => console.log(`  ✔ ${texte}`);
const fe = (devise: 'USD' | 'FC', total: number, paye: number, libelle = 'Frais'): FraisEtudiant => ({
  fraisId: libelle, libelle, categorie: 'MINERVAL', devise, totalCentimes: total, payeCentimes: paye, resteCentimes: total - paye, retardCentimes: 0, etat: 'A_PAYER', lignes: [],
});
const S = SEUILS_PAR_DEFAUT;
const eval1 = (paye: number) => evaluerFinances([fe('USD', 30000, paye)], 2900, S); // un minerval de 300 USD

// 1. Les six cas autour des seuils (300 USD dus)
const a = eval1(30000);
assert.deepEqual([a.pourcentage, a.tranche, a.statuts.EN_ORDRE, a.statuts.NON_EN_ORDRE, a.statuts.AU_MOINS_HAUT], [100, 'EN_ORDRE', true, false, true]);
const b = eval1(15000);
assert.deepEqual([b.pourcentage, b.tranche, b.statuts.AU_MOINS_BAS, b.statuts.MOINS_BAS, b.statuts.AU_MOINS_MOYEN], [50, 'BAS_A_MOYEN', true, false, false]);
const c = eval1(0);
assert.deepEqual([c.pourcentage, c.tranche, c.statuts.AUCUN, c.statuts.MOINS_BAS, c.statuts.AU_MOINS_BAS], [0, 'AUCUN_PAIEMENT', true, true, false]);
const d = eval1(27000);
assert.deepEqual([d.pourcentage, d.tranche, d.statuts.AU_MOINS_HAUT, d.statuts.EN_ORDRE], [90, 'HAUT_A_ORDRE', true, false]);
const e = eval1(24000);
assert.deepEqual([e.pourcentage, e.tranche, e.statuts.AU_MOINS_MOYEN, e.statuts.AU_MOINS_HAUT], [80, 'MOYEN_A_HAUT', true, false]);
ok('100 %, 50 %, 0 %, 90 %, 80 % : chaque seuil est atteint EXACTEMENT (50 % est « au moins 50 % » et PAS « moins de 50 % »)');

// 2. Pas d'arrondi qui triche : 299,99 sur 300 n'est pas « en ordre »
const f = eval1(29999);
assert.deepEqual([f.pourcentage, f.statuts.EN_ORDRE, f.statuts.NON_EN_ORDRE, f.tranche], [99.9, false, true, 'HAUT_A_ORDRE']);
const g49 = eval1(14999);
assert.deepEqual([g49.pourcentage, g49.statuts.AU_MOINS_BAS, g49.statuts.MOINS_BAS], [49.9, false, true]);
ok('99,99 % s\'affiche 99,9 % et reste « non en ordre » ; 49,99 % n\'est pas « au moins 50 % »');

// 3. Deux devises : 300 USD (150 payés) + 290 000 FC (= 100 USD à 2 900, rien payé)
const mixte = evaluerFinances([fe('USD', 30000, 15000, 'Minerval'), fe('FC', 29_000_000, 0, 'Stage')], 2900, S);
assert.deepEqual([mixte.dueCentimes, mixte.payeCentimes, mixte.resteCentimes, mixte.pourcentage], [40000, 15000, 25000, 37.5]);
assert.equal(mixte.parDevise[1]?.du, 29_000_000);
assert.equal(mixte.fcNonConverti, false);
ok('Frais en USD et en FC : 400 $ dus, 150 $ payés, reste 250 $, 37,5 %');

// 4. Sans taux de change : les FC ne sont pas comptés, et on le signale
const sansTaux = evaluerFinances([fe('USD', 30000, 15000), fe('FC', 29_000_000, 0)], null, S);
assert.deepEqual([sansTaux.dueCentimes, sansTaux.pourcentage, sansTaux.fcNonConverti], [30000, 50, true]);
ok('Sans taux : les FC sont exclus du total et fcNonConverti passe à true');

// 5. Aucun frais à payer : en ordre
const rien = evaluerFinances([], 2900, S);
assert.deepEqual([rien.sansFrais, rien.pourcentage, rien.statuts.EN_ORDRE, rien.statuts.AUCUN, rien.statuts.MOINS_BAS, rien.tranche], [true, 100, true, false, false, 'EN_ORDRE']);
ok('Aucun frais : en ordre, jamais « aucun paiement »');

// 6. Seuils personnalisés
const strict: Seuils = { bas: 60, moyen: 75, haut: 95, ordre: 100 };
const bStrict = evaluerFinances([fe('USD', 30000, 15000)], 2900, strict);
assert.deepEqual([bStrict.statuts.MOINS_BAS, bStrict.statuts.AU_MOINS_BAS], [true, false]);
assert.equal(libelleStatut('AU_MOINS_BAS', strict), 'Au moins 60 %');
assert.equal(libelleTranche('BAS_A_MOYEN', strict), '60 % à moins de 75 %');
assert.equal(libelleStatut('EN_ORDRE', S), 'En ordre (100 %)');
ok('Seuils personnalisés (60 / 75 / 95) : 50 % devient « moins de 60 % », et les libellés suivent');

// 7. Validation des seuils
assert.equal(validerSeuils(S), null);
assert.match(validerSeuils({ bas: 80, moyen: 50, haut: 90, ordre: 100 }) ?? '', /croissants/);
assert.match(validerSeuils({ bas: 0, moyen: 50, haut: 90, ordre: 100 }) ?? '', /entier/);
assert.match(validerSeuils({ bas: 50, moyen: 80, haut: 90, ordre: 101 }) ?? '', /entier/);
assert.match(validerSeuils({ bas: 50.5, moyen: 80, haut: 90, ordre: 100 }) ?? '', /entier/);
assert.match(validerSeuils({ bas: 50, moyen: 80, haut: 100, ordre: 100 }) ?? '', /croissants/);
ok('Seuils invalides refusés : désordre, zéro, plus de 100, décimaux, égalité');

// 8. Statistiques d'une classe de 5 étudiants : 100 %, 50 %, 0 %, 90 %, 80 % ; le 3e et le 5e ont une dette ancienne
const stats = statistiquesClasse([
  { resultat: a, detteAncienne: false }, { resultat: b, detteAncienne: false }, { resultat: c, detteAncienne: true },
  { resultat: d, detteAncienne: false }, { resultat: e, detteAncienne: true },
]);
assert.equal(stats.effectif, 5);
assert.deepEqual(stats.enOrdre, { nombre: 1, pourcentage: 20 });
assert.deepEqual(stats.nonEnOrdre, { nombre: 4, pourcentage: 80 });
assert.deepEqual(stats.aucunPaiement, { nombre: 1, pourcentage: 20 });
assert.deepEqual(stats.moinsBas, { nombre: 1, pourcentage: 20 });
assert.deepEqual(stats.auMoinsBas, { nombre: 4, pourcentage: 80 });
assert.deepEqual(stats.auMoinsMoyen, { nombre: 3, pourcentage: 60 });
assert.deepEqual(stats.auMoinsHaut, { nombre: 2, pourcentage: 40 });
assert.deepEqual(stats.avecDetteAncienne, { nombre: 2, pourcentage: 40 });
assert.deepEqual(stats.financier, { du: '1500.00', paye: '960.00', reste: '540.00', pourcentage: 64 });
ok('Statistiques : 20 % en ordre, 80 % au moins 50 %, 60 % au moins 80 %, 40 % au moins 90 %, taux global 64 % (960 $ sur 1 500 $)');

// 9. Classe vide, et totaux d'une sélection
const vide = statistiquesClasse([]);
assert.deepEqual([vide.effectif, vide.enOrdre.pourcentage, vide.financier.pourcentage, vide.financier.du], [0, 0, 0, '0.00']);
assert.deepEqual(financier([b, c]), { du: '600.00', paye: '150.00', reste: '450.00', pourcentage: 25 });
ok('Classe vide : tout à zéro, sans division par zéro ; totaux d\'une sélection : 150 $ sur 600 $ = 25 %');

console.log('\nTous les calculs de l\'aide aux jurys sont corrects.');