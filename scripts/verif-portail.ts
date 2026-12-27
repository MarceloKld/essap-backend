// Vérification des règles du portail étudiant : npx --yes tsx scripts/verif-portail.ts
import assert from 'node:assert/strict';
import type { ConfigService } from '@nestjs/config';
import {
  choisirAnnee, etatDuRecu, initiales, masquerMatricule, prochainesEcheances, statutPortail, type FraisAEcheance,
} from '../src/modules/portail/calculs-portail.js';
import { VerificationRecuService } from '../src/modules/portail/verification-recu.service.js';

const ok = (texte: string) => console.log(`  ✔ ${texte}`);

// 1. Masquage et initiales
assert.equal(masquerMatricule('DM260090'), 'DM2600**');
assert.equal(masquerMatricule('AB12'), '****');
assert.equal(masquerMatricule(null), '');
assert.equal(initiales('CorrY84629246 Postman B8a'), 'C.P.B.');
assert.equal(initiales('Mukendi  Kabeya Grace'), 'M.K.G.');
assert.equal(initiales('   '), '');
ok('Matricule masqué (DM260090 devient DM2600**) ; initiales (Mukendi Kabeya Grace devient M.K.G.)');

// 2. L'état d'un reçu
assert.equal(etatDuRecu('VALIDE', false), 'VALIDE');
assert.equal(etatDuRecu('EN_ATTENTE', false), 'VALIDE');
assert.equal(etatDuRecu('ANNULE', false), 'ANNULE');
assert.equal(etatDuRecu('ANNULE', true), 'REMPLACE');
ok('État du reçu : valide, annulé, ou remplacé quand une correction lui a donné un remplaçant');

// 3. Le choix de l'année
const trois = [{ anneeId: 3, estActive: true }, { anneeId: 2, estActive: false }, { anneeId: 1, estActive: false }];
assert.equal(choisirAnnee(trois)?.anneeId, 3);
assert.equal(choisirAnnee(trois, 2)?.anneeId, 2);
assert.equal(choisirAnnee(trois, 9), null);
assert.equal(choisirAnnee([{ anneeId: 3, estActive: false }, { anneeId: 2, estActive: true }])?.anneeId, 2);
assert.equal(choisirAnnee([{ anneeId: 3, estActive: false }, { anneeId: 2, estActive: false }])?.anneeId, 3);
assert.equal(choisirAnnee([]), null);
ok('Année : celle demandée, sinon l\'active, sinon la plus récente ; une année inconnue donne null');

// 4. Les prochaines échéances (aujourd'hui = 26/12/2026)
const jour = (n: number): Date => new Date(Date.UTC(2026, 11, 26 + n));
const frais: FraisAEcheance[] = [
  { libelle: 'Minerval', devise: 'USD', lignes: [
    { libelle: 'Tranche 1', resteCentimes: 10000, echeanceLe: jour(3) },
    { libelle: 'Tranche 0', resteCentimes: 0, echeanceLe: jour(1) },
    { libelle: 'Tranche passee', resteCentimes: 5000, echeanceLe: jour(-2) },
    { libelle: 'Sans date', resteCentimes: 7000, echeanceLe: null },
  ] },
  { libelle: 'Laboratoire', devise: 'USD', lignes: [{ libelle: 'Unique', resteCentimes: 2000, echeanceLe: jour(3) }, { libelle: 'Aujourdhui', resteCentimes: 100, echeanceLe: jour(0) }] },
];
const e = prochainesEcheances(frais, jour(0));
assert.deepEqual(e.map((x) => `${x.frais}/${x.tranche}/${x.joursRestants}`), ['Laboratoire/Aujourdhui/0', 'Laboratoire/Unique/3', 'Minerval/Tranche 1/3']);
assert.equal(e[2]?.echeanceLe, '2026-12-29');
assert.equal(prochainesEcheances(frais, jour(0), 1).length, 1);
ok('Échéances : la plus proche d\'abord, sans les soldées, les passées ni celles sans date ; aujourd\'hui compte');

// 5. Le statut global
assert.equal(statutPortail({ resteUsd: 0, resteFc: 0, retardUsd: 0, retardFc: 0 }), 'EN_ORDRE');
assert.equal(statutPortail({ resteUsd: 100, resteFc: 0, retardUsd: 0, retardFc: 0 }), 'A_PAYER');
assert.equal(statutPortail({ resteUsd: 100, resteFc: 0, retardUsd: 50, retardFc: 0 }), 'EN_RETARD');
assert.equal(statutPortail({ resteUsd: 0, resteFc: 5000, retardUsd: 0, retardFc: 5000 }), 'EN_RETARD');
ok('Statut : en ordre, à payer, en retard (un retard en FC compte aussi)');

// 6. Le code de vérification d'un reçu
const config = (secret: string): ConfigService => ({ getOrThrow: () => secret }) as unknown as ConfigService;
const v = new VerificationRecuService(config('secret-de-test-numero-un'));
const code = v.coder('R-DM26-000113');
assert.equal(code.length, 16);
assert.match(code, /^[A-Za-z0-9_-]{16}$/);
assert.equal(v.coder('R-DM26-000113'), code);
assert.notEqual(v.coder('R-DM26-000114'), code);
assert.equal(v.verifier('R-DM26-000113', code), true);
assert.equal(v.verifier('R-DM26-000114', code), false);
assert.equal(v.verifier('R-DM26-000113', `${code.slice(0, 15)}${code.endsWith('A') ? 'B' : 'A'}`), false);
assert.equal(v.verifier('R-DM26-000113', code.slice(0, 10)), false);
assert.equal(v.verifier('R-DM26-000113', ''), false);
assert.notEqual(new VerificationRecuService(config('un-autre-secret')).coder('R-DM26-000113'), code);
ok('Code de vérification : stable, de 16 caractères, propre à chaque numéro et à chaque secret ; un code altéré, trop court ou vide est refusé');

console.log('\nToutes les règles du portail sont correctes.');