import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'node:crypto';
import { LessThan, Repository } from 'typeorm';
import { RevokedSession } from '../entities/revoked-session.entity';

export interface SessionPayload {
  sub: number;
  jti?: string;
  iat?: number;
  exp?: number;
}

@Injectable()
export class SessionsService {
  constructor(
    @InjectRepository(RevokedSession)
    private readonly repository: Repository<RevokedSession>,
    private readonly jwt: JwtService,
  ) {}

  private key(payload: SessionPayload) {
    const identity =
      payload.jti ||
      (Number.isInteger(payload.iat) ? `${payload.sub}:${payload.iat}` : '');
    if (!identity) throw new UnauthorizedException('Sesion invalida');
    return createHash('sha256').update(identity).digest('hex');
  }
  isRevoked(payload: SessionPayload) {
    return this.repository.existsBy({ id: this.key(payload) });
  }
  async revokeToken(token: string) {
    const payload = await this.jwt.verifyAsync<SessionPayload>(token, {
      algorithms: ['HS256'],
    });
    if (!payload.exp || !Number.isFinite(payload.exp))
      throw new UnauthorizedException('Sesion sin vencimiento');
    await this.repository.upsert(
      { id: this.key(payload), expiresAt: new Date(payload.exp * 1000) },
      ['id'],
    );
    await this.repository.delete({ expiresAt: LessThan(new Date()) });
    return { success: true };
  }
}
