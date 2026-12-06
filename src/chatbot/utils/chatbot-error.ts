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
  return new ServiceUnavailableException({
    statusCode: 503,
    code: 'AI_UNAVAILABLE',
    error: 'Service Unavailable',
    message: 'El asistente no esta disponible temporalmente',
  });
}
