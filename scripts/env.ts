import { existsSync, readFileSync } from 'node:fs';

/** Carga .env.local / .env en process.env para los scripts (sin dependencias). */
export function loadEnvLocal(): void {
  for (const file of ['.env.local', '.env']) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!m || line.trim().startsWith('#')) continue;
      const value = m[2]!.replace(/^['"]|['"]$/g, '');
      if (value && process.env[m[1]!] === undefined) process.env[m[1]!] = value;
    }
  }
}
