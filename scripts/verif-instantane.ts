// Vérification des listes figées : npx --yes tsx scripts/verif-instantane.ts
import assert from 'node:assert/strict';
import { centimesVersTexte } from '../src/common/utils/argent.js';
import { assemblerAffichageFige, assemblerListeFigee, resultatDepuisLigne } from '../src/modules/jury/assemblage-fige.js';
import {
  evaluerFinances, financier, libelleTranche, statistiquesClasse, STATUTS_JURY, type ResultatJury, type Seuils,
} from '../src/modules/jury/calculs-jury.js';
import { lignesFiltre } from '../src/modules/jury/export/libelles-jury.js';
import type { LigneListe, ListeJury } from '../src/modules/jury/types-jury.js';
import type { FraisEtudiant } from '../src/modules/tresorerie/calculs-impayes.js';

const ok = (texte: string) => console.log(`  ✔ ${texte}`);
const fe = (devise: 'USD' | 'FC', total: number, paye: number, libelle = 'Frais'): FraisEtudiant => ({
  fraisId: libelle, libelle, categorie: 'MINERVAL', devise, totalCentimes: total, payeCentimes: paye, resteCentimes: total - paye, retardCentimes: 0, etat: 'A_PAYER', lignes: [],
});

// Un générateur pseudo-aléatoire (toujours les mêmes nombres : les vérifications sont reproductibles)
let graine = 20261217;
const alea = (n: number): number => {
  graine = (graine * 1103515245 + 12345) % 2147483648;
  return graine % n;
};

/** n étudiants : certains sans frais, certains en USD seul, certains en USD et FC (taux 2900) ; certains ont une dette ancienne */
function fabriquer(n: number, seuils: Seuils): { liste: ListeJury; resultats: ResultatJury[]; ancienne: boolean[] } {
  const resultats: ResultatJury[] = [];
  const ancienne: boolean[] = [];
  const lignes: LigneListe[] = [];
  for (let i = 1; i <= n; i++) {
    const type = alea(15);
    const frais: FraisEtudiant[] =
      type === 0 ? []
      : type < 9 ? [fe('USD', 35000, alea(71) * 500)]
      : [fe('USD', 30000, alea(61) * 500, 'Minerval'), fe('FC', 29_000_000, alea(59) * 500_000, 'Stage')];
    const r = evaluerFinances(frais, 2900, seuils);
    const dette = i % 5 === 0;
    resultats.push(r);
    ancienne.push(dette);
    lignes.push({
      etudiantId: `id${i}`, matricule: `DM26${String(i).padStart(4, '0')}`, nom: `Étudiant ${String((i * 37) % n).padStart(3, '0')} Mbuyi`, sexe: i % 2 ? 'F' : 'M', classe: 'L1',
      totalDu: centimesVersTexte(r.dueCentimes), totalPaye: centimesVersTexte(r.payeCentimes), reste: centimesVersTexte(r.resteCentimes),
      pourcentage: r.pourcentage, tranche: r.tranche, libelleTranche: libelleTranche(r.tranche, seuils), enOrdre: r.statuts.EN_ORDRE,
      parDevise: r.parDevise.map((d) => ({ devise: d.devise, du: centimesVersTexte(d.du), paye: centimesVersTexte(d.paye), reste: centimesVersTexte(d.reste) })),
      detteAncienne: dette ? { resteUsd: '350.00', resteFc: '0.00', equivalentUsd: '350.00', details: [{ annee: '2025-2026', classe: 'L1', resteUsd: '350.00', resteFc: '0.00' }] } : null,
    });
  }
  lignes.sort((a, b) => a.nom.localeCompare(b.nom) || (a.matricule ?? '').localeCompare(b.matricule ?? ''));
  const f = financier(resultats);
  return {
    resultats, ancienne,
    liste: {
      institut: { nom: 'École Supérieure des Sciences de Santé', sigle: 'ESSAP' }, anneeScolaire: { id: 1, libelle: '2026-2027' },
      classe: { code: 'L1', libelle: 'Licence 1', filiere: 'Assistance en pharmacie' }, genereLe: new Date('2026-12-16T10:00:00Z').toISOString(), dateReference: null,
      filtre: { statut: null, libelleStatut: null, pourcentageMin: null, pourcentageMax: null, sexe: null, detteAncienne: null, recherche: null },
      seuils, taux: '2900.000000', fcNonConverti: false, donnees: lignes,
      totaux: { etudiants: n, totalDu: f.du, totalPaye: f.paye, reste: f.reste, pourcentage: f.pourcentage },
      statistiques: statistiquesClasse(resultats.map((r, i) => ({ resultat: r, detteAncienne: ancienne[i] ?? false }))),
    },
  };
}
const SEUILS: Seuils[] = [{ bas: 50, moyen: 80, haut: 90, ordre: 100 }, { bas: 40, moyen: 70, haut: 95, ordre: 100 }, { bas: 60, moyen: 75, haut: 95, ordre: 99 }];
const matricules = (l: ListeJury): string[] => l.donnees.map((d) => d.matricule ?? '');

