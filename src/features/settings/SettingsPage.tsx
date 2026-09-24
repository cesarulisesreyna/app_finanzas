import { useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAppAuth } from '@/lib/auth';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, ChevronRight, Download, LogOut, Pencil, Plus, RotateCcw, Share, Wallet, PiggyBank } from 'lucide-react';
import { useCategories, useFinanceMutation, useProfile } from '@/lib/queries';
import { getPending, loadOutbox, syncOutbox, useOutbox } from '@/lib/outbox';
import {
  clearAllCaches,
  clearOfflineSession,
  clearUserData,
  getOfflineSession,
  isOfflineEnabled,
  setOfflineEnabled,
  suspendPersistence,
} from '@/lib/offline-store';
import { api, downloadFile, errorMessage, setTokenGetter } from '@/lib/api-client';
import { useOnline } from '@/lib/online';
import { safeStorage } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Badge, Card, CardContent, PageHeader, Segmented } from '@/components/ui/misc';
import { AmountInput, CategoryIcon, CATEGORY_ICON_NAMES } from '@/components/common';
import { centsToDecimalString, parseAmountToCents } from '@shared/money';
import { useFeedback } from '@/components/feedback';
import { TIME_ZONES } from '@/features/onboarding/OnboardingPage';
import { THEME_KEY } from '@/app/theme';
import { PAY_FREQUENCIES, PAY_FREQUENCY_LABELS } from '@shared/periods';
import { isValidYMD } from '@shared/dates';
import type { CategoryType, ProfileDTO, Theme } from '@shared/domain';

export function SettingsPage() {
  const profile = useProfile();
  const auth = useAppAuth();
  const qc = useQueryClient();
  const { toast, confirm } = useFeedback();
  const online = useOnline();
  const outbox = useOutbox();
  const themeMutation = useFinanceMutation((theme: Theme) => api.put('/profile', { theme }));

  const logout = async () => {
    // Antes de salir se intenta enviar lo pendiente; si no se puede, se avisa.
    if (outbox.length > 0 && online) await syncOutbox();
    const still = getPending().length;
    if (still > 0) {
      const ok = await confirm({
        title: 'Tienes movimientos sin enviar',
        description: `${still === 1 ? '1 movimiento aún no llega' : `${still} movimientos aún no llegan`} al servidor. Si cierras sesión se borrarán de este celular.`,
        confirmLabel: 'Cerrar sesión y borrarlos',
        danger: true,
      });
      if (!ok) return;
    }
    // Limpia datos privados en memoria y en el dispositivo antes de cerrar la sesión.
    suspendPersistence();
    const userId = auth.userId ?? getOfflineSession()?.userId;
    if (userId) await clearUserData(userId, { includeOutbox: true });
    clearOfflineSession();
    await loadOutbox(null);
    setTokenGetter(null);
    qc.clear();
    try {
      await auth.signOut();
    } catch {
      window.location.assign('/entrar');
    }
  };

  const exportFile = async (path: string, name: string) => {
    try {
      await downloadFile(path, name);
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Ajustes" subtitle={auth.email ?? undefined} />

      <div className="grid gap-2 sm:grid-cols-2">
        <Link to="/cuentas">
          <Card className="flex items-center gap-3 p-4 hover:border-primary">
            <Wallet className="h-5 w-5 text-primary" aria-hidden /> <span className="flex-1 font-semibold">Cuentas</span>
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Card>
        </Link>
        <Link to="/ahorro">
          <Card className="flex items-center gap-3 p-4 hover:border-primary">
            <PiggyBank className="h-5 w-5 text-primary" aria-hidden /> <span className="flex-1 font-semibold">Ahorro y metas</span>
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Card>
        </Link>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-3">
          <h2 className="font-semibold">Apariencia</h2>
          <Segmented
            label="Tema"
            value={profile.data?.theme ?? 'system'}
            onChange={async (t) => {
              safeStorage.set(THEME_KEY, t);
              try {
                await themeMutation.mutateAsync(t);
              } catch (err) {
                toast(errorMessage(err), { tone: 'error' });
              }
            }}
            options={[
              { value: 'system', label: 'Sistema' },
              { value: 'light', label: 'Claro' },
              { value: 'dark', label: 'Oscuro' },
            ]}
          />
        </CardContent>
      </Card>

      {profile.data && <ProfileForm profile={profile.data} />}
      <CategoriesCard />
      <OfflineCard />

      <Card>
        <CardContent className="flex flex-col gap-3">
          <h2 className="font-semibold">Exportar datos</h2>
          <p className="text-sm text-muted-foreground">
            CSV de movimientos (compatible con Excel) o respaldo JSON completo (formato v1.0). No incluyen contraseñas ni tokens.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!online} onClick={() => exportFile('/export/csv', 'movimientos.csv')}>
              <Download className="h-4 w-4" aria-hidden /> Movimientos CSV
            </Button>
            <Button variant="outline" disabled={!online} onClick={() => exportFile('/export/json', 'respaldo.json')}>
              <Download className="h-4 w-4" aria-hidden /> Respaldo JSON
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-2 text-sm">
          <h2 className="font-semibold">Instalar en tu iPhone</h2>
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>Abre esta página en Safari.</li>
            <li>
              Toca <Share className="inline h-4 w-4" aria-label="Compartir" /> <strong>Compartir</strong>.
            </li>
            <li>
              Elige <strong>Agregar a pantalla de inicio</strong> y confirma.
            </li>
          </ol>
          <p className="text-muted-foreground">En Android (Chrome): menú ⋮ → Instalar aplicación. Sin internet puedes ver tus datos y registrar gastos (ve «Uso sin conexión»).</p>
        </CardContent>
      </Card>

      <Button variant="outline" size="lg" onClick={logout}>
        <LogOut className="h-5 w-5" aria-hidden /> Cerrar sesión
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        Tus datos viajan cifrados con TLS y se guardan en MongoDB Atlas con las protecciones del proveedor. No es cifrado de extremo a extremo.
      </p>
    </div>
  );
}

