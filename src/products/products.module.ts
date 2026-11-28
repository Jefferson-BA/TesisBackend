import { PromotionsModule } from '../promotions/promotions.module';
import { ProductQuoteController } from './controllers/product-quote.controller';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProductsService } from './services/products.service';
import { ProductsController } from './controllers/products.controller';
import { Product } from './entities/product.entity';

@Module({
  imports: [PromotionsModule, TypeOrmModule.forFeature([Product])],
  controllers: [ProductsController, ProductQuoteController],
  providers: [ProductsService],
  exports: [ProductsService], // 👈 AÑADE ESTA LÍNEA (Vital para compartirlo)
})
export class ProductsModule {}
