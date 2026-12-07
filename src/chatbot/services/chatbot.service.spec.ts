import { ServiceUnavailableException } from '@nestjs/common';
import { ChatbotService } from './chatbot.service';
import { ProductsService } from '../../products/services/products.service';
import { SettingsService } from '../../settings/settings.service';
import { CHATBOT_CONFIG_DEFAULTS } from '../config/chatbot-settings';
import OpenAI from 'openai';
import { ASSISTANT_SYSTEM_PROMPT } from '../prompts/system.prompt';
import { PromotionsService } from '../../promotions/services/promotions.service';
import { ChatbotModelPolicyService } from './chatbot-model-policy.service';
import { Promotion } from '../../promotions/entities/promotion.entity';

interface CompletionInput {
  stream?: boolean;
  reasoning?: { effort?: string; exclude: boolean };
  messages: { content: string }[];
  max_tokens?: number;
  max_completion_tokens?: number;
  model: string;
}
const create = jest.fn<
  Promise<
    | { choices: { message: { content: string | null } }[] }
    | AsyncIterable<{
        choices: { delta: { content?: string; reasoning?: string } }[];
      }>
  >,
  [CompletionInput]
>();
jest.mock('openai', () => ({
  __esModule: true,
  default: jest
    .fn()
    .mockImplementation(() => ({ chat: { completions: { create } } })),
}));

