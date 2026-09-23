import { NavLink, Outlet, Link } from 'react-router';
import {
  ArrowLeftRight,
  CalendarClock,
  Home,
  PiggyBank,
  PieChart,
  Plus,
  Settings,
  Wallet,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { UserMenu } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { useOnline } from '@/lib/online';
import { Button } from '@/components/ui/button';
import { useQuickEntry } from '@/features/transactions/QuickEntry';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

const PRIMARY_NAV: NavItem[] = [
  { to: '/', label: 'Inicio', icon: Home, end: true },
  { to: '/movimientos', label: 'Movimientos', icon: ArrowLeftRight },
  { to: '/pagos', label: 'Pagos', icon: CalendarClock },
  { to: '/resumen', label: 'Resumen', icon: PieChart },
];

const SECONDARY_NAV: NavItem[] = [
  { to: '/ahorro', label: 'Ahorro', icon: PiggyBank },
  { to: '/cuentas', label: 'Cuentas', icon: Wallet },
  { to: '/ajustes', label: 'Ajustes', icon: Settings },
];

export function Layout() {
  const online = useOnline();
  const quick = useQuickEntry();

  return (
    <div className="min-h-dvh md:flex">
      {/* Barra lateral (escritorio) */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-border bg-card p-4 md:flex">
        <Link to="/" className="mb-6 flex items-center gap-2 px-2 text-lg font-bold">
          <img src="/icons/favicon.svg" alt="" className="h-8 w-8" /> Mis Finanzas
        </Link>
        <Button className="mb-4 w-full" onClick={() => quick.open('expense')}>
          <Plus className="h-5 w-5" aria-hidden /> Registrar gasto
        </Button>
        <nav aria-label="Principal" className="flex flex-col gap-1">
          {[...PRIMARY_NAV, ...SECONDARY_NAV].map((item) => (
            <SideLink key={item.to} item={item} />
          ))}
        </nav>
        <div className="mt-auto flex items-center gap-2 px-2">
          <UserMenu />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Encabezado móvil */}
        <header className="pt-safe sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur md:hidden">
          <div className="flex h-14 items-center justify-between px-4">
            <Link to="/" className="flex items-center gap-2 font-bold">
              <img src="/icons/favicon.svg" alt="" className="h-7 w-7" /> Mis Finanzas
            </Link>
            <div className="flex items-center gap-1">
              <NavLink to="/ahorro" className="rounded-full p-2 text-muted-foreground hover:bg-muted" aria-label="Ahorro">
                <PiggyBank className="h-5 w-5" />
              </NavLink>
              <NavLink to="/ajustes" className="rounded-full p-2 text-muted-foreground hover:bg-muted" aria-label="Perfil y ajustes">
                <Settings className="h-5 w-5" />
              </NavLink>
            </div>
          </div>
        </header>

        {!online && (
          <div className="flex items-center justify-center gap-2 bg-warning-soft px-4 py-2 text-sm font-medium text-warning" role="status">
            <WifiOff className="h-4 w-4" aria-hidden /> Sin conexión. Puedes ver la app, pero no guardar cambios.
          </div>
        )}
        <UpdatePrompt />

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-4 pb-28 md:px-8 md:pt-8 md:pb-10">
          <Outlet />
        </main>

        {/* Navegación inferior (móvil) */}
        <nav
          aria-label="Principal"
          className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 backdrop-blur md:hidden"
        >
          <ul className="grid grid-cols-4">
            {PRIMARY_NAV.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      'flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-semibold',
                      isActive ? 'text-primary' : 'text-muted-foreground',
                    )
                  }
                >
                  <item.icon className="h-6 w-6" aria-hidden />
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  );
}

function SideLink({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold',
          isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
        )
      }
    >
      <item.icon className="h-5 w-5" aria-hidden />
      {item.label}
    </NavLink>
  );
}

/**
 * Actualización de la PWA sin pantalla en blanco: la nueva versión espera
 * a que el usuario acepte; entonces se activa y la página se recarga.
 */
function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({ immediate: true });
  if (!needRefresh) return null;
  return (
    <div className="flex items-center justify-center gap-3 bg-accent px-4 py-2 text-sm text-accent-foreground" role="status">
      Hay una nueva versión disponible.
      <Button size="sm" onClick={() => updateServiceWorker(true)}>
        Actualizar
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setNeedRefresh(false)}>
        Después
      </Button>
    </div>
  );
}
