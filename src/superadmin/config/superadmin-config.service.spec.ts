import { ForbiddenException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { hashSync } from 'bcryptjs';
import { SuperadminConfigService } from './superadmin-config.service';
import { SystemConfig } from '../entities/system-config.entity';
import { User } from '../../users/entities/user.entity';
import { SuperadminAuditService } from '../audit/superadmin-audit.service';

describe('Fresh confirmation for configuration changes', () => {
  const password = 'valid-test-password';
  const user = { id: 1, name: 'Owner', password: hashSync(password, 4) };
  function fixture(key: string) {
    const configuration = { key, value: 'false', isSecret: false };
    const configs = {
      findOne: jest.fn().mockResolvedValue(configuration),
      save: jest.fn((value: unknown) => Promise.resolve(value)),
    };
    const users = { findOne: jest.fn().mockResolvedValue(user) };
    const audit = { logAction: jest.fn() };
    const service = new SuperadminConfigService(
      configs as unknown as Repository<SystemConfig>,
      users as unknown as Repository<User>,
      audit as unknown as SuperadminAuditService,
    );
    return { service, configs, audit };
  }
  it.each(['MAINTENANCE_MODE', 'TAX_RATE', 'SUPPORT_EMAIL'])(
    'rejects changes to non-secret %s without password confirmation',
    async (key) => {
      const { service, configs, audit } = fixture(key);
      await expect(
        service.update(
          key,
          1,
          { value: 'true', superadminPassword: '' },
          { ip: '127.0.0.1', userAgent: 'test' },
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(configs.save).not.toHaveBeenCalled();
      expect(audit.logAction).not.toHaveBeenCalled();
    },
  );
  it('rejects a wrong password before saving', async () => {
    const { service, configs } = fixture('MAINTENANCE_MODE');
    await expect(
      service.update(
        'MAINTENANCE_MODE',
        1,
        { value: 'true', superadminPassword: 'wrong' },
        { ip: '127.0.0.1', userAgent: 'test' },
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(configs.save).not.toHaveBeenCalled();
  });
  it('saves and audits after valid confirmation', async () => {
    const { service, configs, audit } = fixture('MAINTENANCE_MODE');
    await service.update(
      'MAINTENANCE_MODE',
      1,
      { value: 'true', superadminPassword: password },
      { ip: '127.0.0.1', userAgent: 'test' },
    );
    expect(configs.save).toHaveBeenCalledWith(
      expect.objectContaining({ value: 'true', updatedById: 1 }),
    );
    expect(audit.logAction).toHaveBeenCalled();
  });
});
