import type { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';

type ReadSetting = (name: string) => string | undefined;

/** Same connection and verified TLS policy for the app and the migration CLI. */
export function databaseOptions(read: ReadSetting): PostgresConnectionOptions {
  const rawUrl = read('DATABASE_URL');
  const url = rawUrl ? new URL(rawUrl) : undefined;
  if (url && !['postgres:', 'postgresql:'].includes(url.protocol))
    throw new Error('DATABASE_URL debe ser una URL de PostgreSQL');
  const host = url?.hostname || read('DB_HOST') || 'localhost';
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);
  const mode = url?.searchParams.get('sslmode');
  const ssl =
    !local || read('DB_SSL') === 'true' || (!!mode && mode !== 'disable');
  if (!local && mode === 'disable')
    throw new Error('La base remota requiere TLS con certificado verificado');
  if (url) {
    // pg URL SSL parameters override the ssl object: keep a single verified policy.
    for (const key of [
      'sslmode',
      'sslcert',
      'sslkey',
      'sslrootcert',
      'uselibpqcompat',
    ])
      url.searchParams.delete(key);
  }
  return {
    type: 'postgres',
    ...(url
      ? { url: url.toString() }
      : {
          host,
          port: Number(read('DB_PORT') || 5432),
          username: read('DB_USERNAME') || 'postgres',
          password: read('DB_PASSWORD'),
          database: read('DB_NAME'),
        }),
    ssl: ssl
      ? {
          rejectUnauthorized: true,
          ...(read('DB_SSL_CA') ? { ca: read('DB_SSL_CA') } : {}),
        }
      : false,
    connectTimeoutMS: 10000,
    synchronize: false,
  };
}
