// Capturas de revisión visual (requiere `npm run dev:e2e` corriendo en :5174).
// Uso: node scripts/screens.mjs <carpeta-salida>
import { chromium, devices } from '@playwright/test';

const out = process.argv[2] ?? 'screens';
const browser = await chromium.launch();

for (const scheme of ['dark', 'light']) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], colorScheme: scheme });
  const page = await ctx.newPage();
  const user = `shot_${scheme}_${Date.now()}`;
  await page.goto(`http://localhost:5174/entrar?user=${user}`);
  await page.getByRole('button', { name: 'Entrar como usuario de prueba' }).click();
  await page.getByRole('heading', { name: '¿Cómo te llamas?' }).waitFor();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('heading', { name: '¿Cada cuándo te pagan?' }).waitFor();
  await page.screenshot({ path: `${out}/${scheme}-1-onboarding.png` });
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.locator('#ob-pay').fill('12500');
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('radio', { name: /Otra cantidad/ }).click();
  await page.locator('#ob-bal').fill('400');
  await page.screenshot({ path: `${out}/${scheme}-2-balance.png` });
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('button', { name: 'Comenzar' }).click();
  await page.getByText('Disponible para gastar (calculado)').waitFor();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/${scheme}-3-inicio.png` });

  await page.goto('http://localhost:5174/pagos?tab=deudas');
  await page.getByRole('button', { name: 'Nueva deuda' }).click();
  await page.locator('#dw-name').fill('Tarjeta Oro');
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.locator('#dw-owed').fill('9000');
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('radio', { name: /Pago una cantidad fija/ }).click();
  await page.screenshot({ path: `${out}/${scheme}-4-deuda-plan.png` });
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.locator('#dw-pay').fill('1500');
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('button', { name: 'En un mes' }).click();
  await page.screenshot({ path: `${out}/${scheme}-5-deuda-fecha.png` });
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('button', { name: 'Omitir' }).click();
  await page.screenshot({ path: `${out}/${scheme}-6-deuda-resumen.png` });
  await ctx.close();
}
await browser.close();
console.log('capturas en', out);