// 1. Sans filtre, la liste figée est strictement la liste d'origine
const { liste, resultats } = fabriquer(300, SEUILS[0] as Seuils);
const sansFiltre = assemblerListeFigee(liste, {});
assert.deepEqual(sansFiltre.donnees, liste.donnees);
assert.deepEqual(sansFiltre.totaux, liste.totaux);
assert.deepEqual(sansFiltre.statistiques, liste.statistiques);
assert.deepEqual(sansFiltre.seuils, liste.seuils);
ok('Sans filtre : mêmes lignes, mêmes totaux, mêmes statistiques que la liste d\'origine (300 étudiants)');

// 2. Pour chaque statut et chaque jeu de seuils : exactement les étudiants que la liste en direct aurait retenus
for (const seuils of SEUILS) {
  const base = fabriquer(300, seuils);
  const parMatricule = new Map(base.liste.donnees.map((d) => [d.matricule ?? '', d]));
  const attendus = new Map<string, ResultatJury>();
  base.liste.donnees.forEach((d) => {
    const i = Number(d.etudiantId.slice(2)) - 1;
    attendus.set(d.matricule ?? '', base.resultats[i] as ResultatJury);
  });
  for (const statut of STATUTS_JURY) {
    const figee = assemblerListeFigee(base.liste, { statut });
    const direct = base.liste.donnees.filter((d) => attendus.get(d.matricule ?? '')?.statuts[statut]).map((d) => d.matricule ?? '');
    assert.deepEqual(matricules(figee), direct, `statut ${statut}, seuils ${JSON.stringify(seuils)}`);
    assert.equal(figee.totaux.etudiants, direct.length);
  }
  assert.ok(parMatricule.size === 300);
}
ok('Les 7 statuts, sur 3 jeux de seuils différents : la liste figée retient EXACTEMENT les étudiants de la liste en direct');

// 3. Un étudiant mixte (USD et FC) : le résultat reconstruit est identique à l'original, jusqu'au dernier centime
for (const seuils of SEUILS) {
  for (const paye of [0, 1, 14_999, 15_000, 29_999, 30_000]) {
    const original = evaluerFinances([fe('USD', 30000, paye, 'Minerval'), fe('FC', 29_000_000, paye * 100, 'Stage')], 2900, seuils);
    const ligne: LigneListe = {
      etudiantId: 'x', matricule: 'DM260001', nom: 'X', sexe: 'F', classe: 'L1',
      totalDu: centimesVersTexte(original.dueCentimes), totalPaye: centimesVersTexte(original.payeCentimes), reste: centimesVersTexte(original.resteCentimes),
      pourcentage: original.pourcentage, tranche: original.tranche, libelleTranche: '', enOrdre: original.statuts.EN_ORDRE,
      parDevise: original.parDevise.map((d) => ({ devise: d.devise, du: centimesVersTexte(d.du), paye: centimesVersTexte(d.paye), reste: centimesVersTexte(d.reste) })), detteAncienne: null,
    };
    assert.deepEqual(resultatDepuisLigne(ligne, seuils), original);
  }
}
ok('Résultat reconstruit à partir des montants figés = résultat d\'origine (statuts, tranche, pourcentage, devises), à 0 centime près');

