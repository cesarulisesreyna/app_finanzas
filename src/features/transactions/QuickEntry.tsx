import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ChevronDown, Loader2, WifiOff } from 'lucide-react';
import { Sheet } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Segmented } from '@/components/ui/misc';
import { AmountInput, CategoryIcon } from '@/components/common';
import { useFeedback } from '@/components/feedback';
import { api, ApiError, errorMessage } from '@/lib/api-client';
import { enqueue } from '@/lib/outbox';
import { isOfflineEnabled } from '@/lib/offline-store';
import { useAccounts, useCategories, useFinanceMutation, useGoals, useProfile } from '@/lib/queries';
import { useOnline } from '@/lib/online';
import { cn, newIdempotencyKey, safeStorage } from '@/lib/utils';
import { applyPercent, centsToDecimalString, formatMXN, MAX_AMOUNT_CENTS, parseAmountToCents } from '@shared/money';
import { formatYMDShort, isValidYMD, todayInTimeZone } from '@shared/dates';
import type { LedgerEventDTO } from '@shared/domain';

type Kind = 'expense' | 'income';

const LAST_ACCOUNT_KEY = 'mf:lastAccountId';

export const amountField = z.string().refine(
  (v) => {
    const c = parseAmountToCents(v);
    return c !== null && c > 0 && c <= MAX_AMOUNT_CENTS;
  },
  { error: 'Escribe un importe mayor que cero, con máximo dos decimales' },
);

const schema = z.object({
  amount: amountField,
  categoryId: z.string().min(1, { error: 'Elige una categoría' }),
  accountId: z.string().min(1, { error: 'Elige una cuenta' }),
  effectiveDate: z.string().refine(isValidYMD, { error: 'Fecha inválida' }),
  note: z.string().max(280, { error: 'Máximo 280 caracteres' }),
});
type FormValues = z.infer<typeof schema>;

/** Valores iniciales opcionales (p. ej. registrar el sueldo con el monto ya puesto). */
export interface QuickEntryPrefill {
  amountCents?: number;
  categoryId?: string;
  effectiveDate?: string;
  note?: string;
}

interface QuickEntryApi {
  open: (kind?: Kind, prefill?: QuickEntryPrefill) => void;
}

const QuickEntryContext = createContext<QuickEntryApi | null>(null);

export function useQuickEntry(): QuickEntryApi {
  const ctx = useContext(QuickEntryContext);
  if (!ctx) throw new Error('useQuickEntry fuera de QuickEntryProvider');
  return ctx;
}

export function QuickEntryProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ open: boolean; kind: Kind; session: number; prefill?: QuickEntryPrefill }>({
    open: false,
    kind: 'expense',
    session: 0,
  });
  const [suggestion, setSuggestion] = useState<{ amountCents: number; accountId: string } | null>(null);
  const open = useCallback(
    (kind: Kind = 'expense', prefill?: QuickEntryPrefill) => setState((s) => ({ open: true, kind, prefill, session: s.session + 1 })),
    [],
  );
  const value = useMemo(() => ({ open }), [open]);

  return (
    <QuickEntryContext.Provider value={value}>
      {children}
      <Sheet
        open={state.open}
        onOpenChange={(o) => setState((s) => ({ ...s, open: o }))}
        title={state.kind === 'expense' ? 'Registrar gasto' : 'Registrar ingreso'}
      >
        {state.open && (
          <QuickEntryForm
            key={state.session}
            initialKind={state.kind}
            prefill={state.prefill}
            onKindChange={(kind) => setState((s) => ({ ...s, kind }))}
            onDone={(event) => {
              setState((s) => ({ ...s, open: false }));
              if (event?.kind === 'income' && event.accountId) setSuggestion({ amountCents: event.amountCents, accountId: event.accountId });
            }}
          />
        )}
      </Sheet>
      {suggestion && <SavingsSuggestion {...suggestion} onClose={() => setSuggestion(null)} />}
    </QuickEntryContext.Provider>
  );
}

