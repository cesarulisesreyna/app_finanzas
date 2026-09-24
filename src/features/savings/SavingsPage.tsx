import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Archive, Pencil, Plus } from 'lucide-react';
import { useAccounts, useFinanceMutation, useGoals, useProfile } from '@/lib/queries';
import { api, errorMessage } from '@/lib/api-client';
import { useOnline } from '@/lib/online';
import { newIdempotencyKey } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { Field, Input, Select } from '@/components/ui/input';
import { Badge, Card, CardContent, Empty, ErrorState, Loading, PageHeader, Progress } from '@/components/ui/misc';
import { AmountInput, Money, useLookups, withFormData } from '@/components/common';
import { useFeedback } from '@/components/feedback';
import { amountField } from '@/features/transactions/QuickEntry';
import { GoalWizardSheet } from './GoalWizard';
import { centsToDecimalString, formatMXN, parseAmountToCents } from '@shared/money';
import { formatYMDShort, isValidYMD, todayInTimeZone } from '@shared/dates';
import type { SavingsGoalDTO } from '@shared/domain';

export function SavingsPage() {
  const [showArchived, setShowArchived] = useState(false);
  const goals = useGoals(showArchived);
  const { accountMap } = useLookups();
  const online = useOnline();
  const { toast, confirm } = useFeedback();
  const [editing, setEditing] = useState<SavingsGoalDTO | 'new' | null>(null);
  const [moving, setMoving] = useState<{ goal: SavingsGoalDTO; mode: 'reserve' | 'release' } | null>(null);
  const archive = useFinanceMutation(({ id, archived }: { id: string; archived: boolean }) => api.patch(`/savings/goals/${id}`, { archived }));
  const total = (goals.data ?? []).reduce((s, g) => s + g.reservedCents, 0);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Ahorro"
        subtitle="Reservar no mueve dinero: solo lo aparta del disponible para gastar."
        actions={
          <Button onClick={() => setEditing('new')} disabled={!online}>
            <Plus className="h-4 w-4" aria-hidden /> Nueva meta
          </Button>
        }
      />
      <Card>
        <CardContent className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Total reservado</span>
          <Money cents={total} className="text-xl font-bold" />
        </CardContent>
      </Card>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
        Mostrar metas archivadas
      </label>
      {goals.isLoading && <Loading />}
      {goals.isError && !goals.data && <ErrorState message={errorMessage(goals.error)} onRetry={() => goals.refetch()} />}
      {goals.data?.length === 0 && (
        <Card>
          <Empty title="Sin metas de ahorro">Crea una meta: fondo de emergencia, viaje, auto…</Empty>
        </Card>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {goals.data?.map((g) => (
          <Card key={g.id} className={g.archivedAt ? 'opacity-70' : undefined}>
            <CardContent className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">
                    {g.name} {g.archivedAt && <Badge>Archivada</Badge>}
                  </p>
                  {g.targetDate && <p className="text-xs text-muted-foreground">Fecha objetivo: {formatYMDShort(g.targetDate)}</p>}
                </div>
                <div className="flex">
                  {!g.archivedAt && (
                    <Button size="icon" variant="ghost" aria-label={`Editar ${g.name}`} onClick={() => setEditing(g)} disabled={!online}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={g.archivedAt ? `Restaurar ${g.name}` : `Archivar ${g.name}`}
                    disabled={!online || archive.isPending}
                    onClick={async () => {
                      if (!g.archivedAt && !(await confirm({ title: 'Archivar meta', description: 'Solo se pueden archivar metas sin dinero reservado.', confirmLabel: 'Archivar' }))) return;
                      try {
                        await archive.mutateAsync({ id: g.id, archived: !g.archivedAt });
                      } catch (err) {
                        toast(errorMessage(err), { tone: 'error' });
                      }
                    }}
                  >
                    <Archive className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <Money cents={g.reservedCents} className="text-2xl font-bold" />
                <span className="text-sm text-muted-foreground">
                  de <Money cents={g.targetCents} />
                </span>
              </div>
              <Progress value={g.percent} label={`Avance de ${g.name}`} />
              <p className="text-xs text-muted-foreground">
                {g.percent}% · faltan <Money cents={g.remainingCents} />
                {g.reservedByAccount.length > 0 &&
                  ` · en ${g.reservedByAccount.map((r) => accountMap.get(r.accountId)?.name ?? '—').join(', ')}`}
              </p>
              {!g.archivedAt && (
                <div className="flex gap-2">
                  <Button className="flex-1" onClick={() => setMoving({ goal: g, mode: 'reserve' })} disabled={!online}>
                    Reservar
                  </Button>
                  <Button
                    className="flex-1"
                    variant="outline"
                    onClick={() => setMoving({ goal: g, mode: 'release' })}
                    disabled={!online || g.reservedCents <= 0}
                  >
                    Liberar
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
      {editing === 'new' && <GoalWizardSheet onClose={() => setEditing(null)} />}
      {editing && editing !== 'new' && <GoalFormSheet goal={editing} onClose={() => setEditing(null)} />}
      {moving && <MoveSheet goal={moving.goal} mode={moving.mode} onClose={() => setMoving(null)} />}
    </div>
  );
}

const goalSchema = z.object({
  name: z.string().trim().min(1, { error: 'Requerido' }).max(60),
  target: amountField,
  targetDate: z.string().refine((v) => v === '' || isValidYMD(v), { error: 'Fecha inválida' }),
  accountId: z.string(),
});

function GoalFormSheetForm({ goal, onClose }: { goal?: SavingsGoalDTO; onClose: () => void }) {
  const accounts = useAccounts();
  const { toast } = useFeedback();
  const online = useOnline();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof goalSchema>>({
    resolver: zodResolver(goalSchema),
    defaultValues: {
      name: goal?.name ?? '',
      target: goal ? centsToDecimalString(goal.targetCents) : '',
      targetDate: goal?.targetDate ?? '',
      accountId: goal?.accountId ?? '',
    },
  });
  const save = useFinanceMutation((v: z.infer<typeof goalSchema>) => {
    const body = {
      name: v.name,
      targetCents: parseAmountToCents(v.target),
      targetDate: v.targetDate || null,
      accountId: v.accountId || null,
    };
    return goal ? api.patch(`/savings/goals/${goal.id}`, body) : api.post('/savings/goals', body);
  });
  const onSubmit = handleSubmit(async (v) => {
    try {
      await save.mutateAsync(v);
      toast(goal ? 'Meta actualizada' : 'Meta creada');
      onClose();
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  });
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={goal ? 'Editar meta' : 'Nueva meta de ahorro'}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label="Nombre" htmlFor="g-name" error={errors.name?.message}>
          <Input id="g-name" placeholder="Fondo de emergencia" {...register('name')} />
        </Field>
        <Field label="Importe objetivo" htmlFor="g-target" error={errors.target?.message}>
          <AmountInput id="g-target" {...register('target')} />
        </Field>
        <Field label="Fecha objetivo (opcional)" htmlFor="g-date" error={errors.targetDate?.message}>
          <Input id="g-date" type="date" {...register('targetDate')} />
        </Field>
        <Field label="Cuenta sugerida (opcional)" htmlFor="g-acc">
          <Select id="g-acc" {...register('accountId')}>
            <option value="">Ninguna</option>
            {accounts.data
              ?.filter((a) => !a.archivedAt)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </Select>
        </Field>
        <Button type="submit" size="lg" disabled={isSubmitting || !online}>
          {isSubmitting ? 'Guardando…' : 'Guardar'}
        </Button>
      </form>
    </Sheet>
  );
}

const moveSchema = z.object({
  amount: amountField,
  accountId: z.string().min(1, { error: 'Elige una cuenta' }),
  effectiveDate: z.string().refine(isValidYMD, { error: 'Fecha inválida' }),
});

function MoveSheetForm({ goal, mode, onClose }: { goal: SavingsGoalDTO; mode: 'reserve' | 'release'; onClose: () => void }) {
  const profile = useProfile();
  const accounts = useAccounts();
  const { toast } = useFeedback();
  const online = useOnline();
  const [idempotencyKey] = useState(newIdempotencyKey);
  const active = (accounts.data ?? []).filter((a) => !a.archivedAt);
  const releaseAccounts = goal.reservedByAccount.filter((r) => r.reservedCents > 0);
  const options =
    mode === 'reserve'
      ? active.map((a) => ({ id: a.id, label: `${a.name} · libre ${formatMXN(a.balanceCents - a.reservedCents)}` }))
      : releaseAccounts.map((r) => ({
          id: r.accountId,
          label: `${accounts.data?.find((a) => a.id === r.accountId)?.name ?? '—'} · reservado ${formatMXN(r.reservedCents)}`,
        }));
  const defaultAccount =
    mode === 'reserve'
      ? (goal.accountId && active.some((a) => a.id === goal.accountId) ? goal.accountId : (active.find((a) => a.isDefault)?.id ?? ''))
      : (releaseAccounts[0]?.accountId ?? '');
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof moveSchema>>({
    resolver: zodResolver(moveSchema),
    defaultValues: { amount: '', accountId: defaultAccount, effectiveDate: todayInTimeZone(profile.data?.timeZone) },
  });
  const save = useFinanceMutation((v: z.infer<typeof moveSchema>) =>
    api.post(`/savings/goals/${goal.id}/${mode}`, {
      amountCents: parseAmountToCents(v.amount),
      accountId: v.accountId,
      effectiveDate: v.effectiveDate,
      idempotencyKey,
    }),
  );
  const onSubmit = handleSubmit(async (v) => {
    try {
      await save.mutateAsync(v);
      toast(mode === 'reserve' ? 'Dinero reservado' : 'Reserva liberada');
      onClose();
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  });

  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={mode === 'reserve' ? `Reservar para ${goal.name}` : `Liberar de ${goal.name}`}
      description={
        mode === 'reserve'
          ? 'El dinero sigue en tu cuenta; deja de contar como disponible para gastar.'
          : 'El dinero vuelve a estar disponible para gastar.'
      }
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label="Importe" htmlFor="mv-amount" error={errors.amount?.message}>
          <AmountInput id="mv-amount" large autoFocus {...register('amount')} />
        </Field>
        <Field label="Cuenta" htmlFor="mv-acc" error={errors.accountId?.message}>
          <Select id="mv-acc" {...register('accountId')}>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Fecha" htmlFor="mv-date" error={errors.effectiveDate?.message}>
          <Input id="mv-date" type="date" {...register('effectiveDate')} />
        </Field>
        <Button type="submit" size="lg" disabled={save.isPending || !online}>
          {save.isPending ? 'Guardando…' : mode === 'reserve' ? 'Reservar' : 'Liberar'}
        </Button>
      </form>
    </Sheet>
  );
}

const MoveSheet = withFormData(MoveSheetForm);

const GoalFormSheet = withFormData(GoalFormSheetForm);
