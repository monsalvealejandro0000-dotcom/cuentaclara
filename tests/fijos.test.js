// Fase 18: fijos de cada mes, registro rápido y app instalable (docs/18-app-en-el-celular.md).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startServer, registerUser, movement, expense } from './helpers.js';
import { setPlanByAdmin } from '../server/plans.js';
import { occurrenceDate, MAX_CATCH_UP_MONTHS } from '../server/recurring.js';
import { lineAmounts } from '../server/calc.js';
import { baseFromTotal } from '../web/src/lib/amounts.ts';

// Reloj del servidor que las pruebas mueven a mano (mediodía en Colombia).
const clock = { today: '2026-11-02' };
let srv;
before(async () => {
  srv = await startServer({ now: () => new Date(`${clock.today}T12:00:00-05:00`) });
});
after(() => srv.destroy());

const arriendo = (overrides = {}) => ({
  type: 'gasto',
  concept: 'Arriendo de la oficina',
  category: 'Arriendo',
  base_cents: 120000000,
  vat_rate: 0,
  deductible: true,
  notes: '',
  day: 5,
  ...overrides,
});

const listMovements = async (c, q = '') => (await c.get(`/api/movements${q}`)).data.movements;
const fromFixed = (list, id) => list.filter((m) => m.recurring_id === id).sort((a, b) => a.date.localeCompare(b.date));

test('fecha de un fijo: el día elegido, o el último día si el mes es más corto', () => {
  assert.equal(occurrenceDate('2026-11', 5), '2026-11-05');
  assert.equal(occurrenceDate('2026-11', 31), '2026-11-30');
  assert.equal(occurrenceDate('2027-02', 31), '2027-02-28');
  assert.equal(occurrenceDate('2028-02', 30), '2028-02-29'); // bisiesto
});

test('registro rápido: del valor pagado con IVA incluido a la base, y el servidor da el mismo total', () => {
  // $50.000 con IVA del 19 %: base 42.016,81 + IVA 7.983,19.
  assert.equal(baseFromTotal(5000000, 19), 4201681);
  assert.equal(baseFromTotal(5000000, 0), 5000000, 'sin IVA, la base es el total');
  for (const rate of [19, 5]) {
    for (const total of [100, 99999, 5000000, 11900000, 123456789, 99_999_999_999]) {
      const base = baseFromTotal(total, rate);
      const { total: server } = lineAmounts({ type: 'gasto', base_cents: base, vat_rate: rate });
      assert.ok(Math.abs(server - total) <= 1, `${total} al ${rate} %: el servidor guarda ${server}`);
    }
  }
  // Valores en pesos: casi siempre exacto. Cuando base + IVA redondeado no puede dar ese total, queda a 1 centavo
  // (igual que en el formulario completo, que parte de la base).
  let exact = 0;
  let count = 0;
  for (let pesos = 1000; pesos <= 2_000_000; pesos += 7919) {
    const base = baseFromTotal(pesos * 100, 19);
    const saved = lineAmounts({ type: 'gasto', base_cents: base, vat_rate: 19 }).total;
    assert.ok(Math.abs(saved - pesos * 100) <= 1, `$${pesos}`);
    count++;
    if (saved === pesos * 100) exact++;
  }
  assert.ok(exact / count > 0.8, `${exact} de ${count} exactos`);
});

