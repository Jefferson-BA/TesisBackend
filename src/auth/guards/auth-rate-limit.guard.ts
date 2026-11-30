import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { RequestRateLimit } from '../../common/utils/request-rate-limit';

@Injectable()
export class AuthRateLimitGuard implements CanActivate {
  private readonly limiter = new RequestRateLimit();
  canActivate(context: ExecutionContext) {
    const http = context.switchToHttp();
    const request =
      http.getRequest<Request<unknown, unknown, { email?: unknown }>>();
    const response = http.getResponse<Response>();
    const ip = request.ip || request.socket.remoteAddress || 'unknown';
    // Astro is a server-side proxy: never trust an arbitrary X-Forwarded-For header.
    this.limiter.consume(`ip:${ip}`, 300, response);
    const email =
      typeof request.body?.email === 'string'
        ? request.body.email.trim().toLowerCase()
        : '';
    if (email) {
      const account = createHash('sha256').update(email).digest('hex');
      this.limiter.consume(`account:${account}`, 20, response);
    }
    return true;
  }
}
