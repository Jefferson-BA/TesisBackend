import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { In } from 'typeorm';
import type { DataSource, QueryRunner } from 'typeorm';
import configuration from '../typeorm.config';
import { ChatbotTemplate1796750000000 } from '../src/migrations/1796750000000-ChatbotTemplate';
import {
  CHATBOT_CONFIG_KEYS,
  ChatbotProvider,
} from '../src/chatbot/config/chatbot-settings';
import { SystemConfig } from '../src/superadmin/entities/system-config.entity';
import { SuperadminConfigService } from '../src/superadmin/config/superadmin-config.service';
import { SuperadminAuditService } from '../src/superadmin/audit/superadmin-audit.service';
import { UsersService } from '../src/users/services/users.service';
import { User } from '../src/users/entities/user.entity';
import { Role } from '../src/roles/entities/role.entity';
import { RoleType } from '../src/roles/enums/role-type.enum';
import { SettingsService } from '../src/settings/settings.service';
import { ChatbotService } from '../src/chatbot/services/chatbot.service';
import { ProductsService } from '../src/products/services/products.service';
import { PromotionsService } from '../src/promotions/services/promotions.service';
import { ChatbotModelPolicyService } from '../src/chatbot/services/chatbot-model-policy.service';

const postgres =
  process.env.RUN_POSTGRES_CHATBOT_TESTS === 'true' ? describe : describe.skip;
const password = 'chatbot-config-test-password';
const key = 'sk-test-private-key-not-for-network';
const info = { ip: '127.0.0.1', userAgent: 'test' };