// 4. Fourchette, sexe, dette ancienne, recherche
const fourchette = assemblerListeFigee(liste, { pourcentageMin: 40, pourcentageMax: 80 });
assert.deepEqual(matricules(fourchette), liste.donnees.filter((d) => d.pourcentage >= 40 && d.pourcentage <= 80).map((d) => d.matricule ?? ''));
const femmes = assemblerListeFigee(liste, { sexe: 'F' });
assert.ok(femmes.donnees.length === 150 && femmes.donnees.every((d) => d.sexe === 'F'));
assert.equal(femmes.statistiques.effectif, 150); // les statistiques suivent le sexe demandé
const dettes = assemblerListeFigee(liste, { detteAncienne: true });
assert.equal(dettes.donnees.length, 60);
assert.equal(assemblerListeFigee(liste, { detteAncienne: false }).donnees.length, 240);
const cherche = assemblerListeFigee(liste, { q: 'dm260007' });
assert.deepEqual(matricules(cherche), ['DM260007']);
assert.equal(cherche.statistiques.effectif, 300); // la recherche ne change pas les statistiques de la classe
ok('Fourchette 40-80 %, sexe (150 + statistiques à 150), dette ancienne (60 / 240), recherche : tous cohérents');

// 5. Tri
const parPct = assemblerListeFigee(liste, { tri: 'pourcentage' }).donnees.map((d) => d.pourcentage);
assert.ok(parPct.every((v, i) => i === 0 || (parPct[i - 1] ?? 0) <= v));
const parReste = assemblerListeFigee(liste, { tri: 'reste' }).donnees.map((d) => Number(d.reste));
assert.ok(parReste.every((v, i) => i === 0 || (parReste[i - 1] ?? 0) >= v));
const parMat = matricules(assemblerListeFigee(liste, { tri: 'matricule' }));
assert.deepEqual(parMat, [...parMat].sort((a, b) => a.localeCompare(b)));
ok('Tri par pourcentage (croissant), reste (décroissant), matricule');

// 6. Totaux d'une sélection
const nonEnOrdre = assemblerListeFigee(liste, { statut: 'NON_EN_ORDRE' });
const refTotaux = financier(resultats.filter((r) => r.statuts.NON_EN_ORDRE));
assert.deepEqual([nonEnOrdre.totaux.totalDu, nonEnOrdre.totaux.totalPaye, nonEnOrdre.totaux.reste, nonEnOrdre.totaux.pourcentage], [refTotaux.du, refTotaux.paye, refTotaux.reste, refTotaux.pourcentage]);
assert.equal(nonEnOrdre.filtre.libelleStatut, 'Non en ordre');
assert.equal(assemblerListeFigee(liste, { statut: 'AU_MOINS_BAS' }).filtre.libelleStatut, 'Au moins 50 %'); // les libellés suivent les seuils FIGÉS
ok('Totaux de la sélection recalculés au centime près ; libellés tirés des seuils figés');

// 7. Liste d'affichage : aucun montant
const aff = assemblerAffichageFige(liste);
assert.equal(aff.effectifs.total, 300);
assert.equal(aff.effectifs.enOrdre + aff.effectifs.nonEnOrdre, 300);
assert.equal(aff.enOrdre.length, liste.donnees.filter((d) => d.enOrdre).length);
assert.ok([...aff.enOrdre, ...aff.nonEnOrdre].every((e) => Object.keys(e).sort().join() === 'matricule,nom'));
assert.equal(aff.seuilOrdre, 100);
assert.equal(assemblerAffichageFige(liste, 'M').effectifs.total, 150);
assert.match(aff.titre, /L1 - 2026-2027/);
ok('Affichage : en ordre + non en ordre = 300, uniquement matricule et nom, sexe filtré = 150');

// 8. Le texte du filtre porte la mention de l'instantané
const mention = lignesFiltre({ ...liste, instantane: { id: 'x', libelle: 'Veille de la délibération', figeLe: '2026-12-16T09:30:00.000Z', figePar: 'Marcelo Test' } });
assert.ok((mention[0] ?? '').startsWith('Instantané figé le 16/12/2026 10:30 par Marcelo Test : « Veille de la délibération »'));
assert.ok(!lignesFiltre(liste).some((t) => t.startsWith('Instantané')));
ok('Les fichiers disent « Instantané figé le … par … : « nom » » en première ligne du filtre (et rien pour une liste en direct)');

console.log('\nTous les calculs des listes figées sont corrects.');