test('un fijo se anota solo el día que toca, una vez por mes, y se pone al día si la persona no entra', async () => {
  clock.today = '2026-11-02';
  const { c } = await registerUser(srv.baseUrl);
  const r = await c.post('/api/recurring', arriendo());
  assert.equal(r.status, 201);
  const id = r.data.item.id;
  assert.equal(r.data.generated, 0, 'el día 5 aún no llega');
  assert.equal(r.data.item.next_date, '2026-11-05');
  assert.deepEqual(r.data.item.amounts, { base: 120000000, vat: 0, irpf: 0, total: 120000000 });
  assert.equal((await listMovements(c)).length, 0);

  clock.today = '2026-11-05';
  let mine = fromFixed(await listMovements(c), id);
  assert.deepEqual(mine.map((m) => m.date), ['2026-11-05']);
  assert.equal(mine[0].concept, 'Arriendo de la oficina');
  assert.equal(mine[0].category, 'Arriendo');
  assert.equal(mine[0].amounts.total, 120000000);

  // Varias peticiones el mismo día: nunca se repite.
  await c.get('/api/summary?month=2026-11');
  await c.get('/api/movements');
  assert.equal(fromFixed(await listMovements(c), id).length, 1);

  // Tres meses sin entrar: se anotan diciembre, enero y febrero de una vez.
  clock.today = '2027-02-10';
  mine = fromFixed(await listMovements(c), id);
  assert.deepEqual(mine.map((m) => m.date), ['2026-11-05', '2026-12-05', '2027-01-05', '2027-02-05']);
  const list = (await c.get('/api/recurring')).data;
  assert.equal(list.items[0].next_date, '2027-03-05');
  assert.equal(list.monthly.gasto, 120000000);
  assert.equal(list.monthly.ingreso, 0);

  // El resumen del mes ya cuenta el arriendo.
  const s = (await c.get('/api/summary?month=2027-02')).data;
  assert.equal(s.monthSummary.expenses, 120000000);
});

test('día 31: en los meses cortos se anota el último día', async () => {
  clock.today = '2027-01-31';
  const { c } = await registerUser(srv.baseUrl);
  const { item } = (await c.post('/api/recurring', arriendo({ day: 31 }))).data;
  clock.today = '2027-04-30';
  assert.deepEqual(
    fromFixed(await listMovements(c), item.id).map((m) => m.date),
    ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'],
  );
});

test('al crear un fijo cuyo día ya pasó: se anota el de este mes, salvo que la persona diga que no', async () => {
  clock.today = '2026-11-20';
  const { c } = await registerUser(srv.baseUrl);
  const yes = await c.post('/api/recurring', arriendo({ day: 5 }));
  assert.equal(yes.data.generated, 1);
  assert.equal(yes.data.item.next_date, '2026-12-05');
  const no = await c.post('/api/recurring', arriendo({ day: 5, concept: 'Internet', category: 'Servicios públicos', include_current: false }));
  assert.equal(no.data.generated, 0);
  assert.equal(no.data.item.next_date, '2026-12-05');
  const list = await listMovements(c);
  assert.equal(fromFixed(list, yes.data.item.id).length, 1);
  assert.equal(fromFixed(list, no.data.item.id).length, 0);
});

test('si la persona borra un movimiento anotado por un fijo, no vuelve a aparecer', async () => {
  clock.today = '2026-11-05';
  const { c } = await registerUser(srv.baseUrl);
  const { item } = (await c.post('/api/recurring', arriendo())).data;
  const [m] = fromFixed(await listMovements(c), item.id);
  assert.equal((await c.del(`/api/movements/${m.id}`)).status, 204);
  assert.equal(fromFixed(await listMovements(c), item.id).length, 0);
  clock.today = '2026-11-28';
  assert.equal(fromFixed(await listMovements(c), item.id).length, 0, 'noviembre ya contaba como anotado');
  clock.today = '2026-12-05';
  assert.deepEqual(fromFixed(await listMovements(c), item.id).map((x) => x.date), ['2026-12-05']);
});

