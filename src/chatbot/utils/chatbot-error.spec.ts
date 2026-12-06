import { ServiceUnavailableException } from '@nestjs/common';
import { chatbotError, chatbotErrorCode } from './chatbot-error';
import { APIConnectionTimeoutError, APIUserAbortError } from 'openai';

describe('Safe chatbot production errors', () => {
  it.each([
    [401, 'AI_PROVIDER_AUTH', 503],
    [403, 'AI_PROVIDER_AUTH', 503],
    [400, 'AI_MODEL_UNAVAILABLE', 503],
    [404, 'AI_MODEL_UNAVAILABLE', 503],
    [422, 'AI_MODEL_UNAVAILABLE', 503],
    [429, 'AI_PROVIDER_RATE_LIMIT', 429],
    [500, 'AI_UNAVAILABLE', 503],
  ])(
    'classifies upstream %s without exposing provider messages',
    (status, code, expectedStatus) => {
      const error = chatbotError(
        Object.assign(new Error('private-api-key-and-provider-response'), {
          status,
        }),
      );
      expect(error.getStatus()).toBe(expectedStatus);
      expect(chatbotErrorCode(error)).toBe(code);
      expect(JSON.stringify(error.getResponse())).not.toContain(
        'private-api-key',
      );
    },
  );
  it.each(['TimeoutError', 'APIConnectionTimeoutError', 'APIUserAbortError'])(
    'recognizes timeout or abort %s',
    (name) => {
      expect(
        chatbotErrorCode(
          chatbotError(Object.assign(new Error('private'), { name })),
        ),
      ).toBe('AI_TIMEOUT');
    },
  );
  it('preserves server-owned HTTP exceptions', () => {
    const error = new ServiceUnavailableException({
      code: 'AI_DISABLED',
      message: 'Asistente desactivado',
    });
    expect(chatbotError(error)).toBe(error);
  });
  it.each([new APIConnectionTimeoutError(), new APIUserAbortError()])(
    'classifies real SDK timeout/abort instances whose name is Error',
    (error) => {
      expect(error.name).toBe('Error');
      expect(chatbotErrorCode(chatbotError(error))).toBe('AI_TIMEOUT');
    },
  );
});