const profileSchema = z
  .object({
    displayName: z.string().trim().min(1, { error: 'Requerido' }).max(60),
    payFrequency: z.enum(PAY_FREQUENCIES),
    payDay1: z.string(),
    payDay2: z.string(),
    payAnchorDate: z.string(),
    savingsTargetPercent: z.string().refine((v) => /^\d{1,3}(\.\d{1,2})?$/.test(v) && Number(v) <= 100, { error: '0 a 100' }),
    payAmount: z.string().refine((v) => v.trim() === '' || parseAmountToCents(v) !== null, { error: 'Importe inválido' }),
    autoSalary: z.boolean(),
    timeZone: z.string().min(1),
  })
  .superRefine((v, ctx) => {
    const day = (s: string) => /^\d{1,2}$/.test(s) && +s >= 1 && +s <= 31;
    if ((v.payFrequency === 'monthly' || v.payFrequency === 'semimonthly') && !day(v.payDay1)) {
      ctx.addIssue({ code: 'custom', path: ['payDay1'], message: 'Día 1–31' });
    }
    if (v.payFrequency === 'semimonthly' && (!day(v.payDay2) || v.payDay1 === v.payDay2)) {
      ctx.addIssue({ code: 'custom', path: ['payDay2'], message: 'Otro día 1–31' });
    }
    if ((v.payFrequency === 'weekly' || v.payFrequency === 'biweekly') && !isValidYMD(v.payAnchorDate)) {
      ctx.addIssue({ code: 'custom', path: ['payAnchorDate'], message: 'Fecha inválida' });
    }
  });

