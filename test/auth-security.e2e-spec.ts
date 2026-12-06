import { SessionsService } from '../src/auth/services/sessions.service';
import { Test } from '@nestjs/testing';
import { INestApplication, UnauthorizedException } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthController } from '../src/auth/controllers/auth.controller';
import { AuthService } from '../src/auth/services/auth.service';
import { AuthRateLimitGuard } from '../src/auth/guards/auth-rate-limit.guard';
import { createValidationPipe } from '../src/common/pipes/validation.pipe';

describe('Authentication abuse protection over HTTP', () => {
  let app: INestApplication<App>;
  const auth = {
    login: jest.fn(() => {
      throw new UnauthorizedException();
    }),
    signup: jest.fn(),
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        AuthRateLimitGuard,
        { provide: AuthService, useValue: auth },
        { provide: SessionsService, useValue: {} },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(createValidationPipe());
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });
  it('returns 429 and Retry-After even if the caller changes forwarded addresses', async () => {
    for (let i = 0; i < 20; i++)
      await request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Forwarded-For', '192.0.2.' + i)
        .send({ email: 'limited@example.com', password: 'wrong' })
        .expect(401);
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'LIMITED@example.com', password: 'wrong' })
      .expect(429);
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    expect(auth.login).toHaveBeenCalledTimes(20);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'another@example.com', password: 'wrong' })
      .expect(401);
  });
});
