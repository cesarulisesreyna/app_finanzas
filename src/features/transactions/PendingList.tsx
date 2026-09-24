import { CloudUpload, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/misc';
import { CategoryIcon, Money, useLookups } from '@/components/common';
import { useFeedback } from '@/components/feedback';
import { discard, retry, useOutbox } from '@/lib/outbox';
import { formatMXN } from '@shared/money';
import { formatYMDShort } from '@shared/dates';

/** Movimientos guardados en el celular que aún no llegan al servidor. */
export function PendingList() {
  const outbox = useOutbox();
  const { accountMap, categoryMap } = useLookups();
  const { confirm, toast } = useFeedback();
  if (outbox.length === 0) return null;

  return (
    <section aria-labelledby="pending-title">
      <h2 id="pending-title" className="mb-1.5 flex items-center gap-1.5 px-1 text-sm font-semibold text-muted-foreground">
        <CloudUpload className="h-4 w-4" aria-hidden /> Por sincronizar
      </h2>
      <Card>
        <ul className="divide-y divide-border">
          {outbox.map((p) => {
            const cat = categoryMap.get(p.categoryId);
            return (
              <li key={p.idempotencyKey} className="flex flex-col gap-2 px-4 py-3">
                <div className="flex items-center gap-3">
                  {cat ? <CategoryIcon icon={cat.icon} color={cat.color} /> : <span className="h-9 w-9 rounded-xl bg-muted" aria-hidden />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{cat?.name ?? (p.kind === 'income' ? 'Ingreso' : 'Gasto')}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {formatYMDShort(p.effectiveDate)}, {accountMap.get(p.accountId)?.name ?? 'cuenta'}
                      {p.note ? `. ${p.note}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <Money
                      cents={p.kind === 'income' ? p.amountCents : -p.amountCents}
                      signed={p.kind === 'income'}
                      tone={p.kind === 'income' ? 'income' : 'expense'}
                      className="font-semibold"
                    />
                    {p.status === 'pending' ? <Badge tone="warning">Pendiente</Badge> : <Badge tone="danger">No se guardó</Badge>}
                  </div>
                </div>
                {p.status === 'failed' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-danger-soft px-3 py-2">
                    <p className="text-sm text-danger">{p.error ?? 'El servidor rechazó este movimiento.'}</p>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => void retry(p.idempotencyKey)}>
                        <RotateCcw className="h-4 w-4" aria-hidden /> Reintentar
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          const ok = await confirm({
                            title: 'Descartar movimiento',
                            description: `Se borrará de este celular el ${p.kind === 'income' ? 'ingreso' : 'gasto'} de ${formatMXN(p.amountCents)}. No se registrará.`,
                            confirmLabel: 'Descartar',
                            danger: true,
                          });
                          if (!ok) return;
                          await discard(p.idempotencyKey);
                          toast('Movimiento descartado');
                        }}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden /> Descartar
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}
