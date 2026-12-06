import { ConfigService } from '@nestjs/config';
import { ExecutionContext, HttpException } from '@nestjs/common';
import { ChatbotRateLimitGuard } from './chatbot-rate-limit.guard';
import { createHmac } from 'node:crypto';
describe('Chatbot rate limit', () => {
  const secret = 'isolated-chatbot-proxy-secret-at-least-32-characters';
  function signedContext(visitor: string, forged = false) {
    const timestamp = String(Date.now());
    const signature = createHmac('sha256', secret)
      .update(`${visitor}:${timestamp}`)
      .digest('hex');
    const headers: Record<string, string> = {
      'X-Chatbot-Visitor': visitor,
      'X-Chatbot-Timestamp': timestamp,
      'X-Chatbot-Signature': forged ? '0'.repeat(64) : signature,
    };
    return {
      switchToHttp: () => ({
        getRequest: () => ({
          ip: 'same-proxy-address',
          socket: {},
          get: (name: string) => headers[name],
        }),
        getResponse: () => ({ setHeader: jest.fn() }),
      }),
    } as unknown as ExecutionContext;
  }
  it('isolates quotas for signed visitors sharing the proxy IP', () => {
    const guard = new ChatbotRateLimitGuard(
      new ConfigService({ CHATBOT_PROXY_SECRET: secret }),
    );
    const first = signedContext('11111111-1111-4111-8111-111111111111');
    for (let i = 0; i < 10; i++) guard.canActivate(first);
    expect(() => guard.canActivate(first)).toThrow(HttpException);
    expect(
      guard.canActivate(signedContext('22222222-2222-4222-8222-222222222222')),
    ).toBe(true);
  });
  it('does not trust unsigned visitor IDs or forged proxy signatures', () => {
    const guard = new ChatbotRateLimitGuard(
      new ConfigService({ CHATBOT_PROXY_SECRET: secret }),
    );
    expect(() =>
      guard.canActivate(
        signedContext('11111111-1111-4111-8111-111111111111', true),
      ),
    ).toThrow();
  });
  it('rejects the eleventh request from the same address in one minute', () => {
    const guard = new ChatbotRateLimitGuard(new ConfigService());
    const response = { setHeader: jest.fn() };
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          ip: '127.0.0.1',
          socket: {},
          get: () => undefined,
        }),
        getResponse: () => response,
      }),
    } as unknown as ExecutionContext;
    for (let i = 0; i < 10; i++) expect(guard.canActivate(context)).toBe(true);
    expect(() => guard.canActivate(context)).toThrow(HttpException);
    expect(response.setHeader).toHaveBeenCalledWith(
      'Retry-After',
      expect.any(Number),
    );
  });
});
