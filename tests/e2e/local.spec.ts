import { expect, test, type Page } from '@playwright/test';

/** Flujos principales con autenticación de prueba local (sin Clerk) y MongoDB en memoria. */
test.skip(!!process.env.E2E_BASE_URL, 'Solo contra el entorno local dev:e2e');

async function signInAndSetup(page: Page, user: string, balance: string) {
  await page.goto(`/entrar?user=${user}`);
  await page.getByRole('button', { name: 'Entrar como usuario de prueba' }).click();
  // Configuración por pasos: nombre → frecuencia → sueldo (omitido) → saldo → ahorro.
  await expect(page.getByRole('heading', { name: '¿Cómo te llamas?' })).toBeVisible();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByRole('heading', { name: '¿Cada cuándo te pagan?' })).toBeVisible();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('button', { name: 'Omitir' }).click();
  await page.locator('#ob-bal').fill(balance);
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('button', { name: 'Comenzar' }).click();
  await expect(page.getByText('Disponible para gastar (calculado)')).toBeVisible();
}

test('login → configuración → registrar gasto → comprobar saldo', async ({ page }, info) => {
  await signInAndSetup(page, `e2e_${info.project.name}_${Date.now()}`, '10000');
  await expect(page.getByText('$10,000.00').first()).toBeVisible();

  await page.getByRole('button', { name: 'Registrar gasto' }).last().click();
  const amount = page.locator('#qe-amount');
  await expect(amount).toBeFocused();
  await amount.fill('250.50');
  await page.getByRole('button', { name: 'Alimentación' }).click();
  // Doble clic: la clave de idempotencia evita un segundo gasto.
  await page.getByRole('button', { name: 'Guardar gasto' }).dblclick();

  await expect(page.getByText('Gasto de $250.50 guardado')).toBeVisible();
  await expect(page.getByText('$9,749.50').first()).toBeVisible();

  await page.getByRole('link', { name: 'Movimientos' }).last().click();
  await expect(page.getByText('-$250.50')).toHaveCount(1);
});

test('configurar desde el sueldo: «tengo todo mi pago» y gasto diario', async ({ page }, info) => {
  await page.goto(`/entrar?user=pay_${info.project.name}_${Date.now()}`);
  await page.getByRole('button', { name: 'Entrar como usuario de prueba' }).click();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.locator('#ob-pay').fill('12500');
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('radio', { name: /Todo mi pago/ }).click();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByText(/Empiezas con/)).toContainText('$12,500.00');
  await page.getByRole('button', { name: 'Comenzar' }).click();

  await expect(page.getByText('Tu sueldo', { exact: true })).toBeVisible();
  await expect(page.getByText('$12,500.00').first()).toBeVisible();
  await expect(page.getByText(/Puedes gastar hasta .* por día/)).toBeVisible();
  // El saldo inicial ya incluye el pago de este periodo: no debe pedir registrarlo otra vez.
  await expect(page.getByRole('button', { name: 'Registrar sueldo' })).toHaveCount(0);
  await expect(page.getByText(/Tu sueldo se sumará automáticamente el/)).toBeVisible();
});

test('nueva deuda por pasos con pago fijo', async ({ page }, info) => {
  await signInAndSetup(page, `debt_${info.project.name}_${Date.now()}`, '5000');
  await page.goto('/pagos?tab=deudas');
  await page.getByRole('button', { name: 'Nueva deuda' }).click();

  await expect(page.getByRole('heading', { name: '¿A quién o qué le debes?' })).toBeVisible();
  await page.locator('#dw-name').fill('Tarjeta Oro');
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.locator('#dw-owed').fill('9000');
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('radio', { name: /Pago una cantidad fija/ }).click();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.locator('#dw-pay').fill('1500');
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('button', { name: 'En una semana' }).click();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('button', { name: 'Omitir' }).click();
  await expect(page.getByRole('heading', { name: 'Revisa tu deuda' })).toBeVisible();
  await page.getByRole('button', { name: 'Guardar deuda' }).click();

  await expect(page.getByText('Deuda guardada')).toBeVisible();
  await expect(page.getByText('Tarjeta Oro')).toBeVisible();
  await expect(page.getByText('$9,000.00').first()).toBeVisible();
  await page.goto('/pagos?tab=vencimientos');
  await expect(page.getByText('Pago Tarjeta Oro').first()).toBeVisible();
});

