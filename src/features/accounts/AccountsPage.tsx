import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Archive, ArrowLeftRight, Pencil, Plus, RotateCcw, Star } from 'lucide-react';
import { useAccounts, useFinanceMutation } from '@/lib/queries';
import { api, errorMessage } from '@/lib/api-client';
import { useOnline } from '@/lib/online';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { Field, Input, Select } from '@/components/ui/input';
import { Badge, Card, CardContent, Empty, ErrorState, Loading, PageHeader } from '@/components/ui/misc';
import { AmountInput, Money } from '@/components/common';
import { useFeedback } from '@/components/feedback';
import { TransferSheet } from '@/features/transactions/TransactionsPage';
import { toCentsSigned } from '@/features/onboarding/OnboardingPage';
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, type AccountDTO } from '@shared/domain';
import { parseAmountToCents } from '@shared/money';

export function AccountsPage() {
  const [showArchived, setShowArchived] = useState(false);
  const accounts = useAccounts(showArchived);
  const online = useOnline();
  const { toast, confirm } = useFeedback();
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<AccountDTO | null>(null);
  const [transfer, setTransfer] = useState(false);
  const patch = useFinanceMutation(({ id, body }: { id: string; body: Record<string, unknown> }) => api.patch(`/accounts/${id}`, body));
  const total = (accounts.data ?? []).reduce((s, a) => s + a.balanceCents, 0);

  const run = async (id: string, body: Record<string, unknown>, ok: string) => {
    try {
      await patch.mutateAsync({ id, body });
      toast(ok);
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Cuentas"
        subtitle="Efectivo, débito, nómina y ahorro. El saldo se calcula a partir de tus movimientos."
        actions={
          <>
            <Button onClick={() => setCreating(true)} disabled={!online}>
              <Plus className="h-4 w-4" aria-hidden /> Nueva cuenta
            </Button>
            <Button variant="outline" onClick={() => setTransfer(true)} disabled={!online}>
              <ArrowLeftRight className="h-4 w-4" aria-hidden /> Transferir
            </Button>
          </>
        }
      />
      <Card>
        <CardContent className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Saldo real total</span>
          <Money cents={total} tone="auto" className="text-xl font-bold" />
        </CardContent>
      </Card>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
        Mostrar archivadas
      </label>
      {accounts.isLoading && <Loading />}
      {accounts.isError && <ErrorState message={errorMessage(accounts.error)} onRetry={() => accounts.refetch()} />}
      {accounts.data?.length === 0 && (
        <Card>
          <Empty title="Sin cuentas" />
        </Card>
      )}
      <ul className="flex flex-col gap-2">
        {accounts.data?.map((a) => (
          <li key={a.id}>
            <Card className={a.archivedAt ? 'opacity-70' : undefined}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="flex flex-wrap items-center gap-1.5 font-semibold">
                    {a.name}
                    {a.isDefault && <Badge tone="accent">Predeterminada</Badge>}
                    {a.archivedAt && <Badge>Archivada</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {ACCOUNT_TYPE_LABELS[a.type]} · saldo inicial <Money cents={a.openingBalanceCents} />
                    {a.reservedCents > 0 && (
                      <>
                        {' '}
                        · <Money cents={a.reservedCents} /> reservados
                      </>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Money cents={a.balanceCents} tone="auto" className="mr-2 text-lg font-bold" />
                  {!a.archivedAt && !a.isDefault && (
                    <Button size="icon" variant="ghost" aria-label={`Hacer predeterminada ${a.name}`} disabled={!online} onClick={() => run(a.id, { isDefault: true }, 'Cuenta predeterminada actualizada')}>
                      <Star className="h-4 w-4" />
                    </Button>
                  )}
                  {!a.archivedAt && (
                    <Button size="icon" variant="ghost" aria-label={`Renombrar ${a.name}`} disabled={!online} onClick={() => setRenaming(a)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={a.archivedAt ? `Restaurar ${a.name}` : `Archivar ${a.name}`}
                    disabled={!online || patch.isPending}
                    onClick={async () => {
                      if (a.archivedAt) return run(a.id, { archived: false }, 'Cuenta restaurada');
                      const ok = await confirm({
                        title: 'Archivar cuenta',
                        description: 'Las cuentas no se borran: se archivan y conservan su historial. Solo se puede archivar con saldo en cero.',
                        confirmLabel: 'Archivar',
                      });
                      if (ok) await run(a.id, { archived: true }, 'Cuenta archivada');
                    }}
                  >
                    {a.archivedAt ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      {creating && <AccountFormSheet onClose={() => setCreating(false)} />}
      {renaming && <RenameSheet account={renaming} onClose={() => setRenaming(null)} />}
      {transfer && <TransferSheet onClose={() => setTransfer(false)} />}
    </div>
  );
}

const createSchema = z.object({
  name: z.string().trim().min(1, { error: 'Requerido' }).max(60),
  type: z.enum(ACCOUNT_TYPES),
  opening: z.string().refine((v) => {
    const t = v.trim();
    return t === '' || parseAmountToCents(t.startsWith('-') ? t.slice(1) : t) !== null;
  }, { error: 'Importe inválido' }),
  isDefault: z.boolean(),
});

function AccountFormSheet({ onClose }: { onClose: () => void }) {
  const { toast } = useFeedback();
  const online = useOnline();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof createSchema>>({
    resolver: zodResolver(createSchema),
    defaultValues: { name: '', type: 'cash', opening: '', isDefault: false },
  });
  const save = useFinanceMutation((v: z.infer<typeof createSchema>) =>
    api.post('/accounts', { name: v.name, type: v.type, openingBalanceCents: toCentsSigned(v.opening), isDefault: v.isDefault }),
  );
  const onSubmit = handleSubmit(async (v) => {
    try {
      await save.mutateAsync(v);
      toast('Cuenta creada');
      onClose();
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  });
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title="Nueva cuenta">
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label="Nombre" htmlFor="ac-name" error={errors.name?.message}>
          <Input id="ac-name" placeholder="Efectivo, BBVA débito…" {...register('name')} />
        </Field>
        <Field label="Tipo" htmlFor="ac-type">
          <Select id="ac-type" {...register('type')}>
            {ACCOUNT_TYPES.map((t) => (
              <option key={t} value={t}>
                {ACCOUNT_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Saldo inicial" htmlFor="ac-open" error={errors.opening?.message} hint="Lo que hay hoy en la cuenta.">
          <AmountInput id="ac-open" {...register('opening')} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5" {...register('isDefault')} /> Usar como cuenta predeterminada
        </label>
        <Button type="submit" size="lg" disabled={isSubmitting || !online}>
          {isSubmitting ? 'Guardando…' : 'Crear cuenta'}
        </Button>
      </form>
    </Sheet>
  );
}

function RenameSheet({ account, onClose }: { account: AccountDTO; onClose: () => void }) {
  const { toast } = useFeedback();
  const online = useOnline();
  const [name, setName] = useState(account.name);
  const save = useFinanceMutation((n: string) => api.patch(`/accounts/${account.id}`, { name: n }));
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title="Renombrar cuenta">
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          try {
            await save.mutateAsync(name.trim());
            toast('Cuenta renombrada');
            onClose();
          } catch (err) {
            toast(errorMessage(err), { tone: 'error' });
          }
        }}
      >
        <Field label="Nombre" htmlFor="rn-name">
          <Input id="rn-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Button type="submit" size="lg" disabled={save.isPending || !online || !name.trim()}>
          {save.isPending ? 'Guardando…' : 'Guardar'}
        </Button>
      </form>
    </Sheet>
  );
}
