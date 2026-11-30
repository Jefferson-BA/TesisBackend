import { ExecutionContext } from '@nestjs/common';
import { SensitiveActionRateLimitGuard } from './sensitive-action-rate-limit.guard';
describe('Sensitive administrative actions', () => {
  it('limits writes per authenticated identity while allowing reads and other users', () => {
    const guard = new SensitiveActionRateLimitGuard();
    const context = (id: number, method = 'PATCH') =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({ user: { id }, method }),
          getResponse: () => ({ setHeader: jest.fn() }),
        }),
      }) as unknown as ExecutionContext;
    for (let i = 0; i < 20; i++)
      expect(guard.canActivate(context(1))).toBe(true);
    expect(() => guard.canActivate(context(1))).toThrow();
    expect(guard.canActivate(context(1, 'GET'))).toBe(true);
    expect(guard.canActivate(context(2))).toBe(true);
  });
});
