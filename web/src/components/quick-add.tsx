import * as React from 'react';
import { Repeat, SlidersHorizontal } from 'lucide-react';
import { api, errorFields, errorMessage } from '@/lib/api';
import { useAuthed } from '@/lib/session';
import { addDays, currencySymbol, currentMonth, formatDate, isDate, money, parseMoney, pctOf, todayISO } from '@/lib/format';
import { notifyDataChanged } from '@/lib/use-load';
import { baseFromTotal } from '@/lib/amounts';
import { WITHHOLDING_SHORT } from '@/lib/tax';
import type { Movement, MovementHints, MovementType } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { Input, Label, NativeSelect } from '@/components/ui/input';
import { SegmentedRadio } from '@/components/ui/segmented';
import { useToast } from '@/components/ui/toast';
import { FormError } from '@/components/common';
import { RateOptions, type MovementDraft } from '@/components/movement-dialog';
import { cn } from '@/lib/utils';

/**
 * Registro rápido (fase 18, docs/18-app-en-el-celular.md): anotar un gasto o un ingreso en segundos desde
 * cualquier pantalla. Valor, un toque en la categoría y Guardar; lo demás viene puesto y se puede cambiar.
 *
 * - Gasto: se escribe lo que se pagó, con el IVA incluido; la app separa la base y el IVA.
 * - Ingreso: se escribe el valor del servicio sin IVA (lo que se cobra antes de IVA y retención).
 * - Quien no es responsable de IVA no ve el IVA: sus gastos se guardan por el total y sus ingresos sin IVA.
 * - Cada categoría recuerda el IVA, la retención y el deducible de la última vez (GET /api/movement-hints).
 */

const SOCIAL_SECURITY = 'Seguridad social (salud y pensión)';
const QUICK_VAT = [19, 5, 0];

type When = 'hoy' | 'ayer' | 'otro';

/** Categoría de partida: la más usada de ese tipo, solo si la persona ya anotó alguno de ese tipo. */
const startCategory = (t: MovementType, h: MovementHints | null) => (h && Object.keys(h.last[t] ?? {}).length ? (h.order[t][0] ?? null) : null);

