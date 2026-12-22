import { verifyToken } from '@clerk/backend';
import { optionalEnv, requireEnv } from './env.js';
import { unauthorized } from './http/errors.js';

/**
 * Verifica la sesión en el servidor para CADA petición privada.
 * El frontend envía el token de sesión de Clerk en `Authorization: Bearer`.
 * `verifyToken` comprueba firma (JWKS), expiración/nbf y el claim `azp`
 * contra los orígenes autorizados. El `ownerId` se deriva exclusivamente
 * del claim `sub` verificado: nunca de la URL, el cuerpo ni el cliente.
 */
export type TokenVerifier = (token: string, request: Request) => Promise<string | null>;

function authorizedParties(request: Request): string[] {
  const configured = optionalEnv('CLERK_AUTHORIZED_PARTIES');
  if (configured) {
    return configured
      .split(',')
      .map((s) => s.trim().replace(/\/$/, ''))
      .filter(Boolean);
  }
  // Por defecto: solo el mismo origen que atiende la API (frontend y API comparten dominio).
  return [new URL(request.url).origin];
}

const clerkVerifier: TokenVerifier = async (token, request) => {
  try {
    const payload = await verifyToken(token, {
      secretKey: requireEnv('CLERK_SECRET_KEY'),
      clockSkewInMs: 10_000,
    });
    if (payload.azp && !authorizedParties(request).includes(payload.azp)) return null;
    // Sesiones pendientes (tareas sin completar) no se consideran activas.
    if ((payload as { sts?: string }).sts === 'pending') return null;
    return typeof payload.sub === 'string' && payload.sub.length > 0 ? payload.sub : null;
  } catch {
    // No registrar el token ni el detalle criptográfico.
    return null;
  }
};

let verifier: TokenVerifier = clerkVerifier;

/** Solo para pruebas automatizadas: sustituye la verificación de Clerk. */
export function setTokenVerifierForTests(v: TokenVerifier | null): void {
  verifier = v ?? clerkVerifier;
}

export async function requireOwnerId(request: Request): Promise<string> {
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer\s+([A-Za-z0-9._~+/=-]{10,4096})$/.exec(header);
  if (!match) throw unauthorized();
  const ownerId = await verifier(match[1]!, request);
  if (!ownerId || ownerId.length > 128) throw unauthorized();
  return ownerId;
}
