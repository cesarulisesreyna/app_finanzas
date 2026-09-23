import { Link } from 'react-router';
import { Banknote, CalendarDays, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/misc';
import { Money } from '@/components/common';
import { useQuickEntry } from '@/features/transactions/QuickEntry';
import { dateInTimeZone, formatYMDShort } from '@shared/dates';
import type { DashboardDTO, ProfileDTO } from '@shared/domain';

function scheduleText(p: ProfileDTO): string {
  if (p.payFrequency === 'semimonthly') return `cada quincena, los días ${p.payDays[0]} y ${p.payDays[1]}`;
  if (p.payFrequency === 'monthly') return `cada mes, el día ${p.payDays[0]}`;
  return p.payFrequency === 'weekly' ? 'cada semana' : 'cada 14 días';
}

/**
 * Tu sueldo como punto de partida: cuánto cobras, cuándo es el siguiente
 * cobro y cuánto puedes gastar por día hasta entonces. Con el sueldo
 * automático activo, el servidor lo suma cada día de cobro; si está apagado,
 * se ofrece registrarlo con un aviso que pide confirmación.
 */
export function PayCard({ dash, profile }: { dash: DashboardDTO; profile: ProfileDTO }) {
  const quick = useQuickEntry();
  const { pay } = dash;
  const joinedOn = dateInTimeZone(new Date(profile.createdAt), profile.timeZone);
  // El saldo inicial capturado al configurar ya incluye el cobro de ese periodo.
  const askForPaycheck =
    !pay.autoSalary && pay.amountCents !== null && pay.salaryCategoryId !== null && !pay.paycheckRegistered && pay.lastPayDate > joinedOn;

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <Banknote className="h-4 w-4 text-primary" aria-hidden /> Tu sueldo
            </p>
            {pay.amountCents !== null ? (
              <p className="text-sm text-muted-foreground">
                Cobras <Money cents={pay.amountCents} className="font-semibold text-foreground" /> {scheduleText(profile)}.
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                <Link to="/ajustes" className="font-semibold text-primary">
                  Agrega cuánto te pagan
                </Link>{' '}
                para usar tu sueldo como punto de partida.
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-sm sm:flex-col sm:items-end sm:gap-0">
            <p className="flex shrink-0 items-center gap-1 text-muted-foreground">
              <CalendarDays className="h-4 w-4" aria-hidden /> Próximo cobro:
            </p>
            <p className="font-semibold whitespace-nowrap">
              {formatYMDShort(pay.nextPayDate, false)}{' '}
              <span className="font-normal text-muted-foreground">
                ({pay.daysUntilPay === 1 ? 'mañana' : `en ${pay.daysUntilPay} días`})
              </span>
            </p>
          </div>
        </div>

        {dash.availableCents > 0 ? (
          <p className="rounded-xl bg-accent px-3 py-2 text-sm text-accent-foreground">
            Puedes gastar hasta <Money cents={pay.dailyAllowanceCents} className="font-bold" /> por día hasta tu próximo cobro.
          </p>
        ) : (
          <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger" role="alert">
            No te queda margen para gastar hasta tu próximo cobro.
          </p>
        )}

        {pay.autoPaycheck && (
          <p className="flex flex-wrap items-center gap-x-1 rounded-xl border border-success/40 bg-success-soft px-3 py-2 text-sm">
            <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
            Se sumó tu sueldo de <Money cents={pay.autoPaycheck.amountCents} className="font-semibold" /> del{' '}
            {formatYMDShort(pay.autoPaycheck.date, false)}.{' '}
            <Link to="/movimientos" className="font-semibold text-primary underline-offset-2 hover:underline">
              ¿Llegó distinto? Ajústalo
            </Link>
          </p>
        )}
        {pay.autoSalary && pay.amountCents !== null && !pay.autoPaycheck && (
          <p className="text-xs text-muted-foreground">
            Tu sueldo se sumará automáticamente el {formatYMDShort(pay.nextPayDate, false)}.
          </p>
        )}

        {askForPaycheck && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 px-3 py-2">
            <p className="text-sm">
              ¿Ya te pagaron el <strong>{formatYMDShort(pay.lastPayDate, false)}</strong>?
            </p>
            <Button
              size="sm"
              onClick={() =>
                quick.open('income', {
                  amountCents: pay.amountCents ?? undefined,
                  categoryId: pay.salaryCategoryId ?? undefined,
                  effectiveDate: pay.lastPayDate,
                  note: 'Sueldo',
                })
              }
            >
              Registrar sueldo
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
