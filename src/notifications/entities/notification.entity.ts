import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Reservation } from '../../reservations/entities/reservation.entity';

export enum NotificationType {
  WELCOME = 'welcome',
  PROFILE_INCOMPLETE = 'profile_incomplete',
  RESERVATION_CREATED = 'reservation_created',
  RESERVATION_STATUS_CHANGED = 'reservation_status_changed',
}

export interface NotificationData {
  previousStatus?: string | null;
  newStatus?: string;
  missingProfileFields?: string[];
}

@Entity('notifications')
@Index('UQ_notifications_event_key', ['eventKey'], { unique: true })
@Index('IDX_notifications_user_created', ['userId', 'createdAt', 'id'], {
  where: '"resolvedAt" IS NULL',
})
@Index('IDX_notifications_unread', ['userId'], {
  where: '"readAt" IS NULL AND "resolvedAt" IS NULL',
})
@Index('IDX_notifications_reservation', ['reservationId'], {
  where: '"reservationId" IS NOT NULL',
})
export class Notification {
  @PrimaryColumn({ type: 'uuid', default: () => 'gen_random_uuid()' })
  id!: string;

  @Column()
  userId!: number;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'varchar', length: 40 })
  type!: NotificationType;

  @Column({ length: 160 })
  title!: string;

  @Column({ type: 'text' })
  message!: string;

  @CreateDateColumn({
    type: 'timestamptz',
    precision: 3,
    default: () => 'clock_timestamp()',
  })
  createdAt!: Date;

  @Column({ type: 'timestamptz', precision: 3, nullable: true })
  readAt!: Date | null;

  @Column({ type: 'timestamptz', precision: 3, nullable: true })
  resolvedAt!: Date | null;

  @Column({ type: 'integer', nullable: true })
  reservationId!: number | null;

  @ManyToOne(() => Reservation, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'reservationId' })
  reservation!: Reservation | null;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  data!: NotificationData;

  @Column({ length: 180, select: false })
  eventKey!: string;
}
