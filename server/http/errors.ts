export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, 'VALIDATION_ERROR', message, details);
export const unauthorized = () => new HttpError(401, 'UNAUTHENTICATED', 'Sesión requerida');
/** Para recursos ajenos o inexistentes: no revela si existen. */
export const notFound = (message = 'No encontrado') => new HttpError(404, 'NOT_FOUND', message);
export const conflict = (message: string, code = 'CONFLICT') => new HttpError(409, code, message);
export const unprocessable = (message: string, code = 'BUSINESS_RULE') => new HttpError(422, code, message);
export const payloadTooLarge = () => new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Solicitud demasiado grande');
export const methodNotAllowed = () => new HttpError(405, 'METHOD_NOT_ALLOWED', 'Método no permitido');