test('editar un fijo cambia solo los meses que faltan; quitarlo deja lo ya anotado', async () => {
  clock.today = '2026-11-05';
  const { c } = await registerUser(srv.baseUrl);
  const { item } = (await c.post('/api/recurring', arriendo())).data;
  const up = await c.put(`/api/recurring/${item.id}`, arriendo({ base_cents: 130000000, concept: 'Arriendo (nuevo canon)' }));
  assert.equal(up.status, 200);
  assert.equal(up.data.item.amounts.total, 130000000);
  clock.today = '2026-12-05';
  let mine = fromFixed(await listMovements(c), item.id);
  assert.deepEqual(mine.map((m) => [m.date, m.base_cents, m.concept]), [
    ['2026-11-05', 120000000, 'Arriendo de la oficina'],
    ['2026-12-05', 130000000, 'Arriendo (nuevo canon)'],
  ]);
  // Los movimientos anotados se editan como cualquier otro.
  assert.equal((await c.put(`/api/movements/${mine[0].id}`, { ...expense({ category: 'Arriendo' }), date: '2026-11-05' })).status, 200);

  assert.equal((await c.del(`/api/recurring/${item.id}`)).status, 204);
  assert.equal((await c.get('/api/recurring')).data.items.length, 0);
  const all = await listMovements(c);
  assert.equal(all.length, 2, 'lo ya anotado se queda');
  assert.ok(all.every((m) => m.recurring_id === null));
  clock.today = '2027-01-05';
  assert.equal((await listMovements(c)).length, 2, 'ya no se anota más');
});

test('si alguien vuelve después de años, se anotan como mucho los últimos 24 meses', async () => {
  clock.today = '2026-11-05';
  const { c } = await registerUser(srv.baseUrl);
  const { item } = (await c.post('/api/recurring', arriendo())).data;
  clock.today = '2029-11-05';
  const mine = fromFixed(await listMovements(c), item.id);
  assert.equal(mine.length, 1 + MAX_CATCH_UP_MONTHS);
  assert.equal(mine[1].date, '2027-12-05');
  assert.equal(mine.at(-1).date, '2029-11-05');
});

test('«Se repite cada mes» al anotar un movimiento crea su fijo, que sigue desde el mes siguiente', async () => {
  clock.today = '2026-11-10';
  const { c } = await registerUser(srv.baseUrl);
  const r = await c.post('/api/movements', expense({ date: '2026-11-08', concept: 'Plan del celular', category: 'Servicios públicos', base_cents: 6000000, repeat_monthly: true }));
  assert.equal(r.status, 201);
  const fixedId = r.data.movement.recurring_id;
  assert.ok(fixedId, 'el movimiento queda unido a su fijo');
  const { items } = (await c.get('/api/recurring')).data;
  assert.equal(items.length, 1);
  assert.equal(items[0].day, 8);
  assert.equal(items[0].next_date, '2026-12-08');
  assert.equal(items[0].concept, 'Plan del celular');
  assert.equal(fromFixed(await listMovements(c), fixedId).length, 1, 'no se anota dos veces en noviembre');
  clock.today = '2026-12-08';
  assert.deepEqual(fromFixed(await listMovements(c), fixedId).map((m) => m.date), ['2026-11-08', '2026-12-08']);

  // Un movimiento de un mes que viene: el fijo empieza ese mes.
  const future = await c.post('/api/movements', movement({ date: '2027-01-15', repeat_monthly: true }));
  assert.equal(future.status, 201);
  const f = (await c.get('/api/recurring')).data.items.find((i) => i.id === future.data.movement.recurring_id);
  assert.equal(f.next_date, '2027-02-15');

  // Sin repeat_monthly: un movimiento normal.
  const plain = await c.post('/api/movements', expense({ date: '2026-12-08' }));
  assert.equal(plain.data.movement.recurring_id, null);
});

test('no se puede repetir cada mes un movimiento de un mes que ya pasó', async () => {
  clock.today = '2026-11-10';
  const { c } = await registerUser(srv.baseUrl);
  const r = await c.post('/api/movements', expense({ date: '2026-10-30', repeat_monthly: true }));
  assert.equal(r.status, 400);
  assert.match(r.data.error.fields.repeat_monthly, /este mes/);
  assert.equal((await c.get('/api/recurring')).data.items.length, 0);
  assert.equal((await listMovements(c)).length, 0, 'tampoco se guarda el movimiento');
  const bad = await c.post('/api/movements', expense({ repeat_monthly: 'sí' }));
  assert.equal(bad.status, 400);
});

