// Real Nest controllers, DTOs, JWT and serializers; isolated in-memory persistence.
// This fixture never loads AppModule, .env, PostgreSQL or the payment gateway.
require('reflect-metadata');
const { resolve } = require('node:path');
const { Test } = require('@nestjs/testing');
const { ConfigService } = require('@nestjs/config');
const { PassportModule } = require('@nestjs/passport');
const { JwtModule } = require('@nestjs/jwt');
const {
  ClassSerializerInterceptor,
  BadRequestException,
  NotFoundException,
} = require('@nestjs/common');
const { Reflector } = require('@nestjs/core');
const root = resolve(__dirname, '../../dist/src');
const load = (path) => require(resolve(root, path));
const { AuthController } = load('auth/controllers/auth.controller');
const { AuthService } = load('auth/services/auth.service');
const { JwtStrategy } = load('auth/strategies/jwt.strategy');
const { SessionsService } = load('auth/services/sessions.service');
const { RevokedSession } = load('auth/entities/revoked-session.entity');
const { getRepositoryToken } = require('@nestjs/typeorm');
const { ChatbotController } = load('chatbot/controllers/chatbot.controller');
const { ChatbotService } = load('chatbot/services/chatbot.service');
const revoked = new Set();
const { UsersService } = load('users/services/users.service');
const { User } = load('users/entities/user.entity');
const { RolesService } = load('roles/services/roles.service');
const { ReservationsController } = load(
  'reservations/controllers/reservations.controller',
);
const { ReservationsService } = load(
  'reservations/service/reservations.service',
);
const { OrdersController } = load('orders/controllers/orders.controller');
const { OrdersService } = load('orders/service/orders.service');
const { ProductsController } = load('products/controllers/products.controller');
const { ProductsService } = load('products/services/products.service');
const { ProductQuoteController } = load(
  'products/controllers/product-quote.controller',
);
const { DataSource } = require('typeorm');
const { SettingsService } = load('settings/settings.service');
const { PublicSettingsController } = load(
  'settings/public-settings.controller',
);
const { priceBasket } = load('common/pricing/basket-pricing');
const { PromotionsController } = load(
  'promotions/controllers/promotions.controller',
);
const { PromotionsService } = load('promotions/services/promotions.service');
const { createValidationPipe } = load('common/pipes/validation.pipe');
const { createCorsOptions } = load('common/config/cors.config');
const { SensitiveDataInterceptor } = load(
  'common/interceptors/sensitive-data.interceptor',
);

const users = new Map();
const reservations = [];
const orders = [];
const product = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Menu de prueba',
  price: 50,
  isActive: true,
  isAvailable: true,
  category: { id: '22222222-2222-4222-8222-222222222222', name: 'Menu' },
};
const quoteManager = {
  find: async () => [product],
  getRepository: () => ({ findOneBy: async () => null }),
};
const quoteSettings = new SettingsService(
  { findOneBy: async () => null },
  new ConfigService({
    TAX_RATE: '0.18',
    DELIVERY_FEE: '5',
    MIN_ORDER_AMOUNT: '10',
  }),
);
const quotePromotions = {
  findActive: async () => [],
  findActivePromotionForProduct: async () => null,
};
async function createUser(dto, role = 'user') {
  if ([...users.values()].some((user) => user.email === dto.email))
    throw new BadRequestException('El correo ya esta registrado');
  const user = Object.assign(new User(), {
    id: users.size + 1,
    name: dto.name,
    email: dto.email,
    password: dto.password,
    phone: dto.phone || '',
    isActive: true,
    role: { id: role === 'user' ? 1 : 2, name: role },
  });
  await user.hashPassword();
  users.set(user.id, user);
  return user;
}
function ownedOrder(id, userId) {
  const order = orders.find((item) => item.id === id && item.userId === userId);
  if (!order) throw new NotFoundException('Orden no encontrada');
  return order;
}
const reservationService = {
  createReservation: async (userId, dto) => {
    const quote = await priceBasket(
      quoteManager,
      dto.items,
      quotePromotions,
      quoteSettings,
    );
    const reservation = {
      ...dto,
      id: reservations.length + 1,
      userId,
      status: 'pending_review',
      totalAmount: quote.total,
      createdAt: new Date().toISOString(),
    };
    reservations.push(reservation);
    return reservation;
  },
  findAll: async (userId) =>
    reservations.filter((item) => item.userId === userId),
  findAllAdmin: async (status, page, limit) => {
    const data = reservations.filter(
      (item) =>
        !item.archived &&
        (!status || status === 'active' || item.status === status),
    );
    return {
      data,
      meta: {
        totalItems: data.length,
        itemCount: data.length,
        itemsPerPage: limit,
        totalPages: 1,
        currentPage: page,
      },
    };
  },
  update: async (id, dto) => {
    const reservation = reservations.find((item) => item.id === id);
    if (!reservation) throw new NotFoundException();
    Object.assign(reservation, dto);
    return reservation;
  },
  remove: async (id) => {
    const reservation = reservations.find((item) => item.id === id);
    if (!reservation) throw new NotFoundException();
    reservation.archived = true;
    return { id, message: 'Reserva archivada' };
  },
};
const orderService = {
  createOrder: async (userId, dto) => {
    const reservation = reservations.find(
      (item) => item.id === dto.reservationId && item.userId === userId,
    );
    if (dto.reservationId && reservation?.status !== 'approved')
      throw new BadRequestException('Reserva no aprobada');
    const order = {
      id: orders.length + 1,
      userId,
      reservationId: dto.reservationId,
      reservation,
      status: 'pending',
      totalAmount: reservation?.totalAmount || 64,
      items: (reservation?.items || dto.items || []).map((item) => ({
        ...item,
        name: product.name,
        price: product.price,
      })),
      createdAt: new Date().toISOString(),
    };
    orders.push(order);
    return { success: true, orderId: order.id, totalAmount: order.totalAmount };
  },
  findOne: async (id, userId) => ownedOrder(id, userId),
  findAll: async (userId, reservationId) =>
    orders.filter(
      (item) =>
        item.userId === userId &&
        (!reservationId || item.reservationId === reservationId),
    ),
  findAllAdmin: async () => orders,
  payOrder: async (id, userId, dto) => {
    const order = ownedOrder(id, userId);
    if (dto.amount !== order.totalAmount)
      throw new BadRequestException('Monto incorrecto');
    order.status = 'paid';
    if (order.reservation) order.reservation.status = 'fully_paid';
    return {
      success: true,
      orderId: id,
      chargeId: 'contract-test-charge',
      status: 'paid',
    };
  },
  paymentStatus: async (id, userId) => {
    const order = ownedOrder(id, userId);
    return {
      orderId: id,
      orderStatus: order.status,
      paymentStatus: order.status === 'paid' ? 'succeeded' : 'not_started',
      chargeId: order.status === 'paid' ? 'contract-test-charge' : null,
    };
  },
};