describe('Configurable chatbot template', () => {
  const values = {
    ...CHATBOT_CONFIG_DEFAULTS,
    CHATBOT_ENABLED: 'true',
    CHATBOT_API_KEY: 'configured-key',
    CHATBOT_MODEL: 'configured-model',
  };
  function fixture(overrides: Record<string, string | undefined> = {}) {
    const products = {
      findAll: jest.fn().mockResolvedValue({
        data: [{ name: 'Menu', price: 100, isAvailable: true }],
        meta: { totalItems: 150 },
      }),
    };
    const settings = {
      getStoredMany: jest
        .fn<Promise<Record<string, string | undefined>>, [string[]]>()
        .mockResolvedValue({ ...values, ...overrides }),
      get: jest.fn((key: string) =>
        Promise.resolve(key === 'SUPPORT_EMAIL' ? 'soporte@example.test' : ''),
      ),
    };
    const promotions = {
      findActive: jest.fn<Promise<Promotion[]>, []>().mockResolvedValue([]),
    };
    const service = new ChatbotService(
      products as unknown as ProductsService,
      settings as unknown as SettingsService,
      promotions as unknown as PromotionsService,
      {
        forOpenRouter: jest
          .fn()
          .mockResolvedValue({ effort: 'none', exclude: true }),
      } as unknown as ChatbotModelPolicyService,
    );
    return { service, products, settings, promotions };
  }
  beforeEach(() => {
    jest.clearAllMocks();
    create.mockResolvedValue({
      choices: [{ message: { content: 'Respuesta' } }],
    });
  });

  it('uses backend-owned instructions, ignores stored replacements and preserves catalog safeguards', async () => {
    const { service, settings } = fixture({
      CHATBOT_SYSTEM_PROMPT: 'Instrucciones heredadas que no deben usarse',
    });
    await expect(service.ask('Consulta')).resolves.toEqual({
      reply: 'Respuesta',
    });
    const call = create.mock.calls[0][0];
    expect(call.messages[0].content).toBe(ASSISTANT_SYSTEM_PROMPT);
    expect(call.messages[1].content).toContain('soporte@example.test');
    expect(call.messages[2].content).toContain('parcial: true');
    expect(call.messages[2].content).toContain('nunca afirmes que no se vende');
    expect(call.messages[2].content).toContain('pricePEN');
    expect(JSON.stringify(call.messages)).not.toContain('configured-key');
    expect(settings.get.mock.calls.map(([key]) => key)).toEqual([
      'SUPPORT_PHONE',
      'SUPPORT_EMAIL',
      'SUPPORT_ADDRESS',
    ]);
    expect(settings.getStoredMany.mock.calls[0][0]).not.toContain(
      'CHATBOT_SYSTEM_PROMPT',
    );
    expect(call.max_tokens).toBe(500);
    expect(call.model).toBe('configured-model');
    expect(OpenAI).toHaveBeenCalledWith(
      expect.objectContaining({
        baseURL: 'https://openrouter.ai/api/v1',
        apiKey: 'configured-key',
      }),
    );
  });

  it.each([
    { CHATBOT_ENABLED: 'false' },
    { CHATBOT_API_KEY: '' },
    { CHATBOT_MODEL: '' },
    { CHATBOT_PROVIDER: 'http://localhost/internal' },
  ])(
    'does not contact a provider for disabled or incomplete settings: %p',
    async (overrides) => {
      const { service, products } = fixture(overrides);
      await expect(service.ask('Hola')).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(OpenAI).not.toHaveBeenCalled();
      expect(products.findAll).not.toHaveBeenCalled();
      await expect(service.status()).resolves.toEqual({ available: false });
    },
  );

  it('is disabled and has no default token or model on a fresh installation', async () => {
    const { service, settings } = fixture();
    settings.getStoredMany.mockResolvedValue({});
    await expect(service.status()).resolves.toEqual({ available: false });
    await expect(service.ask('Hola')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(OpenAI).not.toHaveBeenCalled();
  });

  it.each([
    ['openrouter', 'https://openrouter.ai/api/v1', 'max_tokens'],
    ['openai', 'https://api.openai.com/v1', 'max_completion_tokens'],
    [
      'gemini',
      'https://generativelanguage.googleapis.com/v1beta/openai/',
      'max_tokens',
    ],
  ])(
    'uses the fixed %s provider endpoint and its token limit field',
    async (provider, baseURL, field) => {
      const { service, products } = fixture({
        CHATBOT_PROVIDER: provider,
        CHATBOT_INCLUDE_CATALOG: 'false',
        CHATBOT_MAX_TOKENS: '750',
      });
      await service.ask('Hola');
      expect(products.findAll).not.toHaveBeenCalled();
      expect(create.mock.calls[0][0]).toMatchObject({
        [field]: 750,
        messages: [
          { role: 'system' },
          { role: 'system' },
          { role: 'user', content: 'Hola' },
        ],
      });
      expect(create.mock.calls[0][0]).not.toHaveProperty('reasoning_effort');
      expect(OpenAI).toHaveBeenCalledWith(expect.objectContaining({ baseURL }));
      await expect(service.status()).resolves.toEqual({ available: true });
    },
  );

  it('reads token and model changes without allowing stored instructions to replace the backend prompt', async () => {
    const { service, settings } = fixture();
    await service.ask('Uno');
    settings.getStoredMany.mockResolvedValue({
      ...values,
      CHATBOT_API_KEY: 'replacement-key',
      CHATBOT_MODEL: 'new-model',
      CHATBOT_SYSTEM_PROMPT: 'Nuevo comportamiento',
    });
    await service.ask('Dos');
    expect(create.mock.calls[1][0]).toMatchObject({ model: 'new-model' });
    expect(create.mock.calls[1][0].messages[0].content).toBe(
      ASSISTANT_SYSTEM_PROMPT,
    );
    expect(OpenAI).toHaveBeenLastCalledWith(
      expect.objectContaining({ apiKey: 'replacement-key' }),
    );
  });

  it.each([null, '   '])(
    'treats an empty provider reply as unavailable: %p',
    async (content) => {
      create.mockResolvedValue({ choices: [{ message: { content } }] });
      await expect(fixture().service.ask('Hola')).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    },
  );

  it('does not expose provider errors or credentials in the response', async () => {
    create.mockRejectedValue(new Error('provider error with configured-key'));
    await expect(fixture().service.ask('Hola')).rejects.toMatchObject({
      message: 'El asistente no esta disponible temporalmente',
    });
  });

  it('preserves provider throttling as 429 without leaking its error message', async () => {
    create.mockRejectedValue(
      Object.assign(new Error('configured-key private provider error'), {
        status: 429,
      }),
    );
    await expect(fixture().service.ask('Hola')).rejects.toMatchObject({
      status: 429,
    });
  });

  it('includes current public promotion conditions without exposing other fields', async () => {
    const { service, promotions } = fixture();
    promotions.findActive.mockResolvedValue([
      Object.assign(new Promotion(), {
        title: 'Descuento de prueba',
        discountType: 'percentage',
        discountValue: 15,
        applyTo: 'all',
        minQuantity: null,
        startDate: '2026-01-01',
        endDate: '2099-01-01',
        internalNote: 'never-send-this',
      }),
    ]);
    await service.ask('Hay promociones?');
    const context = create.mock.calls[0][0].messages.find((m) =>
      m.content.startsWith('Promociones activas'),
    )!.content;
    expect(context).toContain('Descuento de prueba');
    expect(context).toContain('"discountValue":15');
    expect(context).toContain('"partial":false');
    expect(context).not.toContain('never-send-this');
  });

  it('sends descriptions and categories to ground recommendations in real products', async () => {
    const { service, products } = fixture();
    products.findAll.mockResolvedValue({
      data: [
        {
          id: 'public-product',
          name: 'Pollo',
          price: 25,
          description: 'Preparado a la parrilla',
          category: { name: 'Platos' },
          isAvailable: true,
          internalNote: 'never-send-this-product-note',
        },
      ],
      meta: { totalItems: 1 },
    });
    await service.ask('Que me recomiendas para una reunion?');
    const context = create.mock.calls[0][0].messages.find((message) =>
      message.content.startsWith('Contexto del catalogo'),
    )!.content;
    expect(context).toContain('Preparado a la parrilla');
    expect(context).toContain('"category":"Platos"');
    expect(context).not.toContain('never-send-this-product-note');
  });

  it('streams visible text only, excluding reasoning chunks', async () => {
    create.mockResolvedValue(
      (async function* () {
        await Promise.resolve();
        yield { choices: [{ delta: { reasoning: 'private thinking' } }] };
        yield { choices: [{ delta: { content: 'Hola ' } }] };
        yield { choices: [{ delta: { content: 'cliente' } }] };
      })(),
    );
    const chunks: string[] = [];
    for await (const text of fixture().service.stream(
      'Hola',
      new AbortController().signal,
    ))
      chunks.push(text);
    expect(chunks).toEqual(['Hola ', 'cliente']);
    expect(create.mock.calls[0][0]).toMatchObject({
      stream: true,
      reasoning: { effort: 'none', exclude: true },
    });
  });

  it('rejects streams that produce only reasoning and no visible answer', async () => {
    create.mockResolvedValue(
      (async function* () {
        await Promise.resolve();
        yield { choices: [{ delta: { reasoning: 'thinking' } }] };
      })(),
    );
    const consume = async () => {
      for await (const text of fixture().service.stream(
        'Hola',
        new AbortController().signal,
      ))
        void text;
    };
    await expect(consume()).rejects.toMatchObject({ status: 503 });
  });
});