test('validación de los fijos', async () => {
  clock.today = '2026-11-10';
  const { c } = await registerUser(srv.baseUrl);
  for (const day of [0, 32, 5.5, '5', null]) {
    const r = await c.post('/api/recurring', arriendo({ day }));
    assert.equal(r.status, 400, `día ${day}`);
    assert.ok(r.data.error.fields.day);
  }
  const r = await c.post('/api/recurring', arriendo({ concept: '', base_cents: -1, category: 'Facturación' }));
  assert.equal(r.status, 400);
  assert.ok(r.data.error.fields.concept);
  assert.ok(r.data.error.fields.base_cents);
  assert.ok(r.data.error.fields.category, 'Facturación no es una categoría de gasto');
  // Un ingreso fijo con retención.
  const ok = await c.post('/api/recurring', { type: 'ingreso', concept: 'Mensualidad cliente', category: 'Facturación', base_cents: 300000000, vat_rate: 19, irpf_rate: 10, day: 1 });
  assert.equal(ok.status, 201);
  assert.deepEqual(ok.data.item.amounts, { base: 300000000, vat: 57000000, irpf: 30000000, total: 327000000 });
  assert.equal((await c.get('/api/recurring')).data.monthly.ingreso, 327000000);
});

test('cada persona solo ve y cambia sus fijos', async () => {
  clock.today = '2026-11-10';
  const a = await registerUser(srv.baseUrl);
  const b = await registerUser(srv.baseUrl);
  const { item } = (await a.c.post('/api/recurring', arriendo())).data;
  assert.equal((await b.c.get('/api/recurring')).data.items.length, 0);
  assert.equal((await b.c.put(`/api/recurring/${item.id}`, arriendo())).status, 404);
  assert.equal((await b.c.del(`/api/recurring/${item.id}`)).status, 404);
  assert.equal((await a.c.get('/api/recurring')).data.items.length, 1);
  const anon = await fetch(`${srv.baseUrl}/api/recurring`);
  assert.equal(anon.status, 401);
});

test('el contador ve los fijos del cliente al día aunque el cliente no haya entrado', async () => {
  clock.today = '2026-11-02';
  const client = await registerUser(srv.baseUrl);
  const acc = await registerUser(srv.baseUrl);
  setPlanByAdmin(srv.app.db, acc.user.id, 'contador');
  await client.c.post('/api/recurring', arriendo());
  assert.equal((await client.c.post('/api/accountant', { email: acc.creds.email, authorize: true })).status, 200);
  const inv = (await acc.c.get('/api/clients')).data.invitations.find((i) => i.email === client.creds.email);
  assert.equal((await acc.c.post(`/api/clients/invitations/${inv.id}/accept`)).status, 204);
  clock.today = '2026-12-06';
  const r = await acc.c.get(`/api/clients/${inv.id}/movements`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.movements.map((m) => m.date).sort(), ['2026-11-05', '2026-12-05']);
});

