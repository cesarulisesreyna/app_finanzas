import { expect, test } from '@playwright/test';

/**
 * Flujo con Clerk REAL (instancia de desarrollo). Requiere:
 *   E2E_BASE_URL=https://<tu-app>.vercel.app (o http://localhost:5173 con .env.local)
 *   E2E_CLERK_USER_USERNAME / E2E_CLERK_USER_PASSWORD (usuario de prueba con contraseña)
 */
const ready = !!(process.env.E2E_BASE_URL && process.env.E2E_CLERK_USER_USERNAME && process.env.E2E_CLERK_USER_PASSWORD);
test.skip(!ready, 'Faltan E2E_BASE_URL y credenciales del usuario de prueba de Clerk');

test('login con Clerk → registrar gasto → saldo actualizado', async ({ page }) => {
  await page.goto('/entrar');
  await page.getByLabel(/correo|email/i).fill(process.env.E2E_CLERK_USER_USERNAME!);
  await page.getByRole('button', { name: /continuar/i }).click();
  await page.getByLabel(/contraseña/i).fill(process.env.E2E_CLERK_USER_PASSWORD!);
  await page.getByRole('button', { name: /continuar/i }).click();

  const onboarding = page.getByRole('heading', { name: '¿Cómo te llamas?' });
  const dashboard = page.getByText('Disponible para gastar (calculado)');
  await expect(onboarding.or(dashboard)).toBeVisible({ timeout: 30_000 });
  if (await onboarding.isVisible()) {
    await page.locator('#ob-name').fill('Prueba');
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await page.getByRole('button', { name: 'Omitir' }).click();
    await page.locator('#ob-bal').fill('1000');
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await page.getByRole('button', { name: 'Comenzar' }).click();
  }
  await expect(dashboard).toBeVisible();

  const balance = page.getByText('Saldo real total').locator('xpath=../dd');
  const before = await balance.innerText();
  await page.getByRole('button', { name: 'Registrar gasto' }).last().click();
  await page.locator('#qe-amount').fill('1.23');
  await page.getByRole('button', { name: 'Otros' }).first().click();
  await page.getByRole('button', { name: 'Guardar gasto' }).click();
  await expect(page.getByText('Gasto de $1.23 guardado')).toBeVisible();
  await expect(balance).not.toHaveText(before);
});
