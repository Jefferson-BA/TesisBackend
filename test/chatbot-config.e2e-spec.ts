import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import request from 'supertest';
import type { App } from 'supertest/types';
import { SuperadminConfigController } from '../src/superadmin/config/superadmin-config.controller';
import { SuperadminConfigService } from '../src/superadmin/config/superadmin-config.service';
import { ChatbotController } from '../src/chatbot/controllers/chatbot.controller';
import { ChatbotService } from '../src/chatbot/services/chatbot.service';
import { JwtStrategy } from '../src/auth/strategies/jwt.strategy';
import { SessionsService } from '../src/auth/services/sessions.service';
import { UsersService } from '../src/users/services/users.service';
import { createValidationPipe } from '../src/common/pipes/validation.pipe';

describe('Chatbot administration HTTP contract', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  let ownerId = 100;
  const secret = 'chatbot-configuration-http-secret-with-32-characters';
  const configurations = {
    getChatbotDiagnostics: jest.fn().mockResolvedValue({
      checks: { backendProxySecretConfigured: true },
      issues: [],
      providerConnectionTested: false,
      frontendEnvironmentVerified: false,
    }),
    getChatbotConfig: jest.fn().mockResolvedValue({
      enabled: false,
      hasApiKey: false,
      configured: false,
      available: false,
    }),
    updateChatbotConfig: jest
      .fn()
      .mockResolvedValue({ success: true, config: { hasApiKey: true } }),
    findOne: jest.fn(),
  };
  const chatbot = {
    status: jest.fn().mockResolvedValue({ available: false }),
    ask: jest.fn().mockResolvedValue({ reply: 'Hola' }),
  };
  const token = (id = 1) => jwt.sign({ sub: id, jti: randomUUID() });
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [PassportModule, JwtModule.register({ secret })],
      controllers: [SuperadminConfigController, ChatbotController],
      providers: [
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: new ConfigService({ JWT_SECRET: secret }),
        },
        {
          provide: UsersService,
          useValue: {
            findActiveById: (id: number) =>
              Promise.resolve({
                id,
                role: {
                  name: id === 2 ? 'admin' : id === 3 ? 'user' : 'superadmin',
                },
              }),
          },
        },
        {
          provide: SessionsService,
          useValue: { isRevoked: jest.fn().mockResolvedValue(false) },
        },
        { provide: SuperadminConfigService, useValue: configurations },
        { provide: ChatbotService, useValue: chatbot },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    app.useGlobalPipes(createValidationPipe());
    await app.init();
    jwt = module.get(JwtService);
  });
  beforeEach(() => jest.clearAllMocks());
  afterAll(async () => {
    await app.close();
  });

  it('protects configuration reads and writes and resolves the static route before :key', async () => {
    await request(app.getHttpServer())
      .get('/superadmin/config/chatbot')
      .expect(401);
    await request(app.getHttpServer())
      .patch('/superadmin/config/chatbot')
      .send({})
      .expect(401);
    for (const id of [2, 3]) {
      await request(app.getHttpServer())
        .get('/superadmin/config/chatbot')
        .auth(token(id), { type: 'bearer' })
        .expect(403);
      await request(app.getHttpServer())
        .patch('/superadmin/config/chatbot')
        .auth(token(id), { type: 'bearer' })
        .send({ superadminPassword: 'test', enabled: false })
        .expect(403);
    }
    await request(app.getHttpServer())
      .get('/superadmin/config/chatbot')
      .auth(token(), { type: 'bearer' })
      .expect(200);
    expect(configurations.getChatbotConfig).toHaveBeenCalledTimes(1);
    expect(configurations.findOne).not.toHaveBeenCalled();
  });

  it('restricts production diagnostics to superadmins', async () => {
    await request(app.getHttpServer())
      .get('/superadmin/config/chatbot/diagnostics')
      .expect(401);
    await request(app.getHttpServer())
      .get('/superadmin/config/chatbot/diagnostics')
      .auth(token(2), { type: 'bearer' })
      .expect(403);
    await request(app.getHttpServer())
      .get('/superadmin/config/chatbot/diagnostics')
      .auth(token(), { type: 'bearer' })
      .expect(200);
    expect(configurations.getChatbotDiagnostics).toHaveBeenCalledTimes(1);
  });

  it.each([
    {},
    { superadminPassword: '' },
    { enabled: 'true' },
    { enabled: null },
    { provider: 'custom' },
    { provider: null },
    { apiKey: null },
    { apiKey: '' },
    { apiKey: '********' },
    { model: 'model with spaces' },
    { model: null },
    { systemPrompt: '   ' },
    { systemPrompt: null },
    {
      systemPrompt: 'Instrucciones validas que el cliente no debe poder editar',
    },
    { includeCatalog: null },
    { maxTokens: '500' },
    { maxTokens: 63 },
    { maxTokens: 4097 },
    { baseURL: 'http://localhost/internal' },
    { userId: 99 },
    { hasApiKey: true },
  ])(
    'rejects invalid settings without entering the service: %p',
    async (input) => {
      const body = Object.keys(input).length
        ? { superadminPassword: 'test', ...input }
        : {};
      await request(app.getHttpServer())
        .patch('/superadmin/config/chatbot')
        .auth(token(ownerId++), { type: 'bearer' })
        .send(body)
        .expect(400);
      expect(configurations.updateChatbotConfig).not.toHaveBeenCalled();
    },
  );

  it('forwards only validated settings and the authenticated superadmin ID', async () => {
    const input = {
      superadminPassword: 'test-password',
      enabled: true,
      provider: 'openrouter',
      apiKey: 'sk-test-new-key',
      model: ' vendor/chat-model:free ',
      includeCatalog: false,
      maxTokens: 800,
    };
    await request(app.getHttpServer())
      .patch('/superadmin/config/chatbot')
      .auth(token(), { type: 'bearer' })
      .send(input)
      .expect(200);
    expect(configurations.updateChatbotConfig).toHaveBeenCalledWith(
      1,
      {
        ...input,
        model: 'vendor/chat-model:free',
      },
      expect.any(Object),
    );
  });

  it('returns only availability publicly and preserves the existing ask request format', async () => {
    const status = await request(app.getHttpServer())
      .get('/chatbot/status')
      .expect(200);
    expect(status.body).toEqual({ available: false });
    const response = await request(app.getHttpServer())
      .post('/chatbot/ask')
      .send({ message: 'Hola' })
      .expect(201);
    expect(response.body).toEqual({ reply: 'Hola' });
    expect(chatbot.ask).toHaveBeenCalledWith('Hola');
  });
});
