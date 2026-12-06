import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { getRepositoryToken } from '@nestjs/typeorm';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthController } from '../src/auth/controllers/auth.controller';
import { AuthService } from '../src/auth/services/auth.service';
import { SessionsService } from '../src/auth/services/sessions.service';
import { JwtStrategy } from '../src/auth/strategies/jwt.strategy';
import { UsersService } from '../src/users/services/users.service';
import { User } from '../src/users/entities/user.entity';
import { UpdateUserDto } from '../src/users/dto/update-user.dto';
import { Role } from '../src/roles/entities/role.entity';
import { RoleType } from '../src/roles/enums/role-type.enum';
import { RolesService } from '../src/roles/services/roles.service';
import { createValidationPipe } from '../src/common/pipes/validation.pipe';
import { SensitiveDataInterceptor } from '../src/common/interceptors/sensitive-data.interceptor';

interface StoredAccount {
  id: number;
  name: string;
  email: string;
  password: string;
  isActive: boolean;
  role: Role;
  termsAcceptedAt: string | null;
  privacyAcceptedAt: string | null;
}

// Persistence boundary: reads rehydrate independent entities from serialized rows.
// Real UsersService, AuthService, password hashing, DTOs and JWT guards are used.
describe('Account consent survives authentication sessions', () => {
  let app: INestApplication<App>;
  let users: UsersService;
  let jwt: JwtService;
  const secret = 'consent-http-test-secret-at-least-32-characters';
  const role = Object.assign(new Role(), { id: 1, name: RoleType.USER });
  const accounts = new Map<number, StoredAccount>();
  const revoked = new Set<string>();
  const password = 'test-consent-password';
  const repository = {
    createQueryBuilder: jest.fn(() => {
      let selectedId: number;
      return {
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn(function (this: unknown, where: { id: number }) {
          selectedId = where.id;
          return this;
        }),
        execute: jest.fn(() => {
          const row = accounts.get(selectedId);
          if (!row || !row.isActive) return Promise.resolve({ affected: 0 });
          const now = new Date().toISOString();
          row.termsAcceptedAt ??= now;
          row.privacyAcceptedAt ??= now;
          return Promise.resolve({ affected: 1 });
        }),
      };
    }),
    findOne: jest.fn(
      ({
        where,
      }: {
        where: { id?: number; email?: string; isActive?: boolean };
      }) => {
        const row = [...accounts.values()].find(
          (account) =>
            (where.id === undefined || account.id === where.id) &&
            (where.email === undefined || account.email === where.email) &&
            (where.isActive === undefined ||
              account.isActive === where.isActive),
        );
        if (!row) return Promise.resolve(null);
        const user = Object.assign(new User(), {
          ...row,
          termsAcceptedAt: row.termsAcceptedAt
            ? new Date(row.termsAcceptedAt)
            : null,
          privacyAcceptedAt: row.privacyAcceptedAt
            ? new Date(row.privacyAcceptedAt)
            : null,
        });
        user.loadTempPassword();
        return Promise.resolve(user);
      },
    ),
    create: jest.fn((input: Partial<User>) =>
      Object.assign(new User(), { isActive: true }, input),
    ),
    save: jest.fn(async (user: User) => {
      if (!user.id) {
        user.id = accounts.size + 1;
        await user.hashPassword();
      }
      accounts.set(user.id, {
        id: user.id,
        name: user.name,
        email: user.email,
        password: user.password,
        isActive: user.isActive,
        role: user.role,
        termsAcceptedAt: user.termsAcceptedAt?.toISOString() ?? null,
        privacyAcceptedAt: user.privacyAcceptedAt?.toISOString() ?? null,
      });
      return user;
    }),
    merge: jest.fn((user: User, dto: UpdateUserDto) =>
      Object.assign(user, dto),
    ),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({ secret, signOptions: { expiresIn: '1h' } }),
      ],
      controllers: [AuthController],
      providers: [
        AuthService,
        UsersService,
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: new ConfigService({ JWT_SECRET: secret }),
        },
        { provide: getRepositoryToken(User), useValue: repository },
        {
          provide: getRepositoryToken(Role),
          useValue: { findOne: jest.fn().mockResolvedValue(role) },
        },
        {
          provide: RolesService,
          useValue: { findByName: jest.fn().mockResolvedValue(role) },
        },
        {
          provide: SessionsService,
          useFactory: (tokens: JwtService) => ({
            isRevoked: ({ jti }: { jti: string }) =>
              Promise.resolve(revoked.has(jti)),
            revokeToken: (token: string) => {
              revoked.add(tokens.verify<{ jti: string }>(token).jti);
              return Promise.resolve({ success: true });
            },
          }),
          inject: [JwtService],
        },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    app.useGlobalPipes(createValidationPipe());
    app.useGlobalInterceptors(new SensitiveDataInterceptor());
    await app.init();
    users = module.get(UsersService);
    jwt = module.get(JwtService);
  });
  afterAll(async () => {
    await app.close();
  });

  async function login(email: string) {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return response.body as {
      access_token: string;
      user: Record<string, unknown>;
    };
  }

  it('persists signup acceptance per account and returns unchanged timestamps after logout and a new login', async () => {
    const email = 'signup-consent@example.test';
    await request(app.getHttpServer())
      .post('/auth/signup')
      .send({
        name: 'Cliente',
        email,
        password,
        acceptedTerms: true,
        acceptedPrivacy: true,
      })
      .expect(201);
    const stored = [...accounts.values()].find(
      (account) => account.email === email,
    )!;
    expect(stored.termsAcceptedAt).toEqual(expect.any(String));
    expect(stored.privacyAcceptedAt).toBe(stored.termsAcceptedAt);
    const expected = {
      acceptedTerms: true,
      acceptedPrivacy: true,
      termsAcceptedAt: stored.termsAcceptedAt,
      privacyAcceptedAt: stored.privacyAcceptedAt,
    };
    const first = await login(email);
    expect(first.user).toMatchObject(expected);
    await request(app.getHttpServer())
      .post('/auth/logout')
      .auth(first.access_token, { type: 'bearer' })
      .expect(200);
    await request(app.getHttpServer())
      .get('/auth/profile')
      .auth(first.access_token, { type: 'bearer' })
      .expect(401);
    const writesBeforeLogin = repository.save.mock.calls.length;
    const second = await login(email);
    expect(jwt.decode<{ jti: string }>(second.access_token).jti).not.toBe(
      jwt.decode<{ jti: string }>(first.access_token).jti,
    );
    expect(second.user).toMatchObject(expected);
    const profile = await request(app.getHttpServer())
      .get('/auth/profile')
      .auth(second.access_token, { type: 'bearer' })
      .expect(200);
    expect(profile.body).toMatchObject({ user: expected });
    expect(repository.save).toHaveBeenCalledTimes(writesBeforeLogin);
    expect(accounts.get(stored.id)).toMatchObject({
      termsAcceptedAt: stored.termsAcceptedAt,
      privacyAcceptedAt: stored.privacyAcceptedAt,
    });
  });

  it.each([
    ['legacy-none', null, null],
    ['legacy-terms', '2024-01-02T10:00:00.000Z', null],
    ['legacy-privacy', null, '2024-03-04T12:00:00.000Z'],
    ['legacy-both', '2024-01-02T10:00:00.000Z', '2024-03-04T12:00:00.000Z'],
  ])(
    'preserves the recorded consent for %s without inventing missing acceptance',
    async (name, terms, privacy) => {
      const user = await users.create({
        name: name,
        email: `${name}@example.test`,
        password,
        ...(terms ? { termsAcceptedAt: new Date(terms) } : {}),
        ...(privacy ? { privacyAcceptedAt: new Date(privacy) } : {}),
      });
      const before = { ...accounts.get(user.id)! };
      const expected = {
        acceptedTerms: terms !== null,
        acceptedPrivacy: privacy !== null,
        termsAcceptedAt: terms,
        privacyAcceptedAt: privacy,
      };
      const writes = repository.save.mock.calls.length;
      for (let session = 0; session < 2; session++) {
        const result = await login(user.email);
        expect(result.user).toMatchObject(expected);
        const profile = await request(app.getHttpServer())
          .get('/auth/profile')
          .auth(result.access_token, { type: 'bearer' })
          .expect(200);
        expect(profile.body).toMatchObject({ user: expected });
      }
      expect(repository.save).toHaveBeenCalledTimes(writes);
      expect(accounts.get(user.id)).toEqual(before);
    },
  );

  it('preserves previously recorded acceptance when the account profile is edited', async () => {
    const account = await users.create({
      name: 'Antes',
      email: 'profile-edit-consent@example.test',
      password,
      termsAcceptedAt: new Date('2023-01-01T10:00:00Z'),
      privacyAcceptedAt: new Date('2023-02-01T10:00:00Z'),
    });
    await users.update(account.id, { name: 'Nombre actualizado' });
    expect((await login(account.email)).user).toMatchObject({
      name: 'Nombre actualizado',
      acceptedTerms: true,
      acceptedPrivacy: true,
      termsAcceptedAt: '2023-01-01T10:00:00.000Z',
      privacyAcceptedAt: '2023-02-01T10:00:00.000Z',
    });
  });

  it('records consent for an existing account and preserves it across retries, logout and new sessions', async () => {
    const account = await users.create({
      name: 'Cuenta existente',
      email: 'existing-account-consent@example.test',
      password,
      termsAcceptedAt: new Date('2023-01-01T10:00:00Z'),
    });
    const first = await login(account.email);
    expect(first.user).toMatchObject({
      acceptedTerms: true,
      acceptedPrivacy: false,
    });
    const response = await request(app.getHttpServer())
      .post('/auth/consent')
      .auth(first.access_token, { type: 'bearer' })
      .send({ acceptedTerms: true, acceptedPrivacy: true })
      .expect(200);
    const expected = response.body as { user: Record<string, unknown> };
    expect(expected.user).toMatchObject({
      acceptedTerms: true,
      acceptedPrivacy: true,
      termsAcceptedAt: '2023-01-01T10:00:00.000Z',
      privacyAcceptedAt: expect.any(String) as string,
    });
    const retry = await request(app.getHttpServer())
      .post('/auth/consent')
      .auth(first.access_token, { type: 'bearer' })
      .send({ acceptedTerms: true, acceptedPrivacy: true })
      .expect(200);
    expect(retry.body).toEqual(expected);
    await request(app.getHttpServer())
      .post('/auth/logout')
      .auth(first.access_token, { type: 'bearer' })
      .expect(200);
    const next = await login(account.email);
    expect(next.user).toEqual(expected.user);
    const profile = await request(app.getHttpServer())
      .get('/auth/profile')
      .auth(next.access_token, { type: 'bearer' })
      .expect(200);
    expect(profile.body).toEqual(expected);
  });

  it('rejects unauthenticated acceptance', async () => {
    const writes = repository.createQueryBuilder.mock.calls.length;
    await request(app.getHttpServer())
      .post('/auth/consent')
      .send({ acceptedTerms: true, acceptedPrivacy: true })
      .expect(401);
    expect(repository.createQueryBuilder).toHaveBeenCalledTimes(writes);
  });

  it.each([
    {},
    { acceptedTerms: false, acceptedPrivacy: true },
    { acceptedTerms: true, acceptedPrivacy: 'true' },
    { acceptedTerms: true, acceptedPrivacy: true, userId: 999 },
  ])(
    'rejects invalid acceptance or attempts to target another account: %p',
    async (body) => {
      const account = await users.create({
        name: 'Validacion consentimiento',
        email: `invalid-consent-${accounts.size}@example.test`,
        password,
      });
      const session = await login(account.email);
      const writes = repository.createQueryBuilder.mock.calls.length;
      await request(app.getHttpServer())
        .post('/auth/consent')
        .auth(session.access_token, { type: 'bearer' })
        .send(body)
        .expect(400);
      expect(repository.createQueryBuilder).toHaveBeenCalledTimes(writes);
      expect(accounts.get(account.id)).toMatchObject({
        termsAcceptedAt: null,
        privacyAcceptedAt: null,
      });
    },
  );

  it.each([
    { acceptedTerms: false, acceptedPrivacy: true },
    { acceptedTerms: true, acceptedPrivacy: false },
    { acceptedTerms: 'true', acceptedPrivacy: true },
    { acceptedTerms: true },
  ])(
    'does not create an account without explicit boolean consent: %p',
    async (consent) => {
      const writes = repository.save.mock.calls.length;
      await request(app.getHttpServer())
        .post('/auth/signup')
        .send({
          name: 'Sin consentimiento',
          email: 'invalid-consent@example.test',
          password,
          ...consent,
        })
        .expect(400);
      expect(repository.save).toHaveBeenCalledTimes(writes);
    },
  );
});
