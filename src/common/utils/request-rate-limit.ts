import { HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';

/** Bounded, per-process fixed windows; callers choose keys and limits. */
export class RequestRateLimit {
  private readonly windows = new Map<
    string,
    { count: number; expires: number }
  >();

  consume(key: string, limit: number, response: Response, duration = 60_000) {
    const now = Date.now();
    for (const [key, window] of this.windows)
      if (window.expires <= now) this.windows.delete(key);
    const window = this.windows.get(key) || {
      count: 0,
      expires: now + duration,
    };
    if (
      window.count >= limit ||
      (!this.windows.has(key) && this.windows.size >= 10000)
    ) {
      response.setHeader(
        'Retry-After',
        Math.max(1, Math.ceil((window.expires - now) / 1000)),
      );
      throw new HttpException(
        'Demasiadas solicitudes. Intenta mas tarde.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    window.count++;
    this.windows.set(key, window);
  }
}
