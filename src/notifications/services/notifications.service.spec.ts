import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { Notification } from '../entities/notification.entity';
import { NotificationsService } from './notifications.service';

describe('Notification cursor validation', () => {
  const transaction = jest.fn();
  const service = new NotificationsService({
    manager: { transaction },
  } as unknown as Repository<Notification>);
  beforeEach(() => jest.clearAllMocks());

  it.each([
    '',
    'invalid',
    '***',
    Buffer.from('null').toString('base64url'),
    Buffer.from(
      JSON.stringify({
        v: 1,
        userId: 99,
        createdAt: '2026-01-01T00:00:00.000Z',
        id: randomUUID(),
      }),
    ).toString('base64url'),
    Buffer.from(
      JSON.stringify({
        v: 1,
        userId: 7,
        createdAt: '2026-02-31T00:00:00.000Z',
        id: randomUUID(),
      }),
    ).toString('base64url'),
    Buffer.from(
      JSON.stringify({
        v: 1,
        userId: 7,
        createdAt: '2026-01-01T00:00:00.000Z',
        id: 'invalid',
      }),
    ).toString('base64url'),
  ])(
    'rejects malformed or foreign cursors before accessing persistence',
    async (cursor) => {
      await expect(
        service.list(7, { limit: 20, cursor }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(transaction).not.toHaveBeenCalled();
    },
  );
});
