const test = require('node:test');
const assert = require('node:assert');
const { validateSession, toCsv, computeAlerts, hashSecret, verifySecret, normAnswer, validateRegister } = require('../server');

test('mots de passe : hachés, salés, vérifiés', async () => {
  const h = await hashSecret('motdepasse1');
  assert.ok(h.startsWith('scrypt$') && !h.includes('motdepasse1'));
  assert.notEqual(h, await hashSecret('motdepasse1')); // sel différent à chaque fois
  assert.equal(await verifySecret('motdepasse1', h), true);
  assert.equal(await verifySecret('motdepasse2', h), false);
  assert.equal(await verifySecret('x', 'nimportequoi'), false);
});

test('réponse secrète normalisée', () => {
  assert.equal(normAnswer('  MÉDOR   le  Chien '), 'medor le chien');
});

test('inscription : validations', () => {
  const ok = { email: ' Kelly@Surf.fr ', pseudo: 'Kelly', password: '12345678', question: 'animal', answer: 'Médor' };
  assert.equal(validateRegister(ok).email, 'kelly@surf.fr');
  assert.ok(validateRegister({ ...ok, email: 'pas-un-email' }).error);
  assert.ok(validateRegister({ ...ok, password: '1234567' }).error);
  assert.ok(validateRegister({ ...ok, question: 'toString' }).error); // pas de clé héritée d'Object
  assert.ok(validateRegister({ ...ok, answer: ' ' }).error);
});

test('alertes : niveaux et seuils', () => {
  const at = '2026-12-03 10:00:00';
  const a = computeAlerts([
    { spot_id: 1, kind: 'dechets', at, source: 'pollution' },
    { spot_id: 2, kind: 'rejet_egout', at, source: 'pollution' },
    { spot_id: 3, kind: 'otite', at, source: 'health' }, // un seul malade : pas d'alerte
    { spot_id: 4, kind: 'otite', at, source: 'health' },
    { spot_id: 4, kind: 'gastro', at: '2026-12-03 12:00:00', source: 'health' },
  ]);
  const lvl = Object.fromEntries(a.map((x) => [x.spot_id, x.level]));
  assert.deepEqual(lvl, { 1: 'warning', 2: 'danger', 4: 'danger' });
  assert.equal(a.at(-1).spot_id, 1); // les alertes rouges d'abord
  assert.equal(a.find((x) => x.spot_id == 4).last, '2026-12-03 12:00:00');
});

const ok = { waterman: 'Kelly', spot_id: '1', started_at: '2026-12-03T10:00', ended_at: '2026-12-03T11:30' };

test('session valide, listes filtrées, compteurs bornés', () => {
  const { row, error } = validateSession({ ...ok, products: ['creme_solaire', 'hack'], swimmers: '-5', wave_height: '1.2' });
  assert.equal(error, undefined);
  assert.equal(row.products, 'creme_solaire');
  assert.equal(row.swimmers, 0);
  assert.equal(row.nautical, null); // non renseigné
  assert.equal(validateSession({ ...ok, nautical: 0 }).row.nautical, 0);
  assert.equal(row.started_at, '2026-12-03 10:00');
  assert.equal(row.wave_height, 1.2);
  assert.equal(row.wind_speed, null);
});

test('rejets', () => {
  assert.ok(validateSession({ ...ok, waterman: ' ' }).error);
  assert.ok(validateSession({ ...ok, ended_at: '2026-12-03T09:00' }).error);
  assert.ok(validateSession({ ...ok, started_at: 'nope' }).error);
});

test('csv échappe les guillemets', () => {
  assert.equal(toCsv([{ a: 'x"y', b: null }]), 'a;b\n"x""y";');
});
