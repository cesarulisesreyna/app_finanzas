import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const from = join(process.env.FINANZA_DIR ?? '..', 'shared');
const to = 'src/shared';
const files = ['dates.ts', 'domain.ts', 'money.ts', 'periods.ts', 'recurrence.ts'];

mkdirSync(to, { recursive: true });
for (const file of files) {
  const code = readFileSync(join(from, file), 'utf8').replace(/(from '\.\/[\w-]+)\.js'/g, "$1'");
  writeFileSync(join(to, file), code);
}
console.log(`Copiados ${files.length} archivos a ${to}`);
