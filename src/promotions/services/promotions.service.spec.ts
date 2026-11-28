import { BadRequestException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { Promotion } from '../entities/promotion.entity';
import { CreatePromotionDto } from '../dto/create-promotion.dto';
import { ApplyTo, DiscountType } from '../enums/promotion.enums';
import { PromotionsService } from './promotions.service';

const productId = '11111111-1111-4111-8111-111111111111';
const categoryId = '22222222-2222-4222-8222-222222222222';
const input: CreatePromotionDto = {
  title: 'Oferta',
  description: 'Descuento de prueba',
  discountType: DiscountType.PERCENTAGE,
  discountValue: 10,
  applyTo: ApplyTo.ALL,
  startDate: '2026-11-27',
  endDate: '2026-11-28',
  isActive: true,
};

describe('Promotions: persistence and validity', () => {
  function setup(existing: Partial<Promotion> = {}) {
    const query = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    const repository = {
      create: jest.fn((dto: CreatePromotionDto) => ({ ...dto })),
      save: jest.fn((promotion: Promotion) => Promise.resolve(promotion)),
      findOne: jest
        .fn<Promise<Partial<Promotion> | null>, [unknown]>()
        .mockResolvedValue({ id: 1, ...input, ...existing }),
      createQueryBuilder: jest.fn(() => query),
    };
    const service = new PromotionsService(
      repository as unknown as Repository<Promotion>,
    );
    return { service, repository, query };
  }
  afterEach(() => jest.useRealTimers());

  it('clears the previous FK and eager relation when changing to a general offer', async () => {
    const { service } = setup({
      applyTo: ApplyTo.PRODUCT,
      productId,
      product: { id: productId } as Promotion['product'],
      discountType: DiscountType.BUY_X_GET_DISCOUNT,
      minQuantity: 3,
    });
    expect(
      await service.update(1, {
        applyTo: ApplyTo.ALL,
        discountType: DiscountType.PERCENTAGE,
      }),
    ).toMatchObject({
      productId: null,
      product: null,
      categoryId: null,
      category: null,
      minQuantity: null,
    });
  });
  it('does not restore an eager relation after choosing another product', async () => {
    const { service } = setup({
      applyTo: ApplyTo.PRODUCT,
      productId,
      product: { id: productId } as Promotion['product'],
    });
    const result = await service.update(1, { productId: categoryId });
    expect(result.productId).toBe(categoryId);
    expect(result.product).toBeUndefined();
  });
  it.each([
    { applyTo: ApplyTo.PRODUCT },
    { applyTo: ApplyTo.CATEGORY },
    { discountType: DiscountType.BUY_X_GET_DISCOUNT },
    { discountValue: 101 },
    { endDate: '2026-11-26' },
  ])('rejects an inconsistent merged patch: %p', async (patch) => {
    const { service, repository } = setup();
    await expect(service.update(1, patch)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(repository.save).not.toHaveBeenCalled();
  });
  it('validates target IDs even when applyTo is omitted from PATCH', async () => {
    const { service } = setup({ applyTo: ApplyTo.PRODUCT, productId });
    await expect(
      service.update(1, { productId: 'invalid' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('accepts fixed discounts over 100 soles and persists calendar days without timezone conversion', async () => {
    const { service } = setup();
    const result = await service.create({
      ...input,
      discountType: DiscountType.FIXED_AMOUNT,
      discountValue: 150,
      startDate: '2026-11-27T23:30:00-05:00',
      endDate: '2026-11-28T23:59:59Z',
    });
    expect(result).toMatchObject({
      startDate: '2026-11-27',
      endDate: '2026-11-28',
      discountValue: 150,
    });
  });
  it('uses the same Lima day for the banner and checkout across UTC midnight', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-28T02:00:00Z'));
    const { service, repository, query } = setup();
    await service.findActive();
    expect(query.andWhere).toHaveBeenCalledWith('promotion.endDate >= :today', {
      today: '2026-11-27',
    });
    repository.findOne.mockResolvedValue(null);
    await service.findActivePromotionForProduct(productId, categoryId);
    const criteria = repository.findOne.mock.calls[0][0] as {
      where: { startDate: { value: unknown }; endDate: { value: unknown } };
    };
    expect(criteria.where.startDate.value).toBe('2026-11-27');
    expect(criteria.where.endDate.value).toBe('2026-11-27');
  });
});
