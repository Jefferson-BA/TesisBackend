import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { ClassSerializerInterceptor, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import type { DataSource, QueryRunner } from 'typeorm';
import request from 'supertest';
import type { App } from 'supertest/types';
import configuration from '../typeorm.config';
import { Notifications1796660000000 } from '../src/migrations/1796660000000-Notifications';
import {
  Notification,
  NotificationType,
} from '../src/notifications/entities/notification.entity';
import { NotificationsController } from '../src/notifications/controllers/notifications.controller';
import { NotificationsService } from '../src/notifications/services/notifications.service';
import { UsersService } from '../src/users/services/users.service';
import { UsersController } from '../src/users/controllers/users.controller';
import { User } from '../src/users/entities/user.entity';
import { Role } from '../src/roles/entities/role.entity';
import { RoleType } from '../src/roles/enums/role-type.enum';
import { RolesService } from '../src/roles/services/roles.service';
import { AuthController } from '../src/auth/controllers/auth.controller';
import { AuthService } from '../src/auth/services/auth.service';
import { SessionsService } from '../src/auth/services/sessions.service';
import { RevokedSession } from '../src/auth/entities/revoked-session.entity';
import { JwtStrategy } from '../src/auth/strategies/jwt.strategy';
import { createValidationPipe } from '../src/common/pipes/validation.pipe';
import { SensitiveDataInterceptor } from '../src/common/interceptors/sensitive-data.interceptor';
import { Reservation } from '../src/reservations/entities/reservation.entity';
import { ReservationsService } from '../src/reservations/service/reservations.service';
import { ReservationStatus } from '../src/reservations/enums/reservations.enums';
import { PromotionsService } from '../src/promotions/services/promotions.service';
import { SettingsService } from '../src/settings/settings.service';
import { PaymentService } from '../src/payments/service/payment.service';
import { CulqiService } from '../src/payments/service/culqi.service';
import { PaymentAttempt } from '../src/payments/entities/payment-attempt.entity';
import { MailService } from '../src/mail/mail.service';
import { Order } from '../src/orders/entities/order.entity';
import { OrderStatus } from '../src/orders/enums/order.enums';
import { SuperadminFinanceService } from '../src/superadmin/finance/superadmin-finance.service';
import { SuperadminAuditService } from '../src/superadmin/audit/superadmin-audit.service';
import { profileStatus } from '../src/users/utils/profile-status';
import { Product } from '../src/products/entities/product.entity';
import { Category } from '../src/categories/entities/category.entity';

const postgres =
  process.env.RUN_POSTGRES_NOTIFICATIONS_TESTS === 'true'
    ? describe
    : describe.skip;
type Page = Awaited<ReturnType<NotificationsService['list']>>;
const password = 'notification-test-password';

// Real controllers, authentication, SQL, triggers, business services and transactions.
// Only the external payment gateway, email and finance audit sink are replaced.
// All fixtures and (when absent) the migration are rolled back after the suite.
postgres('Persistent account notifications and reservation events', () => {
  let source: DataSource;
  let runner: QueryRunner;
  let localSource: DataSource;
  let app: INestApplication<App>;
  let users: UsersService;
  let notifications: NotificationsService;
  let reservations: ReservationsService;
  let legacyId: number | undefined;
  let migrationApplied: boolean;
  const gateway = {
    ensureConfigured: jest.fn().mockResolvedValue(undefined),
    createCharge: jest.fn().mockResolvedValue('charge-test-secret'),
    createRefund: jest.fn().mockResolvedValue({ id: 'refund-test-secret' }),
    getCharge: jest.fn(),
    findCharge: jest.fn(),
  };

  beforeAll(async () => {
    source = configuration;
    if (source.options.type !== 'postgres')
      throw new Error('PostgreSQL requerido');
    const host = source.options.url
      ? new URL(source.options.url).hostname
      : source.options.host;
    if (!host || !['localhost', '127.0.0.1', '::1', '[::1]'].includes(host))
      throw new Error('Pruebas limitadas a PostgreSQL local');
    await source.initialize();
    runner = source.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    users = new UsersService(
      runner.manager.getRepository(User),
      runner.manager.getRepository(Role),
    );
    migrationApplied = !(await runner.hasTable('notifications'));
    if (migrationApplied) {
      // Simulate an account created before deployment: no retroactive welcome.
      legacyId = (await createAccount()).id;
      await new Notifications1796660000000().up(runner);
    }
    localSource = Object.create(source) as DataSource;
    Object.defineProperty(localSource, 'manager', { value: runner.manager });
    notifications = new NotificationsService(
      runner.manager.getRepository(Notification),
    );
    reservations = new ReservationsService(
      localSource,
      {} as PromotionsService,
      {} as SettingsService,
    );
    const module = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({
          secret: 'notification-http-test-secret-with-32-characters',
          signOptions: { expiresIn: '1h' },
        }),
      ],
      controllers: [NotificationsController, AuthController, UsersController],
      providers: [
        AuthService,
        JwtStrategy,
        { provide: UsersService, useValue: users },
        { provide: NotificationsService, useValue: notifications },
        {
          provide: ConfigService,
          useValue: new ConfigService({
            JWT_SECRET: 'notification-http-test-secret-with-32-characters',
          }),
        },
        {
          provide: RolesService,
          useValue: {
            findByName: (name: RoleType) =>
              runner.manager.getRepository(Role).findOneBy({ name }),
          },
        },
        {
          provide: SessionsService,
          useFactory: (jwt: JwtService) =>
            new SessionsService(
              runner.manager.getRepository(RevokedSession),
              jwt,
            ),
          inject: [JwtService],
        },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    app.useGlobalPipes(createValidationPipe());
    app.useGlobalInterceptors(
      new SensitiveDataInterceptor(),
      new ClassSerializerInterceptor(module.get(Reflector)),
    );
    await app.init();
  }, 30000);

  afterAll(async () => {
    if (app) await app.close();
    if (runner?.isTransactionActive) await runner.rollbackTransaction();
    if (runner) await runner.release();
    if (source?.isInitialized) await source.destroy();
  });

  async function createAccount(complete = false, role = RoleType.USER) {
    const entity = await runner.manager
      .getRepository(Role)
      .findOneByOrFail({ name: role });
    return users.create({
      name: 'Cliente de prueba',
      email: `${randomUUID()}@notifications.example.test`,
      password,
      roleId: entity.id,
      ...(complete ? { phone: '999888777', address: 'Lima' } : {}),
    });
  }
  async function login(user: User) {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: user.email, password })
      .expect(200);
    return response.body as {
      access_token: string;
      user: Record<string, unknown>;
    };
  }
  async function page(
    token: string,
    query: Record<string, string | number> = {},
  ) {
    const response = await request(app.getHttpServer())
      .get('/notifications')
      .query(query)
      .auth(token, { type: 'bearer' })
      .expect(200);
    return response.body as Page;
  }
  const repository = () => runner.manager.getRepository(Notification);
  async function createReservation(userId: number) {
    return runner.manager.save(
      Reservation,
      runner.manager.create(Reservation, {
        userId,
        eventDate: '2099-01-01',
        serviceStartTime: '20:00',
        guestsCount: 2,
        venueAddress: 'Local de prueba',
        city: 'Lima',
        totalAmount: 100,
        status: ReservationStatus.PENDING_REVIEW,
      }),
    );
  }
  async function createOrder(userId: number, reservationId: number) {
    return runner.manager.save(
      Order,
      runner.manager.create(Order, {
        userId,
        reservationId,
        totalAmount: 100,
        shippingAddress: 'Lima',
        status: OrderStatus.PENDING,
      }),
    );
  }
  function paymentService() {
    return new PaymentService(
      localSource,
      gateway as unknown as CulqiService,
      {
        sendOrderConfirmation: jest.fn().mockResolvedValue(undefined),
      } as unknown as MailService,
    );
  }
  function financeService() {
    return new SuperadminFinanceService(
      runner.manager.getRepository(Order),
      runner.manager.getRepository(Reservation),
      runner.manager.getRepository(User),
      gateway as unknown as CulqiService,
      {
        logAction: jest.fn().mockResolvedValue(undefined),
      } as unknown as SuperadminAuditService,
    );
  }

  it('does not welcome existing accounts retroactively', async () => {
    if (!migrationApplied || !legacyId) return;
    expect(
      await repository().countBy({
        userId: legacyId,
        type: NotificationType.WELCOME,
      }),
    ).toBe(0);
    expect(
      await repository().countBy({
        userId: legacyId,
        type: NotificationType.PROFILE_INCOMPLETE,
      }),
    ).toBe(1);
  });

  it('creates one welcome on signup and preserves read state after logout and a new session', async () => {
    const email = `${randomUUID()}@notifications.example.test`;
    await request(app.getHttpServer())
      .post('/auth/signup')
      .send({
        name: 'Nueva cuenta',
        email,
        password,
        acceptedTerms: true,
        acceptedPrivacy: true,
      })
      .expect(201);
    const account = (await users.findOneByEmail(email))!;
    const first = await login(account);
    expect(first.user).toMatchObject({
      profileComplete: false,
      missingProfileFields: ['phone', 'address'],
    });
    const initial = await page(first.access_token);
    expect(initial.items).toHaveLength(2);
    expect(initial.unreadCount).toBe(2);
    const welcome = initial.items.find(
      (n) => n.type === NotificationType.WELCOME,
    )!;
    const read = await request(app.getHttpServer())
      .patch(`/notifications/${welcome.id}/read`)
      .auth(first.access_token, { type: 'bearer' })
      .send({})
      .expect(200);
    const again = await request(app.getHttpServer())
      .patch(`/notifications/${welcome.id}/read`)
      .auth(first.access_token, { type: 'bearer' })
      .send({})
      .expect(200);
    expect(again.body).toEqual(read.body);
    await request(app.getHttpServer())
      .post('/auth/logout')
      .auth(first.access_token, { type: 'bearer' })
      .expect(200);
    await request(app.getHttpServer())
      .get('/notifications')
      .auth(first.access_token, { type: 'bearer' })
      .expect(401);
    const next = await login(account);
    const restored = await page(next.access_token);
    expect(restored.unreadCount).toBe(1);
    expect(
      restored.items.find((n) => n.id === welcome.id)?.readAt,
    ).not.toBeNull();
    expect(
      await repository().countBy({
        userId: account.id,
        type: NotificationType.WELCOME,
      }),
    ).toBe(1);
    expect(
      await new NotificationsService(repository()).list(account.id, {
        limit: 20,
      }),
    ).toEqual(restored);
    const serialized = JSON.stringify(restored);
    for (const field of [
      'password',
      'access_token',
      'eventKey',
      'chargeId',
      'refundId',
    ])
      expect(serialized).not.toContain(field);
  });

  it('keeps one profile reminder, resolves it atomically and returns consistent profile fields', async () => {
    const account = await createAccount();
    const session = await login(account);
    const before = await repository().findOneByOrFail({
      userId: account.id,
      type: NotificationType.PROFILE_INCOMPLETE,
    });
    const patch = await request(app.getHttpServer())
      .patch('/users/profile')
      .auth(session.access_token, { type: 'bearer' })
      .send({ phone: '999888777' })
      .expect(200);
    expect(patch.body).toMatchObject({
      profileComplete: false,
      missingProfileFields: ['address'],
    });
    const reminder = await repository().findOneByOrFail({ id: before.id });
    expect(reminder.data).toEqual({ missingProfileFields: ['address'] });
    const complete = await request(app.getHttpServer())
      .patch('/users/profile')
      .auth(session.access_token, { type: 'bearer' })
      .send({ address: 'Lima' })
      .expect(200);
    expect(complete.body).toMatchObject({
      profileComplete: true,
      missingProfileFields: [],
    });
    const profile = await request(app.getHttpServer())
      .get('/auth/profile')
      .auth(session.access_token, { type: 'bearer' })
      .expect(200);
    expect(profile.body).toMatchObject({
      user: {
        profileComplete: true,
        missingProfileFields: [],
        acceptedTerms: false,
        acceptedPrivacy: false,
      },
    });
    expect((await login(account)).user).toMatchObject({
      profileComplete: true,
      missingProfileFields: [],
    });
    const resolved = await repository().findOneByOrFail({ id: before.id });
    expect(resolved.resolvedAt).toBeInstanceOf(Date);
    expect(
      (await page(session.access_token)).items.map((n) => n.id),
    ).not.toContain(before.id);
    await users.update(account.id, { address: '  ' });
    expect(
      await repository().countBy({
        userId: account.id,
        type: NotificationType.PROFILE_INCOMPLETE,
      }),
    ).toBe(1);
    const reopened = await repository().findOneByOrFail({ id: before.id });
    expect(reopened.resolvedAt).toBeNull();
    expect(reopened.readAt).toBeNull();
    const current = await users.findOne(account.id);
    expect(profileStatus(current).missingProfileFields).toEqual(
      reopened.data.missingProfileFields,
    );
  });

  it('validates all endpoints and never exposes or modifies another account notifications', async () => {
    const one = await createAccount(true);
    const other = await createAccount(true);
    const token = (await login(one)).access_token;
    const foreign = await repository().findOneByOrFail({ userId: other.id });
    for (const path of ['/notifications', '/notifications/unread-count'])
      await request(app.getHttpServer()).get(path).expect(401);
    for (const path of [
      '/notifications/read-all',
      `/notifications/${foreign.id}/read`,
    ])
      await request(app.getHttpServer()).patch(path).send({}).expect(401);
    await request(app.getHttpServer())
      .patch(`/notifications/${foreign.id}/read`)
      .auth(token, { type: 'bearer' })
      .send({})
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/notifications/${randomUUID()}/read`)
      .auth(token, { type: 'bearer' })
      .send({})
      .expect(404);
    await request(app.getHttpServer())
      .patch('/notifications/invalid/read')
      .auth(token, { type: 'bearer' })
      .send({})
      .expect(400);
    await request(app.getHttpServer())
      .patch('/notifications/read-all')
      .auth(token, { type: 'bearer' })
      .send({ userId: other.id })
      .expect(400);
    await request(app.getHttpServer())
      .get('/notifications/unread-count')
      .query({ userId: other.id })
      .auth(token, { type: 'bearer' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/notifications')
      .auth(token, { type: 'bearer' })
      .send({})
      .expect(404);
    for (const query of [
      { limit: 0 },
      { limit: 101 },
      { limit: '1.5' },
      { limit: '' },
      { cursor: '' },
      { cursor: 'invalid' },
      { userId: other.id },
    ]) {
      await request(app.getHttpServer())
        .get('/notifications')
        .query(query)
        .auth(token, { type: 'bearer' })
        .expect(400);
    }
    expect((await page(token)).items.map((n) => n.id)).not.toContain(
      foreign.id,
    );
    const readAll = await request(app.getHttpServer())
      .patch('/notifications/read-all')
      .auth(token, { type: 'bearer' })
      .send({})
      .expect(200);
    expect(readAll.body).toEqual({ updatedCount: 1 });
    const again = await request(app.getHttpServer())
      .patch('/notifications/read-all')
      .auth(token, { type: 'bearer' })
      .send({})
      .expect(200);
    expect(again.body).toEqual({ updatedCount: 0 });
    const count = await request(app.getHttpServer())
      .get('/notifications/unread-count')
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(count.body).toEqual({ unreadCount: 0 });
    expect(
      (await repository().findOneByOrFail({ id: foreign.id })).readAt,
    ).toBeNull();
  });

  it('paginates equal timestamps without duplicates or skips while newer events arrive', async () => {
    const account = await createAccount(true);
    const token = (await login(account)).access_token;
    for (let i = 0; i < 5; i++)
      await repository().insert({
        userId: account.id,
        type: NotificationType.RESERVATION_STATUS_CHANGED,
        title: 'Evento de prueba',
        message: 'Mensaje de prueba',
        eventKey: `fixture:${randomUUID()}`,
        data: {},
      });
    await repository().update(
      { userId: account.id },
      { createdAt: new Date('2026-01-01T00:00:00.123Z') },
    );
    const expected = await repository().find({
      where: { userId: account.id },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    const first = await page(token, { limit: 2 });
    expect(first.hasMore).toBe(true);
    expect(first.nextCursor).toEqual(expect.any(String));
    const otherToken = (await login(await createAccount(true))).access_token;
    await request(app.getHttpServer())
      .get('/notifications')
      .query({ cursor: first.nextCursor })
      .auth(otherToken, { type: 'bearer' })
      .expect(400);
    await repository().insert({
      userId: account.id,
      type: NotificationType.RESERVATION_STATUS_CHANGED,
      title: 'Nuevo evento',
      message: 'Recibido durante la paginacion',
      eventKey: `fixture:${randomUUID()}`,
      data: {},
    });
    const ids = first.items.map((n) => n.id);
    let cursor = first.nextCursor;
    while (cursor) {
      const next = await page(token, { limit: 2, cursor });
      ids.push(...next.items.map((n) => n.id));
      cursor = next.nextCursor;
    }
    expect(ids).toEqual(expected.map((n) => n.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect((await page(token)).items[0].title).toBe('Nuevo evento');
  });

  it('records creation, approval, confirmed payment and completion once, including offline events', async () => {
    const account = await createAccount(true);
    const reservation = await createReservation(account.id);
    await reservations.approveReservation(reservation.id);
    await reservations.approveReservation(reservation.id);
    const order = await createOrder(account.id, reservation.id);
    const payment = paymentService();
    await payment.pay(order.id, account.id, {
      tokenId: 'fake-token',
      amount: 100,
    });
    await expect(
      payment.pay(order.id, account.id, { tokenId: 'fake-token', amount: 100 }),
    ).rejects.toThrow();
    await payment.reconcilePending();
    await reservations.update(reservation.id, {
      status: ReservationStatus.COMPLETED,
    });
    await reservations.update(reservation.id, {
      status: ReservationStatus.COMPLETED,
    });
    const events = await repository().find({
      where: { userId: account.id, reservationId: reservation.id },
      order: { createdAt: 'ASC' },
    });
    expect(events.map((n) => n.data)).toEqual([
      { previousStatus: null, newStatus: 'pending_review' },
      { previousStatus: 'pending_review', newStatus: 'approved' },
      { previousStatus: 'approved', newStatus: 'fully_paid' },
      { previousStatus: 'fully_paid', newStatus: 'completed' },
    ]);
    expect(JSON.stringify(events)).not.toContain('charge-test-secret');
    const token = (await login(account)).access_token;
    expect(
      (await page(token)).items.filter(
        (n) => n.reservationId === reservation.id,
      ),
    ).toHaveLength(4);
    await reservations.remove(reservation.id);
    expect(await repository().countBy({ reservationId: reservation.id })).toBe(
      4,
    );
  });

  it('notifies a reservation created by the quoting service and rejects invalid creation without an event', async () => {
    const account = await createAccount(true);
    const category = await runner.manager.save(
      Category,
      runner.manager.create(Category, { name: randomUUID() }),
    );
    const product = await runner.manager.save(
      Product,
      runner.manager.create(Product, {
        name: randomUUID(),
        category,
        price: 100,
      }),
    );
    const service = new ReservationsService(
      localSource,
      {
        findActivePromotionForProduct: jest.fn().mockResolvedValue(null),
      } as unknown as PromotionsService,
      {
        totals: jest
          .fn()
          .mockResolvedValue({ subtotal: 100, total: 100, minimum: 10 }),
      } as unknown as SettingsService,
    );
    const input = {
      eventDate: '2099-01-01',
      serviceStartTime: '20:00',
      guestsCount: 2,
      venueAddress: 'Local de prueba',
      city: 'Lima',
      items: [{ productId: product.id, quantity: 1 }],
      acceptedTerms: true,
      acceptedPrivacy: true,
    };
    const created = await service.createReservation(account.id, input);
    const event = await repository().findOneByOrFail({
      reservationId: created.id,
    });
    expect(event.type).toBe(NotificationType.RESERVATION_CREATED);
    expect(event.data).toEqual({
      previousStatus: null,
      newStatus: 'pending_review',
    });
    const before = await repository().countBy({ userId: account.id });
    await expect(
      service.createReservation(account.id, { ...input, items: [] }),
    ).rejects.toThrow();
    expect(await repository().countBy({ userId: account.id })).toBe(before);
  });

  it('uses the same whitespace rules for profile status in SQL and the API', async () => {
    const values = ['\t\n', '\u00a0', '\u2009', '\ufeff'];
    const [row] = (await runner.query(
      'SELECT notification_missing_profile_fields($1, $2, $3, $4) as missing',
      values,
    )) as { missing: string[] }[];
    expect(row.missing).toEqual(
      profileStatus({
        name: values[0],
        email: values[1],
        phone: values[2],
        address: values[3],
      }).missingProfileFields,
    );
  });

  it('reverts the migration without changing account or reservation data', async () => {
    await expect(
      runner.manager.transaction(async () => {
        await new Notifications1796660000000().down(runner);
        expect(await runner.hasTable('notifications')).toBe(false);
        expect(
          await runner.hasColumn('reservations', 'notificationRevision'),
        ).toBe(false);
        throw new Error('restore-migration');
      }),
    ).rejects.toThrow('restore-migration');
    expect(await runner.hasTable('notifications')).toBe(true);
    expect(await runner.hasColumn('reservations', 'notificationRevision')).toBe(
      true,
    );
  });

  it('notifies administrative cancellation once and rolls back an event with its reservation change', async () => {
    const account = await createAccount(true);
    const reservation = await createReservation(account.id);
    await reservations.update(reservation.id, {
      status: ReservationStatus.CANCELLED,
    });
    await reservations.update(reservation.id, {
      status: ReservationStatus.CANCELLED,
    });
    expect(await repository().countBy({ reservationId: reservation.id })).toBe(
      2,
    );
    const another = await createReservation(account.id);
    await expect(
      runner.manager.transaction(async (manager) => {
        await manager.update(Reservation, another.id, {
          status: ReservationStatus.APPROVED,
        });
        expect(
          await manager
            .getRepository(Notification)
            .countBy({ reservationId: another.id }),
        ).toBe(2);
        throw new Error('rollback-test');
      }),
    ).rejects.toThrow('rollback-test');
    expect(
      (await runner.manager.findOneByOrFail(Reservation, { id: another.id }))
        .status,
    ).toBe('pending_review');
    expect(await repository().countBy({ reservationId: another.id })).toBe(1);
  });

  it('rejects a state change if its durable notification cannot be saved', async () => {
    const account = await createAccount(true);
    const reservation = await createReservation(account.id);
    await expect(
      runner.manager.transaction(async (manager) => {
        // A temporary constraint simulates an unavailable notification write.
        await manager.query(`ALTER TABLE notifications ADD CONSTRAINT test_notification_failure
        CHECK (type <> 'reservation_status_changed') NOT VALID`);
        await reservations.approveReservation(reservation.id);
      }),
    ).rejects.toThrow();
    expect(
      (
        await runner.manager.findOneByOrFail(Reservation, {
          id: reservation.id,
        })
      ).status,
    ).toBe('pending_review');
    expect(await repository().countBy({ reservationId: reservation.id })).toBe(
      1,
    );
    await reservations.approveReservation(reservation.id);
    expect(await repository().countBy({ reservationId: reservation.id })).toBe(
      2,
    );
  });

  it('covers force cancellation and full refunds, but not partial refunds with unchanged reservation', async () => {
    const admin = await createAccount(true, RoleType.SUPERADMIN);
    const customer = await createAccount(true);
    const finance = financeService();
    const one = await createReservation(customer.id);
    const forcedOrder = await createOrder(customer.id, one.id);
    await finance.forceCancelOrder(
      forcedOrder.id,
      admin.id,
      { reason: 'Prueba de anulacion', superadminPassword: password },
      { ip: '127.0.0.1', userAgent: 'test' },
    );
    expect(
      (await repository().find({ where: { reservationId: one.id } }))
        .map((n) => n.data.newStatus)
        .sort(),
    ).toEqual(['cancelled', 'pending_review']);

    const two = await createReservation(customer.id);
    await reservations.approveReservation(two.id);
    const paidOrder = await createOrder(customer.id, two.id);
    await paymentService().pay(paidOrder.id, customer.id, {
      tokenId: 'fake-token',
      amount: 100,
    });
    const before = await repository().countBy({ reservationId: two.id });
    await finance.processCulqiRefund(
      paidOrder.id,
      admin.id,
      { amount: 10, superadminPassword: password },
      { ip: '127.0.0.1', userAgent: 'test' },
    );
    expect(await repository().countBy({ reservationId: two.id })).toBe(before);
    await finance.processCulqiRefund(
      paidOrder.id,
      admin.id,
      { superadminPassword: password },
      { ip: '127.0.0.1', userAgent: 'test' },
    );
    expect(await repository().countBy({ reservationId: two.id })).toBe(
      before + 1,
    );
    await expect(
      finance.processCulqiRefund(
        paidOrder.id,
        admin.id,
        { superadminPassword: password },
        { ip: '127.0.0.1', userAgent: 'test' },
      ),
    ).rejects.toThrow();
    expect(await repository().countBy({ reservationId: two.id })).toBe(
      before + 1,
    );
  });

  it('does not notify a payment until an uncertain charge is confirmed by reconciliation', async () => {
    const account = await createAccount(true);
    const reservation = await createReservation(account.id);
    await reservations.approveReservation(reservation.id);
    const order = await createOrder(account.id, reservation.id);
    const payment = paymentService();
    gateway.createCharge.mockRejectedValueOnce(new Error('gateway-timeout'));
    await expect(
      payment.pay(order.id, account.id, { tokenId: 'fake-token', amount: 100 }),
    ).rejects.toThrow('gateway-timeout');
    expect(await repository().countBy({ reservationId: reservation.id })).toBe(
      2,
    );
    const attempt = await runner.manager.findOneByOrFail(PaymentAttempt, {
      orderId: order.id,
    });
    await runner.manager
      .getRepository(PaymentAttempt)
      .update(attempt.id, { createdAt: new Date(Date.now() - 120000) });
    gateway.findCharge.mockResolvedValueOnce({
      id: 'reconciled-charge-secret',
      amount: 10000,
      currency_code: 'PEN',
      metadata: { order_id: String(order.id), payment_attempt_id: attempt.id },
    });
    await payment.reconcilePending();
    await payment.reconcilePending();
    expect(await repository().countBy({ reservationId: reservation.id })).toBe(
      3,
    );
    expect(
      (
        await runner.manager.findOneByOrFail(Reservation, {
          id: reservation.id,
        })
      ).status,
    ).toBe('fully_paid');
  });
});