export function QuickAddDialog({ type: initialType, onClose, onMore }: { type: MovementType; onClose: () => void; onMore: (draft: MovementDraft) => void }) {
  const { settings, meta } = useAuthed();
  const toast = useToast();
  const amountRef = React.useRef<HTMLInputElement>(null);
  const [hints, setHints] = React.useState<MovementHints | null>(null);
  const [type, setType] = React.useState<MovementType>(initialType);
  const [amount, setAmount] = React.useState('');
  // Sin categoría elegida de entrada: así nadie anota un almuerzo como «Seguridad social» por no mirar.
  const [category, setCategory] = React.useState<string | null>(null);
  const [concept, setConcept] = React.useState('');
  const [when, setWhen] = React.useState<When>('hoy');
  const [otherDate, setOtherDate] = React.useState(() => addDays(todayISO(), -2));
  const [repeat, setRepeat] = React.useState(false);
  const [rates, setRates] = React.useState(() => defaultsFor(initialType, null, null));
  const [error, setError] = React.useState<string | null>(null);
  /** La persona ya eligió tipo o categoría: las ayudas que lleguen tarde no se lo cambian. */
  const touched = React.useRef(false);
  const [busy, setBusy] = React.useState(false);
  const vatShown = settings.vat_responsible;

  function defaultsFor(t: MovementType, cat: string | null, h: MovementHints | null) {
    const last = cat ? h?.last[t]?.[cat] : undefined;
    const vat = !settings.vat_responsible ? 0 : last ? last.vat_rate : cat === SOCIAL_SECURITY ? 0 : settings.default_vat_rate;
    return { vat, irpf: t === 'ingreso' ? (last?.irpf_rate ?? settings.default_irpf_rate) : 0, deductible: last?.deductible ?? true };
  }

  // Las ayudas no son imprescindibles: si fallan, el registro funciona con los valores de Configuración.
  React.useEffect(() => {
    let alive = true;
    api<MovementHints>('/movement-hints')
      .then((h) => {
        if (!alive) return;
        setHints(h);
        // Si la persona aún no tocó nada, empieza en su categoría más usada (solo si ya anotó alguna).
        const first = startCategory(initialType, h);
        if (!touched.current && first) {
          setCategory(first);
          setRates(defaultsFor(initialType, first, h));
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Aquí sí se abre el teclado de una vez: escribir el valor es lo primero que se hace.
  React.useEffect(() => {
    const t = setTimeout(() => amountRef.current?.focus(), 60);
    return () => clearTimeout(t);
  }, []);

  const pick = (t: MovementType, cat: string | null) => {
    touched.current = true;
    setType(t);
    setCategory(cat);
    setRates(defaultsFor(t, cat, hints));
    setError(null);
  };
  const categories = hints?.order[type] ?? meta.categories[type];
  const concepts = (category ? (hints?.concepts[type]?.[category] ?? []) : []).filter((c) => c.toLowerCase() !== concept.trim().toLowerCase());

  const date = when === 'hoy' ? todayISO() : when === 'ayer' ? addDays(todayISO(), -1) : otherDate;
  const canRepeat = isDate(date) && date.slice(0, 7) >= currentMonth();
  const typed = parseMoney(amount);
  const base = typed == null || typed <= 0 ? null : type === 'gasto' ? baseFromTotal(typed, rates.vat) : typed;
  const vat = base != null ? pctOf(base, rates.vat) : 0;
  const irpf = base != null && type === 'ingreso' ? pctOf(base, rates.irpf) : 0;

  function draft(): MovementDraft {
    return {
      type,
      date,
      concept: concept.trim(),
      category: category ?? meta.categories[type][0],
      base_cents: base,
      vat_rate: rates.vat,
      irpf_rate: rates.irpf,
      deductible: rates.deductible,
      repeat: repeat && canRepeat,
    };
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (base == null) {
      setError(typed != null ? 'El valor debe ser mayor que 0' : amount.trim() ? 'Ese valor no se entiende. Escríbelo así: 50.000' : 'Escribe el valor');
      amountRef.current?.focus();
      return;
    }
    if (!category) {
      setError('Toca una categoría');
      return;
    }
    if (when === 'otro' && !isDate(otherDate)) {
      setError('Elige la fecha');
      return;
    }
    setError(null);
    setBusy(true);
    const d = draft();
    try {
      const res = await api<{ movement: Movement }>('/movements', {
        method: 'POST',
        body: {
          type: d.type,
          date: d.date,
          concept: d.concept || d.category,
          category: d.category,
          base_cents: d.base_cents,
          vat_rate: d.vat_rate,
          irpf_rate: d.type === 'ingreso' ? d.irpf_rate : 0,
          deductible: d.type === 'gasto' ? d.deductible : true,
          notes: '',
          repeat_monthly: d.repeat,
        },
      });
      const m = res.movement;
      // En un gasto, lo que la persona escribió (base + IVA puede quedar a 1 centavo por el redondeo del IVA).
      const shown = m.type === 'gasto' && typed != null ? typed : m.amounts.total;
      toast(`${m.type === 'gasto' ? 'Gasto' : 'Ingreso'} anotado: ${money(shown)}${d.repeat ? ' · se repetirá cada mes' : ''}`);
      notifyDataChanged();
      onClose();
    } catch (err) {
      const fields = errorFields(err);
      setError(Object.values(fields)[0] || errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={type === 'gasto' ? 'Anotar un gasto' : 'Anotar un ingreso'}>
      <form noValidate onSubmit={submit} className="grid gap-5" data-testid="quick-add">
        <SegmentedRadio
          name="quick-type"
          label="¿Gasto o ingreso?"
          value={type}
          onChange={(t) => pick(t, startCategory(t, hints))}
          options={[
            { value: 'gasto', label: 'Gasto' },
            { value: 'ingreso', label: 'Ingreso' },
          ]}
        />

        <div className="grid gap-1.5">
          <Label htmlFor="qa-amount">{type === 'gasto' ? '¿Cuánto pagaste?' : vatShown ? '¿Cuánto cobraste? (sin IVA)' : '¿Cuánto cobraste?'}</Label>
          <div className="flex items-center gap-2 rounded-[18px] border border-border bg-background px-4 focus-within:ring-2 focus-within:ring-ring">
            <span className="text-2xl font-medium text-muted-foreground" aria-hidden="true">
              {currencySymbol()}
            </span>
            <input
              ref={amountRef}
              id="qa-amount"
              name="amount"
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="done"
              placeholder="0"
              aria-invalid={error && base == null ? true : undefined}
              aria-describedby="qa-summary"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="tabular h-16 w-full min-w-0 bg-transparent text-[32px] font-semibold tracking-[-0.03em] outline-none placeholder:text-muted-foreground/50"
            />
          </div>
        </div>

        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">Categoría</legend>
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <label
                key={c}
                className={cn(
                  'flex min-h-10 cursor-pointer items-center rounded-full border px-3.5 text-[13px] font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                  c === category
                    ? type === 'gasto'
                      ? 'border-negative/60 bg-negative/15 text-foreground'
                      : 'border-positive/60 bg-positive/15 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                <input type="radio" className="sr-only" name="quick-category" value={c} checked={c === category} onChange={() => pick(type, c)} />
                {c}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-1.5">
          <Label htmlFor="qa-concept">
            ¿En qué? <span className="font-normal text-muted-foreground">(opcional)</span>
          </Label>
          <Input id="qa-concept" name="concept" maxLength={200} placeholder={category ?? (type === 'gasto' ? 'Ej.: Almuerzo con un cliente' : 'Ej.: Diseño de un logo')} value={concept} onChange={(e) => setConcept(e.target.value)} />
          {concepts.length > 0 && (
            <div className="flex flex-wrap gap-1.5" aria-label="Conceptos que usaste antes">
              {concepts.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setConcept(c)}
                  className="min-h-9 max-w-full cursor-pointer truncate rounded-full bg-muted px-3 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {c}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid gap-2">
          <SegmentedRadio
            name="quick-when"
            label="¿Cuándo?"
            value={when}
            onChange={setWhen}
            options={[
              { value: 'hoy', label: 'Hoy' },
              { value: 'ayer', label: 'Ayer' },
              { value: 'otro', label: 'Otro día' },
            ]}
          />
          {when === 'otro' && (
            <Input type="date" aria-label="Fecha" value={otherDate} onChange={(e) => setOtherDate(e.target.value)} />
          )}
        </div>

        {(vatShown || type === 'ingreso') && (
          <div className="grid gap-3 rounded-[18px] border border-border bg-muted/40 p-3.5 sm:grid-cols-2">
            {vatShown && (
              <SegmentedRadio
                name="quick-vat"
                label={type === 'gasto' ? 'IVA incluido en lo que pagaste' : 'IVA que cobras'}
                value={String(rates.vat)}
                onChange={(v) => setRates((r) => ({ ...r, vat: Number(v) }))}
                options={[...new Set([...QUICK_VAT, rates.vat])].map((r) => ({ value: String(r), label: r ? `IVA ${String(r).replace('.', ',')} %` : 'Sin IVA' }))}
              />
            )}
            {type === 'ingreso' && (
              <NativeSelect aria-label="Retención en la fuente" value={rates.irpf} onChange={(e) => setRates((r) => ({ ...r, irpf: Number(e.target.value) }))}>
                <RateOptions rates={meta.irpfRates} selected={rates.irpf} labels={WITHHOLDING_SHORT} />
              </NativeSelect>
            )}
          </div>
        )}

        <p id="qa-summary" className="-mt-2 text-sm text-muted-foreground" aria-live="polite">
          {base == null ? (
            'Escribe el valor y toca la categoría. Lo demás ya está listo.'
          ) : type === 'gasto' ? (
            vat ? (
              <>
                Base <b className="tabular text-foreground">{money(base)}</b> + IVA <b className="tabular text-foreground">{money(vat)}</b>
                {!rates.deductible && ' · no deducible'}
              </>
            ) : (
              <>
                Gasto de <b className="tabular text-foreground">{money(base)}</b>
                {!rates.deductible && ' · no deducible'}
              </>
            )
          ) : (
            <>
              {vat > 0 && (
                <>
                  IVA <b className="tabular text-foreground">+{money(vat)}</b> ·{' '}
                </>
              )}
              {irpf > 0 && (
                <>
                  Retención <b className="tabular text-foreground">−{money(irpf)}</b> ·{' '}
                </>
              )}
              Te pagan <b className="tabular text-foreground">{money(base + vat - irpf)}</b>
            </>
          )}
        </p>

        {canRepeat && (
          <label className="flex cursor-pointer items-start gap-3 rounded-[18px] border border-border p-3.5 text-sm">
            <input type="checkbox" name="repeat" className="mt-0.5 size-5 shrink-0 accent-[var(--positive-ink)]" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
            <span>
              <span className="flex items-center gap-1.5 font-medium">
                <Repeat className="size-4" aria-hidden="true" /> Se repite cada mes
              </span>
              <span className="block text-xs text-muted-foreground">
                CuentaClara lo anotará solo el día {Number(date.slice(8))} de cada mes{date.slice(0, 7) > currentMonth() ? `, desde el ${formatDate(date)}` : ''}. Como el
                arriendo, el internet o la seguridad social.
              </span>
            </span>
          </label>
        )}

        <FormError message={error} />

        <DialogActions>
          <Button variant="outline" onClick={() => onMore(draft())}>
            <SlidersHorizontal /> Más opciones
          </Button>
          <Button type="submit" variant={type === 'gasto' ? 'expense' : 'income'} disabled={busy} className="font-semibold">
            {busy ? 'Guardando…' : type === 'gasto' ? 'Guardar gasto' : 'Guardar ingreso'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
