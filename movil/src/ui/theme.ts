import { useCSSVariable } from 'uniwind';

export function useColors() {
  const [foreground, muted, primary, onPrimary, danger, success, card] = useCSSVariable([
    '--color-foreground',
    '--color-muted',
    '--color-primary',
    '--color-on-primary',
    '--color-danger',
    '--color-success',
    '--color-card',
  ]) as string[];
  return { foreground, muted, primary, onPrimary, danger, success, card };
}
