import { HttpException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import type { App } from 'supertest/types';
import { ChatbotController } from '../src/chatbot/controllers/chatbot.controller';
import { ChatbotService } from '../src/chatbot/services/chatbot.service';
import { createValidationPipe } from '../src/common/pipes/validation.pipe';

describe('Chatbot progressive response over HTTP', () => {
  let app: INestApplication<App>;
  let url: string;
  const chatbot = {
    stream: jest.fn<AsyncGenerator<string>, [string, AbortSignal]>(),
    ask: jest.fn().mockResolvedValue({ reply: 'Hola' }),
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ChatbotController],
      providers: [
        { provide: ChatbotService, useValue: chatbot },
        { provide: ConfigService, useValue: new ConfigService() },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    app.useGlobalPipes(createValidationPipe());
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  });
  beforeEach(() => jest.clearAllMocks());
  afterAll(async () => {
    await app.close();
  });
  const ask = (body: unknown = { message: 'Hola' }, signal?: AbortSignal) =>
    fetch(`${url}/chatbot/ask/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });

  it('delivers the first fragment before generation finishes and then sends done', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    chatbot.stream.mockImplementation(async function* () {
      yield 'Hola';
      await gate;
      yield ' mundo';
    });
    const response = await ask();
    try {
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain(
        'text/event-stream',
      );
      expect(response.headers.get('x-accel-buffering')).toBe('no');
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let text = '';
      while (!text.includes('\n\n'))
        text += decoder.decode((await reader.read()).value, { stream: true });
      expect(text).toContain('event: delta\ndata: {"text":"Hola"}');
      expect(text).not.toContain('event: done');
      release();
      while (true) {
        const next = await reader.read();
        if (next.done) break;
        text += decoder.decode(next.value, { stream: true });
      }
      expect(text).toContain('{"text":" mundo"}');
      expect(text).toContain('event: done\ndata: {}');
    } finally {
      release();
    }
  });

  it('returns a normal HTTP 429 if the provider fails before any visible token', async () => {
    chatbot.stream.mockImplementation(async function* () {
      yield await Promise.reject(
        new HttpException(
          {
            statusCode: 429,
            code: 'AI_PROVIDER_RATE_LIMIT',
            message: 'Limite del proveedor',
          },
          429,
        ),
      );
    });
    const response = await ask();
    expect(response.status).toBe(429);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toMatchObject({
      code: 'AI_PROVIDER_RATE_LIMIT',
    });
  });

  it('reports sanitized errors in the stream after a partial answer and does not send done', async () => {
    chatbot.stream.mockImplementation(async function* () {
      yield await Promise.resolve('Inicio');
      throw new Error('private-key-secret');
    });
    const response = await ask();
    const text = await response.text();
    expect(text).toContain('event: error');
    expect(text).toContain('AI_UNAVAILABLE');
    expect(text).not.toContain('private-key-secret');
    expect(text).not.toContain('event: done');
  });

  it('aborts provider work when the client disconnects', async () => {
    let finished!: () => void;
    const stopped = new Promise<void>((resolve) => {
      finished = resolve;
    });
    chatbot.stream.mockImplementation(async function* (_message, signal) {
      try {
        yield 'Hola';
        await new Promise<void>((resolve) => {
          signal.addEventListener('abort', () => resolve(), { once: true });
        });
      } finally {
        finished();
      }
    });
    const abort = new AbortController();
    const response = await ask({ message: 'Hola' }, abort.signal);
    await response.body!.getReader().read();
    abort.abort();
    await stopped;
    expect(chatbot.stream.mock.calls[0][1].aborted).toBe(true);
  });

  it('validates streaming input and preserves the original JSON endpoint', async () => {
    const invalid = await ask({ message: 'Hola', model: 'client-model' });
    expect(invalid.status).toBe(400);
    expect(chatbot.stream).not.toHaveBeenCalled();
    const original = await fetch(`${url}/chatbot/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hola' }),
    });
    expect(original.status).toBe(201);
    expect(await original.json()).toEqual({ reply: 'Hola' });
  });
});
