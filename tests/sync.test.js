const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/logic/sync.js');

// Nube de mentira: igual que push_records (revisiones, choques y números de remito).
function fakeCloud() {
  const rows = new Map(); let rev = 0;
  const k = (c, r) => c + '|' + r;
  return {
    rows,
    push(items) {
      const applied = [], conflicts = [];
      for (const it of items) {
        const cur = rows.get(k(it.coll, it.rid));
        if (cur && (it.base == null || cur.rev !== it.base)) { conflicts.push({ ...cur }); continue; }
        let data = it.data; let changed = false;
        if (!cur && it.coll === 'remitos' && data && data.source === 'propio') {
          const sq = rows.get(k('_', 'remitoNumbering'));
          let n = sq ? sq.data.next : 1;
          const used = new Set([...rows.values()].filter(r => r.coll === 'remitos' && !r.deleted).map(r => r.data.number));
          while (used.has('R 0001-' + String(n).padStart(8, '0'))) n++;
          const num = 'R 0001-' + String(n).padStart(8, '0');
          if (num !== data.number) { data = { ...data, number: num }; changed = true; }
          rev++; rows.set(k('_', 'remitoNumbering'), { coll: '_', rid: 'remitoNumbering', rev, pos: sq ? sq.pos : rev, data: { ...(sq ? sq.data : { prefix: '0001' }), next: n + 1 }, deleted: false });
          applied.push({ coll: '_', rid: 'remitoNumbering', rev, data: rows.get(k('_', 'remitoNumbering')).data });
        }
        rev++;
        rows.set(k(it.coll, it.rid), { coll: it.coll, rid: it.rid, rev, pos: cur ? cur.pos : rev, data: it.deleted ? null : data, deleted: !!it.deleted });
        applied.push({ coll: it.coll, rid: it.rid, rev, ...(changed ? { data } : {}) });
      }
      return { applied, conflicts };
    },
    since(r0) { return [...rows.values()].filter(r => r.rev > r0).sort((a, b) => a.rev - b.rev); },
  };
}
// Un aparato: estado local, base y revisiones, más cuánto vio de la nube.
function device(state) { return { local: state, base: {}, revs: {}, seen: 0, conflicts: [] }; }
function sync(d, cloud) { pushPull(d, cloud); pushPull(d, cloud); }
function pushPull(d, cloud) {
  const sent = S.pending(d, new Set(d.conflicts.map(c => c.key)));
  if (sent.length) {
    const res = cloud.push(sent);
    const r = S.afterPush(d, sent, res);
    Object.assign(d, { local: r.local, base: r.base, revs: r.revs }); d.conflicts.push(...r.conflicts);
  }
  const rows = cloud.since(d.seen);
  const r = S.applyRemote(d, rows);
  Object.assign(d, { local: r.local, base: r.base, revs: r.revs }); d.conflicts.push(...r.conflicts);
  d.seen = Math.max(d.seen, ...rows.map(x => x.rev), 0);
}
const start = () => ({ app: 'cadelo', business: { name: 'Prueba' }, remitoNumbering: { prefix: '0001', next: 1 }, clients: [{ id: 'c1', name: 'Ana' }], remitos: [], movements: [], log: [] });
const rem = (id, n, extra) => ({ id, number: 'R 0001-' + String(n).padStart(8, '0'), source: 'propio', clientId: 'c1', total: 100, status: 'vigente', ...extra });

test('ida y vuelta: el estado se parte en registros y se vuelve a armar igual', () => {
  const st = { ...start(), remitos: [rem('r1', 1)], log: [{ at: 'x', what: 'Alta' }, { at: 'x', what: 'Alta' }], savedAt: 'hoy' };
  const recs = S.toRecords(st);
  assert.ok(recs.has('remitos|r1'));
  assert.ok(!recs.has('_|savedAt'));
  const rows = [...recs].map(([k, t], i) => { const [coll, rid] = S.splitKey(k); return { coll, rid, data: JSON.parse(t), pos: i, rev: i + 1 }; });
  const back = S.build(rows);
  const { savedAt, ...rest } = st;
  // Las listas vacías no viajan: la app las completa al abrir.
  for (const k of Object.keys(rest)) if (Array.isArray(rest[k]) && !rest[k].length) delete rest[k];
  assert.deepStrictEqual(back, rest);
});