postgres('Chatbot configuration stored in PostgreSQL', () => {
  let source: DataSource;
  let runner: QueryRunner;
  let service: SuperadminConfigService;
  let owner: User;
  const audit = { logAction: jest.fn().mockResolvedValue(null) };
  const repository = () => runner.manager.getRepository(SystemConfig);
  const state = async () =>
    (await repository().findBy({ key: In(CHATBOT_CONFIG_KEYS) }))
      .map(({ key, value }) => ({ key, value }))
      .sort((a, b) => a.key.localeCompare(b.key));
  const runtime = () =>
    new ChatbotService(
      {} as ProductsService,
      new SettingsService(
        repository(),
        new ConfigService({
          OPENROUTER_API_KEY: 'ignored-environment-key',
          OPENROUTER_MODEL: 'ignored-model',
          CHATBOT_API_KEY: 'also-ignored-key',
        }),
      ),
      {} as PromotionsService,
      {} as ChatbotModelPolicyService,
    );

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
    const users = new UsersService(
      runner.manager.getRepository(User),
      runner.manager.getRepository(Role),
    );
    const role = await runner.manager
      .getRepository(Role)
      .findOneByOrFail({ name: RoleType.SUPERADMIN });
    owner = await users.create({
      name: 'Owner test',
      email: `${randomUUID()}@chatbot.example.test`,
      password,
      roleId: role.id,
    });
    service = new SuperadminConfigService(
      repository(),
      runner.manager.getRepository(User),
      audit as unknown as SuperadminAuditService,
    );
  });
  beforeEach(async () => {
    await repository().delete({ key: In(CHATBOT_CONFIG_KEYS) });
    await new ChatbotTemplate1796750000000().up(runner);
    audit.logAction.mockClear();
  });
  afterAll(async () => {
    if (runner?.isTransactionActive) await runner.rollbackTransaction();
    if (runner) await runner.release();
    if (source?.isInitialized) await source.destroy();
  });
  const enable = () =>
    service.updateChatbotConfig(
      owner.id,
      {
        superadminPassword: password,
        enabled: true,
        provider: ChatbotProvider.OPENROUTER,
        apiKey: key,
        model: 'vendor/custom-chat:free',
        includeCatalog: false,
        maxTokens: 800,
      },
      info,
    );

  it('starts disabled with empty credentials and never falls back to environment variables', async () => {
    await expect(service.getChatbotConfig()).resolves.toMatchObject({
      enabled: false,
      model: '',
      hasApiKey: false,
      available: false,
    });
    await expect(runtime().status()).resolves.toEqual({ available: false });
    await expect(runtime().ask('Hola')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('persists owner configuration without exposing secrets and does not reset it on restart or migration retries', async () => {
    const response = await enable();
    expect(response.config).not.toHaveProperty('systemPrompt');
    expect(response.config).toMatchObject({
      enabled: true,
      hasApiKey: true,
      configured: true,
      available: true,
      model: 'vendor/custom-chat:free',
      includeCatalog: false,
    });
    expect(JSON.stringify(response)).not.toContain(key);
    expect(JSON.stringify(audit.logAction.mock.calls)).not.toContain(key);
    expect(JSON.stringify(audit.logAction.mock.calls)).not.toContain(password);
    expect(
      (await repository().findOneByOrFail({ key: 'CHATBOT_API_KEY' })).value,
    ).toBe(key);
    await new ChatbotTemplate1796750000000().up(runner);
    await service.onModuleInit();
    expect(await service.getChatbotConfig()).toEqual(response.config);
    await expect(runtime().status()).resolves.toEqual({ available: true });
    await service.updateChatbotConfig(
      owner.id,
      {
        superadminPassword: password,
        model: 'vendor/new-chat',
      },
      info,
    );
    expect(
      (await repository().findOneByOrFail({ key: 'CHATBOT_API_KEY' })).value,
    ).toBe(key);
    expect(await service.getChatbotConfig()).toMatchObject({
      model: 'vendor/new-chat',
    });
  });

  it('requires fresh password confirmation and refuses incomplete activation atomically', async () => {
    const before = await state();
    await expect(
      service.updateChatbotConfig(
        owner.id,
        { superadminPassword: 'wrong', enabled: true },
        info,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.updateChatbotConfig(
        owner.id,
        { superadminPassword: password, enabled: true },
        info,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await state()).toEqual(before);
    expect(audit.logAction).not.toHaveBeenCalled();
  });

  it('preserves tokens when omitted, prevents accidental cross-provider reuse and supports explicit removal', async () => {
    await enable();
    await expect(
      service.updateChatbotConfig(
        owner.id,
        { superadminPassword: password, provider: ChatbotProvider.GEMINI },
        info,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.updateChatbotConfig(
        owner.id,
        { superadminPassword: password, apiKey: key, removeApiKey: true },
        info,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    const cleared = await service.updateChatbotConfig(
      owner.id,
      { superadminPassword: password, enabled: false, removeApiKey: true },
      info,
    );
    expect(cleared.config).toMatchObject({
      enabled: false,
      hasApiKey: false,
      available: false,
    });
    expect(
      (await repository().findOneByOrFail({ key: 'CHATBOT_API_KEY' })).value,
    ).toBe('');
    await expect(runtime().status()).resolves.toEqual({ available: false });
  });

  it('prevents generic configuration endpoints from bypassing chatbot validation or exposing its key', async () => {
    await enable();
    const list = await service.findAll();
    expect(list.some((row) => CHATBOT_CONFIG_KEYS.includes(row.key))).toBe(
      false,
    );
    expect(JSON.stringify(list)).not.toContain(key);
    await expect(service.findOne('CHATBOT_API_KEY')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.findOne('CHATBOT_SYSTEM_PROMPT'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.update(
        'CHATBOT_SYSTEM_PROMPT',
        owner.id,
        {
          superadminPassword: password,
          value: 'Instrucciones del cliente',
        },
        info,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.update(
        'CHATBOT_ENABLED',
        owner.id,
        { superadminPassword: password, value: 'true' },
        info,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.update(
        'OPENROUTER_API_KEY',
        owner.id,
        { superadminPassword: password, value: key },
        info,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rolls back a failed update and sanitizes driver errors that could contain the token', async () => {
    await enable();
    const before = await state();
    await expect(
      runner.manager.transaction(async (manager) => {
        await manager.query(`ALTER TABLE system_configs ADD CONSTRAINT test_chatbot_key_failure CHECK
        (key <> 'CHATBOT_API_KEY' OR value <> 'sk-test-rejected-key') NOT VALID`);
        await service.updateChatbotConfig(
          owner.id,
          {
            superadminPassword: password,
            apiKey: 'sk-test-rejected-key',
            model: 'must-not-persist',
          },
          info,
        );
      }),
    ).rejects.toMatchObject({
      message: 'No se pudo guardar la configuracion del asistente',
    });
    expect(await state()).toEqual(before);
  });
});
