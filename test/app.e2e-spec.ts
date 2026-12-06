import { SessionsService } from '../src/auth/services/sessions.service';
import { OrdersController } from '../src/orders/controllers/orders.controller';
import { OrdersService } from '../src/orders/service/orders.service';
import { Test } from '@nestjs/testing';
import { ClassSerializerInterceptor, INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PassportModule } from '@nestjs/passport';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import type { App } from 'supertest/types';
import { JwtStrategy } from '../src/auth/strategies/jwt.strategy';
import { UsersService } from '../src/users/services/users.service';
import { RolesController } from '../src/roles/controllers/roles.controller';
import { RolesService } from '../src/roles/services/roles.service';
import { ReservationsController } from '../src/reservations/controllers/reservations.controller';
import { ReservationsService } from '../src/reservations/service/reservations.service';
import { SensitiveDataInterceptor } from '../src/common/interceptors/sensitive-data.interceptor';
import { createValidationPipe } from '../src/common/pipes/validation.pipe';
import { CartController } from '../src/cart/controller/cart.controller';
import { CartService } from '../src/cart/service/cart.service';
import { PromotionsController } from '../src/promotions/controllers/promotions.controller';
import { PromotionsService } from '../src/promotions/services/promotions.service';
import { DashboardController } from '../src/dashboard/controllers/dashboard.controller';
import { DashboardService } from '../src/dashboard/services/dashboard.service';

describe('HTTP authorization and response protection', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  let active = true;
  const secret = 'isolated-test-secret-at-least-32-characters';
  const roles = { findAll: jest.fn().mockResolvedValue([]) };
  const cart = {
    addItemToCart: jest.fn().mockResolvedValue({ items: [] }),
    updateItemQuantity: jest.fn().mockResolvedValue({ items: [] }),
  };
  const reservations = {
    findAllAdmin: jest.fn().mockResolvedValue({
      data: [
        {
          user: {
            name: 'Customer',
            password: 'secret-hash',
            tempPassword: 'secret-hash',
          },
        },
      ],
    }),
    update: jest.fn().mockResolvedValue({ status: 'approved' }),
    remove: jest.fn(),
    approveReservation: jest.fn(),
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [PassportModule, JwtModule.register({ secret })],
      controllers: [
        RolesController,
        ReservationsController,
        OrdersController,
        CartController,
        PromotionsController,
        DashboardController,
      ],
      providers: [
        JwtStrategy,
        {
          provide: SessionsService,
          useValue: { isRevoked: jest.fn().mockResolvedValue(false) },
        },
        {
          provide: OrdersService,
          useValue: { findAllAdmin: jest.fn().mockResolvedValue([]) },
        },
        {
          provide: ConfigService,
          useValue: new ConfigService({ JWT_SECRET: secret }),
        },
        {
          provide: UsersService,
          useValue: {
            findActiveById: jest.fn((id: number) =>
              Promise.resolve(
                active
                  ? {
                      id,
                      email: 'test@example.com',
                      role: {
                        name: (
                          { 1: 'user', 2: 'admin', 3: 'superadmin' } as Record<
                            number,
                            string
                          >
                        )[id],
                      },
                    }
                  : null,
              ),
            ),
          },
        },
        { provide: RolesService, useValue: roles },
        { provide: ReservationsService, useValue: reservations },
        { provide: CartService, useValue: cart },
        {
          provide: PromotionsService,
          useValue: { findAll: jest.fn().mockResolvedValue([]) },
        },
        {
          provide: DashboardService,
          useValue: {
            getDashboardStats: jest.fn().mockResolvedValue({ cards: {} }),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    app.useGlobalPipes(createValidationPipe());
    app.useGlobalInterceptors(
      new SensitiveDataInterceptor(),
      new ClassSerializerInterceptor(app.get(Reflector)),
    );
    await app.init();
    jwt = module.get(JwtService);
  });
  afterAll(async () => {
    await app.close();
  });
  const token = (id: number) => jwt.sign({ sub: id });
  it.each(['/promotions', '/admin/dashboard/stats'])(
    'allows both administrative roles and blocks customers on %s',
    async (path) => {
      await request(app.getHttpServer()).get(path).expect(401);
      await request(app.getHttpServer())
        .get(path)
        .auth(token(1), { type: 'bearer' })
        .expect(403);
      for (const id of [2, 3])
        await request(app.getHttpServer())
          .get(path)
          .auth(token(id), { type: 'bearer' })
          .expect(200);
    },
  );
  it.each([0, -1, 1.5, '2', null])(
    'rejects cart quantity %p at the HTTP boundary',
    async (quantity) => {
      await request(app.getHttpServer())
        .post('/cart/item')
        .auth(token(1), { type: 'bearer' })
        .send({ productId: '11111111-1111-4111-8111-111111111111', quantity })
        .expect(400);
      expect(cart.addItemToCart).not.toHaveBeenCalled();
    },
  );
  it('validates the product ID on cart edits', async () => {
    await request(app.getHttpServer())
      .patch('/cart/item/not-a-uuid')
      .auth(token(1), { type: 'bearer' })
      .send({ quantity: 1 })
      .expect(400);
    expect(cart.updateItemQuantity).not.toHaveBeenCalled();
  });
  it('returns 401 for anonymous role management', async () => {
    await request(app.getHttpServer()).get('/roles').expect(401);
  });
  it('returns 403 for customer and admin role management', async () => {
    for (const id of [1, 2])
      await request(app.getHttpServer())
        .get('/roles')
        .auth(token(id), { type: 'bearer' })
        .expect(403);
  });
  it('allows role management for a current superadmin', async () => {
    await request(app.getHttpServer())
      .get('/roles')
      .auth(token(3), { type: 'bearer' })
      .expect(200);
  });
  it.each([
    ['get', '/reservations/admin'],
    ['patch', '/reservations/1'],
    ['delete', '/reservations/1'],
    ['patch', '/reservations/1/approve'],
  ])('denies customer %s %s', async (method, path) => {
    const client = request(app.getHttpServer());
    const response =
      method === 'get'
        ? client.get(path)
        : method === 'delete'
          ? client.delete(path)
          : client.patch(path).send({ status: 'approved' });
    await response.auth(token(1), { type: 'bearer' }).expect(403);
  });
  it('lets admins list reservations and removes hashes from plain nested objects', async () => {
    const response = await request(app.getHttpServer())
      .get('/reservations/admin')
      .auth(token(2), { type: 'bearer' })
      .expect(200);
    expect(JSON.stringify(response.body)).not.toContain('secret-hash');
  });
  it('rejects unrelated fields on status updates', async () => {
    await request(app.getHttpServer())
      .patch('/reservations/1')
      .auth(token(2), { type: 'bearer' })
      .send({ status: 'approved', totalAmount: 1 })
      .expect(400);
  });
  it('revokes access immediately when the current account is unavailable', async () => {
    const previousToken = token(3);
    active = false;
    try {
      await request(app.getHttpServer())
        .get('/roles')
        .auth(previousToken, { type: 'bearer' })
        .expect(401);
    } finally {
      active = true;
    }
  });
  it('restricts the all-orders endpoint to administrators', async () => {
    await request(app.getHttpServer()).get('/orders/admin').expect(401);
    await request(app.getHttpServer())
      .get('/orders/admin')
      .auth(token(1), { type: 'bearer' })
      .expect(403);
    for (const id of [2, 3])
      await request(app.getHttpServer())
        .get('/orders/admin')
        .auth(token(id), { type: 'bearer' })
        .expect(200);
  });
});
