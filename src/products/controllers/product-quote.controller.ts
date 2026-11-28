import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { priceBasket } from '../../common/pricing/basket-pricing';
import { PromotionsService } from '../../promotions/services/promotions.service';
import { SettingsService } from '../../settings/settings.service';
import { QuoteBasketDto } from '../dto/quote-basket.dto';

@Controller('products')
export class ProductQuoteController {
  constructor(
    private readonly dataSource: DataSource,
    private readonly promotions: PromotionsService,
    private readonly settings: SettingsService,
  ) {}
  @Post('quote')
  @HttpCode(200)
  quote(@Body() dto: QuoteBasketDto) {
    return priceBasket(
      this.dataSource.manager,
      dto.items,
      this.promotions,
      this.settings,
    );
  }
}