test('dos aparatos hacen cosas distintas a la vez: quedan las dos', () => {
  const cloud = fakeCloud();
  const a = device(start()); sync(a, cloud);
  const b = device({}); sync(b, cloud);
  assert.deepStrictEqual(b.local.clients, a.local.clients);
  // A genera un remito; B da de alta un cliente y un movimiento.
  a.local = { ...a.local, remitos: [rem('r1', 1)], remitoNumbering: { prefix: '0001', next: 2 } };
  b.local = { ...b.local, clients: [...b.local.clients, { id: 'c2', name: 'Bea' }], movements: [{ id: 'm1', type: 'cobro', amount: 50 }] };
  sync(a, cloud); sync(b, cloud); sync(a, cloud);
  for (const d of [a, b]) {
    assert.strictEqual(d.local.remitos.length, 1);
    assert.strictEqual(d.local.clients.length, 2);
    assert.strictEqual(d.local.movements.length, 1);
    assert.strictEqual(d.conflicts.length, 0);
  }
});

test('los números de remito los da la nube: nunca se repiten', () => {
  const cloud = fakeCloud();
  const a = device(start()); sync(a, cloud);
  const b = device({}); sync(b, cloud);
  // Los dos generan "el 1" sin saber del otro.
  a.local = { ...a.local, remitos: [rem('ra', 1)], remitoNumbering: { prefix: '0001', next: 2 } };
  b.local = { ...b.local, remitos: [rem('rb', 1)], remitoNumbering: { prefix: '0001', next: 2 } };
  sync(a, cloud); sync(b, cloud); sync(a, cloud);
  const nums = d => d.local.remitos.map(r => r.number).sort();
  assert.deepStrictEqual(nums(a), ['R 0001-00000001', 'R 0001-00000002']);
  assert.deepStrictEqual(nums(b), nums(a));
  assert.strictEqual(b.local.remitos.find(r => r.id === 'rb').number, 'R 0001-00000002');
  assert.strictEqual(a.local.remitoNumbering.next, 3);
  assert.strictEqual(b.local.remitoNumbering.next, 3);
});

test('misma cosa, datos distintos: se juntan solos', () => {
  const cloud = fakeCloud();
  const a = device({ ...start(), remitos: [rem('r1', 1)] }); sync(a, cloud);
  const b = device({}); sync(b, cloud);
  a.local = { ...a.local, remitos: [{ ...a.local.remitos[0], sent: true }] };
  b.local = { ...b.local, remitos: [{ ...b.local.remitos[0], notes: 'Entregar a la tarde' }] };
  sync(a, cloud); sync(b, cloud); sync(a, cloud);
  for (const d of [a, b]) {
    assert.strictEqual(d.local.remitos[0].sent, true);
    assert.strictEqual(d.local.remitos[0].notes, 'Entregar a la tarde');
    assert.strictEqual(d.conflicts.length, 0);
  }
});

test('mismo dato con valores distintos: hay que elegir, y se puede elegir cualquiera', () => {
  const cloud = fakeCloud();
  const a = device({ ...start(), remitos: [rem('r1', 1)] }); sync(a, cloud);
  const b = device({}); sync(b, cloud);
  a.local = { ...a.local, remitos: [{ ...a.local.remitos[0], total: 200 }] };
  b.local = { ...b.local, remitos: [{ ...b.local.remitos[0], total: 300 }] };
  sync(a, cloud); sync(b, cloud);
  assert.strictEqual(b.conflicts.length, 1);
  assert.match(S.describe(b.conflicts[0]), /Remito R 0001-00000001/);
  // Mientras no elige, no pisa lo de la nube.
  assert.strictEqual(cloud.rows.get('remitos|r1').data.total, 200);
  // Elige lo suyo: sube y le llega al otro.
  const c = b.conflicts.shift();
  Object.assign(b, S.resolve(b, c, 'mine'));
  sync(b, cloud); sync(a, cloud);
  assert.strictEqual(a.local.remitos[0].total, 300);
  assert.strictEqual(b.local.remitos[0].total, 300);
  // Ahora choca al revés y elige lo del otro.
  a.local = { ...a.local, remitos: [{ ...a.local.remitos[0], total: 400 }] };
  b.local = { ...b.local, remitos: [{ ...b.local.remitos[0], total: 500 }] };
  sync(a, cloud); sync(b, cloud);
  const c2 = b.conflicts.shift();
  Object.assign(b, S.resolve(b, c2, 'theirs'));
  sync(b, cloud);
  assert.strictEqual(b.local.remitos[0].total, 400);
});

