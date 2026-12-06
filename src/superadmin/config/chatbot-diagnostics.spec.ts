import { ConfigService } from '@nestjs/config';
import type { Repository } from 'typeorm';
import { SuperadminConfigService } from './superadmin-config.service';
import { SystemConfig } from '../entities/system-config.entity';
import { User } from '../../users/entities/user.entity';
import { SuperadminAuditService } from '../audit/superadmin-audit.service';
import { CHATBOT_CONFIG_DEFAULTS } from '../../chatbot/config/chatbot-settings';

describe('Private chatbot setup diagnostics', () => {
  function fixture(secret: string, values: Record<string, string>) {
    return new SuperadminConfigService(
      {
        findBy: jest
          .fn()
          .mockResolvedValue(
            Object.entries(values).map(([key, value]) => ({ key, value })),
          ),
      } as unknown as Repository<SystemConfig>,
      {} as Repository<User>,
      {} as SuperadminAuditService,
      new ConfigService({ CHATBOT_PROXY_SECRET: secret }),
    );
  }
  it('identifies incomplete environment setup without returning any secret', async () => {
    const diagnostic = await fixture(
      'short',
      CHATBOT_CONFIG_DEFAULTS,
    ).getChatbotDiagnostics();
    expect(diagnostic.issues).toEqual(
      expect.arrayContaining([
        'AI_DISABLED',
        'AI_KEY_MISSING',
        'AI_MODEL_MISSING',
        'CHATBOT_PROXY_SECRET_MISSING_OR_SHORT',
      ]),
    );
    expect(diagnostic.frontendEnvironmentVerified).toBe(false);
    expect(diagnostic.providerConnectionTested).toBe(false);
    expect(JSON.stringify(diagnostic)).not.toContain('short');
  });
  it('separates local setup checks from provider and frontend verification', async () => {
    const secret = 'private-proxy-secret-at-least-32-characters';
    const key = 'private-provider-api-key';
    const diagnostic = await fixture(secret, {
      ...CHATBOT_CONFIG_DEFAULTS,
      CHATBOT_ENABLED: 'true',
      CHATBOT_API_KEY: key,
      CHATBOT_MODEL: 'vendor/chat-model',
    }).getChatbotDiagnostics();
    expect(diagnostic.issues).toEqual([]);
    expect(diagnostic.checks).toEqual({
      backendProxySecretConfigured: true,
      databaseConfigurationComplete: true,
    });
    expect(diagnostic.frontendEnvironmentVerified).toBe(false);
    expect(JSON.stringify(diagnostic)).not.toContain(secret);
    expect(JSON.stringify(diagnostic)).not.toContain(key);
  });
});
