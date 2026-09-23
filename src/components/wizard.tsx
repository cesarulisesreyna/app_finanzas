import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { cn } from '@/lib/utils';
import { addDays, addMonthsClamped, formatYMDShort } from '@shared/dates';

/**
 * Formulario por pasos: una pregunta a la vez. Los pasos opcionales se pueden
 * omitir; el último paso suele ser un resumen con la acción final.
 */
export interface WizardStep {
  id: string;
  question: string;
  hint?: ReactNode;
  optional?: boolean;
  /** Se llama al pulsar «Omitir» (p. ej. para limpiar lo escrito). */
  onSkip?: () => void;
  /** Devuelve false para impedir avanzar (validación del paso). */
  validate?: () => Promise<boolean> | boolean;
  content: ReactNode;
}

export function Wizard({
  steps,
  onFinish,
  finishLabel,
  pending = false,
  disabled = false,
  index,
  onIndexChange,
}: {
  steps: WizardStep[];
  onFinish: () => void | Promise<void>;
  finishLabel: string;
  pending?: boolean;
  disabled?: boolean;
  /** Paso actual (controlado, para que el resumen pueda volver a una pregunta). */
  index: number;
  onIndexChange: (index: number) => void;
}) {
  const i = Math.min(index, steps.length - 1);
  const step = steps[i]!;
  const isLast = i === steps.length - 1;
  const bodyRef = useRef<HTMLDivElement>(null);

  const go = (next: number) => onIndexChange(Math.max(0, Math.min(steps.length - 1, next)));

  // Al cambiar de pregunta, el foco va al primer campo para responder sin tocar.
  useEffect(() => {
    const el = bodyRef.current?.querySelector<HTMLElement>(
      'input:not([type=hidden]):not([type=checkbox]):not([disabled]), select, textarea, [data-autofocus]',
    );
    const t = setTimeout(() => el?.focus({ preventScroll: true }), 60);
    return () => clearTimeout(t);
  }, [step.id]);

  const next = async () => {
    if (step.validate && !(await step.validate())) return;
    if (isLast) await onFinish();
    else go(i + 1);
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void next();
      }}
    >
      <div className="flex items-center gap-3" aria-label={`Paso ${i + 1} de ${steps.length}`}>
        <div className="flex flex-1 gap-1" aria-hidden>
          {steps.map((s, n) => (
            <span key={s.id} className={cn('h-1.5 flex-1 rounded-full', n <= i ? 'bg-primary' : 'bg-muted')} />
          ))}
        </div>
        <span className="text-xs font-medium text-muted-foreground tabular">
          {i + 1}/{steps.length}
        </span>
      </div>

      <div ref={bodyRef} key={step.id} className="flex min-h-40 flex-col gap-4">
        <div>
          <h3 className="text-xl font-bold leading-snug text-balance">{step.question}</h3>
          {step.hint && <p className="mt-1 text-sm text-muted-foreground">{step.hint}</p>}
        </div>
        {step.content}
      </div>

      <div className="flex items-center gap-2">
        {i > 0 && (
          <Button variant="ghost" size="icon" aria-label="Atrás" onClick={() => go(i - 1)}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
        )}
        {step.optional && !isLast && (
          <Button
            variant="outline"
            onClick={() => {
              step.onSkip?.();
              go(i + 1);
            }}
          >
            Omitir
          </Button>
        )}
        <Button type="submit" size="lg" className="flex-1" disabled={pending || (isLast && disabled)}>
          {isLast ? (
            <>
              <Check className="h-5 w-5" aria-hidden /> {pending ? 'Guardando…' : finishLabel}
            </>
          ) : (
            'Siguiente'
          )}
        </Button>
      </div>
    </form>
  );
}

/** Opciones grandes tocables (una sola elección). */
export function Choices<T extends string>({
  value,
  onChange,
  options,
  label,
  columns = 2,
}: {
  value: T | '';
  onChange: (v: T) => void;
  options: { value: T; label: string; description?: string }[];
  label: string;
  columns?: 1 | 2 | 3;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('grid gap-2', columns === 1 ? 'grid-cols-1' : columns === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
      {options.map((o, n) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          data-autofocus={n === 0 && !value ? true : undefined}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex min-h-14 flex-col items-start justify-center rounded-xl border px-3 py-2.5 text-left transition-colors',
            value === o.value ? 'border-primary bg-accent text-accent-foreground ring-1 ring-primary' : 'border-border bg-card hover:border-gray-400',
          )}
        >
          <span className="font-semibold">{o.label}</span>
          {o.description && <span className="text-xs text-muted-foreground">{o.description}</span>}
        </button>
      ))}
    </div>
  );
}

/** Selección rápida de fecha: atajos comunes + «Otra fecha». */
export function DateQuickPick({
  value,
  onChange,
  today,
  label,
  shortcuts = ['today', 'week', 'month'],
}: {
  value: string;
  onChange: (v: string) => void;
  today: string;
  label: string;
  shortcuts?: ('today' | 'tomorrow' | 'week' | 'twoWeeks' | 'month' | 'threeMonths' | 'sixMonths' | 'year')[];
}) {
  const presets: Record<string, { label: string; date: string }> = {
    today: { label: 'Hoy', date: today },
    tomorrow: { label: 'Mañana', date: addDays(today, 1) },
    week: { label: 'En una semana', date: addDays(today, 7) },
    twoWeeks: { label: 'En dos semanas', date: addDays(today, 14) },
    month: { label: 'En un mes', date: addMonthsClamped(today, 1) },
    threeMonths: { label: 'En 3 meses', date: addMonthsClamped(today, 3) },
    sixMonths: { label: 'En 6 meses', date: addMonthsClamped(today, 6) },
    year: { label: 'En un año', date: addMonthsClamped(today, 12) },
  };
  const list = shortcuts.map((k) => presets[k]!);
  const isPreset = list.some((p) => p.date === value);
  const [custom, setCustom] = useState(!!value && !isPreset);

  return (
    <div className="flex flex-col gap-2" role="group" aria-label={label}>
      <div className="flex flex-wrap gap-2">
        {list.map((p) => (
          <button
            key={p.label}
            type="button"
            aria-pressed={!custom && value === p.date}
            onClick={() => {
              setCustom(false);
              onChange(p.date);
            }}
            className={cn(
              'min-h-11 rounded-full border px-4 text-sm font-semibold',
              !custom && value === p.date ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card',
            )}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={custom}
          onClick={() => setCustom(true)}
          className={cn(
            'min-h-11 rounded-full border px-4 text-sm font-semibold',
            custom ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card',
          )}
        >
          Otra fecha
        </button>
      </div>
      {custom && <Input type="date" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />}
      {value && <p className="text-sm text-muted-foreground">Fecha: {formatYMDShort(value)}</p>}
    </div>
  );
}

/** Resumen final con opción de volver a un paso para corregir. */
export function Summary({ rows }: { rows: { label: string; value: ReactNode; onEdit?: () => void }[] }) {
  return (
    <dl className="divide-y divide-border rounded-xl border border-border">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-3 px-3 py-2.5">
          <dt className="text-sm text-muted-foreground">{r.label}</dt>
          <dd className="flex items-center gap-2 text-right text-sm font-semibold">
            {r.value}
            {r.onEdit && (
              <button type="button" className="text-xs font-semibold text-primary" onClick={r.onEdit}>
                Cambiar
              </button>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