function QuickEntryForm({
  initialKind,
  prefill,
  onKindChange,
  onDone,
}: {
  initialKind: Kind;
  prefill?: QuickEntryPrefill;
  onKindChange: (k: Kind) => void;
  onDone: (event: LedgerEventDTO | null) => void;
}) {
  const online = useOnline();
  const canQueue = isOfflineEnabled();
  const { toast } = useFeedback();
  const profile = useProfile();
  const accounts = useAccounts();
  const categories = useCategories();
  const [kind, setKind] = useState<Kind>(initialKind);
  const [showMore, setShowMore] = useState(false);
  // Una clave por acción: se conserva ante reintentos/doble clic y se renueva tras guardar.
  const [idempotencyKey] = useState(newIdempotencyKey);

  const today = todayInTimeZone(profile.data?.timeZone);
  const activeAccounts = useMemo(() => (accounts.data ?? []).filter((a) => !a.archivedAt), [accounts.data]);
  const defaultAccountId = useMemo(() => {
    const last = safeStorage.get(LAST_ACCOUNT_KEY);
    if (last && activeAccounts.some((a) => a.id === last)) return last;
    return activeAccounts.find((a) => a.isDefault)?.id ?? activeAccounts[0]?.id ?? '';
  }, [activeAccounts]);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    setFocus,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      amount: prefill?.amountCents ? centsToDecimalString(prefill.amountCents) : '',
      categoryId: prefill?.categoryId ?? '',
      accountId: defaultAccountId,
      effectiveDate: prefill?.effectiveDate ?? today,
      note: prefill?.note ?? '',
    },
  });

  useEffect(() => {
    if (!watch('accountId') && defaultAccountId) setValue('accountId', defaultAccountId);
  }, [defaultAccountId, setValue, watch]);

  // El foco va al importe cuando el formulario ya se muestra (tras cargar cuentas y categorías).
  const ready = !accounts.isLoading && !categories.isLoading;
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => setFocus('amount'), 50);
    return () => clearTimeout(t);
  }, [setFocus, ready]);

  const categoryId = watch('categoryId');
  const orderedCategories = useMemo(() => {
    const list = (categories.data?.items ?? []).filter((c) => c.type === kind && !c.archivedAt);
    const recent = categories.data?.recentIds ?? [];
    return [...list].sort((a, b) => {
      const ra = recent.indexOf(a.id);
      const rb = recent.indexOf(b.id);
      return (ra === -1 ? 99 : ra) - (rb === -1 ? 99 : rb);
    });
  }, [categories.data, kind]);

  const mutation = useFinanceMutation((values: FormValues) =>
    api.post<{ transaction: LedgerEventDTO; replayed: boolean }>('/transactions', {
      kind,
      amountCents: parseAmountToCents(values.amount),
      categoryId: values.categoryId,
      accountId: values.accountId,
      effectiveDate: values.effectiveDate,
      note: values.note.trim() || undefined,
      idempotencyKey,
    }),
  );

  // Sin conexión (o si la red falla a mitad del envío) el movimiento se guarda
  // en la cola del celular con la misma clave de idempotencia y se envía después.
  const saveOffline = async (values: FormValues) => {
    await enqueue({
      idempotencyKey,
      kind,
      amountCents: parseAmountToCents(values.amount)!,
      categoryId: values.categoryId,
      accountId: values.accountId,
      effectiveDate: values.effectiveDate,
      note: values.note.trim() || undefined,
    });
    safeStorage.set(LAST_ACCOUNT_KEY, values.accountId);
    toast(`${kind === 'expense' ? 'Gasto' : 'Ingreso'} guardado en tu celular. Se enviará al volver la conexión.`);
    onDone(null);
  };

  const onSubmit = handleSubmit(async (values) => {
    if (!online) {
      if (canQueue) await saveOffline(values);
      return;
    }
    try {
      const res = await mutation.mutateAsync(values);
      safeStorage.set(LAST_ACCOUNT_KEY, values.accountId);
      toast(`${kind === 'expense' ? 'Gasto' : 'Ingreso'} de ${formatMXN(res.transaction.amountCents)} guardado`);
      onDone(res.transaction);
    } catch (err) {
      if (canQueue && err instanceof ApiError && (err.code === 'NETWORK' || err.code === 'OFFLINE')) {
        await saveOffline(values);
        return;
      }
      // Los datos escritos se conservan; el usuario puede reintentar con la misma clave.
      toast(errorMessage(err), { tone: 'error' });
    }
  });

  const switchKind = (k: Kind) => {
    setKind(k);
    onKindChange(k);
    setValue('categoryId', '');
  };

  if (!accounts.data || !categories.data) {
    if (!online && !accounts.isLoading && !categories.isLoading) {
      return (
        <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-3 text-sm text-warning" role="alert">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          Sin conexión y sin tus cuentas guardadas en este celular. Conéctate una vez para poder registrar sin internet.
        </p>
      );
    }
    return (
      <div className="flex justify-center py-10" role="status">
        <Loader2 className="h-6 w-6 animate-spin" aria-label="Cargando" />
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <Segmented
        label="Tipo de movimiento"
        value={kind}
        onChange={switchKind}
        options={[
          { value: 'expense', label: 'Gasto' },
          { value: 'income', label: 'Ingreso' },
        ]}
      />

      <Field label="Importe" htmlFor="qe-amount" error={errors.amount?.message}>
        <AmountInput id="qe-amount" large aria-invalid={!!errors.amount} {...register('amount')} />
      </Field>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Categoría</legend>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {orderedCategories.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={categoryId === c.id}
              onClick={() => setValue('categoryId', c.id, { shouldValidate: true })}
              className={cn(
                'flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl border p-2 text-xs font-semibold',
                categoryId === c.id ? 'border-primary bg-accent text-accent-foreground ring-2 ring-primary' : 'border-border bg-card',
              )}
            >
              <CategoryIcon icon={c.icon} color={c.color} className="h-8 w-8" />
              <span className="line-clamp-1">{c.name}</span>
            </button>
          ))}
        </div>
        {errors.categoryId && (
          <p className="mt-1 text-sm text-danger" role="alert">
            {errors.categoryId.message}
          </p>
        )}
      </fieldset>

      <button
        type="button"
        className="flex items-center gap-1 self-start text-sm font-semibold text-primary"
        aria-expanded={showMore}
        onClick={() => setShowMore((v) => !v)}
      >
        <ChevronDown className={cn('h-4 w-4 transition-transform', showMore && 'rotate-180')} aria-hidden />
        Más opciones (cuenta, fecha, nota)
      </button>
      {!showMore && (
        <p className="-mt-3 text-xs text-muted-foreground">
          Cuenta: {activeAccounts.find((a) => a.id === watch('accountId'))?.name ?? '—'} · Fecha:{' '}
          {watch('effectiveDate') === today ? 'hoy' : formatYMDShort(watch('effectiveDate'))}
        </p>
      )}
      {showMore && (
        <div className="flex flex-col gap-3">
          <Field label="Cuenta" htmlFor="qe-account" error={errors.accountId?.message}>
            <Select id="qe-account" {...register('accountId')}>
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Fecha" htmlFor="qe-date" error={errors.effectiveDate?.message}>
            <Input id="qe-date" type="date" {...register('effectiveDate')} />
          </Field>
          <Field label="Nota (opcional)" htmlFor="qe-note" error={errors.note?.message}>
            <Textarea id="qe-note" maxLength={280} rows={2} {...register('note')} />
          </Field>
        </div>
      )}

      {!online && (
        <p className="flex items-center gap-2 rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning" role="alert">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
          {canQueue
            ? 'Sin conexión: se guardará en tu celular y se enviará cuando vuelva el internet.'
            : 'Sin conexión: no se puede guardar ahora.'}
        </p>
      )}

      <Button type="submit" size="lg" disabled={mutation.isPending || (!online && !canQueue)} className="w-full">
        {mutation.isPending ? (
          <>
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Guardando…
          </>
        ) : kind === 'expense' ? (
          'Guardar gasto'
        ) : (
          'Guardar ingreso'
        )}
      </Button>
    </form>
  );
}

