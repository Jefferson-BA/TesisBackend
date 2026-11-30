import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface';
import { RequestRateLimit } from '../../common/utils/request-rate-limit';

@Injectable()
export class SensitiveActionRateLimitGuard implements CanActivate {
  private readonly limiter = new RequestRateLimit();
  canActivate(context: ExecutionContext) {
    const http = context.switchToHttp();
    const request = http.getRequest<
      AuthenticatedRequest & { method: string }
    >();
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;
    // Runs after JWT and role checks. Count by authenticated identity, not headers.
    this.limiter.consume(
      'user:' + request.user.id,
      20,
      http.getResponse<Response>(),
    );
    return true;
  }
}
