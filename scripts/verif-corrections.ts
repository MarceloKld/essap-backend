// Vérification des règles de correction : npx --yes tsx scripts/verif-corrections.ts
import assert from 'node:assert/strict';
import { changements, fusionner, verifierCible, verifierDemande, type PaiementOrigine } from '../src/modules/corrections/calculs-correction.js';

const ok = (texte: string) => console.log(`  ✔ ${texte}`);
const especes: PaiementOrigine = { matricule: 'DM260001', fraisId: 'F1', montantCentimes: 10000, devise: 'USD', mode: 'ESPECES', reference: null, compteBancaireId: null };
const banque: PaiementOrigine = { ...especes, mode: 'BANQUE', reference: 'BORD-1', compteBancaireId: 'C1' };

// 1. Seul le montant change : le reste est repris
const m = fusionner(especes, { montant: 150 });
assert.deepEqual(m, { ...especes, montantCentimes: 15000 });
assert.deepEqual(changements(especes, m), ['montant']);
assert.equal(fusionner(especes, { montant: 150.5 }).montantCentimes, 15050);
ok('Montant corrigé : 100 devient 150, tout le reste est repris ; 150,50 devient 15 050 centimes');

// 2. Banque vers espèces : la référence et le compte ne suivent pas
const be = fusionner(banque, { mode: 'ESPECES' });
assert.deepEqual([be.mode, be.reference, be.compteBancaireId], ['ESPECES', null, null]);
assert.equal(verifierCible(be), null);
assert.deepEqual(changements(banque, be).sort(), ['compte', 'mode', 'reference']);
ok('Banque vers espèces : bordereau et compte disparaissent, le paiement est valide');

// 3. Espèces vers banque : il faut le bordereau ET le compte
assert.match(verifierCible(fusionner(especes, { mode: 'BANQUE' })) ?? '', /bordereau/);
assert.match(verifierCible(fusionner(especes, { mode: 'BANQUE', reference: 'B-9' })) ?? '', /compte/);
assert.equal(verifierCible(fusionner(especes, { mode: 'BANQUE', reference: 'B-9', compteBancaireId: 'C2' })), null);
assert.match(verifierCible(fusionner(especes, { mode: 'MOBILE_MONEY' })) ?? '', /référence/);
assert.match(verifierCible(fusionner(especes, { mode: 'MOBILE_MONEY', reference: 'MP-1', compteBancaireId: 'C2' })) ?? '', /mobile money/);
assert.match(verifierCible(fusionner(especes, { reference: 'XYZ' })) ?? '', /espèces/);
assert.match(verifierCible({ ...especes, montantCentimes: 0 }) ?? '', /supérieur à zéro/);
ok('Règles des modes : espèces sans référence, banque avec bordereau et compte, mobile money avec référence seule, montant positif');

// 4. Mode inchangé : la référence et le compte restent
assert.equal(fusionner(banque, { montant: 80 }).reference, 'BORD-1');
assert.equal(fusionner(banque, { montant: 80 }).compteBancaireId, 'C1');
assert.equal(fusionner(banque, { reference: 'BORD-2' }).reference, 'BORD-2');
ok('Mode inchangé : le bordereau et le compte sont conservés (ou remplacés si on en donne de nouveaux)');

// 5. Le motif doit correspondre à ce qui change
assert.equal(verifierDemande('MONTANT', especes, { montant: 150 }).erreur, null);
assert.equal(verifierDemande('ETUDIANT', especes, { matricule: 'DM260002' }).erreur, null);
assert.equal(verifierDemande('FRAIS', especes, { fraisId: 'F2' }).erreur, null);
assert.equal(verifierDemande('MODE', banque, { mode: 'ESPECES' }).erreur, null);
assert.match(verifierDemande('MODE', especes, { montant: 150 }).erreur ?? '', /mode de paiement/);
assert.match(verifierDemande('ETUDIANT', especes, { montant: 150 }).erreur ?? '', /étudiant/);
assert.equal(verifierDemande('AUTRE', especes, { montant: 150, matricule: 'DM260002' }).erreur, null);
ok('Motifs : montant, étudiant, frais, mode et « autre » acceptés quand ils correspondent ; refusés sinon, avec l\'explication');

// 6. Doublon : annulation simple
const d = verifierDemande('DOUBLON', especes, null);
assert.deepEqual([d.erreur, d.cible], [null, null]);
assert.match(verifierDemande('DOUBLON', especes, { montant: 5 }).erreur ?? '', /simplement/);
assert.deepEqual(verifierDemande('AUTRE', especes, null).cible, null);
assert.match(verifierDemande('MONTANT', especes, null).erreur ?? '', /remplacement/);
ok('Doublon et « autre » sans remplacement : annulation simple ; un doublon avec remplacement et un montant sans remplacement sont refusés');

// 7. Rien à corriger
assert.match(verifierDemande('MONTANT', especes, { montant: 100 }).erreur ?? '', /identique/);
assert.match(verifierDemande('AUTRE', especes, { matricule: 'DM260001' }).erreur ?? '', /identique/);
assert.match(verifierDemande('MODE', especes, { mode: 'BANQUE' }).erreur ?? '', /bordereau/);
ok('Un remplacement identique est refusé ; un remplacement invalide est refusé avec la bonne explication');

console.log('\nToutes les règles de correction sont correctes.');