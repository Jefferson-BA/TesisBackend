import { ChatbotModelPolicyService } from './chatbot-model-policy.service';

describe('Provider reasoning policy', () => {
  afterEach(() => jest.restoreAllMocks());
  it('disables optional reasoning and caches only public model metadata', async () => {
    const fetch = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [{ id: 'fast-model', reasoning: { mandatory: false } }],
        }),
      ),
    );
    const policy = new ChatbotModelPolicyService();
    await expect(policy.forOpenRouter('fast-model')).resolves.toEqual({
      effort: 'none',
      exclude: true,
    });
    await policy.forOpenRouter('fast-model');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1]).not.toHaveProperty('headers');
  });
  it('never disables mandatory reasoning and requests the smallest advertised effort', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            { id: 'mandatory-model', reasoning: { mandatory: true } },
            {
              id: 'configurable-model',
              reasoning: {
                mandatory: true,
                supported_efforts: ['high', 'low', 'minimal'],
              },
            },
          ],
        }),
      ),
    );
    const policy = new ChatbotModelPolicyService();
    await expect(policy.forOpenRouter('mandatory-model')).resolves.toEqual({
      exclude: true,
    });
    await expect(policy.forOpenRouter('configurable-model')).resolves.toEqual({
      exclude: true,
      effort: 'minimal',
    });
  });
  it('avoids incompatible disable parameters when metadata cannot be fetched', async () => {
    const fetch = jest
      .spyOn(global, 'fetch')
      .mockRejectedValue(new Error('offline'));
    const policy = new ChatbotModelPolicyService();
    await expect(policy.forOpenRouter('unknown-model')).resolves.toEqual({
      exclude: true,
    });
    await policy.forOpenRouter('unknown-model');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