function ProfileForm({ profile }: { profile: ProfileDTO }) {
  const { toast } = useFeedback();
  const online = useOnline();
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<z.infer<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      displayName: profile.displayName,
      payFrequency: profile.payFrequency,
      payDay1: String(profile.payDays[0] ?? 15),
      payDay2: String(profile.payDays[1] ?? 30),
      payAnchorDate: profile.payAnchorDate,
      savingsTargetPercent: String(profile.savingsTargetPercent),
      payAmount: profile.payAmountCents ? centsToDecimalString(profile.payAmountCents) : '',
      autoSalary: profile.autoSalary,
      timeZone: profile.timeZone,
    },
  });
  const freq = watch('payFrequency');
  const save = useFinanceMutation((v: z.infer<typeof profileSchema>) =>
    api.put('/profile', {
      displayName: v.displayName,
      payFrequency: v.payFrequency,
      payDays:
        v.payFrequency === 'semimonthly'
          ? [Number(v.payDay1), Number(v.payDay2)].sort((a, b) => a - b)
          : v.payFrequency === 'monthly'
            ? [Number(v.payDay1)]
            : [],
      payAnchorDate: isValidYMD(v.payAnchorDate) ? v.payAnchorDate : profile.payAnchorDate,
      savingsTargetPercent: Number(v.savingsTargetPercent),
      payAmountCents: parseAmountToCents(v.payAmount) || null,
      autoSalary: v.autoSalary && !!parseAmountToCents(v.payAmount),
      timeZone: v.timeZone,
    }),
  );
  const onSubmit = handleSubmit(async (v) => {
    try {
      await save.mutateAsync(v);
      toast('Configuración guardada');
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  });

  return (
    <Card>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
          <h2 className="font-semibold">Perfil y sueldo</h2>
          <p className="text-xs text-muted-foreground">Cambiar esta configuración no modifica movimientos ya registrados.</p>
          <Field label="Nombre visible" htmlFor="pf-name" error={errors.displayName?.message}>
            <Input id="pf-name" {...register('displayName')} />
          </Field>
          <Field label="Frecuencia de cobro" htmlFor="pf-freq">
            <Select id="pf-freq" {...register('payFrequency')}>
              {PAY_FREQUENCIES.map((f) => (
                <option key={f} value={f}>
                  {PAY_FREQUENCY_LABELS[f]}
                </option>
              ))}
            </Select>
          </Field>
          {(freq === 'monthly' || freq === 'semimonthly') && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Día de cobro" htmlFor="pf-d1" error={errors.payDay1?.message}>
                <Input id="pf-d1" inputMode="numeric" {...register('payDay1')} />
              </Field>
              {freq === 'semimonthly' && (
                <Field label="Segundo día" htmlFor="pf-d2" error={errors.payDay2?.message}>
                  <Input id="pf-d2" inputMode="numeric" {...register('payDay2')} />
                </Field>
              )}
            </div>
          )}
          {(freq === 'weekly' || freq === 'biweekly') && (
            <Field label="Fecha de un cobro" htmlFor="pf-anchor" error={errors.payAnchorDate?.message}>
              <Input id="pf-anchor" type="date" {...register('payAnchorDate')} />
            </Field>
          )}
          <Field label="¿Cuánto te pagan cada vez? (neto)" htmlFor="pf-pay" error={errors.payAmount?.message}>
            <AmountInput id="pf-pay" {...register('payAmount')} />
          </Field>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" {...register('autoSalary')} />
            <span>
              <strong>Sumar mi sueldo automáticamente</strong> cada día de pago. Al activarlo no se suman pagos anteriores; solo los
              siguientes.
            </span>
          </label>
          <Field label="Porcentaje objetivo de ahorro" htmlFor="pf-pct" error={errors.savingsTargetPercent?.message}>
            <Input id="pf-pct" inputMode="decimal" {...register('savingsTargetPercent')} />
          </Field>
          <Field label="Zona horaria" htmlFor="pf-tz">
            <Select id="pf-tz" {...register('timeZone')}>
              {TIME_ZONES.map((z) => (
                <option key={z.value} value={z.value}>
                  {z.label}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="submit" disabled={isSubmitting || !isDirty || !online}>
            {isSubmitting ? 'Guardando…' : 'Guardar'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function CategoriesCard() {
  const categories = useCategories();
  const { toast } = useFeedback();
  const online = useOnline();
  const [type, setType] = useState<CategoryType>('expense');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('tag');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const create = useFinanceMutation(() => api.post('/categories', { type, name: name.trim(), icon }));
  const patch = useFinanceMutation(({ id, body }: { id: string; body: Record<string, unknown> }) => api.patch(`/categories/${id}`, body));
  const list = (categories.data?.items ?? []).filter((c) => c.type === type);

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <h2 className="font-semibold">Categorías</h2>
        <Segmented
          label="Tipo de categoría"
          value={type}
          onChange={setType}
          options={[
            { value: 'expense', label: 'Gasto' },
            { value: 'income', label: 'Ingreso' },
          ]}
        />
        <ul className="divide-y divide-border">
          {list.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-2">
              <CategoryIcon icon={c.icon} color={c.color} />
              {editing?.id === c.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!editing.name.trim() || editing.name.trim() === c.name) return setEditing(null);
                    try {
                      await patch.mutateAsync({ id: c.id, body: { name: editing.name.trim() } });
                      setEditing(null);
                      toast('Categoría renombrada');
                    } catch (err) {
                      toast(errorMessage(err), { tone: 'error' });
                    }
                  }}
                >
                  <Input
                    aria-label={`Nuevo nombre para ${c.name}`}
                    value={editing.name}
                    maxLength={60}
                    autoFocus
                    onChange={(e) => setEditing({ id: c.id, name: e.target.value })}
                    onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
                  />
                  <Button type="submit" size="sm" className="h-11" disabled={!online || patch.isPending}>
                    Guardar
                  </Button>
                </form>
              ) : (
                <>
                  <span className={c.archivedAt ? 'flex-1 text-muted-foreground' : 'flex-1'}>{c.name}</span>
                  {c.archivedAt && <Badge>Archivada</Badge>}
                  {!c.archivedAt && (
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={!online}
                      aria-label={`Renombrar ${c.name}`}
                      onClick={() => setEditing({ id: c.id, name: c.name })}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  )}
                </>
              )}
              <Button
                size="icon"
                variant="ghost"
                disabled={!online || patch.isPending}
                aria-label={c.archivedAt ? `Restaurar ${c.name}` : `Archivar ${c.name}`}
                onClick={async () => {
                  try {
                    await patch.mutateAsync({ id: c.id, body: { archived: !c.archivedAt } });
                  } catch (err) {
                    toast(errorMessage(err), { tone: 'error' });
                  }
                }}
              >
                {c.archivedAt ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
              </Button>
            </li>
          ))}
        </ul>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return;
            try {
              await create.mutateAsync(undefined);
              setName('');
              toast('Categoría agregada');
            } catch (err) {
              toast(errorMessage(err), { tone: 'error' });
            }
          }}
        >
          <Field label="Nueva categoría" htmlFor="cat-name" className="min-w-40 flex-1">
            <Input id="cat-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Mascotas, gimnasio…" />
          </Field>
          <Field label="Ícono" htmlFor="cat-icon">
            <Select id="cat-icon" value={icon} onChange={(e) => setIcon(e.target.value)}>
              {CATEGORY_ICON_NAMES.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="submit" disabled={!online || !name.trim() || create.isPending}>
            <Plus className="h-4 w-4" aria-hidden /> Agregar
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">Archivar una categoría no borra los movimientos que la usan.</p>
      </CardContent>
    </Card>
  );
}

