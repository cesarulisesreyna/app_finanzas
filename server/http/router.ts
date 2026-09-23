import { ZodError, type ZodType } from 'zod';
import { requireOwnerId } from '../auth.js';
import { HttpError, badRequest, methodNotAllowed, notFound, payloadTooLarge } from './errors.js';

export const MAX_BODY_BYTES = 32 * 1024;

export interface RouteContext {
  request: Request;
  ownerId: string;
  params: Record<string, string>;
  query: URLSearchParams;
  /** Cuerpo JSON validado con el esquema indicado. */
  body<T>(schema: ZodType<T>): Promise<T>;
}

export type RouteResult = Response | { status?: number; data: unknown };
export type RouteHandler = (ctx: RouteContext) => Promise<RouteResult>;

export interface Route {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  pattern: string;
  auth: boolean;
  handler: RouteHandler;
}

interface CompiledRoute extends Route {
  regex: RegExp;
  keys: string[];
}

function compile(route: Route): CompiledRoute {
  const keys: string[] = [];
  const source = route.pattern
    .split('/')
    .map((seg) => {
      if (seg.startsWith(':')) {
        keys.push(seg.slice(1));
        return '([^/]+)';
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { ...route, regex: new RegExp(`^${source}/?$`), keys };
}

const BASE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, private',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

export function jsonResponse(status: number, data: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8', ...extra },
  });
}

export function fileResponse(body: string, contentType: string, filename: string): Response {
  return new Response(body, {
    status: 200,
    headers: {
      ...BASE_HEADERS,
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}

function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    return jsonResponse(err.status, {
      error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
    });
  }
  if (err instanceof ZodError) {
    return jsonResponse(400, {
      error: {
        code: 'VALIDATION_ERROR',
        message: err.issues[0]?.message ?? 'Datos inválidos',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    });
  }
  const name = (err as { name?: string } | null)?.name ?? '';
  if (/MongoServerSelectionError|MongoNetworkError|MongoTopologyClosedError/.test(name)) {
    console.error('[api] base de datos no disponible:', name);
    return jsonResponse(503, { error: { code: 'SERVICE_UNAVAILABLE', message: 'Servicio no disponible, intenta de nuevo' } });
  }
  // No se registran cuerpos, tokens ni cadenas de conexión: solo el tipo y mensaje del error.
  console.error('[api] error interno:', name, (err as Error | null)?.message?.slice(0, 200));
  return jsonResponse(500, { error: { code: 'INTERNAL', message: 'Error interno del servidor' } });
}

export function createRouter(routes: Route[]) {
  const compiled = routes.map(compile);

  return async function handle(request: Request): Promise<Response> {
    try {
      const url = new URL(request.url);
      // En Vercel, vercel.json reescribe /api/<ruta> → /api/router?__path=<ruta>.
      const rewritten = url.searchParams.get('__path');
      if (rewritten !== null) {
        url.searchParams.delete('__path');
        // Vercel también inyecta el parámetro nombrado de la reescritura (`path`).
        url.searchParams.delete('path');
      }
      const path = '/' + (rewritten ?? url.pathname.replace(/^\/api\/?/, '')).replace(/^\/+/, '');

      let pathMatched = false;
      for (const route of compiled) {
        const m = route.regex.exec(path);
        if (!m) continue;
        pathMatched = true;
        if (route.method !== request.method) continue;

        const params: Record<string, string> = {};
        route.keys.forEach((k, i) => {
          params[k] = decodeURIComponent(m[i + 1]!);
        });

        const ownerId = route.auth ? await requireOwnerId(request) : '';
        let bodyCache: unknown;
        let bodyRead = false;
        const ctx: RouteContext = {
          request,
          ownerId,
          params,
          query: url.searchParams,
          async body<T>(schema: ZodType<T>): Promise<T> {
            if (!bodyRead) {
              bodyCache = await readJsonBody(request);
              bodyRead = true;
            }
            return schema.parse(bodyCache);
          },
        };
        const result = await route.handler(ctx);
        if (result instanceof Response) return result;
        return jsonResponse(result.status ?? 200, result.data);
      }
      throw pathMatched ? methodNotAllowed() : notFound('Ruta no encontrada');
    } catch (err) {
      return errorResponse(err);
    }
  };
}

async function readJsonBody(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) throw payloadTooLarge();
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    throw badRequest('Se esperaba application/json');
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw payloadTooLarge();
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw badRequest('JSON inválido');
  }
}
