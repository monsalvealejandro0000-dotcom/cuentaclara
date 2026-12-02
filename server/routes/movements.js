import { Validator, HttpError, validationError, notFound, parseId, isValidDate } from '../validation.js';
import { NOW_SQL, transaction } from '../db.js';
import { reply } from '../router.js';
import { CATEGORIES } from '../categories.js';
import { lineAmounts, summarize } from '../calc.js';
import { getSettings } from './settings.js';

export const MOVEMENT_SELECT = `
  SELECT m.id, m.type, m.date, m.concept, m.category, m.base_cents, m.vat_rate, m.irpf_rate,
         m.deductible, m.notes, m.invoice_id, i.number AS invoice_number, m.recurring_id, m.created_at, m.updated_at
  FROM movements m LEFT JOIN invoices i ON i.id = m.invoice_id`;

export const toMovement = (row) => ({ ...row, deductible: row.deductible === 1, amounts: lineAmounts(row) });

function validateMovement(body) {
  const v = new Validator(body);
  v.date('date');
  movementFields(v);
  return v.check();
}

/** Campos comunes de un movimiento y de un fijo (fase 18): todo menos la fecha. */
export function movementFields(v) {
  const type = v.oneOf('type', ['ingreso', 'gasto']);
  v.string('concept', { required: true, max: 200 });
  if (type) v.oneOf('category', CATEGORIES[type]);
  v.cents('base_cents');
  v.rate('vat_rate');
  if (type === 'gasto') {
    v.data.irpf_rate = 0;
    v.bool('deductible', true);
  } else {
    v.rate('irpf_rate', { required: false, fallback: 0 });
    v.data.deductible = true;
  }
  v.string('notes', { max: 1000 });
  return v.data;
}

function findOwned(db, userId, id) {
  const row = db.prepare(`${MOVEMENT_SELECT} WHERE m.id = ? AND m.user_id = ?`).get(id, userId);
  if (!row) throw notFound('Movimiento no encontrado');
  return row;
}

function assertNotLinked(row) {
  if (row.invoice_id) {
    throw new HttpError(
      409,
      'LINKED_TO_INVOICE',
      `Este ingreso se generó con la factura ${row.invoice_number}. Edítalo o elimínalo desde Facturas.`,
    );
  }
}

/**
 * Ayudas del registro rápido (fase 18), sacadas de los últimos movimientos de la persona:
 * - `order`: categorías de cada tipo, las más usadas primero (las que nunca usó, en el orden de siempre).
 * - `last`: IVA, retención y deducible que usó la última vez en cada categoría.
 * - `concepts`: hasta 4 conceptos recientes de cada categoría, para anotarlos con un toque.
 */
export function movementHints(db, userId) {
  const rows = db
    .prepare(
      `SELECT type, category, concept, vat_rate, irpf_rate, deductible FROM movements
       WHERE user_id = ? ORDER BY date DESC, id DESC LIMIT 500`,
    )
    .all(userId);
  const hints = { order: {}, last: {}, concepts: {} };
  for (const type of ['ingreso', 'gasto']) {
    const own = rows.filter((r) => r.type === type && CATEGORIES[type].includes(r.category));
    const uses = new Map();
    for (const r of own) uses.set(r.category, (uses.get(r.category) ?? 0) + 1);
    hints.order[type] = [...CATEGORIES[type]].sort((a, b) => (uses.get(b) ?? 0) - (uses.get(a) ?? 0));
    hints.last[type] = {};
    hints.concepts[type] = {};
    for (const r of own) {
      hints.last[type][r.category] ??= { vat_rate: r.vat_rate, irpf_rate: r.irpf_rate, deductible: r.deductible === 1 };
      const list = (hints.concepts[type][r.category] ??= []);
      if (list.length < 4 && !list.some((c) => c.toLowerCase() === r.concept.toLowerCase())) list.push(r.concept);
    }
  }
  return hints;
}

