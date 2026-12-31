// Vérification des règles de protection : npx --yes tsx scripts/verif-protection.ts
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { CacheTtl } from '../src/modules/charge/cache-ttl.js';
import { centile } from '../src/modules/charge/calculs-metriques.js';
import { lireSeuils, MachineProtection, niveauCible, SEUILS_PAR_DEFAUT, type MesuresProtection } from '../src/modules/charge/calculs-protection.js';
import { PortailIndisponibleException } from '../src/modules/charge/erreurs-charge.js';
import { FileAttente } from '../src/modules/charge/file-attente.js';

const ok = (texte: string) => console.log(`  ✔ ${texte}`);
const S = SEUILS_PAR_DEFAUT;
const calme: MesuresProtection = { requetesPortail: 50, rpsPortail: 5, lagMs: 5, p95PortailMs: 120, cpuPct: 20, fileEnAttente: 0, refus429Pct: 0 };

// 1. Ce que réclament les mesures
assert.equal(niveauCible(calme, S).niveau, 'NORMAL');
assert.equal(niveauCible({ ...calme, rpsPortail: 150 }, S).niveau, 'LIMITE');
assert.equal(niveauCible({ ...calme, lagMs: 300 }, S).niveau, 'LIMITE');
assert.equal(niveauCible({ ...calme, cpuPct: 90 }, S).niveau, 'LIMITE');
assert.equal(niveauCible({ ...calme, fileEnAttente: 150 }, S).niveau, 'LIMITE');
assert.equal(niveauCible({ ...calme, p95PortailMs: 2000 }, S).niveau, 'LIMITE');
assert.equal(niveauCible({ ...calme, lagMs: 1200 }, S).niveau, 'BLOQUE');
assert.equal(niveauCible({ ...calme, p95PortailMs: 6000 }, S).niveau, 'BLOQUE');
assert.equal(niveauCible({ ...calme, refus429Pct: 60 }, S).niveau, 'BLOQUE');
assert.equal(niveauCible({ ...calme, lagMs: 200, rpsPortail: 100, cpuPct: 85, p95PortailMs: 1500, fileEnAttente: 100 }, S).niveau, 'NORMAL'); // exactement AUX seuils : pas encore
assert.match(niveauCible({ ...calme, rpsPortail: 150 }, S).raison ?? '', /requêtes par seconde/);
ok('Seuils : calme = NORMAL ; requêtes par seconde, retard, CPU, file ou latence = LIMITÉ ; retard d\'1 s, latence de 5 s ou plus de la moitié de refus = BLOQUÉ ; pile au seuil, pas encore');

// 2. Trop peu de requêtes : la latence et les refus ne signifient rien
assert.equal(niveauCible({ ...calme, requetesPortail: 5, p95PortailMs: 2000 }, S).niveau, 'NORMAL');
assert.equal(niveauCible({ ...calme, requetesPortail: 10, refus429Pct: 60 }, S).niveau, 'NORMAL');
assert.equal(niveauCible({ ...calme, requetesPortail: 5, lagMs: 1200 }, S).niveau, 'BLOQUE'); // mais un serveur qui ne respire plus est toujours détecté
ok('Moins de 20 requêtes : la latence et les refus sont ignorés ; le retard de la boucle compte toujours');

// 3. La montée et la descente
const m = new MachineProtection({ evaluationsPourMonter: 2, evaluationsPourDescendre: 12 });
assert.equal(m.entree('LIMITE'), false);
assert.equal(m.niveau, 'NORMAL'); // un pic isolé ne change rien
assert.equal(m.entree('NORMAL'), false);
assert.equal(m.entree('LIMITE'), false); // le pic précédent est oublié : le compte repart
assert.equal(m.entree('LIMITE'), true);
assert.equal(m.niveau, 'LIMITE');
assert.equal(m.entree('BLOQUE'), false);
assert.equal(m.entree('BLOQUE'), true);
assert.equal(m.niveau, 'BLOQUE');
for (let i = 0; i < 11; i++) assert.equal(m.entree('NORMAL'), false);
assert.equal(m.niveau, 'BLOQUE');
assert.equal(m.entree('NORMAL'), true);
assert.equal(m.niveau, 'LIMITE'); // UN niveau à la fois
for (let i = 0; i < 11; i++) assert.equal(m.entree('NORMAL'), false);
assert.equal(m.entree('NORMAL'), true);
assert.equal(m.niveau, 'NORMAL');
const m2 = new MachineProtection({ evaluationsPourMonter: 1, evaluationsPourDescendre: 3 });
m2.entree('BLOQUE');
m2.entree('NORMAL');
m2.entree('NORMAL');
m2.entree('BLOQUE'); // le serveur redevient mauvais : la descente repart de zéro
m2.entree('NORMAL');
m2.entree('NORMAL');
assert.equal(m2.niveau, 'BLOQUE');
assert.equal(m2.entree('NORMAL'), true);
assert.equal(m2.niveau, 'LIMITE');
ok('Montée après 2 mesures (un pic isolé est ignoré) ; descente d\'un niveau à la fois après 12 mesures calmes (1 minute) ; une rechute remet le compte à zéro');

