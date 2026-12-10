// Vérification de l'agrégation des rapports : npx --yes tsx scripts/verif-rapports.ts
import assert from 'node:assert/strict';
import { agreger, type LigneOperation } from '../src/modules/rapports/agregation.js';

const ok = (texte: string) => console.log(`  ✔ ${texte}`);
const t = (jour: number, heure: number): Date => new Date(Date.UTC(2026, 11, jour, heure, 0, 0)); // décembre 2026

function op(id: string, quand: Date, type: LigneOperation['type'], devise: 'USD' | 'FC', centimes: number, extra: Partial<LigneOperation> = {}): LigneOperation {
  const entree = type === 'ENCAISSEMENT' || type === 'ANNULATION_DEPENSE' || type === 'OUVERTURE';
  return {
    id, quand, sens: entree ? 'ENTREE' : 'SORTIE', type, devise, mode: 'ESPECES', centimes, tauxPaiement: null, categorie: null, natureFrais: null,
    classe: null, filiere: null, matricule: null, etudiant: null, frais: null, beneficiaire: null, libelle: id, reference: null, ...extra,
  };
}
const paye = { natureFrais: 'ACADEMIQUE', classe: 'L1', filiere: 'Assistance en pharmacie' };

// Le taux n'est connu qu'à partir du 4 décembre : avant, une opération en FC ne peut pas être convertie
const tauxA = (quand: Date): number | null => (quand.getTime() >= Date.UTC(2026, 11, 4) ? 2900 : null);

const ops: LigneOperation[] = [
  op('e1', t(1, 10), 'ENCAISSEMENT', 'USD', 15000, { ...paye, categorie: 'Minerval' }),
  op('e2', t(2, 10), 'ENCAISSEMENT', 'USD', 5000, { ...paye, classe: 'L2', categorie: 'Inscription', mode: 'BANQUE' }),
  op('e3', t(2, 11), 'ENCAISSEMENT', 'FC', 29_000_000, { natureFrais: 'ANNEXE', classe: 'L1', filiere: 'Assistance en pharmacie', categorie: 'Internet', mode: 'MOBILE_MONEY', tauxPaiement: 2900 }),
  op('a1', t(3, 9), 'ANNULATION_ENCAISSEMENT', 'USD', 5000, { ...paye, classe: 'L2', categorie: 'Inscription', mode: 'BANQUE' }),
  op('d1', t(3, 10), 'DEPENSE', 'USD', 12000, { categorie: 'Fournitures' }),
  op('d2', t(4, 10), 'DEPENSE', 'FC', 58_000_000, { categorie: 'Transport' }),
  op('d3', t(5, 10), 'ANNULATION_DEPENSE', 'USD', 12000, { categorie: 'Fournitures' }),
  op('o1', t(1, 8), 'OUVERTURE', 'USD', 50000),
  op('j1', t(1, 9), 'AJUSTEMENT', 'USD', 1000),
  op('d4', t(2, 8), 'DEPENSE', 'FC', 100_000, { categorie: 'Transport' }), // avant le 4 : aucun taux connu
];
const cles = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];
const r = agreger(ops, tauxA, 'jour', cles);
const devise = (d: string) => r.parDevise.find((x) => x.devise === d);

// 1. Par devise (l'argent réellement reçu ou dépensé dans chaque monnaie)
assert.equal(devise('USD')?.recettes, '150.00'); // 150 + 50 - 50
assert.equal(devise('FC')?.recettes, '290000.00');
assert.equal(devise('USD')?.depenses, '0.00'); // 120 - 120
assert.equal(devise('FC')?.depenses, '581000.00'); // 580 000 + 1 000
assert.equal(devise('FC')?.resultat, '-291000.00');
ok('Par devise : recettes 150 USD et 290 000 FC, dépenses 0 USD et 581 000 FC (les annulations se déduisent)');

// 2. Consolidé en USD : 150 + 0 (inscription annulée) + 100 (internet : 290 000 FC au taux 2900) = 250
assert.equal(r.consolide.recettes, '250.00');
assert.equal(r.consolide.depenses, '200.00'); // 120 + 200 - 120 ; la dépense sans taux n'est pas convertie
assert.equal(r.consolide.resultat, '50.00');
assert.equal(r.operationsSansTaux, 1);
ok('Consolidé : recettes 250 $, dépenses 200 $, résultat 50 $ ; 1 opération sans taux est signalée');

