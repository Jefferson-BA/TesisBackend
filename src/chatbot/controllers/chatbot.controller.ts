import { ChatbotRateLimitGuard } from '../guards/chatbot-rate-limit.guard';
import { Controller, Get, Post, Body, UseGuards, Res } from '@nestjs/common';
import type { Response } from 'express';
import { once } from 'node:events';
import { chatbotError } from '../utils/chatbot-error';
import { ChatbotService } from '../services/chatbot.service';
import { AskChatbotDto } from '../dto/ask-chatbot.dto';
import { ApiTags, ApiOperation } from '@nestjs/swagger';

@ApiTags('Chatbot') // Para que aparezca bonito en tu Swagger
@Controller('chatbot')
export class ChatbotController {
  constructor(private readonly chatbotService: ChatbotService) {}

  @Get('status')
  status() {
    return this.chatbotService.status();
  }

  @Post('ask')
  @UseGuards(ChatbotRateLimitGuard)
  @ApiOperation({ summary: 'Enviar una pregunta al Asistente IA' })
  async askQuestion(@Body() askChatbotDto: AskChatbotDto) {
    return this.chatbotService.ask(askChatbotDto.message);
  }

  @Post('ask/stream')
  @UseGuards(ChatbotRateLimitGuard)
  async stream(@Body() dto: AskChatbotDto, @Res() response: Response) {
    const abort = new AbortController();
    const close = () => abort.abort();
    response.once('close', close);
    const iterator = this.chatbotService.stream(dto.message, abort.signal);
    const write = async (event: string, data: unknown) => {
      if (abort.signal.aborted) return;
      if (!response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        await once(response, 'drain', { signal: abort.signal });
    };
    try {
      // Keep provider failures as regular HTTP errors before streaming starts.
      let next = await iterator.next();
      if (abort.signal.aborted) return;
      response.status(200).set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no',
      });
      response.flushHeaders();
      while (!next.done && !abort.signal.aborted) {
        await write('delta', { text: next.value });
        next = await iterator.next();
      }
      if (!abort.signal.aborted) await write('done', {});
    } catch (error) {
      if (abort.signal.aborted) return;
      const safe = chatbotError(error);
      if (!response.headersSent) throw safe;
      await write('error', safe.getResponse());
    } finally {
      abort.abort();
      await iterator.return(undefined);
      response.off('close', close);
      if (response.headersSent && !response.writableEnded) response.end();
    }
  }
}
