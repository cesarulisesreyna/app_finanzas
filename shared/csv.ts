/**
 * CSV compatible con Excel. Las celdas de texto que empiezan con = + - @
 * (o tabulador/retorno) se prefijan con un apóstrofo para neutralizar la
 * inyección de fórmulas. Los importes se generan como números sin fórmula.
 */
const DANGEROUS_PREFIX = /^[=+\-@\t\r]/;

export function neutralizeCell(value: string): string {
  return DANGEROUS_PREFIX.test(value) ? `'${value}` : value;
}

export function csvCell(value: string | number | null | undefined, opts: { raw?: boolean } = {}): string {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'number' || opts.raw ? String(value) : neutralizeCell(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvRow(cells: string[]): string {
  return cells.join(',');
}

/** BOM UTF-8 para que Excel detecte acentos correctamente. */
export const CSV_BOM = '﻿';
