import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RequestRateLimit } from '../../common/utils/request-rate-limit';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';

@Injectable()
export class ChatbotRateLimitGuard implements CanActivate {
  private readonly limiter = new RequestRateLimit();
  constructor(private readonly config: ConfigService) {}
  canActivate(context: ExecutionContext) {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const visitor = request.get('X-Chatbot-Visitor');
    const timestamp = request.get('X-Chatbot-Timestamp');
    const signature = request.get('X-Chatbot-Signature');
    let key = request.ip || request.socket.remoteAddress || 'unknown';
    if (visitor || timestamp || signature) {
      const secret = this.config.get<string>('CHATBOT_PROXY_SECRET');
      if (
        !secret ||
        secret.length < 32 ||
        !visitor ||
        !/^[a-f0-9-]{36}$/i.test(visitor) ||
        !timestamp ||
        !/^\d{13}$/.test(timestamp) ||
        Math.abs(Date.now() - Number(timestamp)) > 60000 ||
        !signature ||
        !/^[a-f0-9]{64}$/i.test(signature)
      )
        throw new ForbiddenException('Identidad del chatbot invalida');
      const expected = createHmac('sha256', secret)
        .update(`${visitor}:${timestamp}`)
        .digest();
      if (!timingSafeEqual(expected, Buffer.from(signature, 'hex')))
        throw new ForbiddenException('Identidad del chatbot invalida');
      key = `visitor:${visitor}`;
    }
    this.limiter.consume(key, 10, http.getResponse<Response>());
    return true;
  }
}
