import * as React from 'react';
import { ArrowLeft, Plus, Repeat } from 'lucide-react';
import { api, errorFields, errorMessage } from '@/lib/api';
import { useAuthed } from '@/lib/session';
import { useLoad } from '@/lib/use-load';
import { amountExample, amountPlaceholder, centsToInput, currencySymbol, formatDate, longDate, money, parseMoney, pctOf, signedMoney, todayISO } from '@/lib/format';
import { VAT_LABELS, WITHHOLDING_SHORT } from '@/lib/tax';
import type { MovementType, Recurring } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { SegmentedRadio } from '@/components/ui/segmented';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/confirm';
import { EmptyState, ErrorState, Field, FormError, Loading, PageHeader, useFocusFirstError } from '@/components/common';
import { RateOptions } from '@/components/movement-dialog';

/**
 * Fijos de cada mes (fase 18, docs/18-app-en-el-celular.md): lo que se paga o se cobra igual todos los meses.
 * CuentaClara los anota solos en Movimientos el día que toca (server/recurring.js).
 */

const dayText = (day: number) => (day >= 29 ? `el día ${day} (o el último día, si el mes es más corto)` : `el día ${day}`);

export function FixedPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useLoad(() => api<{ items: Recurring[]; monthly: Record<MovementType, number> }>('/recurring'), []);
  const [dialog, setDialog] = React.useState<{ item?: Recurring } | null>(null);
  const items = data?.items ?? [];

  async function remove(item: Recurring) {
    const ok = await confirm({
      title: 'Quitar este fijo',
      message: `«${item.concept}» dejará de anotarse cada mes. Lo que ya se anotó se queda en Movimientos.`,
      confirmLabel: 'Quitar',
    });
    if (!ok) return;
    try {
      await api(`/recurring/${item.id}`, { method: 'DELETE' });
      toast('Fijo quitado');
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
    reload();
  }

  return (
    <>
      <ButtonLink variant="ghost" size="sm" href="#/movimientos" className="-ml-2 mb-2">
        <ArrowLeft /> Movimientos
      </ButtonLink>
      <PageHeader
        title="Fijos de cada mes"
        description="Lo que pagas o cobras igual todos los meses. CuentaClara lo anota solo en Movimientos el día que toca."
        actions={
          <Button onClick={() => setDialog({})}>
            <Plus /> Nuevo fijo
          </Button>
        }
      />

      {loading && !data ? (
        <Loading />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !items.length ? (
        <EmptyState
          title="Aún no tienes fijos"
          actions={
            <Button onClick={() => setDialog({})}>
              <Plus /> Nuevo fijo
            </Button>
          }
        >
          Por ejemplo el arriendo, el internet, el plan del celular, la seguridad social o el pago fijo de un cliente. Los anotas una vez y cada mes aparecen solos.
          También puedes marcar «Se repite cada mes» al anotar un gasto o un ingreso.
        </EmptyState>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-x-6 gap-y-2 px-1 text-sm" aria-live="polite">
            {data!.monthly.gasto > 0 && (
              <span className="flex items-center gap-1.5">
                <i className="size-2 rounded-full bg-negative" aria-hidden="true" />
                <span className="text-muted-foreground">Gastos fijos</span> <b className="tabular">{money(data!.monthly.gasto)}</b>
                <span className="text-muted-foreground">al mes</span>
              </span>
            )}
            {data!.monthly.ingreso > 0 && (
              <span className="flex items-center gap-1.5">
                <i className="size-2 rounded-full bg-positive" aria-hidden="true" />
                <span className="text-muted-foreground">Ingresos fijos</span> <b className="tabular">{money(data!.monthly.ingreso)}</b>
                <span className="text-muted-foreground">al mes</span>
              </span>
            )}
          </div>
          <ul className="grid gap-3" aria-label="Tus fijos">
            {items.map((it) => (
              <li key={it.id}>
                <Card className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:p-5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={it.type === 'ingreso' ? 'positive' : 'negative'}>{it.type === 'ingreso' ? 'Ingreso' : 'Gasto'}</Badge>
                      <span className="font-medium">{it.concept}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {it.category} · Cada mes, {dayText(it.day)}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                      <Repeat className="size-3.5" aria-hidden="true" /> Próximo: {longDate(it.next_date)}
                    </p>
                  </div>
                  <div className={`tabular whitespace-nowrap text-right text-lg font-semibold ${it.type === 'ingreso' ? 'text-positive-ink' : 'text-negative-ink'}`}>
                    {signedMoney(it.amounts.total, it.type)}
                  </div>
                  <div className="flex gap-1.5 max-sm:w-full max-sm:[&>*]:flex-1">
                    <Button variant="outline" size="sm" onClick={() => setDialog({ item: it })}>
                      Editar
                    </Button>
                    <Button variant="ghost-destructive" size="sm" onClick={() => remove(it)}>
                      Quitar
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
          <p className="mt-4 px-1 text-xs text-muted-foreground">
            Editar un fijo cambia solo los meses que faltan. Si un mes no pagaste o no cobraste algo, elimina ese movimiento en Movimientos: no se vuelve a anotar.
          </p>
        </>
      )}

      {dialog && (
        <FixedDialog
          item={dialog.item}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function FixedDialog({ item, onClose, onSaved }: { item?: Recurring; onClose: () => void; onSaved: () => void }) {
  const { settings, meta } = useAuthed();
  const toast = useToast();
  const formRef = React.useRef<HTMLFormElement>(null);
  const today = todayISO();
  const [f, setF] = React.useState(() => ({
    type: item?.type ?? ('gasto' as MovementType),
    concept: item?.concept ?? '',
    category: item?.category ?? meta.categories.gasto[0],
    base: centsToInput(item?.base_cents),
    vat: item?.vat_rate ?? (settings.vat_responsible ? settings.default_vat_rate : 0),
    irpf: item?.type === 'ingreso' ? item.irpf_rate : settings.default_irpf_rate,
    deductible: item?.deductible ?? true,
    notes: item?.notes ?? '',
    day: String(item?.day ?? Number(today.slice(8))),
    includeCurrent: true,
  }));
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  useFocusFirstError(formRef, errors);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const setType = (t: MovementType) => setF((s) => ({ ...s, type: t, category: meta.categories[t][0] }));
  const base = parseMoney(f.base);
  const vat = base != null ? pctOf(base, Number(f.vat)) : 0;
  const irpf = base != null && f.type === 'ingreso' ? pctOf(base, Number(f.irpf)) : 0;
  const day = Number(f.day);
  // Al crear: si el día de este mes ya pasó, se pregunta si se anota también el de este mes.
  const dayPassed = !item && Number.isInteger(day) && day >= 1 && day <= 31 && Math.min(day, lastDay(today)) <= Number(today.slice(8));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!f.concept.trim()) errs.concept = 'Escribe un concepto';
    if (base == null) errs.base_cents = `Valor no válido (ej.: ${amountExample()})`;
    else if (base <= 0) errs.base_cents = 'El valor debe ser mayor que 0';
    if (!Number.isInteger(day) || day < 1 || day > 31) errs.day = 'Elige un día entre 1 y 31';
    setFormError(null);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const body = {
      type: f.type,
      concept: f.concept,
      category: f.category,
      base_cents: base,
      vat_rate: Number(f.vat),
      irpf_rate: f.type === 'ingreso' ? Number(f.irpf) : 0,
      deductible: f.type === 'gasto' ? f.deductible : true,
      notes: f.notes,
      day,
      ...(item ? {} : { include_current: f.includeCurrent }),
    };
    setBusy(true);
    try {
      const res = item
        ? await api<{ generated: number }>(`/recurring/${item.id}`, { method: 'PUT', body })
        : await api<{ generated: number }>('/recurring', { method: 'POST', body });
      toast(
        item
          ? 'Fijo actualizado'
          : res.generated
            ? `Fijo guardado. Ya quedó anotado el de este mes.`
            : 'Fijo guardado. Se anotará solo el día que toca.',
      );
      onSaved();
    } catch (err) {
      setErrors(errorFields(err));
      setFormError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={item ? 'Editar fijo' : 'Nuevo fijo'} description="Se anota solo en Movimientos cada mes, el día que elijas.">
      <form ref={formRef} noValidate onSubmit={submit} className="grid gap-4">
        <FormError message={formError} />
        <SegmentedRadio
          name="type"
          label="¿Gasto o ingreso?"
          value={f.type}
          onChange={setType}
          options={[
            { value: 'gasto', label: 'Gasto' },
            { value: 'ingreso', label: 'Ingreso' },
          ]}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="ff-concept" label="Concepto" error={errors.concept}>
            <Input name="concept" maxLength={200} placeholder={f.type === 'gasto' ? 'Ej.: Arriendo de la oficina' : 'Ej.: Mensualidad Cliente S.A.S.'} value={f.concept} onChange={(e) => set('concept', e.target.value)} />
          </Field>
          <Field id="ff-category" label="Categoría" error={errors.category}>
            <NativeSelect name="category" value={f.category} onChange={(e) => set('category', e.target.value)}>
              {meta.categories[f.type].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="ff-base" label={`Base gravable (${currencySymbol()})`} error={errors.base_cents}>
            <Input name="base_cents" inputMode="decimal" autoComplete="off" placeholder={amountPlaceholder()} value={f.base} onChange={(e) => set('base', e.target.value)} />
          </Field>
          <Field id="ff-vat" label="IVA" error={errors.vat_rate}>
            <NativeSelect name="vat_rate" value={f.vat} onChange={(e) => set('vat', Number(e.target.value))}>
              <RateOptions rates={meta.vatRates} selected={Number(f.vat)} labels={VAT_LABELS} />
            </NativeSelect>
          </Field>
          {f.type === 'ingreso' && (
            <Field id="ff-irpf" label="Retención en la fuente" error={errors.irpf_rate}>
              <NativeSelect name="irpf_rate" value={f.irpf} onChange={(e) => set('irpf', Number(e.target.value))}>
                <RateOptions rates={meta.irpfRates} selected={Number(f.irpf)} labels={WITHHOLDING_SHORT} />
              </NativeSelect>
            </Field>
          )}
        </div>
        <Field id="ff-day" label="Día del mes" error={errors.day} hint={day >= 29 && day <= 31 ? 'En los meses más cortos se anota el último día.' : undefined}>
          <NativeSelect name="day" value={f.day} onChange={(e) => set('day', e.target.value)}>
            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                Día {d}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {dayPassed && (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 text-sm">
            <input type="checkbox" name="include_current" className="mt-0.5 size-5 shrink-0 accent-[var(--positive-ink)]" checked={f.includeCurrent} onChange={(e) => set('includeCurrent', e.target.checked)} />
            <span>
              <span className="font-medium">Anotar también el de este mes</span>
              <span className="block text-xs text-muted-foreground">
                El día {Math.min(day, lastDay(today))} de este mes ya pasó ({formatDate(`${today.slice(0, 8)}${String(Math.min(day, lastDay(today))).padStart(2, '0')}`)}). Desmárcalo si ya lo
                anotaste a mano.
              </span>
            </span>
          </label>
        )}
        {f.type === 'gasto' && (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 text-sm">
            <input type="checkbox" name="deductible" className="mt-0.5 size-5 shrink-0 accent-[var(--positive-ink)]" checked={f.deductible} onChange={(e) => set('deductible', e.target.checked)} />
            <span>
              <span className="font-medium">Gasto deducible</span>
              <span className="block text-xs text-muted-foreground">{settings.vat_responsible ? 'Resta en tu renta y su IVA es descontable.' : 'Resta en tu renta, con su IVA incluido (para ti es costo).'}</span>
            </span>
          </label>
        )}
        <Field id="ff-notes" label={<>Notas <span className="text-muted-foreground">(opcional)</span></>} error={errors.notes}>
          <Textarea name="notes" rows={2} maxLength={1000} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
        </Field>
        <div className="rounded-[18px] border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground" aria-live="polite">
          {base == null ? (
            'Escribe la base gravable para ver el total de cada mes.'
          ) : (
            <>
              Cada mes: total {f.type === 'ingreso' ? 'a cobrar' : 'pagado'} <b className="tabular font-medium text-foreground">{money(base + vat - irpf)}</b>
            </>
          )}
        </div>
        {item && <p className="text-xs text-muted-foreground">Los cambios valen para los meses que faltan. Lo ya anotado no cambia: si quieres, edítalo en Movimientos.</p>}
        <DialogActions>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Guardando…' : 'Guardar'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** Último día del mes de una fecha AAAA-MM-DD. */
function lastDay(iso: string) {
  const [y, m] = iso.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}
