import {
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';

export function chatbotError(error: unknown): HttpException {
  if (error instanceof HttpException) return error;
  const status =
    error && typeof error === 'object' && 'status' in error
      ? error.status
      : undefined;
  if (status === 429)
    return new HttpException(
      {
        statusCode: 429,
        code: 'AI_PROVIDER_RATE_LIMIT',
        error: 'Too Many Requests',
        message:
          'El proveedor de IA alcanzo su limite de consultas. Intenta mas tarde; el administrador puede revisar la cuota.',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  if (status === 401 || status === 403)
    return chatbotUnavailable(
      'AI_PROVIDER_AUTH',
      'El proveedor rechazo la credencial de IA. El administrador debe revisar el token configurado.',
    );
  if (status === 400 || status === 404 || status === 422)
    return chatbotUnavailable(
      'AI_MODEL_UNAVAILABLE',
      'El proveedor no pudo procesar la consulta con el modelo configurado. El administrador debe revisar su compatibilidad.',
    );
  const name =
    error && typeof error === 'object' && 'name' in error
      ? error.name
      : undefined;
  // SDK error subclasses inherit name="Error"; the constructor retains their type.
  const type = error instanceof Error ? error.constructor.name : undefined;
  if (
    name === 'TimeoutError' ||
    name === 'APIConnectionTimeoutError' ||
    name === 'APIUserAbortError' ||
    type === 'APIConnectionTimeoutError' ||
    type === 'APIUserAbortError'
  )
    return chatbotUnavailable(
      'AI_TIMEOUT',
      'El asistente tardo demasiado en responder. Intenta mas tarde.',
    );
  return new ServiceUnavailableException({
    statusCode: 503,
    code: 'AI_UNAVAILABLE',
    error: 'Service Unavailable',
    message: 'El asistente no esta disponible temporalmente',
  });
}

export function chatbotUnavailable(
  code: string,
  message: string,
): ServiceUnavailableException {
  return new ServiceUnavailableException({
    statusCode: 503,
    code,
    error: 'Service Unavailable',
    message,
  });
}

/** Only allow server-owned error codes into logs; never serialize provider errors. */
export function chatbotErrorCode(error: HttpException): string {
  const body = error.getResponse();
  const code =
    typeof body === 'object' && body && 'code' in body ? body.code : undefined;
  return typeof code === 'string' && /^AI_[A-Z_]+$/.test(code)
    ? code
    : 'AI_UNAVAILABLE';
}