// 4. Les seuils réglables
const reglage = lireSeuils({ PROTECTION_LIMITE_RPS: '5', PROTECTION_BLOQUE_LAG_MS: 'abc', PROTECTION_LIMITE_CPU: '-3', PROTECTION_LIMITE_FILE: '30' });
assert.equal(reglage.limite.rpsPortail, 5);
assert.equal(reglage.limite.fileEnAttente, 30);
assert.equal(reglage.bloque.lagMs, 1000);
assert.equal(reglage.limite.cpuPct, 85);
assert.deepEqual(lireSeuils({}), S);
ok('Seuils réglables par variables d\'environnement ; une valeur absente, illisible ou négative donne le défaut');

// 5. Le centile
assert.equal(centile(Array.from({ length: 100 }, (_, i) => i + 1), 95), 95);
assert.equal(centile([5], 99), 5);
assert.equal(centile([], 95), 0);
assert.equal(centile([4, 1, 3, 2], 50), 2);
ok('Centiles : p95 de 1 à 100 = 95 ; une seule valeur ; liste vide = 0');

// 6. La file d'attente suit le niveau : réduire la limite, puis l'augmenter
const f = new FileAttente({ maxActifs: 3, maxEnAttente: 10, delaiMaxMs: 2000 });
let c1 = 0;
let pic1 = 0;
const tache1 = async (): Promise<void> => { c1 += 1; pic1 = Math.max(pic1, c1); await pause(60); c1 -= 1; };
const premiers = [1, 2, 3].map(() => f.executer(tache1));
f.reconfigurer({ maxActifs: 1, maxEnAttente: 10, delaiMaxMs: 2000 }); // le niveau LIMITÉ arrive
let c2 = 0;
let pic2 = 0;
const tache2 = async (): Promise<void> => { c2 += 1; pic2 = Math.max(pic2, c2); await pause(40); c2 -= 1; };
const suivants = [1, 2, 3].map(() => f.executer(tache2));
await Promise.all([...premiers, ...suivants]);
assert.equal(pic1, 3);
assert.equal(pic2, 1); // les nouvelles tâches passent une par une
const g = new FileAttente({ maxActifs: 1, maxEnAttente: 10, delaiMaxMs: 2000 });
let c3 = 0;
let pic3 = 0;
const tache3 = async (): Promise<void> => { c3 += 1; pic3 = Math.max(pic3, c3); await pause(80); c3 -= 1; };
const lot = [1, 2, 3].map(() => g.executer(tache3));
g.reconfigurer({ maxActifs: 3, maxEnAttente: 10, delaiMaxMs: 2000 }); // retour à la normale : ceux qui attendent partent aussitôt
await Promise.all(lot);
assert.equal(pic3, 3);
assert.deepEqual(g.stats().actifs, 0);
ok('File d\'attente : une limite réduite s\'applique aux nouvelles tâches ; une limite relevée libère ceux qui attendent');

// 7. La mémoire sert une valeur un peu périmée seulement quand on le lui demande (niveau LIMITÉ)
let t0 = 1000;
const cache = new CacheTtl({ maxEntrees: 10, maintenant: () => t0 });
await cache.obtenir('k', 'v1', 1000, async () => 'ancien');
t0 += 5000;
assert.equal(await cache.obtenir('k', 'v2', 1000, async () => 'nouveau'), 'nouveau'); // normalement : recalculé
cache.toleranceMs = 60_000; // le niveau LIMITÉ
t0 += 5000;
assert.equal(await cache.obtenir('k', 'v3', 1000, async () => 'plus-recent'), 'nouveau'); // périmée depuis 4 s : servie telle quelle
cache.toleranceMs = 0;
assert.equal(await cache.obtenir('k', 'v3', 1000, async () => 'plus-recent'), 'plus-recent'); // retour à la normale
const e = new PortailIndisponibleException(120);
const corps = e.getResponse() as { code: string; statusCode: number; reessayerDansSecondes: number };
assert.deepEqual([e.getStatus(), corps.code, corps.statusCode, corps.reessayerDansSecondes], [503, 'PORTAIL_INDISPONIBLE', 503, 120]);
ok('Niveau LIMITÉ : une valeur périmée est servie au lieu d\'être recalculée, puis retour à la normale ; le niveau BLOQUÉ répond 503 PORTAIL_INDISPONIBLE');

console.log('\nToutes les règles de protection sont correctes.');