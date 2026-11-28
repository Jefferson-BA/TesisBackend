import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  LessThanOrEqual,
  MoreThanOrEqual,
  Repository,
  EntityManager,
} from 'typeorm';
import { Promotion } from '../entities/promotion.entity';
import { CreatePromotionDto } from '../dto/create-promotion.dto';
import { UpdatePromotionDto } from '../dto/update-promotion.dto';
import { DiscountType, ApplyTo } from '../enums/promotion.enums';
import { todayInLima } from '../../common/utils/business-date.util';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

@Injectable()
export class PromotionsService {
  constructor(
    @InjectRepository(Promotion)
    private readonly promotionRepository: Repository<Promotion>,
  ) {}

  // ── CRUD ──────────────────────────────────────────────────────────────────

  async create(createDto: CreatePromotionDto): Promise<Promotion> {
    const promotion = this.promotionRepository.create(createDto);
    this.validateAndNormalize(promotion);
    return await this.promotionRepository.save(promotion);
  }

  private validateAndNormalize(promotion: Promotion) {
    if (
      validateSync(plainToInstance(CreatePromotionDto, promotion)).length ||
      (promotion.isActive !== undefined &&
        typeof promotion.isActive !== 'boolean')
    )
      throw new BadRequestException('Los datos de la promocion son invalidos');
    const start = promotion.startDate.slice(0, 10);
    const end = promotion.endDate.slice(0, 10);
    if (start > end)
      throw new BadRequestException(
        'El rango de fechas de la promocion es invalido',
      );
    promotion.startDate = start;
    promotion.endDate = end;
    const value = Number(promotion.discountValue);
    if (
      !Number.isFinite(value) ||
      value <= 0 ||
      (promotion.discountType !== DiscountType.FIXED_AMOUNT && value > 100)
    )
      throw new BadRequestException(
        'El descuento porcentual debe ser mayor a 0 y no superar 100',
      );
    if (promotion.discountType === DiscountType.BUY_X_GET_DISCOUNT) {
      if (
        !Number.isInteger(promotion.minQuantity) ||
        Number(promotion.minQuantity) < 2
      )
        throw new BadRequestException(
          'La promocion requiere una cantidad minima de 2 o mas',
        );
    } else promotion.minQuantity = null;

    if (promotion.applyTo === ApplyTo.PRODUCT && !promotion.productId)
      throw new BadRequestException('Selecciona el producto de la promocion');
    if (promotion.applyTo === ApplyTo.CATEGORY && !promotion.categoryId)
      throw new BadRequestException('Selecciona la categoria de la promocion');

    // Clear both the FK and the eager relation so save cannot restore the old target.
    if (promotion.applyTo !== ApplyTo.PRODUCT) {
      promotion.productId = null;
      promotion.product = null;
    } else promotion.product = undefined;
    if (promotion.applyTo !== ApplyTo.CATEGORY) {
      promotion.categoryId = null;
      promotion.category = null;
    } else promotion.category = undefined;
  }

  /** Lista TODAS las promociones (panel de admin) */
  async findAll(): Promise<Promotion[]> {
    return await this.promotionRepository.find({
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Lista solo las promociones activas Y vigentes (para el frontend público).
   * Una promo es vigente si: isActive=true Y hoy está entre startDate y endDate.
   */
  async findActive(): Promise<Promotion[]> {
    const todayStr = todayInLima();

    return await this.promotionRepository
      .createQueryBuilder('promotion')
      .leftJoinAndSelect('promotion.product', 'product')
      .leftJoinAndSelect('promotion.category', 'category')
      .where('promotion.isActive = :isActive', { isActive: true })
      .andWhere('promotion.startDate <= :today', { today: todayStr })
      .andWhere('promotion.endDate >= :today', { today: todayStr })
      .orderBy('promotion.startDate', 'ASC')
      .getMany();
  }

  async findOne(id: number): Promise<Promotion> {
    const promotion = await this.promotionRepository.findOne({ where: { id } });
    if (!promotion) {
      throw new NotFoundException(`La promoción con ID #${id} no existe`);
    }
    return promotion;
  }

  async update(id: number, updateDto: UpdatePromotionDto): Promise<Promotion> {
    const promotion = await this.findOne(id);
    Object.assign(promotion, updateDto);
    this.validateAndNormalize(promotion);
    return await this.promotionRepository.save(promotion);
  }

  async remove(id: number): Promise<{ message: string }> {
    const promotion = await this.findOne(id);
    await this.promotionRepository.remove(promotion);
    return { message: `Promoción #${id} eliminada correctamente` };
  }

  // ── Lógica de descuento ───────────────────────────────────────────────────

  /**
   * Calcula el precio final de un producto dado una promoción aplicable.
   * @param originalPrice Precio original del producto
   * @param promotion     Promoción a aplicar
   * @param quantity      Cantidad de unidades que el cliente va a comprar
   * @returns             Precio unitario con descuento aplicado
   */
  calculateDiscountedPrice(
    originalPrice: number,
    promotion: Promotion,
    quantity: number = 1,
  ): number {
    const { discountType, discountValue, minQuantity } = promotion;

    switch (discountType) {
      case DiscountType.PERCENTAGE: {
        const discount = Math.min(discountValue, 100); // máximo 100%
        return +(originalPrice * (1 - discount / 100)).toFixed(2);
      }

      case DiscountType.FIXED_AMOUNT: {
        const discounted = originalPrice - discountValue;
        return +Math.max(discounted, 0).toFixed(2); // nunca negativo
      }

      case DiscountType.BUY_X_GET_DISCOUNT: {
        // Solo aplica si el cliente compra >= minQuantity unidades
        if (minQuantity && quantity >= minQuantity) {
          const discount = Math.min(discountValue, 100);
          return +(originalPrice * (1 - discount / 100)).toFixed(2);
        }
        return +originalPrice.toFixed(2); // sin descuento si no llega al mínimo
      }

      default:
        return +originalPrice.toFixed(2);
    }
  }

  /**
   * Retorna la primera promoción activa que aplique a un producto específico.
   * Prioridad: promo de producto > promo de categoría > promo general.
   * @param productId  UUID del producto
   * @param categoryId UUID de la categoría del producto
   */
  async findActivePromotionForProduct(
    productId: string,
    categoryId: string,
    manager?: EntityManager,
  ): Promise<Promotion | null> {
    const repository = manager
      ? manager.getRepository(Promotion)
      : this.promotionRepository;
    const today = todayInLima();

    const baseWhere = {
      isActive: true,
      startDate: LessThanOrEqual(today),
      endDate: MoreThanOrEqual(today),
    };

    // 1. Busca promo por producto específico
    const byProduct = await repository.findOne({
      where: { ...baseWhere, applyTo: ApplyTo.PRODUCT, productId },
      order: { id: 'ASC' },
    });
    if (byProduct) return byProduct;

    // 2. Busca promo por categoría
    const byCategory = await repository.findOne({
      where: { ...baseWhere, applyTo: ApplyTo.CATEGORY, categoryId },
      order: { id: 'ASC' },
    });
    if (byCategory) return byCategory;

    // 3. Busca promo general
    return await repository.findOne({
      where: { ...baseWhere, applyTo: ApplyTo.ALL },
      order: { id: 'ASC' },
    });
  }
}
