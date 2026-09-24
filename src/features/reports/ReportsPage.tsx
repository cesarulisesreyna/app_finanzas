import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useReport } from '@/lib/queries';
import { errorMessage } from '@/lib/api-client';
import { Card, CardContent, Empty, ErrorState, Loading, PageHeader } from '@/components/ui/misc';
import { Money, PeriodSelector, periodParams, type PeriodState } from '@/components/common';
import { formatMXN } from '@shared/money';
import { formatYMDShort } from '@shared/dates';

/**
 * Reportes (carga diferida). Una sola escala por gráfica, un solo tono
 * (la categoría se identifica por su etiqueta, no por el color) y tabla
 * equivalente para lectores de pantalla.
 */
export default function ReportsPage() {
  const [period, setPeriod] = useState<PeriodState>({ preset: 'month', from: '', to: '' });
  const ready = period.preset !== 'custom' || (period.from && period.to && period.from <= period.to);
  const report = useReport(ready ? periodParams(period) : periodParams({ ...period, preset: 'month' }));
  const r = report.data;

  const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const bucketLabel = (b: string) =>
    r?.seriesGranularity === 'month' ? `${MONTHS[Number(b.slice(5, 7)) - 1]} ${b.slice(2, 4)}` : formatYMDShort(b, false);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Resumen" subtitle="Ingresos, consumo, abonos, transferencias y ahorro por separado" />
      <PeriodSelector value={period} onChange={setPeriod} />
      {report.isLoading && <Loading />}
      {report.isError && !report.data && <ErrorState message={errorMessage(report.error)} onRetry={() => report.refetch()} />}
      {r && (
        <>
          <p className="text-xs text-muted-foreground">
            {formatYMDShort(r.period.from)} – {formatYMDShort(r.period.to)}
          </p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <Stat label="Ingresos" cents={r.incomeCents} />
            <Stat label="Gastos de consumo" cents={r.expenseCents} />
            <Stat label="Abonos a deudas" cents={r.debtPaymentsCents} />
            <Stat label="Transferencias (no son gasto)" cents={r.transfersCents} />
            <Stat label="Reservado neto en el periodo" cents={r.savingsReservedNetCents} />
            <Stat label="Ahorro reservado total" cents={r.reservedSavingsTotalCents} />
          </div>

          <Card>
            <CardContent>
              <h2 className="mb-3 font-semibold">Gastos por categoría</h2>
              {r.expensesByCategory.length === 0 ? (
                <Empty title="Sin gastos en este periodo" />
              ) : (
                <>
                  <div className="h-[max(160px,calc(var(--rows)*36px))]" style={{ ['--rows' as string]: r.expensesByCategory.length }} aria-hidden>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={r.expensesByCategory} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }} barCategoryGap={6}>
                        <CartesianGrid horizontal={false} stroke="var(--border)" />
                        <XAxis type="number" tickFormatter={(v: number) => formatMXN(v).replace('.00', '')} stroke="var(--muted-foreground)" fontSize={11} />
                        <YAxis type="category" dataKey="name" width={110} stroke="var(--muted-foreground)" fontSize={12} tickLine={false} />
                        <Tooltip
                          cursor={{ fill: 'var(--muted)' }}
                          formatter={(v) => [formatMXN(Number(v)), 'Gasto']}
                          contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--foreground)' }}
                        />
                        <Bar dataKey="amountCents" fill="var(--primary)" radius={[0, 4, 4, 0]} maxBarSize={22} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <table className="mt-3 w-full text-sm">
                    <caption className="sr-only">Gastos por categoría</caption>
                    <tbody className="divide-y divide-border">
                      {r.expensesByCategory.map((c) => (
                        <tr key={c.categoryId ?? c.name}>
                          <th scope="row" className="py-1.5 text-left font-medium">
                            {c.name}
                          </th>
                          <td className="py-1.5 text-right">
                            <Money cents={c.amountCents} />
                          </td>
                          <td className="w-14 py-1.5 text-right text-muted-foreground">
                            {r.expenseCents > 0 ? Math.round((c.amountCents * 100) / r.expenseCents) : 0}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent>
              <h2 className="mb-3 font-semibold">Evolución de gastos ({r.seriesGranularity === 'day' ? 'por día' : 'por mes'})</h2>
              {r.expenseSeries.length === 0 ? (
                <Empty title="Sin datos" />
              ) : (
                <>
                  <div className="h-56" aria-hidden>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={r.expenseSeries} margin={{ left: 0, right: 8, top: 4, bottom: 4 }}>
                        <CartesianGrid vertical={false} stroke="var(--border)" />
                        <XAxis dataKey="bucket" tickFormatter={bucketLabel} stroke="var(--muted-foreground)" fontSize={11} minTickGap={12} />
                        <YAxis tickFormatter={(v: number) => formatMXN(v).replace('.00', '')} stroke="var(--muted-foreground)" fontSize={11} width={72} />
                        <Tooltip
                          cursor={{ fill: 'var(--muted)' }}
                          labelFormatter={(b) => bucketLabel(String(b))}
                          formatter={(v) => [formatMXN(Number(v)), 'Gasto']}
                          contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--foreground)' }}
                        />
                        <Bar dataKey="amountCents" fill="var(--primary)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer font-semibold text-primary">Ver como tabla</summary>
                    <table className="mt-2 w-full">
                      <tbody className="divide-y divide-border">
                        {r.expenseSeries.map((s) => (
                          <tr key={s.bucket}>
                            <th scope="row" className="py-1 text-left font-medium">
                              {bucketLabel(s.bucket)}
                            </th>
                            <td className="py-1 text-right">
                              <Money cents={s.amountCents} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                </>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardContent>
                <h2 className="mb-2 font-semibold">Ingresos por categoría</h2>
                {r.incomeByCategory.length === 0 ? (
                  <Empty title="Sin ingresos en este periodo" />
                ) : (
                  <ul className="divide-y divide-border text-sm">
                    {r.incomeByCategory.map((c) => (
                      <li key={c.categoryId ?? c.name} className="flex justify-between py-1.5">
                        <span>{c.name}</span>
                        <Money cents={c.amountCents} />
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <h2 className="mb-2 font-semibold">Deudas</h2>
                {r.debts.length === 0 ? (
                  <Empty title="Sin deudas pendientes" />
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-muted-foreground">
                        <th className="text-left font-medium">Deuda</th>
                        <th className="text-right font-medium">Abonado</th>
                        <th className="text-right font-medium">Pendiente</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {r.debts.map((d) => (
                        <tr key={d.id}>
                          <th scope="row" className="py-1.5 text-left font-medium">
                            {d.name}
                          </th>
                          <td className="py-1.5 text-right">
                            <Money cents={d.paidInPeriodCents} />
                          </td>
                          <td className="py-1.5 text-right font-semibold">
                            <Money cents={d.outstandingCents} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, cents }: { label: string; cents: number }) {
  return (
    <Card>
      <CardContent className="py-3">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <Money cents={cents} className="text-lg font-bold" />
      </CardContent>
    </Card>
  );
}