/** Modo sin conexión en este dispositivo. */
function OfflineCard() {
  const [enabled, setEnabled] = useState(isOfflineEnabled());
  const { toast, confirm } = useFeedback();

  const toggle = async (on: boolean) => {
    if (!on) {
      const ok = await confirm({
        title: 'Desactivar uso sin conexión',
        description:
          'Se borrarán de este celular los datos guardados. Los gastos pendientes de enviar se conservan hasta que se sincronicen.',
        confirmLabel: 'Desactivar',
      });
      if (!ok) return;
      setOfflineEnabled(false);
      clearOfflineSession();
      await clearAllCaches();
      setEnabled(false);
      toast('Uso sin conexión desactivado');
      return;
    }
    setOfflineEnabled(true);
    setEnabled(true);
    // La caché empieza a guardarse al volver a abrir la app.
    window.location.reload();
  };

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <h2 className="font-semibold">Uso sin conexión</h2>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={enabled} onChange={(e) => void toggle(e.target.checked)} />
          <span>
            <strong>Usar la app sin internet en este celular.</strong> Guarda aquí lo último que viste para abrir la app sin conexión, y los
            gastos que registres sin internet se envían solos al reconectar.
          </span>
        </label>
        <p className="text-xs text-muted-foreground">
          Tus datos quedan guardados en este dispositivo: protégelo con bloqueo de pantalla. Se borran al cerrar sesión o al desactivar esta
          opción. Sin conexión solo puedes registrar ingresos y gastos; abonos, transferencias y ahorro requieren internet.
        </p>
      </CardContent>
    </Card>
  );
}