export function registerMovementRoutes(router, { db, today }) {
  router.get('/api/movement-hints', ({ user }) => movementHints(db, user.id));

  router.get('/api/movements', ({ user, query }) => {
    const where = ['m.user_id = ?'];
    const params = [user.id];
    const errors = {};

    for (const [key, op] of [['from', '>='], ['to', '<=']]) {
      const value = query.get(key);
      if (!value) continue;
      if (!isValidDate(value)) errors[key] = 'Fecha no válida';
      else {
        where.push(`m.date ${op} ?`);
        params.push(value);
      }
    }
    const type = query.get('type');
    if (type) {
      if (!['ingreso', 'gasto'].includes(type)) errors.type = 'Tipo no válido';
      else {
        where.push('m.type = ?');
        params.push(type);
      }
    }
    const category = query.get('category');
    if (category) {
      where.push('m.category = ?');
      params.push(category.slice(0, 100));
    }
    const q = (query.get('q') || '').trim().slice(0, 100);
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push("(m.concept LIKE ? ESCAPE '\\' OR m.notes LIKE ? ESCAPE '\\')");
      params.push(like, like);
    }
    if (Object.keys(errors).length) throw validationError(errors, 'Filtros no válidos');

    const rows = db
      .prepare(`${MOVEMENT_SELECT} WHERE ${where.join(' AND ')} ORDER BY m.date DESC, m.id DESC`)
      .all(...params);
    const { vat_responsible } = getSettings(db, user.id);
    return { movements: rows.map(toMovement), totals: summarize(rows, { vatResponsible: vat_responsible }) };
  });

  router.get('/api/movements/:id', ({ user, params }) => ({
    movement: toMovement(findOwned(db, user.id, parseId(params.id))),
  }));

  // `repeat_monthly` (fase 18): además del movimiento, crea un fijo que lo anota solo cada mes ese mismo día.
  // Este movimiento cuenta como el de su mes, así que el fijo empieza a anotar desde el mes siguiente.
  router.post('/api/movements', ({ user, body }) => {
    const v = new Validator(body);
    v.date('date');
    const d = movementFields(v);
    const repeat = v.bool('repeat_monthly', false);
    if (repeat && d.date && d.date.slice(0, 7) < today().slice(0, 7)) {
      v.fail('repeat_monthly', 'Solo se puede repetir cada mes un movimiento de este mes o de uno que viene.');
    }
    v.check();
    const id = transaction(db, () => {
      const month = repeat ? d.date.slice(0, 7) : null;
      const recurringId = repeat
        ? Number(
            db
              .prepare(
                `INSERT INTO recurring (user_id, type, concept, category, base_cents, vat_rate, irpf_rate, deductible, notes, day, start_month, last_month)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              )
              .run(user.id, d.type, d.concept, d.category, d.base_cents, d.vat_rate, d.irpf_rate, d.deductible ? 1 : 0, d.notes, Number(d.date.slice(8)), month, month)
              .lastInsertRowid,
          )
        : null;
      const r = db
        .prepare(
          `INSERT INTO movements (user_id, type, date, concept, category, base_cents, vat_rate, irpf_rate, deductible, notes, recurring_id, recurring_month)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(user.id, d.type, d.date, d.concept, d.category, d.base_cents, d.vat_rate, d.irpf_rate, d.deductible ? 1 : 0, d.notes, recurringId, month);
      return Number(r.lastInsertRowid);
    });
    return reply(201, { movement: toMovement(findOwned(db, user.id, id)) });
  });

  router.put('/api/movements/:id', ({ user, params, body }) => {
    const id = parseId(params.id);
    assertNotLinked(findOwned(db, user.id, id));
    const d = validateMovement(body);
    db.prepare(
      `UPDATE movements SET type = ?, date = ?, concept = ?, category = ?, base_cents = ?, vat_rate = ?,
         irpf_rate = ?, deductible = ?, notes = ?, updated_at = ${NOW_SQL}
       WHERE id = ? AND user_id = ?`,
    ).run(d.type, d.date, d.concept, d.category, d.base_cents, d.vat_rate, d.irpf_rate, d.deductible ? 1 : 0, d.notes, id, user.id);
    return { movement: toMovement(findOwned(db, user.id, id)) };
  });

  router.delete('/api/movements/:id', ({ user, params }) => {
    const id = parseId(params.id);
    assertNotLinked(findOwned(db, user.id, id));
    db.prepare('DELETE FROM movements WHERE id = ? AND user_id = ?').run(id, user.id);
    return undefined;
  });
}