/** Tras registrar un ingreso, sugiere reservar el % objetivo. No reserva sin confirmación. */
function SavingsSuggestion({ amountCents, accountId, onClose }: { amountCents: number; accountId: string; onClose: () => void }) {
  const profile = useProfile();
  const goals = useGoals();
  const { toast } = useFeedback();
  const [goalId, setGoalId] = useState('');
  const [idempotencyKey] = useState(newIdempotencyKey);
  const percent = profile.data?.savingsTargetPercent ?? 0;
  const suggested = applyPercent(amountCents, percent);
  const activeGoals = (goals.data ?? []).filter((g) => !g.archivedAt);
  const mutation = useFinanceMutation((id: string) =>
    api.post(`/savings/goals/${id}/reserve`, { amountCents: suggested, accountId, idempotencyKey }),
  );

  if (!profile.data || goals.isLoading || percent <= 0 || suggested <= 0 || activeGoals.length === 0) return null;
  const selected = goalId || activeGoals[0]!.id;

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title="¿Reservar para ahorro?" description={`Tu objetivo es ahorrar ${percent}% de cada ingreso.`}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          Sugerencia: reservar <strong className="tabular">{formatMXN(suggested)}</strong>. El dinero sigue en tu cuenta, pero deja de
          contar como disponible para gastar.
        </p>
        <Field label="Meta" htmlFor="sg-goal">
          <Select id="sg-goal" value={selected} onChange={(e) => setGoalId(e.target.value)}>
            {activeGoals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onClose}>
            Ahora no
          </Button>
          <Button
            className="flex-1"
            disabled={mutation.isPending}
            onClick={async () => {
              try {
                await mutation.mutateAsync(selected);
                toast(`Reservaste ${formatMXN(suggested)}`);
                onClose();
              } catch (err) {
                toast(errorMessage(err), { tone: 'error' });
              }
            }}
          >
            {mutation.isPending ? 'Guardando…' : 'Reservar'}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
