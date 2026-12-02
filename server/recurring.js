/**
 * Fijos de cada mes (fase 18, docs/18-app-en-el-celular.md): gastos e ingresos que se repiten igual todos
 * los meses (arriendo, internet, seguridad social, el pago fijo de un cliente…).
 *
 * Cada fijo se anota como un movimiento normal el día que toca. No hay tareas programadas: cada vez que la
 * persona (o su contador) usa la app, se anotan los que ya tocaban hasta hoy. Así funciona igual aunque el
 * servidor se reinicie o la persona pase semanas sin entrar.
 *
 * Reglas:
 * - Un fijo nunca anota dos movimientos del mismo mes (columna last_month + índice único).
 * - Si la persona borra un movimiento anotado por un fijo, no se vuelve a anotar.
 * - Editar un fijo cambia solo los meses que faltan; quitarlo deja los movimientos ya anotados.
 * - Si alguien vuelve después de mucho tiempo, se anotan como mucho los últimos 24 meses.
 */
import { transaction } from './db.js';
import { addMonths, lastDayOfMonth } from './calc.js';

export const MAX_CATCH_UP_MONTHS = 24;

const pad = (n) => String(n).padStart(2, '0');

/** Fecha del fijo en el mes `ym`: el día elegido, o el último del mes si ese mes es más corto (31 → 28 de febrero). */
export function occurrenceDate(ym, day) {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${pad(Math.min(day, lastDayOfMonth(y, m)))}`;
}

/** Próxima fecha en que el fijo se anotará (la primera que aún no está anotada). */
export function nextDate(row) {
  return occurrenceDate(row.last_month ? addMonths(row.last_month, 1) : row.start_month, row.day);
}

const INSERT = `INSERT OR IGNORE INTO movements
  (user_id, type, date, concept, category, base_cents, vat_rate, irpf_rate, deductible, notes, recurring_id, recurring_month)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/**
 * Anota los movimientos de los fijos de `userId` que ya tocaban hasta `today` (AAAA-MM-DD).
 * Devuelve cuántos anotó. Es rápido cuando no hay nada pendiente: una sola consulta.
 */
export function generateRecurring(db, userId, today) {
  const month = today.slice(0, 7);
  const pending = db
    .prepare('SELECT * FROM recurring WHERE user_id = ? AND (last_month IS NULL OR last_month < ?)')
    .all(userId, month);
  if (!pending.length) return 0;
  const oldest = addMonths(month, -(MAX_CATCH_UP_MONTHS - 1));
  let count = 0;
  for (const r of pending) {
    let ym = r.last_month ? addMonths(r.last_month, 1) : r.start_month;
    if (ym < oldest) ym = oldest;
    if (occurrenceDate(ym, r.day) > today) continue; // el de este mes aún no toca
    transaction(db, () => {
      const insert = db.prepare(INSERT);
      let last = r.last_month;
      while (ym <= month) {
        const date = occurrenceDate(ym, r.day);
        if (date > today) break;
        const res = insert.run(
          r.user_id, r.type, date, r.concept, r.category, r.base_cents, r.vat_rate, r.irpf_rate, r.deductible, r.notes, r.id, ym,
        );
        count += Number(res.changes);
        last = ym;
        ym = addMonths(ym, 1);
      }
      db.prepare('UPDATE recurring SET last_month = ? WHERE id = ?').run(last, r.id);
    });
  }
  return count;
}
