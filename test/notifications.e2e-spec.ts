import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { JwtStrategy } from '../src/auth/strategies/jwt.strategy';
import { UsersService } from '../src/users/services/users.service';
import { SessionsService } from '../src/auth/services/sessions.service';
import { NotificationsController } from '../src/notifications/controllers/notifications.controller';
import { NotificationsService } from '../src/notifications/services/notifications.service';
import { createValidationPipe } from '../src/common/pipes/validation.pipe';

describe('Notifications HTTP authentication and validation contract', () => {
  let app: INestApplication<App>;
  let token: string;
  const secret = 'notification-contract-test-secret-with-32-characters';
  const notifications = {
    list: jest.fn().mockResolvedValue({
      items: [],
      unreadCount: 0,
      nextCursor: null,
      hasMore: false,
    }),
    unreadCount: jest.fn().mockResolvedValue({ unreadCount: 0 }),
    markRead: jest.fn().mockResolvedValue({ notification: { id: 'example' } }),
    markAllRead: jest.fn().mockResolvedValue({ updatedCount: 0 }),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [PassportModule, JwtModule.register({ secret })],
      controllers: [NotificationsController],
      providers: [
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: new ConfigService({ JWT_SECRET: secret }),
        },
        {
          provide: UsersService,
          useValue: {
            findActiveById: jest
              .fn()
              .mockResolvedValue({ id: 7, role: { name: 'user' } }),
          },
        },
        {
          provide: SessionsService,
          useValue: { isRevoked: jest.fn().mockResolvedValue(false) },
        },
        { provide: NotificationsService, useValue: notifications },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    app.useGlobalPipes(createValidationPipe());
    await app.init();
    token = module.get(JwtService).sign({ sub: 7, jti: randomUUID() });
  });
  beforeEach(() => jest.clearAllMocks());
  afterAll(async () => {
    await app.close();
  });

  it('requires a valid JWT on every endpoint', async () => {
    await request(app.getHttpServer()).get('/notifications').expect(401);
    await request(app.getHttpServer())
      .get('/notifications/unread-count')
      .expect(401);
    await request(app.getHttpServer())
      .patch('/notifications/read-all')
      .send({})
      .expect(401);
    await request(app.getHttpServer())
      .patch(`/notifications/${randomUUID()}/read`)
      .send({})
      .expect(401);
    await request(app.getHttpServer())
      .get('/notifications')
      .auth('invalid-token', { type: 'bearer' })
      .expect(401);
    expect(notifications.list).not.toHaveBeenCalled();
  });

  it('defaults to 20 and scopes list and count to the validated account', async () => {
    await request(app.getHttpServer())
      .get('/notifications')
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(notifications.list).toHaveBeenCalledWith(7, { limit: 20 });
    await request(app.getHttpServer())
      .get('/notifications/unread-count')
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(notifications.unreadCount).toHaveBeenCalledWith(7);
  });

  it.each(['0', '101', '-1', '1.5', '', 'Infinity', 'true'])(
    'rejects an invalid limit %s before querying notifications',
    async (limit) => {
      await request(app.getHttpServer())
        .get('/notifications')
        .query({ limit })
        .auth(token, { type: 'bearer' })
        .expect(400);
      expect(notifications.list).not.toHaveBeenCalled();
    },
  );

  it('rejects arbitrary recipients in query parameters or PATCH bodies', async () => {
    for (const path of ['/notifications', '/notifications/unread-count'])
      await request(app.getHttpServer())
        .get(path)
        .query({ userId: 99 })
        .auth(token, { type: 'bearer' })
        .expect(400);
    for (const path of [
      '/notifications/read-all',
      `/notifications/${randomUUID()}/read`,
    ]) {
      await request(app.getHttpServer())
        .patch(path)
        .auth(token, { type: 'bearer' })
        .send({ userId: 99 })
        .expect(400);
      await request(app.getHttpServer())
        .patch(path)
        .query({ userId: 99 })
        .auth(token, { type: 'bearer' })
        .send({})
        .expect(400);
    }
    expect(notifications.markRead).not.toHaveBeenCalled();
    expect(notifications.markAllRead).not.toHaveBeenCalled();
  });

  it('validates UUIDs and scopes read operations to the authenticated account', async () => {
    await request(app.getHttpServer())
      .patch('/notifications/invalid/read')
      .auth(token, { type: 'bearer' })
      .send({})
      .expect(400);
    const id = randomUUID();
    await request(app.getHttpServer())
      .patch(`/notifications/${id}/read`)
      .auth(token, { type: 'bearer' })
      .send({})
      .expect(200);
    expect(notifications.markRead).toHaveBeenCalledWith(7, id);
    await request(app.getHttpServer())
      .patch('/notifications/read-all')
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(notifications.markAllRead).toHaveBeenCalledWith(7);
  });

  it('does not expose arbitrary notification creation', async () => {
    await request(app.getHttpServer())
      .post('/notifications')
      .auth(token, { type: 'bearer' })
      .send({})
      .expect(404);
  });
});
