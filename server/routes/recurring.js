/**
 * Fijos de cada mes (fase 18): listar, crear, editar y quitar. La lógica que los anota está en server/recurring.js.
 */
import { Validator, notFound, parseId } from '../validation.js';
import { NOW_SQL } from '../db.js';
import { reply } from '../router.js';
import { lineAmounts } from '../calc.js';
import { generateRecurring, nextDate, occurrenceDate } from '../recurring.js';
import { movementFields } from './movements.js';

const SELECT = `SELECT id, type, concept, category, base_cents, vat_rate, irpf_rate, deductible, notes, day,
  start_month, last_month, created_at, updated_at FROM recurring`;

const toItem = (row) => ({
  id: row.id,
  type: row.type,
  concept: row.concept,
  category: row.category,
  base_cents: row.base_cents,
  vat_rate: row.vat_rate,
  irpf_rate: row.irpf_rate,
  deductible: row.deductible === 1,
  notes: row.notes,
  day: row.day,
  next_date: nextDate(row),
  amounts: lineAmounts(row),
  created_at: row.created_at,
  updated_at: row.updated_at,
});

function validateRecurring(body) {
  const v = new Validator(body);
  movementFields(v);
  const day = v.body.day;
  if (day === undefined || day === null || day === '') v.fail('day', 'Elige el día del mes');
  else if (!Number.isInteger(day) || day < 1 || day > 31) v.fail('day', 'Debe ser un día entre 1 y 31');
  else v.data.day = day;
  return v;
}

export function registerRecurringRoutes(router, { db, today }) {
  const findOwned = (userId, id) => {
    const row = db.prepare(`${SELECT} WHERE id = ? AND user_id = ?`).get(id, userId);
    if (!row) throw notFound('Fijo no encontrado');
    return row;
  };

  router.get('/api/recurring', ({ user }) => {
    const items = db.prepare(`${SELECT} WHERE user_id = ? ORDER BY type DESC, day, id`).all(user.id).map(toItem);
    const monthly = (type) => items.filter((i) => i.type === type).reduce((s, i) => s + i.amounts.total, 0);
    return { items, monthly: { ingreso: monthly('ingreso'), gasto: monthly('gasto') } };
  });

  // `include_current`: si el día de este mes ya pasó, ¿se anota también el de este mes? (por defecto, sí).
  router.post('/api/recurring', ({ user, body }) => {
    const v = validateRecurring(body);
    const includeCurrent = v.bool('include_current', true);
    const d = v.check();
    const t = today();
    const month = t.slice(0, 7);
    const skipCurrent = !includeCurrent && occurrenceDate(month, d.day) <= t;
    const r = db
      .prepare(
        `INSERT INTO recurring (user_id, type, concept, category, base_cents, vat_rate, irpf_rate, deductible, notes, day, start_month, last_month)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(user.id, d.type, d.concept, d.category, d.base_cents, d.vat_rate, d.irpf_rate, d.deductible ? 1 : 0, d.notes, d.day, month, skipCurrent ? month : null);
    const generated = generateRecurring(db, user.id, t);
    return reply(201, { item: toItem(findOwned(user.id, Number(r.lastInsertRowid))), generated });
  });

  // Los cambios valen para los meses que faltan; los movimientos ya anotados no cambian.
  router.put('/api/recurring/:id', ({ user, params, body }) => {
    const id = parseId(params.id);
    findOwned(user.id, id);
    const d = validateRecurring(body).check();
    db.prepare(
      `UPDATE recurring SET type = ?, concept = ?, category = ?, base_cents = ?, vat_rate = ?, irpf_rate = ?,
         deductible = ?, notes = ?, day = ?, updated_at = ${NOW_SQL}
       WHERE id = ? AND user_id = ?`,
    ).run(d.type, d.concept, d.category, d.base_cents, d.vat_rate, d.irpf_rate, d.deductible ? 1 : 0, d.notes, d.day, id, user.id);
    const generated = generateRecurring(db, user.id, today());
    return { item: toItem(findOwned(user.id, id)), generated };
  });

  // Deja de anotarse. Los movimientos que ya anotó se quedan en Movimientos.
  router.delete('/api/recurring/:id', ({ user, params }) => {
    const id = parseId(params.id);
    findOwned(user.id, id);
    db.prepare('DELETE FROM recurring WHERE id = ? AND user_id = ?').run(id, user.id);
    return undefined;
  });
}