let app;
(async () => {
  await createUser(
    {
      name: 'Admin de prueba',
      email: 'admin@contract.test',
      password: 'contract-admin-password',
    },
    'admin',
  );
  const secret = 'isolated-frontend-backend-contract-secret';
  const module = await Test.createTestingModule({
    imports: [
      PassportModule,
      JwtModule.register({ secret, signOptions: { expiresIn: '1h' } }),
    ],
    controllers: [
      AuthController,
      ChatbotController,
      ReservationsController,
      OrdersController,
      ProductsController,
      ProductQuoteController,
      PublicSettingsController,
      PromotionsController,
    ],
    providers: [
      AuthService,
      JwtStrategy,
      SessionsService,
      {
        provide: getRepositoryToken(RevokedSession),
        useValue: {
          existsBy: async ({ id }) => revoked.has(id),
          upsert: async ({ id }) => {
            revoked.add(id);
          },
          delete: async () => ({ affected: 0 }),
        },
      },
      {
        provide: ChatbotService,
        useValue: { ask: async () => ({ reply: 'Respuesta de prueba' }) },
      },
      {
        provide: ConfigService,
        useValue: new ConfigService({
          JWT_SECRET: secret,
          CHATBOT_PROXY_SECRET: process.env.CHATBOT_PROXY_SECRET,
        }),
      },
      {
        provide: UsersService,
        useValue: {
          create: (dto) => createUser(dto),
          findOneByEmail: async (email) =>
            [...users.values()].find((user) => user.email === email),
          findActiveById: async (id) => users.get(id),
        },
      },
      {
        provide: RolesService,
        useValue: { findByName: async (name) => ({ id: 1, name }) },
      },
      { provide: ReservationsService, useValue: reservationService },
      { provide: OrdersService, useValue: orderService },
      {
        provide: ProductsService,
        useValue: {
          findAll: async () => ({
            data: [product],
            meta: {
              totalItems: 1,
              totalPages: 1,
              currentPage: 1,
              itemsPerPage: 100,
            },
          }),
        },
      },
      { provide: PromotionsService, useValue: quotePromotions },
      { provide: SettingsService, useValue: quoteSettings },
      { provide: DataSource, useValue: { manager: quoteManager } },
    ],
  }).compile();
  app = module.createNestApplication({ logger: false });
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalInterceptors(
    new SensitiveDataInterceptor(),
    new ClassSerializerInterceptor(app.get(Reflector)),
  );
  app.enableCors(createCorsOptions(process.env.CONTRACT_FRONTEND_ORIGIN));
  await app.listen(0, '127.0.0.1');
  process.stdout.write(JSON.stringify({ url: await app.getUrl() }) + '\n');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
process.on('SIGTERM', async () => {
  if (app) await app.close();
  process.exit(0);
});
process.on('SIGINT', async () => {
  if (app) await app.close();
  process.exit(0);
});
