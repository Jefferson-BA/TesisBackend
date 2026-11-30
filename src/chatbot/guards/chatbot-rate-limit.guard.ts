import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RequestRateLimit } from '../../common/utils/request-rate-limit';

@Injectable()
export class ChatbotRateLimitGuard implements CanActivate {
  private readonly limiter = new RequestRateLimit();
  canActivate(context: ExecutionContext) {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const key = request.ip || request.socket.remoteAddress || 'unknown';
    this.limiter.consume(key, 10, http.getResponse<Response>());
    return true;
  }
}
