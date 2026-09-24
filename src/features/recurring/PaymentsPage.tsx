import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Archive, ChevronRight, Landmark, Pencil, Plus, RotateCcw } from 'lucide-react';
import { useDebts, useFinanceMutation, useOccurrences, useProfile, useRules } from '@/lib/queries';
import { api, errorMessage } from '@/lib/api-client';
import { useOnline } from '@/lib/online';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, Empty, ErrorState, Loading, PageHeader, Progress, Segmented } from '@/components/ui/misc';
import { Money, useLookups } from '@/components/common';
import { useFeedback } from '@/components/feedback';
import { OccurrenceRow } from './OccurrenceRow';
import { RuleFormSheet } from './RuleForm';
import { DebtWizardSheet } from '@/features/debts/DebtWizard';
import { RuleWizardSheet } from './RuleWizard';
import { FREQUENCY_LABELS } from '@shared/recurrence';
import { addDays, formatYMDShort, todayInTimeZone } from '@shared/dates';
import type { RecurringRuleDTO } from '@shared/domain';

type Tab = 'vencimientos' | 'compromisos' | 'deudas';

export function PaymentsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (['vencimientos', 'compromisos', 'deudas'].includes(params.get('tab') ?? '') ? params.get('tab') : 'vencimientos') as Tab;
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Pagos" subtitle="Lo que vence, tus pagos recurrentes y tus deudas" />
      <Segmented
        label="Sección"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'vencimientos', label: 'Vencimientos' },
          { value: 'compromisos', label: 'Recurrentes' },
          { value: 'deudas', label: 'Deudas' },
        ]}
      />
      {tab === 'vencimientos' && <OccurrencesTab />}
      {tab === 'compromisos' && <RulesTab />}
      {tab === 'deudas' && <DebtsTab />}
    </div>
  );
}

