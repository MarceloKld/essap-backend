// Vérification des mécanismes de charge : npx --yes tsx scripts/verif-charge.ts
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { CacheTtl } from '../src/modules/charge/cache-ttl.js';
import { TropDeRequetesException } from '../src/modules/charge/erreurs-charge.js';
import { etagDe } from '../src/modules/charge/etag.js';
import { FileAttente, FileAttenteDelai, FileAttentePleine } from '../src/modules/charge/file-attente.js';
import { LimiteurFenetre } from '../src/modules/charge/limiteur-fenetre.js';

const ok = (texte: string) => console.log(`  ✔ ${texte}`);

// 1. La mémoire courte avec version
let t = 1_000;
const cache = new CacheTtl({ maxEntrees: 100, maintenant: () => t });
let appels = 0;
const valeur = (v: string) => async (): Promise<string> => { appels += 1; return v; };
assert.equal(await cache.obtenir('a', 'v1', 1000, valeur('A1')), 'A1');
assert.equal(await cache.obtenir('a', 'v1', 1000, valeur('A2')), 'A1'); // servie depuis la mémoire
assert.equal(appels, 1);
assert.equal(await cache.obtenir('a', 'v2', 1000, valeur('A3')), 'A3'); // la version a changé : l'ancienne valeur n'est PAS resservie
assert.equal(appels, 2);
t += 1500;
assert.equal(await cache.obtenir('a', 'v2', 1000, valeur('A4')), 'A4'); // expirée
assert.equal(appels, 3);
assert.deepEqual([cache.stats().lectures, cache.stats().reussites], [4, 1]);
ok('Mémoire : resservie tant que la version est la même ; recalculée dès que la version change ou que le délai passe');

// 2. Des calculs identiques simultanés sont fusionnés ; une erreur n'est jamais mise en mémoire
let calculs = 0;
const lent = async (): Promise<string> => { calculs += 1; await pause(40); return 'LENT'; };
const cinq = await Promise.all(Array.from({ length: 5 }, () => cache.obtenir('b', 'v1', 1000, lent)));
assert.deepEqual(cinq, ['LENT', 'LENT', 'LENT', 'LENT', 'LENT']);
assert.equal(calculs, 1);
await assert.rejects(() => cache.obtenir('c', 'v1', 1000, async () => { throw new Error('panne'); }), /panne/);
assert.equal(await cache.obtenir('c', 'v1', 1000, async () => 'RELANCE'), 'RELANCE');
ok('5 demandes simultanées = 1 seul calcul ; une erreur n\'est pas gardée, la demande suivante recalcule');

// 3. La mémoire est bornée
const petit = new CacheTtl({ maxEntrees: 2 });
let n = 0;
const compte = async (): Promise<number> => { n += 1; return n; };
await petit.obtenir('k1', 'v', 60_000, compte);
await petit.obtenir('k2', 'v', 60_000, compte);
await petit.obtenir('k3', 'v', 60_000, compte); // k1, la plus ancienne, est évincée
assert.equal(petit.stats().entrees, 2);
const avant = n;
await petit.obtenir('k3', 'v', 60_000, compte);
assert.equal(n, avant); // k3 est en mémoire
await petit.obtenir('k1', 'v', 60_000, compte);
assert.equal(n, avant + 1); // k1 a dû être recalculée
ok('Mémoire bornée à 2 entrées : la plus ancienne est évincée, la plus récente reste');

// 4. La limite par clé sur une fenêtre glissante
let h = 0;
const limiteur = new LimiteurFenetre({ maxCles: 3, maintenant: () => h });
for (let i = 0; i < 3; i++) assert.equal(limiteur.essayer('DM1', 3, 10_000).autorise, true);
const refus = limiteur.essayer('DM1', 3, 10_000);
assert.equal(refus.autorise, false);
assert.equal(refus.reessayerDansMs, 10_000);
assert.equal(limiteur.essayer('DM2', 3, 10_000).autorise, true); // une autre clé n'est pas touchée
h = 4_000;
assert.equal(limiteur.essayer('DM1', 3, 10_000).reessayerDansMs, 6_000);
h = 10_001;
assert.equal(limiteur.essayer('DM1', 3, 10_000).autorise, true); // la fenêtre a glissé
for (const cle of ['X1', 'X2', 'X3', 'X4']) limiteur.essayer(cle, 3, 10_000); // plus de 3 clés : la plus ancienne est oubliée, sans erreur
ok('Limite par clé : 3 passages puis refus avec le délai exact ; une autre clé est libre ; la fenêtre glisse ; la mémoire est bornée');

// 4 bis. L'ETag et l'erreur « trop de requêtes »
const e1 = etagDe('abc');
assert.match(e1, /^W\/"[A-Za-z0-9_-]{22}"$/);
assert.equal(etagDe('abc'), e1);
assert.notEqual(etagDe('abd'), e1);
const exception = new TropDeRequetesException(7);
const corps = exception.getResponse() as { statusCode: number; message: string; reessayerDansSecondes: number };
assert.equal(exception.getStatus(), 429);
assert.equal(corps.reessayerDansSecondes, 7);
assert.match(corps.message, /Réessayez dans quelques instants/);
ok('ETag stable pour un même contenu, différent sinon ; erreur 429 avec le message français et le délai');

// 5. La file d'attente : jamais plus de 2 tâches en même temps, 2 en attente, le reste refusé
const file = new FileAttente({ maxActifs: 2, maxEnAttente: 2, delaiMaxMs: 1000 });
let actifs = 0;
let pic = 0;
const ordre: number[] = [];
const tache = (numero: number) => async (): Promise<number> => {
  actifs += 1;
  pic = Math.max(pic, actifs);
  ordre.push(numero);
  await pause(40);
  actifs -= 1;
  return numero;
};
const resultats = await Promise.allSettled([1, 2, 3, 4, 5, 6].map((x) => file.executer(tache(x))));
assert.ok(pic <= 2, `pic de ${pic} tâches simultanées`);
assert.deepEqual(resultats.filter((r) => r.status === 'fulfilled').map((r) => (r as PromiseFulfilledResult<number>).value), [1, 2, 3, 4]);
assert.equal(resultats.filter((r) => r.status === 'rejected' && r.reason instanceof FileAttentePleine).length, 2);
assert.deepEqual(ordre, [1, 2, 3, 4]); // premier arrivé, premier servi
assert.deepEqual(file.stats(), { actifs: 0, enAttente: 0, traites: 4, refuses: 2 });
ok('File d\'attente : 2 tâches au plus en parallèle, 2 en attente servies dans l\'ordre, les 2 suivantes refusées sur-le-champ');

// 6. Délai dépassé, et une erreur libère la place
const lente = new FileAttente({ maxActifs: 1, maxEnAttente: 5, delaiMaxMs: 50 });
const longue = lente.executer(async () => { await pause(200); return 'longue'; });
const impatiente = lente.executer(async () => 'jamais');
await assert.rejects(impatiente, FileAttenteDelai);
assert.equal(await longue, 'longue');
assert.equal(await lente.executer(async () => 'apres'), 'apres'); // la place est bien rendue
const fragile = new FileAttente({ maxActifs: 1, maxEnAttente: 1, delaiMaxMs: 500 });
await assert.rejects(fragile.executer(async () => { throw new Error('boum'); }), /boum/);
assert.equal(await fragile.executer(async () => 'ok'), 'ok');
assert.equal(fragile.stats().actifs, 0);
ok('Une demande qui attend trop est refusée ; une tâche en erreur rend sa place ; la file repart normalement');

console.log('\nTous les mécanismes de charge sont corrects.');