import { BadRequestException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { Cart } from '../entities/cart.entity';
import { CartItem } from '../entities/cart-item.entity';
import { ProductsService } from '../../products/services/products.service';
import { CartService } from './cart.service';

describe('Cart quantity and availability', () => {
  function setup(active = true, available = true, quantity = 1) {
    const product = {
      id: 'product-1',
      isActive: active,
      isAvailable: available,
    };
    const cart = { id: 1, items: [{ product, quantity }] };
    const repository = { findOne: jest.fn().mockResolvedValue(cart) };
    const items = { save: jest.fn() };
    const service = new CartService(
      repository as unknown as Repository<Cart>,
      items as unknown as Repository<CartItem>,
      {
        findOne: jest.fn().mockResolvedValue(product),
      } as unknown as ProductsService,
    );
    return { service, repository, items };
  }
  it.each([0, -1, 1.2, NaN, 2147483648])(
    'rejects invalid quantity %p without a database write',
    async (quantity) => {
      const { service, items } = setup();
      await expect(
        service.addItemToCart(7, 'product-1', quantity),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.updateItemQuantity(7, 'product-1', quantity),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(items.save).not.toHaveBeenCalled();
    },
  );
  it.each([
    [false, true],
    [true, false],
  ])(
    'rejects an inactive or unavailable product',
    async (active, available) => {
      const { service, repository } = setup(active, available);
      await expect(
        service.addItemToCart(7, 'product-1', 1),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repository.findOne).not.toHaveBeenCalled();
    },
  );
  it('does not overflow the database integer when adding to an existing item', async () => {
    const { service, items } = setup(true, true, 2147483647);
    await expect(
      service.addItemToCart(7, 'product-1', 1),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(items.save).not.toHaveBeenCalled();
  });
  it('adds a valid quantity to the current item', async () => {
    const { service, items } = setup(true, true, 2);
    await service.addItemToCart(7, 'product-1', 3);
    expect(items.save).toHaveBeenCalledWith(
      expect.objectContaining({ quantity: 5 }),
    );
  });
});
