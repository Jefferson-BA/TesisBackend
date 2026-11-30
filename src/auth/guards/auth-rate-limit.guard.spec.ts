import { ExecutionContext, HttpException } from '@nestjs/common';
import { AuthRateLimitGuard } from './auth-rate-limit.guard';

describe('Authentication rate limit', () => {
  afterEach(() => jest.useRealTimers());
  function context(email: string, ip = 'proxy-ip') {
    const response = { setHeader: jest.fn() };
    const execution = {
      switchToHttp: () => ({
        getRequest: () => ({ ip, socket: {}, body: { email } }),
        getResponse: () => response,
      }),
    } as unknown as ExecutionContext;
    return { execution, response };
  }
  it('blocks repeated account attempts across addresses and casing', () => {
    const guard = new AuthRateLimitGuard();
    for (let i = 0; i < 20; i++)
      expect(
        guard.canActivate(context('client@example.com', 'ip-' + i).execution),
      ).toBe(true);
    const { execution, response } = context(' CLIENT@example.com ');
    expect(() => guard.canActivate(execution)).toThrow(HttpException);
    expect(response.setHeader).toHaveBeenCalledWith(
      'Retry-After',
      expect.any(Number),
    );
    expect(guard.canActivate(context('another@example.com').execution)).toBe(
      true,
    );
  });
  it('expires the account limit after one minute', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-30T10:00:00Z'));
    const guard = new AuthRateLimitGuard();
    const { execution } = context('client@example.com');
    for (let i = 0; i < 20; i++) guard.canActivate(execution);
    expect(() => guard.canActivate(execution)).toThrow();
    jest.advanceTimersByTime(60001);
    expect(guard.canActivate(execution)).toBe(true);
  });
});
