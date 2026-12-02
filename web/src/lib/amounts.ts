/**
 * Fase 18: del valor pagado (con el IVA incluido) a la base gravable, para el registro rápido.
 * Sin importaciones, para que las pruebas (tests/fijos.test.js) lo carguen directamente.
 */

/** Mismo redondeo que el servidor (server/calc.js → pctOf): tarifa en puntos básicos y aritmética entera. */
const pctOf = (cents: number, rate: number) => Math.round((cents * Math.round(rate * 100)) / 10000);

/**
 * Base de un total con IVA incluido (centavos). Elige la base con la que base + IVA da exactamente el total
 * que la persona escribió; si ninguna lo da, la más cercana.
 */
export function baseFromTotal(total: number, rate: number) {
  if (!rate) return total;
  const guess = Math.round((total * 10000) / (10000 + Math.round(rate * 100)));
  for (const b of [guess, guess - 1, guess + 1]) if (b > 0 && b + pctOf(b, rate) === total) return b;
  return guess;
}
