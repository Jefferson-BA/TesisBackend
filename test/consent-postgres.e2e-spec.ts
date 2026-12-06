import { randomInt, randomUUID } from 'node:crypto';
import type { DataSource, QueryRunner } from 'typeorm';
import configuration from '../typeorm.config';
import { UsersService } from '../src/users/services/users.service';
import { User } from '../src/users/entities/user.entity';
import { Role } from '../src/roles/entities/role.entity';

// Explicit opt-in: a local PostgreSQL with the UserConsents migration applied.
// Every fixture and acceptance is rolled back; no existing account is updated.
const postgres =
  process.env.RUN_POSTGRES_CONSENT_TESTS === 'true' ? describe : describe.skip;

postgres('Account consent in PostgreSQL', () => {
  let source: DataSource;
  let runner: QueryRunner;
  let roleId: number;
  let users: UsersService;

  beforeAll(async () => {
    source = configuration;
    if (source.options.type !== 'postgres')
      throw new Error('Esta prueba solo admite PostgreSQL');
    const host = source.options.url
      ? new URL(source.options.url).hostname
      : source.options.host;
    if (!host || !['localhost', '127.0.0.1', '::1', '[::1]'].includes(host))
      throw new Error('Esta prueba solo admite PostgreSQL local');
    await source.initialize();
    runner = source.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    users = new UsersService(
      runner.manager.getRepository(User),
      runner.manager.getRepository(Role),
    );
    const roles = (await runner.query(
      'SELECT id FROM roles ORDER BY id LIMIT 1',
    )) as { id: number }[];
    if (!roles.length)
      throw new Error('Inicializar roles antes de esta prueba');
    roleId = roles[0].id;
  });

  afterAll(async () => {
    if (runner?.isTransactionActive) await runner.rollbackTransaction();
    if (runner) await runner.release();
    if (source?.isInitialized) await source.destroy();
  });

  it.each([
    [null, null],
    ['2023-01-01T10:00:00.000Z', null],
    [null, '2023-02-01T10:00:00.000Z'],
    ['2023-01-01T10:00:00.000Z', '2023-02-01T10:00:00.000Z'],
  ])(
    'records only evidence and preserves first acceptance: %s / %s',
    async (terms, privacy) => {
      // Negative IDs avoid advancing the real users sequence during this test.
      const id = -randomInt(1, 2147483647);
      await runner.query(
        `INSERT INTO users (id, name, email, password, role_id, "termsAcceptedAt", "privacyAcceptedAt")
       VALUES ($1, 'Consent test', $2, 'unused-test-hash', $3, $4, $5)`,
        [id, `${randomUUID()}@consent.example.test`, roleId, terms, privacy],
      );
      const readLedger = () =>
        runner.query(
          `SELECT document, "acceptedAt" FROM user_consents WHERE "userId"=$1 ORDER BY document`,
          [id],
        ) as Promise<{ document: string; acceptedAt: Date }[]>;
      const initial = await readLedger();
      expect(initial).toHaveLength(Number(!!terms) + Number(!!privacy));
      if (terms)
        expect(
          initial
            .find((row) => row.document === 'terms')
            ?.acceptedAt.toISOString(),
        ).toBe(terms);
      if (privacy)
        expect(
          initial
            .find((row) => row.document === 'privacy')
            ?.acceptedAt.toISOString(),
        ).toBe(privacy);

      const accept = () => users.acceptConsent(id);
      await accept();
      const first = await readLedger();
      expect(first).toHaveLength(2);
      await accept();
      expect(await readLedger()).toEqual(first);
      const [account] = (await runner.query(
        'SELECT "termsAcceptedAt", "privacyAcceptedAt" FROM users WHERE id=$1',
        [id],
      )) as { termsAcceptedAt: Date; privacyAcceptedAt: Date }[];
      expect(account.termsAcceptedAt).toEqual(first[1].acceptedAt);
      expect(account.privacyAcceptedAt).toEqual(first[0].acceptedAt);
    },
  );
});