function OccurrencesTab() {
  const profile = useProfile();
  const today = todayInTimeZone(profile.data?.timeZone);
  const from = addDays(today, -31);
  const to = addDays(today, 62);
  const occ = useOccurrences(from, to);

  const groups = useMemo(() => {
    const items = occ.data?.items ?? [];
    return {
      overdue: items.filter((o) => o.status === 'overdue'),
      pending: items.filter((o) => o.status === 'pending'),
      done: items.filter((o) => o.status === 'paid' || o.status === 'skipped').reverse(),
    };
  }, [occ.data]);

  if (occ.isLoading) return <Loading />;
  if (occ.isError && !occ.data) return <ErrorState message={errorMessage(occ.error)} onRetry={() => occ.refetch()} />;
  if ((occ.data?.items.length ?? 0) === 0) {
    return (
      <Card>
        <Empty title="Nada por vencer">Agrega tu renta, internet o suscripciones en la pestaña Recurrentes.</Empty>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {groups.overdue.length > 0 && <OccurrenceGroup title="Vencidos" items={groups.overdue} />}
      <OccurrenceGroup title={`Próximos (hasta ${formatYMDShort(to)})`} items={groups.pending} />
      {groups.done.length > 0 && <OccurrenceGroup title="Pagados u omitidos recientes" items={groups.done} />}
    </div>
  );
}

function OccurrenceGroup({ title, items }: { title: string; items: NonNullable<ReturnType<typeof useOccurrences>['data']>['items'] }) {
  return (
    <Card>
      <CardContent>
        <h2 className="mb-1 font-semibold">{title}</h2>
        {items.length === 0 ? (
          <p className="py-3 text-sm text-muted-foreground">Nada por aquí.</p>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((o) => (
              <OccurrenceRow key={o.key} occurrence={o} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function RulesTab() {
  const [showArchived, setShowArchived] = useState(false);
  const rules = useRules(showArchived);
  const { accountMap, categoryMap } = useLookups();
  const debts = useDebts(true);
  const [editing, setEditing] = useState<RecurringRuleDTO | 'new' | null>(null);
  const { toast, confirm } = useFeedback();
  const online = useOnline();
  const archive = useFinanceMutation(({ id, archived }: { id: string; archived: boolean }) => api.patch(`/recurring/${id}`, { archived }));

  const toggleArchive = async (r: RecurringRuleDTO) => {
    const archiving = !r.archivedAt;
    if (archiving) {
      const ok = await confirm({
        title: `Desactivar ${r.name}`,
        description: `"${r.name}" dejará de generar vencimientos. El historial de pagos se conserva.`,
        confirmLabel: 'Desactivar',
      });
      if (!ok) return;
    }
    try {
      await archive.mutateAsync({ id: r.id, archived: archiving });
      toast(archiving ? `${r.name} desactivado` : `${r.name} reactivado`);
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Mostrar desactivados
        </label>
        <Button onClick={() => setEditing('new')} disabled={!online}>
          <Plus className="h-4 w-4" aria-hidden /> Nuevo pago recurrente
        </Button>
      </div>
      {rules.isLoading && <Loading />}
      {rules.isError && !rules.data && <ErrorState message={errorMessage(rules.error)} onRetry={() => rules.refetch()} />}
      {rules.data?.length === 0 && (
        <Card>
          <Empty title="Aún no tienes pagos recurrentes">Agrega renta, internet, celular o suscripciones para no olvidarlos.</Empty>
        </Card>
      )}
      <ul className="flex flex-col gap-2">
        {rules.data?.map((r) => (
          <li key={r.id}>
            <Card className={r.archivedAt ? 'opacity-70' : undefined}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 font-semibold">
                    {r.debtId && <Landmark className="h-4 w-4 text-muted-foreground" aria-label="Cuota de deuda" />}
                    {r.name}
                    {r.archivedAt && <Badge>Desactivado</Badge>}
                    {r.amountIsEstimate && <Badge>Estimado</Badge>}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {FREQUENCY_LABELS[r.frequency]} ·{' '}
                    {r.debtId
                      ? `Deuda: ${debts.data?.find((d) => d.id === r.debtId)?.name ?? '—'}`
                      : (categoryMap.get(r.categoryId ?? '')?.name ?? '—')}{' '}
                    · {accountMap.get(r.accountId)?.name ?? '—'}
                  </p>
                  {r.nextDueDate && !r.archivedAt && <p className="text-xs text-muted-foreground">Próximo: {formatYMDShort(r.nextDueDate)}</p>}
                </div>
                <div className="flex items-center gap-1">
                  <Money cents={r.expectedAmountCents} className="mr-2 font-semibold" />
                  {!r.archivedAt && (
                    <Button size="icon" variant="ghost" aria-label={`Editar ${r.name}`} onClick={() => setEditing(r)} disabled={!online}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={r.archivedAt ? `Reactivar ${r.name}` : `Desactivar ${r.name}`}
                    onClick={() => toggleArchive(r)}
                    disabled={!online || archive.isPending}
                  >
                    {r.archivedAt ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      {editing === 'new' && <RuleWizardSheet onClose={() => setEditing(null)} />}
      {editing && editing !== 'new' && <RuleFormSheet rule={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function DebtsTab() {
  const [showArchived, setShowArchived] = useState(false);
  const debts = useDebts(showArchived);
  const [creating, setCreating] = useState(false);
  const online = useOnline();
  const total = (debts.data ?? []).filter((d) => !d.archivedAt).reduce((s, d) => s + d.outstandingCents, 0);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm text-muted-foreground">Saldo pendiente total</p>
          <Money cents={total} className="text-xl font-bold" />
        </div>
        <Button onClick={() => setCreating(true)} disabled={!online}>
          <Plus className="h-4 w-4" aria-hidden /> Nueva deuda
        </Button>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
        Mostrar archivadas
      </label>
      <p className="text-xs text-muted-foreground">Las tarjetas de crédito se registran aquí como deudas, no como dinero disponible.</p>
      {debts.isLoading && <Loading />}
      {debts.isError && !debts.data && <ErrorState message={errorMessage(debts.error)} onRetry={() => debts.refetch()} />}
      {debts.data?.length === 0 && (
        <Card>
          <Empty title="Sin deudas registradas" />
        </Card>
      )}
      <ul className="flex flex-col gap-2">
        {debts.data?.map((d) => (
          <li key={d.id}>
            <Link to={`/pagos/deudas/${d.id}`} className="block">
              <Card className="transition-colors hover:border-primary">
                <CardContent className="flex flex-col gap-2 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold">
                      {d.name} {d.isSettled && <Badge tone="success">Liquidada</Badge>} {d.archivedAt && <Badge>Archivada</Badge>}
                    </p>
                    <span className="flex items-center gap-1">
                      <Money cents={d.outstandingCents} className="font-bold" />
                      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                    </span>
                  </div>
                  <Progress value={d.percentPaid} label={`Liquidado ${d.name}`} />
                  <p className="text-xs text-muted-foreground">
                    {d.percentPaid}% liquidado{d.nextDueDate ? ` · próximo vencimiento ${formatYMDShort(d.nextDueDate)}` : ''}
                  </p>
                </CardContent>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
      {creating && <DebtWizardSheet onClose={() => setCreating(false)} />}
    </div>
  );
}
