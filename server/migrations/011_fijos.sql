-- Fase 18: gastos e ingresos fijos que se anotan solos cada mes (docs/18-app-en-el-celular.md).
-- No cambia ningún movimiento ya guardado.

CREATE TABLE recurring (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        TEXT NOT NULL CHECK (type IN ('ingreso', 'gasto')),
  concept     TEXT NOT NULL,
  category    TEXT NOT NULL,
  base_cents  INTEGER NOT NULL CHECK (base_cents > 0),
  vat_rate    REAL NOT NULL CHECK (vat_rate BETWEEN 0 AND 100),
  irpf_rate   REAL NOT NULL DEFAULT 0 CHECK (irpf_rate BETWEEN 0 AND 100),
  deductible  INTEGER NOT NULL DEFAULT 1 CHECK (deductible IN (0, 1)),
  notes       TEXT NOT NULL DEFAULT '',
  -- Día del mes en que se anota (si el mes es más corto, el último día de ese mes).
  day         INTEGER NOT NULL CHECK (day BETWEEN 1 AND 31),
  -- Primer mes que se anota ('AAAA-MM') y último mes ya anotado (NULL: todavía ninguno).
  start_month TEXT NOT NULL,
  last_month  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_recurring_user ON recurring(user_id);

-- Movimientos anotados por un fijo: de qué fijo y de qué mes. Si se quita el fijo, sus movimientos se quedan.
ALTER TABLE movements ADD COLUMN recurring_id INTEGER REFERENCES recurring(id) ON DELETE SET NULL;
ALTER TABLE movements ADD COLUMN recurring_month TEXT;
-- Nunca dos movimientos del mismo fijo en el mismo mes.
CREATE UNIQUE INDEX idx_movements_recurring_month ON movements(recurring_id, recurring_month) WHERE recurring_id IS NOT NULL;