test('registro rápido: categorías más usadas primero, IVA de la última vez y conceptos recientes', async () => {
  clock.today = '2026-11-10';
  const { c } = await registerUser(srv.baseUrl);
  let h = (await c.get('/api/movement-hints')).data;
  assert.equal(h.order.gasto[0], 'Seguridad social (salud y pensión)', 'sin movimientos, el orden de siempre');
  assert.deepEqual(h.last.gasto, {});

  await c.post('/api/movements', expense({ category: 'Transporte y viáticos', concept: 'Taxi', vat_rate: 0, date: '2026-11-01' }));
  await c.post('/api/movements', expense({ category: 'Transporte y viáticos', concept: 'taxi', vat_rate: 0, date: '2026-11-02' }));
  await c.post('/api/movements', expense({ category: 'Transporte y viáticos', concept: 'Bus', vat_rate: 0, date: '2026-11-03', deductible: false }));
  await c.post('/api/movements', expense({ category: 'Software y suscripciones', concept: 'Licencia', vat_rate: 19, date: '2026-11-04' }));
  await c.post('/api/movements', movement({ category: 'Ventas', irpf_rate: 4, vat_rate: 19 }));

  h = (await c.get('/api/movement-hints')).data;
  assert.deepEqual(h.order.gasto.slice(0, 2), ['Transporte y viáticos', 'Software y suscripciones']);
  assert.equal(h.order.gasto.length, 10, 'están todas las categorías');
  assert.equal(h.order.ingreso[0], 'Ventas');
  assert.deepEqual(h.last.gasto['Transporte y viáticos'], { vat_rate: 0, irpf_rate: 0, deductible: false }, 'lo de la última vez (Bus)');
  assert.deepEqual(h.last.ingreso.Ventas, { vat_rate: 19, irpf_rate: 4, deductible: true });
  assert.deepEqual(h.concepts.gasto['Transporte y viáticos'], ['Bus', 'taxi'], 'sin repetir Taxi/taxi, lo más reciente primero');

  // Otra persona no ve nada de esto.
  const other = await registerUser(srv.baseUrl);
  assert.deepEqual((await other.c.get('/api/movement-hints')).data.concepts.gasto, {});
});

test('app instalable: manifiesto, íconos, service worker y página sin conexión', async () => {
  const manifest = await fetch(`${srv.baseUrl}/manifest.webmanifest`);
  assert.equal(manifest.status, 200);
  assert.equal(manifest.headers.get('content-type'), 'application/manifest+json');
  const m = await manifest.json();
  assert.equal(m.name, 'CuentaClara');
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, '/#/dashboard');
  for (const size of ['192x192', '512x512']) assert.ok(m.icons.some((i) => i.sizes === size), size);
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  assert.deepEqual(m.shortcuts.map((s) => s.url), ['/#/dashboard?anotar=gasto', '/#/dashboard?anotar=ingreso']);
  for (const icon of [...m.icons, ...m.shortcuts.flatMap((s) => s.icons), { src: '/icons/apple-touch-icon.png' }]) {
    const r = await fetch(srv.baseUrl + icon.src);
    assert.equal(r.status, 200, icon.src);
    assert.equal(r.headers.get('content-type'), 'image/png');
    const png = Buffer.from(await r.arrayBuffer());
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    if (icon.sizes) assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes, `${icon.src} mide lo que dice`);
  }

  const index = await (await fetch(`${srv.baseUrl}/`)).text();
  assert.match(index, /<link rel="manifest" href="\/manifest.webmanifest"/);
  assert.match(index, /<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon.png"/);

  const sw = await fetch(`${srv.baseUrl}/sw.js`);
  assert.equal(sw.status, 200);
  assert.match(sw.headers.get('content-type'), /^text\/javascript/);
  assert.equal(sw.headers.get('cache-control'), 'no-cache', 'una versión nueva del service worker llega en la siguiente visita');
  const swText = await sw.text();
  assert.match(swText, /\/offline\.html/);
  assert.doesNotMatch(swText, /\/api\//, 'el service worker no guarda datos de la API');
  assert.match((await fetch(`${srv.baseUrl}/`)).headers.get('content-security-policy'), /worker-src 'self';/);

  const offline = await fetch(`${srv.baseUrl}/offline.html`);
  assert.equal(offline.status, 200);
  const html = await offline.text();
  assert.match(html, /Sin conexión a internet/);
  const style = /<style>([\s\S]*?)<\/style>/.exec(html)[1];
  const hash = crypto.createHash('sha256').update(style.replace(/\r\n?/g, '\n'), 'utf8').digest('base64');
  assert.ok(offline.headers.get('content-security-policy').includes(`'sha256-${hash}'`), 'su <style> está permitido por su huella');
});
