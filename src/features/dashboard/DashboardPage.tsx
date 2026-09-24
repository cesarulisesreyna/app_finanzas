import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, ChevronRight, Plus, TrendingDown, TrendingUp, Landmark } from 'lucide-react';
import { useDashboard, useProfile } from '@/lib/queries';
import { errorMessage } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardHeader, CardTitle, Empty, ErrorState, Loading, Progress } from '@/components/ui/misc';
import { Money, PeriodSelector, periodParams, type PeriodState } from '@/components/common';
import { useQuickEntry } from '@/features/transactions/QuickEntry';
import { OccurrenceRow } from '@/features/recurring/OccurrenceRow';
import { PayCard } from './PayCard';
import { useOutbox } from '@/lib/outbox';
import { applyPending } from '@/lib/pending';
import { ACCOUNT_TYPE_LABELS } from '@shared/domain';
import { formatYMDShort } from '@shared/dates';
import { cn } from '@/lib/utils';

export function DashboardPage() {
  const profile = useProfile();
  const quick = useQuickEntry();
  const [period, setPeriod] = useState<PeriodState>({ preset: 'current', from: '', to: '' });
  const params = period.preset === 'custom' && (!period.from || !period.to) ? periodParams({ ...period, preset: 'current' }) : periodParams(period);
  const dash = useDashboard(params);
  const outbox = useOutbox();
  const pendingCount = outbox.filter((p) => p.status === 'pending').length;
  // Incluye los movimientos que siguen en la cola del celular.
  const data = useMemo(() => (dash.data ? applyPending(dash.data, outbox) : undefined), [dash.data, outbox]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="text-sm text-muted-foreground">Hola{profile.data ? `, ${profile.data.displayName}` : ''}</p>
          <h1 className="text-2xl font-bold tracking-tight">Inicio</h1>
        </div>
      </div>

      {dash.isLoading && <Loading />}
      {dash.isError && !data && <ErrorState message={errorMessage(dash.error)} onRetry={() => dash.refetch()} />}

      {data && (
        <>
          <Card className="overflow-hidden">
            <CardContent className="flex flex-col gap-4">
              <div>
                <p className="text-sm font-medium text-muted-foreground">Disponible para gastar (calculado)</p>
                <Money
                  cents={data.availableCents}
                  tone="auto"
                  className={cn('block text-4xl font-extrabold tracking-tight', data.availableCents < 0 && 'text-danger')}
                />
                {data.availableCents < 0 && (
                  <p className="mt-2 flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger" role="alert">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    Te falta dinero: lo que apartaste para ahorro y tus pagos pendientes superan tu saldo.
                  </p>
                )}
              </div>
              {pendingCount > 0 && (
                <p className="-mt-2 text-xs font-medium text-warning">
                  Incluye {pendingCount === 1 ? '1 movimiento' : `${pendingCount} movimientos`} por sincronizar.
                </p>
              )}
              <dl className="grid gap-2 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="font-semibold">Saldo real total</dt>
                  <dd>
                    <Money cents={data.realBalanceCents} tone="auto" className="font-semibold" />
                  </dd>
                </div>
                <div className="flex justify-between gap-2 text-muted-foreground">
                  <dt>− Reservado para ahorro</dt>
                  <dd>
                    <Money cents={data.reservedSavingsCents} />
                  </dd>
                </div>
                <div className="flex justify-between gap-2 text-muted-foreground">
                  <dt>
                    − Pagos pendientes hasta el {formatYMDShort(data.horizon.to, false)}
                    {data.estimatedCommitmentsCents > 0 && (
                      <span className="block text-xs">
                        incluye <Money cents={data.estimatedCommitmentsCents} /> estimados
                      </span>
                    )}
                  </dt>
                  <dd>
                    <Money cents={data.pendingCommitmentsCents} />
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          {profile.data && <PayCard dash={data} profile={profile.data} />}

          <Button size="lg" className="w-full md:w-auto md:self-start" onClick={() => quick.open('expense')}>
            <Plus className="h-5 w-5" aria-hidden /> Registrar gasto
          </Button>

          <section aria-labelledby="period-title" className="flex flex-col gap-3">
            <h2 id="period-title" className="sr-only">
              Periodo
            </h2>
            <PeriodSelector value={period} onChange={setPeriod} />
            <p className="text-xs text-muted-foreground">
              {formatYMDShort(data.period.from)} – {formatYMDShort(data.period.to)}
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <StatCard icon={TrendingUp} label="Ingresos" cents={data.periodIncomeCents} tone="text-success" />
              <StatCard icon={TrendingDown} label="Gastos de consumo" cents={data.periodExpenseCents} tone="text-foreground" />
              <StatCard icon={Landmark} label="Abonos a deudas" cents={data.periodDebtPaymentsCents} tone="text-foreground" />
            </div>
          </section>

          <Card>
            <CardHeader>
              <CardTitle>Próximos vencimientos</CardTitle>
              <Link to="/pagos" className="flex items-center text-sm font-semibold text-primary">
                Ver pagos <ChevronRight className="h-4 w-4" aria-hidden />
              </Link>
            </CardHeader>
            <CardContent className="pt-2">
              {data.upcoming.length === 0 ? (
                <Empty title="Sin vencimientos pendientes">Agrega renta, servicios o suscripciones en Pagos.</Empty>
              ) : (
                <ul className="divide-y divide-border">
                  {data.upcoming.map((o) => (
                    <OccurrenceRow key={o.key} occurrence={o} compact />
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Metas de ahorro</CardTitle>
                <Link to="/ahorro" className="flex items-center text-sm font-semibold text-primary">
                  Ver <ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 pt-2">
                {data.goals.length === 0 && <Empty title="Sin metas">Crea una meta para reservar dinero.</Empty>}
                {data.goals.map((g) => (
                  <div key={g.id} className="flex flex-col gap-1.5">
                    <div className="flex justify-between gap-2 text-sm">
                      <span className="font-semibold">{g.name}</span>
                      <span className="text-muted-foreground">
                        <Money cents={g.reservedCents} /> / <Money cents={g.targetCents} />
                      </span>
                    </div>
                    <Progress value={g.percent} label={`Avance de ${g.name}`} />
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Cuentas</CardTitle>
                <Link to="/cuentas" className="flex items-center text-sm font-semibold text-primary">
                  Administrar <ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
              </CardHeader>
              <CardContent className="pt-2">
                <ul className="divide-y divide-border">
                  {data.accounts.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2 py-2.5">
                      <div>
                        <p className="font-semibold">
                          {a.name} {a.isDefault && <Badge tone="accent">Predeterminada</Badge>}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {ACCOUNT_TYPE_LABELS[a.type]}
                          {a.reservedCents > 0 && (
                            <>
                              {' '}
                              · <Money cents={a.reservedCents} /> reservados
                            </>
                          )}
                        </p>
                      </div>
                      <Money cents={a.balanceCents} tone="auto" className="font-semibold" />
                    </li>
                  ))}
                </ul>
                <Link to="/movimientos" className="mt-2 flex items-center text-sm font-semibold text-primary">
                  Ver historial <ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function StatCard({ icon: Icon, label, cents, tone }: { icon: typeof TrendingUp; label: string; cents: number; tone: string }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 py-3">
        <span className="rounded-xl bg-muted p-2">
          <Icon className="h-5 w-5 text-muted-foreground" aria-hidden />
        </span>
        <div>
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <Money cents={cents} className={cn('text-lg font-bold', tone)} />
        </div>
      </CardContent>
    </Card>
  );
}
