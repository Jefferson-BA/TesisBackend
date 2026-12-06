import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import { IsNull, Repository } from 'typeorm';
import { Notification } from '../entities/notification.entity';
import { ListNotificationsDto } from '../dto/list-notifications.dto';

interface Cursor {
  v: 1;
  userId: number;
  createdAt: string;
  id: string;
}

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification)
    private readonly repository: Repository<Notification>,
  ) {}

  private decodeCursor(cursor: string, userId: number): Cursor {
    try {
      if (!/^[A-Za-z0-9_-]+$/.test(cursor)) throw new Error();
      const value: unknown = JSON.parse(
        Buffer.from(cursor, 'base64url').toString('utf8'),
      );
      if (!value || typeof value !== 'object') throw new Error();
      const item = value as Partial<Cursor>;
      if (
        item.v !== 1 ||
        item.userId !== userId ||
        typeof item.id !== 'string' ||
        !isUUID(item.id, '4') ||
        typeof item.createdAt !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(item.createdAt) ||
        new Date(item.createdAt).toISOString() !== item.createdAt
      )
        throw new Error();
      return item as Cursor;
    } catch {
      throw new BadRequestException('Cursor de notificaciones invalido');
    }
  }

  private publicNotification(notification: Notification) {
    return {
      id: notification.id,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      createdAt: notification.createdAt.toISOString(),
      readAt: notification.readAt?.toISOString() ?? null,
      resolvedAt: notification.resolvedAt?.toISOString() ?? null,
      reservationId: notification.reservationId,
      data: notification.data,
    };
  }

  async list(userId: number, { limit = 20, cursor }: ListNotificationsDto) {
    const position =
      cursor === undefined ? undefined : this.decodeCursor(cursor, userId);
    // Count and page use one snapshot, even while payments create new events.
    return this.repository.manager.transaction(
      'REPEATABLE READ',
      async (manager) => {
        const repository = manager.getRepository(Notification);
        const query = repository
          .createQueryBuilder('n')
          .where('n.userId = :userId', { userId })
          .andWhere('n.resolvedAt IS NULL')
          .orderBy('n.createdAt', 'DESC')
          .addOrderBy('n.id', 'DESC')
          .take(limit + 1);
        if (position)
          query.andWhere(
            '(n."createdAt", n.id) < (:createdAt::timestamptz, :id::uuid)',
            { createdAt: position.createdAt, id: position.id },
          );
        const rows = await query.getMany();
        const unreadCount = await repository.countBy({
          userId,
          readAt: IsNull(),
          resolvedAt: IsNull(),
        });
        const hasMore = rows.length > limit;
        const items = rows.slice(0, limit);
        const last = items[items.length - 1];
        const nextCursor =
          hasMore && last
            ? Buffer.from(
                JSON.stringify({
                  v: 1,
                  userId,
                  createdAt: last.createdAt.toISOString(),
                  id: last.id,
                } satisfies Cursor),
              ).toString('base64url')
            : null;
        return {
          items: items.map((row) => this.publicNotification(row)),
          unreadCount,
          hasMore,
          nextCursor,
        };
      },
    );
  }

  async unreadCount(userId: number) {
    return {
      unreadCount: await this.repository.countBy({
        userId,
        readAt: IsNull(),
        resolvedAt: IsNull(),
      }),
    };
  }

  async markRead(userId: number, id: string) {
    const result = await this.repository
      .createQueryBuilder()
      .update(Notification)
      .set({ readAt: () => 'COALESCE("readAt", clock_timestamp())' })
      .where({ id, userId })
      .returning('*')
      .execute();
    const row = (result.raw as Notification[])[0];
    if (!row) throw new NotFoundException('Notificacion no encontrada');
    return { notification: this.publicNotification(row) };
  }

  async markAllRead(userId: number) {
    const result = await this.repository
      .createQueryBuilder()
      .update(Notification)
      .set({ readAt: () => 'clock_timestamp()' })
      .where({ userId, readAt: IsNull(), resolvedAt: IsNull() })
      .execute();
    return { updatedCount: result.affected ?? 0 };
  }
}
