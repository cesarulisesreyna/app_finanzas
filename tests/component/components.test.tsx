// @vitest-environment jsdom
/// <reference types="@testing-library/jest-dom/vitest" />
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Money, PeriodSelector } from '@/components/common';
import { ErrorState, Segmented } from '@/components/ui/misc';

describe('componentes de UI', () => {
  it('Money muestra negativos en rojo y nunca oculta el signo', () => {
    render(<Money cents={-150_000} tone="auto" />);
    const el = screen.getByText(/1,500\.00/);
    expect(el.textContent).toMatch(/^-\$1,500\.00$/);
    expect(el.className).toContain('text-danger');
  });

  it('Segmented es un radiogroup accesible', async () => {
    const onChange = vi.fn();
    render(
      <Segmented
        label="Tipo"
        value="expense"
        onChange={onChange}
        options={[
          { value: 'expense', label: 'Gasto' },
          { value: 'income', label: 'Ingreso' },
        ]}
      />,
    );
    expect(screen.getByRole('radio', { name: 'Gasto' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('radio', { name: 'Ingreso' }));
    expect(onChange).toHaveBeenCalledWith('income');
  });

  it('PeriodSelector muestra fechas solo en modo personalizado', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<PeriodSelector value={{ preset: 'current', from: '', to: '' }} onChange={onChange} />);
    expect(screen.queryByLabelText('Desde')).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Personalizado' }));
    expect(onChange).toHaveBeenCalledWith({ preset: 'custom', from: '', to: '' });
    rerender(<PeriodSelector value={{ preset: 'custom', from: '', to: '' }} onChange={onChange} />);
    expect(screen.getByLabelText('Desde')).toBeInTheDocument();
  });

  it('ErrorState anuncia el error y permite reintentar', async () => {
    const retry = vi.fn();
    render(<ErrorState message="Sin conexión" onRetry={retry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Sin conexión');
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(retry).toHaveBeenCalled();
  });
});
