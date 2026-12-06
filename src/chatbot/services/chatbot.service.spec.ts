import { ConfigService } from '@nestjs/config';
import { ChatbotService } from './chatbot.service';
import { ProductsService } from '../../products/services/products.service';
import { SettingsService } from '../../settings/settings.service';
import OpenAI from 'openai';
const create = jest.fn<
  Promise<{ choices: { message: { content: string } }[] }>,
  [{ messages: { content: string }[]; max_tokens: number; model: string }]
>();
jest.mock('openai', () => ({
  __esModule: true,
  default: jest
    .fn()
    .mockImplementation(() => ({ chat: { completions: { create } } })),
}));
describe('Chatbot catalog', () => {
  it('marks truncated catalogs and does not deny products outside the sample', async () => {
    const products = {
      findAll: jest.fn().mockResolvedValue({
        data: [{ name: 'Menu', price: 100, isAvailable: true }],
        meta: { totalItems: 150 },
      }),
    };
    const settings = { get: jest.fn().mockResolvedValue('configured-key') };
    create.mockResolvedValue({
      choices: [{ message: { content: 'Respuesta' } }],
    });
    const service = new ChatbotService(
      products as unknown as ProductsService,
      settings as unknown as SettingsService,
      new ConfigService({ OPENROUTER_MODEL: 'configured-model' }),
    );
    await expect(service.ask('Consulta')).resolves.toEqual({
      reply: 'Respuesta',
    });
    const call = create.mock.calls[0][0];
    expect(call.messages[0].content).toContain('parcial: true');
    expect(call.messages[0].content).toContain('nunca afirmes que no se vende');
    expect(call.messages[0].content).toContain('pricePEN');
    expect(call.max_tokens).toBe(500);
    expect(call.model).toBe('configured-model');
    expect(OpenAI).toHaveBeenCalledWith(
      expect.objectContaining({ baseURL: 'https://openrouter.ai/api/v1' }),
    );
  });
  it('uses the free conversational router by default', async () => {
    const service = new ChatbotService(
      {
        findAll: jest
          .fn()
          .mockResolvedValue({ data: [], meta: { totalItems: 0 } }),
      } as unknown as ProductsService,
      {
        get: jest.fn().mockResolvedValue('test-key'),
      } as unknown as SettingsService,
      new ConfigService(),
    );
    create.mockResolvedValue({ choices: [{ message: { content: 'Hola' } }] });
    await service.ask('Hola');
    expect(create.mock.lastCall?.[0].model).toBe('openrouter/free');
  });
});