// 3. Analyses
const ligne = <T extends { libelle: string }>(liste: T[], nom: string): T | undefined => liste.find((l) => l.libelle === nom);
assert.equal(ligne(r.recettes.parMode, 'Espèces')?.enUsd, '150.00');
assert.equal(ligne(r.recettes.parMode, 'Banque')?.enUsd, '0.00'); // 50 - 50
assert.equal(ligne(r.recettes.parMode, 'Banque')?.operations, 1); // on compte l'opération, pas son annulation
assert.equal(ligne(r.recettes.parMode, 'Mobile money')?.equivalentUsd, '100.00');
assert.equal(ligne(r.recettes.parNature, 'Académique')?.equivalentUsd, '150.00');
assert.equal(ligne(r.recettes.parNature, 'Annexe')?.equivalentUsd, '100.00');
assert.equal(ligne(r.recettes.parClasse, 'L1 - Assistance en pharmacie')?.equivalentUsd, '250.00');
assert.equal(ligne(r.recettes.parClasse, 'L2 - Assistance en pharmacie')?.equivalentUsd, '0.00');
assert.equal(ligne(r.recettes.parCategorie, 'Minerval')?.equivalentUsd, '150.00');
assert.equal(ligne(r.depenses.parCategorie, 'Transport')?.enFc, '581000.00');
assert.equal(ligne(r.depenses.parCategorie, 'Fournitures')?.equivalentUsd, '0.00');
assert.equal(ligne(r.depenses.parCategorie, 'Fournitures')?.operations, 1);
ok('Analyses par mode, nature, classe et catégorie : les annulations se déduisent, les opérations se comptent une fois');

// 4. Chaque analyse redonne le total consolidé (aucun centime perdu)
const somme = (liste: { equivalentUsd: string }[]) => liste.reduce((s, l) => s + Math.round(Number(l.equivalentUsd) * 100), 0);
for (const liste of [r.recettes.parCategorie, r.recettes.parClasse, r.recettes.parMode, r.recettes.parNature]) assert.equal(somme(liste), 25000);
for (const liste of [r.depenses.parCategorie, r.depenses.parMode]) assert.equal(somme(liste), 20000);
ok('Toutes les analyses de recettes totalisent 250 $, celles de dépenses 200 $');

// 5. Évolution jour par jour, sans trous
const jour = (cle: string) => r.evolution.find((e) => e.cle === cle);
assert.equal(r.evolution.length, 5);
assert.equal(jour('2026-12-01')?.recettes.equivalentUsd, '150.00');
assert.equal(jour('2026-12-02')?.recettes.equivalentUsd, '150.00'); // 50 + 100
assert.equal(jour('2026-12-03')?.recettes.equivalentUsd, '-50.00'); // annulation
assert.equal(jour('2026-12-03')?.depenses.equivalentUsd, '120.00');
assert.equal(jour('2026-12-04')?.depenses.equivalentUsd, '200.00');
assert.equal(jour('2026-12-05')?.depenses.equivalentUsd, '-120.00'); // annulation de dépense
assert.equal(jour('2026-12-05')?.resultatEquivalentUsd, '120.00');
assert.equal(r.evolution.reduce((s, e) => s + Math.round(Number(e.recettes.equivalentUsd) * 100), 0), 25000);
ok('Évolution par jour : annulations en négatif, cinq jours présents, total = consolidé');

// 6. Hors résultat
assert.equal(r.horsResultat.ouvertures.find((x) => x.devise === 'USD')?.montant, '500.00');
assert.equal(r.horsResultat.ajustements.find((x) => x.devise === 'USD')?.montant, '-10.00');
ok("Soldes d'ouverture (500 $) et ajustements (-10 $) comptés à part, hors du résultat");

// 7. Rapport sans opération : tout à zéro, les jours restent présents
const vide = agreger([], tauxA, 'jour', cles);
assert.equal(vide.consolide.resultat, '0.00');
assert.equal(vide.evolution.length, 5);
assert.equal(vide.recettes.parMode.length, 0);
ok('Période vide : résultat 0, évolution présente à zéro, aucune ligne d\'analyse');

// 8. Rapport journalier : pas d'évolution
assert.equal(agreger(ops, tauxA, null, []).evolution.length, 0);
ok('Rapport journalier : pas de série d\'évolution');

console.log('\nTous les calculs des rapports sont corrects.');