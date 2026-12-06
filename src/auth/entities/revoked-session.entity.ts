import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';

@Entity('revoked_sessions')
export class RevokedSession {
  @PrimaryColumn({ type: 'varchar', length: 64 }) id!: string;
  @Index('IDX_revoked_sessions_expiresAt')
  @Column({ type: 'timestamptz' })
  expiresAt!: Date;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt!: Date;
}