test('borrados y listas sin id (registro de cambios)', () => {
  const cloud = fakeCloud();
  const a = device({ ...start(), movements: [{ id: 'm1', amount: 1 }, { id: 'm2', amount: 2 }] }); sync(a, cloud);
  const b = device({}); sync(b, cloud);
  a.local = { ...a.local, movements: a.local.movements.filter(m => m.id !== 'm1'), log: [{ at: '1', what: 'Baja' }] };
  b.local = { ...b.local, log: [{ at: '2', what: 'Alta' }] };
  sync(a, cloud); sync(b, cloud); sync(a, cloud);
  for (const d of [a, b]) {
    assert.deepStrictEqual(d.local.movements.map(m => m.id), ['m2']);
    assert.strictEqual(d.local.log.length, 2);
  }
});

test('sin internet: se sigue cargando y al volver se sube todo', () => {
  const cloud = fakeCloud();
  const a = device(start()); sync(a, cloud);
  const b = device({}); sync(b, cloud);
  // A sin conexión hace tres remitos; mientras tanto B hace uno.
  a.local = { ...a.local, remitos: [rem('x1', 1), rem('x2', 2), rem('x3', 3)], remitoNumbering: { prefix: '0001', next: 4 } };
  b.local = { ...b.local, remitos: [rem('y1', 1)], remitoNumbering: { prefix: '0001', next: 2 } };
  sync(b, cloud);
  sync(a, cloud); sync(b, cloud);
  const nums = a.local.remitos.map(r => r.number).sort();
  assert.deepStrictEqual(nums, ['R 0001-00000001', 'R 0001-00000002', 'R 0001-00000003', 'R 0001-00000004']);
  assert.strictEqual(a.local.remitos.find(r => r.id === 'y1').number, 'R 0001-00000001');
  assert.deepStrictEqual(b.local.remitos.map(r => r.number).sort(), nums);
});

test('merge3: listas con id dentro de una cosa (renglones, cobros aplicados)', () => {
  const base = { items: [{ id: 'a', q: 1 }] };
  const mine = { items: [{ id: 'a', q: 2 }] };
  const theirs = { items: [{ id: 'a', q: 1 }, { id: 'b', q: 5 }] };
  assert.deepStrictEqual(S.merge3(base, mine, theirs).value, { items: [{ id: 'a', q: 2 }, { id: 'b', q: 5 }] });
  assert.ok(S.merge3({ x: 1 }, undefined, { x: 2 }).conflict);
});

test('la firma de quién tocó por última vez no hace chocar', () => {
  const b = { id: 'r1', total: 1, sent: null };
  const m = S.merge3(b, { ...b, total: 2, updatedBy: 'Mariano', updatedAt: '1' }, { ...b, sent: true, updatedBy: 'Carolina', updatedAt: '2' });
  assert.deepStrictEqual(m.value, { id: 'r1', total: 2, sent: true, updatedBy: 'Carolina', updatedAt: '2' });
});

test('cuenta nueva: los contadores no se suben, así el primer número no sale salteado', () => {
  const d = device({ ...start(), purchaseSeq: 1, clientSeq: 1, routeSeq: 1, purchases: [{ id: 'p1', number: 'CP-0001' }] });
  const sent = S.pending(d);
  const keys = sent.map(c => c.coll + '/' + c.rid);
  assert.ok(keys.includes('purchases/p1'));
  for (const k of ['_/purchaseSeq', '_/clientSeq', '_/routeSeq']) assert.ok(!keys.includes(k), k + ' no se sube');
  assert.ok(keys.includes('_/remitoNumbering'), 'la numeración de remitos elegida sí se sube');
});
