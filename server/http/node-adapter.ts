import type { IncomingMessage, ServerResponse } from 'node:http';
import { MAX_BODY_BYTES } from './router.js';

/**
 * Adaptador Node (IncomingMessage/ServerResponse) → Web Request/Response.
 * Lo usan la función de Vercel (`api/router.ts`) y el servidor de desarrollo.
 */
export function createNodeHandler(handle: (request: Request) => Promise<Response>) {
  return async function nodeHandler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const proto = headerValue(req.headers['x-forwarded-proto']) ?? 'http';
      const host = headerValue(req.headers['x-forwarded-host']) ?? req.headers.host ?? 'localhost';
      const url = new URL(req.url ?? '/', `${proto.split(',')[0]!.trim()}://${host}`);

      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
        else headers.set(key, value);
      }

      const method = (req.method ?? 'GET').toUpperCase();
      let body: Buffer | null | undefined;
      if (method !== 'GET' && method !== 'HEAD') {
        body = await readLimited(req, MAX_BODY_BYTES);
        if (body === null) {
          sendJson(res, 413, { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Solicitud demasiado grande' } });
          return;
        }
      }

      const request = new Request(url, { method, headers, body: body && body.length > 0 ? new Uint8Array(body) : undefined });
      const response = await handle(request);

      res.statusCode = response.status;
      response.headers.forEach((value, key) => res.setHeader(key, value));
      const buf = Buffer.from(await response.arrayBuffer());
      res.end(buf);
    } catch (err) {
      console.error('[api] fallo del adaptador:', (err as Error)?.name);
      sendJson(res, 500, { error: { code: 'INTERNAL', message: 'Error interno del servidor' } });
    }
  };
}

function headerValue(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function sendJson(res: ServerResponse, status: number, data: unknown) {
  if (res.headersSent) return res.end();
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

function readLimited(req: IncomingMessage, limit: number): Promise<Buffer | null> {
  // Vercel parsea req.body de forma perezosa (solo si se accede). Si el stream
  // ya fue consumido por algún middleware, se usa ese cuerpo como respaldo.
  if (req.readableEnded) {
    let preParsed: unknown;
    try {
      preParsed = (req as IncomingMessage & { body?: unknown }).body;
    } catch {
      preParsed = undefined;
    }
    if (preParsed === undefined || preParsed === null) return Promise.resolve(Buffer.alloc(0));
    const raw = Buffer.isBuffer(preParsed)
      ? preParsed
      : Buffer.from(typeof preParsed === 'string' ? preParsed : JSON.stringify(preParsed));
    return Promise.resolve(raw.length > limit ? null : raw);
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let exceeded = false;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        exceeded = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(exceeded ? null : Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
