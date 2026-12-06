import { ChatbotRateLimitGuard } from './guards/chatbot-rate-limit.guard';
import { Module } from '@nestjs/common';
import { ChatbotController } from './controllers/chatbot.controller';
import { ChatbotService } from './services/chatbot.service';
import { ProductsModule } from '../products/products.module'; // 👈 Importa esto
import { PromotionsModule } from '../promotions/promotions.module';
import { ChatbotModelPolicyService } from './services/chatbot-model-policy.service';

@Module({
  imports: [ProductsModule, PromotionsModule],
  controllers: [ChatbotController],
  providers: [ChatbotService, ChatbotRateLimitGuard, ChatbotModelPolicyService],
})
export class ChatbotModule {}
