import { forwardRef, useMemo, type ComponentType, type InputHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { Sheet } from './ui/sheet';
import { useProfile } from '@/lib/queries';
import {
  Briefcase,
  Bus,
  CircleEllipsis,
  Film,
  Fuel,
  GraduationCap,
  HeartPulse,
  Home,
  Plug,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  Undo2,
  Utensils,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatMXN } from '@shared/money';
import { PERIOD_PRESET_LABELS, type PeriodPreset } from '@shared/periods';
import { Input } from './ui/input';
import { useAccounts, useCategories } from '@/lib/queries';
import type { AccountDTO, CategoryDTO } from '@shared/domain';

/** Importe formateado. `signed` añade + para positivos; los negativos siempre se muestran. */
export function Money({
  cents,
  className,
  signed = false,
  tone,
}: {
  cents: number;
  className?: string;
  signed?: boolean;
  tone?: 'auto' | 'income' | 'expense';
}) {
  const color =
    tone === 'income'
      ? 'text-success'
      : tone === 'expense'
        ? 'text-foreground'
        : tone === 'auto' && cents < 0
          ? 'text-danger'
          : undefined;
  return (
    <span className={cn('tabular whitespace-nowrap', color, className)}>
      {signed && cents > 0 ? '+' : ''}
      {formatMXN(cents)}
    </span>
  );
}

/** Campo de importe con teclado numérico decimal en móvil. */
export const AmountInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { large?: boolean }>(
  ({ className, large, ...props }, ref) => (
    <div className="relative">
      <span
        className={cn(
          'pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-semibold text-muted-foreground',
          large ? 'text-2xl' : 'text-base',
        )}
        aria-hidden
      >
        $
      </span>
      <Input
        ref={ref}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        enterKeyHint="done"
        placeholder="0.00"
        className={cn('pl-7 tabular', large && 'h-16 pl-9 text-3xl font-bold', className)}
        {...props}
      />
    </div>
  ),
);
AmountInput.displayName = 'AmountInput';

const ICONS: Record<string, LucideIcon> = {
  utensils: Utensils,
  bus: Bus,
  fuel: Fuel,
  home: Home,
  plug: Plug,
  'shopping-bag': ShoppingBag,
  film: Film,
  'heart-pulse': HeartPulse,
  'graduation-cap': GraduationCap,
  'circle-ellipsis': CircleEllipsis,
  briefcase: Briefcase,
  sparkles: Sparkles,
  store: Store,
  'undo-2': Undo2,
  tag: Tag,
};

export const CATEGORY_ICON_NAMES = Object.keys(ICONS);

export function CategoryIcon({ icon, color, className }: { icon: string; color: string; className?: string }) {
  const Icon = ICONS[icon] ?? Tag;
  return (
    <span
      className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', className)}
      style={{ backgroundColor: `${color}22`, color }}
      aria-hidden
    >
      <Icon className="h-5 w-5" />
    </span>
  );
}

/** Mapas id → entidad para mostrar nombres en listas. */
export function useLookups() {
  const accounts = useAccounts(true);
  const categories = useCategories();
  return useMemo(() => {
    const accountMap = new Map<string, AccountDTO>((accounts.data ?? []).map((a) => [a.id, a]));
    const categoryMap = new Map<string, CategoryDTO>((categories.data?.items ?? []).map((c) => [c.id, c]));
    return { accountMap, categoryMap, isLoading: accounts.isLoading || categories.isLoading };
  }, [accounts.data, categories.data, accounts.isLoading, categories.isLoading]);
}

export interface PeriodState {
  preset: PeriodPreset;
  from: string;
  to: string;
}

export function periodParams(p: PeriodState): string {
  const params = new URLSearchParams({ period: p.preset });
  if (p.preset === 'custom' && p.from && p.to) {
    params.set('from', p.from);
    params.set('to', p.to);
  }
  return params.toString();
}

export function PeriodSelector({
  value,
  onChange,
  presets = ['current', 'previous', 'month', 'custom'],
}: {
  value: PeriodState;
  onChange: (p: PeriodState) => void;
  presets?: PeriodPreset[];
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2 overflow-x-auto pb-1" role="radiogroup" aria-label="Periodo">
        {presets.map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={value.preset === p}
            onClick={() => onChange({ ...value, preset: p })}
            className={cn(
              'min-h-9 shrink-0 rounded-full border px-3 text-sm font-semibold',
              value.preset === p ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground',
            )}
          >
            {PERIOD_PRESET_LABELS[p]}
          </button>
        ))}
      </div>
      {value.preset === 'custom' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Desde
            <Input type="date" value={value.from} max={value.to || undefined} onChange={(e) => onChange({ ...value, from: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Hasta
            <Input type="date" value={value.to} min={value.from || undefined} onChange={(e) => onChange({ ...value, to: e.target.value })} />
          </label>
        </div>
      )}
    </div>
  );
}

/**
 * Monta un formulario en hoja solo cuando cuentas, categorías y perfil ya
 * cargaron, para que los valores por defecto (cuenta predeterminada, fecha de
 * hoy en la zona del usuario) se calculen con datos reales.
 */
export function withFormData<P extends { onClose: () => void }>(Inner: ComponentType<P>) {
  function Ready(props: P) {
    const accounts = useAccounts();
    const categories = useCategories();
    const profile = useProfile();
    if (accounts.isLoading || categories.isLoading || profile.isLoading) {
      return (
        <Sheet open onOpenChange={(o) => !o && props.onClose()} title="Cargando…">
          <div className="flex justify-center py-10" role="status">
            <Loader2 className="h-6 w-6 animate-spin" aria-label="Cargando" />
          </div>
        </Sheet>
      );
    }
    return <Inner {...props} />;
  }
  Ready.displayName = `withFormData(${Inner.displayName ?? Inner.name})`;
  return Ready;
}