test('sin conexión: el gasto se guarda en el celular y se sincroniza una sola vez al reconectar', async ({ page, context }, info) => {
  await signInAndSetup(page, `outbox_${info.project.name}_${Date.now()}`, '1000');
  await expect(page.getByText('$1,000.00').first()).toBeVisible();
  // Espera a que se descarguen y guarden cuentas y categorías.
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1_000);

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Registrar gasto' }).last().click();
  await expect(page.getByText(/se guardará en tu celular/)).toBeVisible();
  await page.locator('#qe-amount').fill('100');
  await page.getByRole('button', { name: 'Alimentación' }).click();
  await page.getByRole('button', { name: 'Guardar gasto' }).dblclick();
  await expect(page.getByText(/guardado en tu celular/).first()).toBeVisible();
  const pendingBanner = page.getByRole('link', { name: /por sincronizar/ });
  await expect(pendingBanner).toContainText('1 movimiento por sincronizar');
  // El saldo ya lo refleja mientras tanto.
  await expect(page.getByText('$900.00').first()).toBeVisible();
  await expect(page.getByText('Incluye 1 movimiento por sincronizar.')).toBeVisible();

  await context.setOffline(false);
  await expect(pendingBanner).toHaveCount(0, { timeout: 30_000 });
  await page.goto('/movimientos');
  await expect(page.getByText('-$100.00')).toHaveCount(1);
  await expect(page.getByText('Por sincronizar')).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByText('$900.00').first()).toBeVisible();
});

test('sin servicio de sesión ni API, la app abre con los datos guardados en el celular', async ({ page }, info) => {
  await signInAndSetup(page, `cold_${info.project.name}_${Date.now()}`, '4321');
  await expect(page.getByText('$4,321.00').first()).toBeVisible();
  await page.waitForTimeout(1_500); // deja que se guarde la caché

  // Simula que no hay internet para Clerk ni para la API y vuelve a abrir la app.
  await page.evaluate(() => sessionStorage.setItem('mf:e2e-clerk-down', '1'));
  await page.route('**/api/**', (route) => route.abort('internetdisconnected'));
  await page.reload();

  await expect(page.getByText('$4,321.00').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Sin conexión. Datos guardados del/)).toBeVisible();
  await page.evaluate(() => sessionStorage.removeItem('mf:e2e-clerk-down'));
});

test('rutas profundas recargan y la API sigue respondiendo como API', async ({ page, request }, info) => {
  const health = await request.get('/api/health');
  expect(health.status()).toBe(200);
  expect(await health.json()).toEqual({ status: 'ok', service: 'mis-finanzas' });
  expect((await request.get('/api/dashboard')).status()).toBe(401);

  await signInAndSetup(page, `deep_${info.project.name}_${Date.now()}`, '500');
  await page.goto('/pagos?tab=deudas');
  await expect(page.getByRole('heading', { name: 'Pagos' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Nueva deuda' })).toBeVisible();
});

test('cerrar sesión no deja ver datos del usuario anterior', async ({ page }, info) => {
  await signInAndSetup(page, `out_${info.project.name}_${Date.now()}`, '777');
  await expect(page.getByText('$777.00').first()).toBeVisible();
  await page.goto('/ajustes');
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('button', { name: 'Entrar como usuario de prueba' })).toBeVisible();
  // Otro usuario entra en la misma pestaña: no ve el saldo del anterior.
  await signInAndSetup(page, `other_${info.project.name}_${Date.now()}`, '1');
  await expect(page.getByText('$777.00')).toHaveCount(0);
});
