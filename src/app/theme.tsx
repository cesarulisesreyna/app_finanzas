import { useEffect } from 'react';
import { safeStorage } from '@/lib/utils';
import type { Theme } from '@shared/domain';

export const THEME_KEY = 'mf:theme';

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

export function applyTheme(theme: Theme) {
  const dark = theme === 'dark' || (theme === 'system' && systemPrefersDark());
  document.documentElement.classList.toggle('dark', dark);
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute('content', dark ? '#030405' : '#f5f6f7');
}

/**
 * Aplica la preferencia guardada en el perfil del usuario. Se copia en
 * localStorage (dato no sensible) solo para evitar parpadeo al abrir la app.
 */
export function useApplyTheme(theme: Theme | undefined) {
  useEffect(() => {
    const t = theme ?? ((safeStorage.get(THEME_KEY) as Theme | null) ?? 'system');
    applyTheme(t);
    if (theme) safeStorage.set(THEME_KEY, theme);
    if (t !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);
}
