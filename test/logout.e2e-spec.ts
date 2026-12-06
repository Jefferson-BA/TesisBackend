import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthController } from '../src/auth/controllers/auth.controller';
import { AuthService } from '../src/auth/services/auth.service';
import { JwtStrategy } from '../src/auth/strategies/jwt.strategy';
import { SessionsService } from '../src/auth/services/sessions.service';
import { RevokedSession } from '../src/auth/entities/revoked-session.entity';
import { UsersService } from '../src/users/services/users.service';

describe('Logout revokes copied JWTs', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  const secret = 'logout-test-secret-at-least-32-characters';
  const revoked = new Set<string>();
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({ secret, signOptions: { expiresIn: '1h' } }),
      ],
      controllers: [AuthController],
      providers: [
        JwtStrategy,
        SessionsService,
        {
          provide: ConfigService,
          useValue: new ConfigService({ JWT_SECRET: secret }),
        },
        {
          provide: UsersService,
          useValue: {
            findActiveById: jest.fn().mockResolvedValue({
              id: 7,
              email: 'client@example.test',
              role: { name: 'user' },
            }),
          },
        },
        {
          provide: AuthService,
          useValue: {
            getProfile: jest.fn().mockResolvedValue({ user: { id: 7 } }),
          },
        },
        {
          provide: getRepositoryToken(RevokedSession),
          useValue: {
            existsBy: ({ id }: { id: string }) =>
              Promise.resolve(revoked.has(id)),
            upsert: ({ id }: { id: string }) => {
              revoked.add(id);
              return Promise.resolve();
            },
            delete: jest.fn().mockResolvedValue({ affected: 0 }),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    jwt = module.get(JwtService);
  });
  afterAll(async () => {
    await app.close();
  });
  it.each([false, true])(
    'rejects replay after logout, including legacy tokens: unique=%s',
    async (unique) => {
      const token = jwt.sign({
        sub: 7,
        ...(unique ? { jti: 'session-one' } : {}),
      });
      const other = jwt.sign({ sub: 7, jti: 'another-session-' + unique });
      await request(app.getHttpServer())
        .get('/auth/profile')
        .auth(token, { type: 'bearer' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/logout')
        .auth(token, { type: 'bearer' })
        .expect(200);
      await request(app.getHttpServer())
        .get('/auth/profile')
        .auth(token, { type: 'bearer' })
        .expect(401);
      await request(app.getHttpServer())
        .get('/auth/profile')
        .auth(other, { type: 'bearer' })
        .expect(200);
    },
  );
});
