import { JwtService } from '@nestjs/jwt';
import { Repository } from 'typeorm';
import { SessionsService } from './sessions.service';
import { RevokedSession } from '../entities/revoked-session.entity';

describe('Persisted session revocation', () => {
  const jwt = new JwtService({
    secret: 'isolated-session-test-secret-more-than-32-characters',
    signOptions: { expiresIn: '1h' },
  });
  function setup() {
    const store = new Set<string>();
    const repository = {
      existsBy: jest.fn(({ id }: { id: string }) =>
        Promise.resolve(store.has(id)),
      ),
      upsert: jest.fn(({ id }: { id: string }) => {
        store.add(id);
        return Promise.resolve();
      }),
      delete: jest.fn().mockResolvedValue({ affected: 0 }),
    };
    return {
      service: new SessionsService(
        repository as unknown as Repository<RevokedSession>,
        jwt,
      ),
      repository,
    };
  }
  it.each([undefined, 'unique-session-id'])(
    'revokes both existing tokens and unique new sessions (%s)',
    async (jti) => {
      const { service, repository } = setup();
      const token = jwt.sign({ sub: 7, ...(jti ? { jti } : {}) });
      const payload = jwt.verify<{
        sub: number;
        jti?: string;
        iat: number;
        exp: number;
      }>(token);
      expect(await service.isRevoked(payload)).toBe(false);
      await service.revokeToken(token);
      const restarted = new SessionsService(
        repository as unknown as Repository<RevokedSession>,
        jwt,
      );
      expect(await restarted.isRevoked(payload)).toBe(true);
      expect(repository.upsert.mock.calls[0][0].id).toMatch(/^[a-f0-9]{64}$/);
      expect(JSON.stringify(repository.upsert.mock.calls)).not.toContain(token);
      expect(
        await restarted.isRevoked({ ...payload, jti: 'different-session' }),
      ).toBe(false);
    },
  );
  it('rejects forged tokens before writing revocations', async () => {
    const { service, repository } = setup();
    await expect(service.revokeToken('forged')).rejects.toThrow();
    expect(repository.upsert).not.toHaveBeenCalled();
  });
});
