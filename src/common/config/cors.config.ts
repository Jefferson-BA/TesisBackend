import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

export function createCorsOptions(configuredOrigins?: string): CorsOptions {
  const origins = (
    configuredOrigins ??
    'http://localhost:4321,http://127.0.0.1:4321,https://tesis-frontend-gilt.vercel.app'
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  for (const origin of origins) {
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin)
      throw new Error(
        'CORS_ORIGINS debe contener origenes HTTP o HTTPS sin rutas',
      );
  }
  return {
    origin: origins,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    credentials: true,
  };
}
