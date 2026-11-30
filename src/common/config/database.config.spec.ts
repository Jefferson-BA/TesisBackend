import { databaseOptions } from './database.config';

describe('App and migration database policy', () => {
  const config = (env: Record<string, string>) =>
    databaseOptions((key) => env[key]);
  it('requires verified TLS on remote connections even with sslmode=require', () => {
    const options = config({
      DATABASE_URL:
        'postgresql://user:pass@db.example.com/database?sslmode=require',
    });
    expect(options.ssl).toEqual({ rejectUnauthorized: true });
    expect(options.url).not.toContain('sslmode');
    expect(options.synchronize).toBe(false);
  });
  it('keeps local non-TLS development working', () => {
    expect(config({ DB_HOST: 'localhost', DB_NAME: 'test' })).toMatchObject({
      ssl: false,
      database: 'test',
    });
  });
  it('rejects disabling TLS for a remote database', () => {
    expect(() =>
      config({
        DATABASE_URL: 'postgresql://db.example.com/database?sslmode=disable',
      }),
    ).toThrow();
  });
  it('also verifies certificates with individual remote settings', () => {
    expect(
      config({ DB_HOST: 'db.example.com', DB_SSL_CA: 'own-ca' }).ssl,
    ).toEqual({ rejectUnauthorized: true, ca: 'own-ca' });
  });
});
