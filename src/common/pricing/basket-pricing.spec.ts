import { EntityManager } from 'typeorm';
import { priceBasket } from './basket-pricing';
import { PromotionsService } from '../../promotions/services/promotions.service';
import { SettingsService } from '../../settings/settings.service';
import { ConfigService } from '@nestjs/config';

describe('Cotización compartida', () => {
  const product = {
    id: 'p1',
    name: 'Menú',
    price: 50,
    isActive: true,
    isAvailable: true,
    category: { id: 'c1' },
  };
  function setup() {
    const manager = {
      find: jest.fn().mockResolvedValue([product]),
      getRepository: jest
        .fn()
        .mockReturnValue({ findOneBy: jest.fn().mockResolvedValue(null) }),
    };
    const settings = new SettingsService(
      { findOneBy: jest.fn().mockResolvedValue(null) } as never,
      new ConfigService({
        TAX_RATE: '0.18',
        DELIVERY_FEE: '5',
        MIN_ORDER_AMOUNT: '10',
      }),
    );
    const promotions = {
      findActivePromotionForProduct: jest.fn().mockResolvedValue(null),
      calculateDiscountedPrice: jest.fn().mockReturnValue(40),
    };
    const quote = (items = [{ productId: 'p1', quantity: 2 }], lock = false) =>
      priceBasket(
        manager as unknown as EntityManager,
        items,
        promotions as unknown as PromotionsService,
        settings,
        lock,
      );
    return { manager, promotions, quote };
  }
  it('calcula importes desde el catálogo y la configuración del servidor', async () => {
    const { quote } = setup();
    expect(await quote()).toMatchObject({
      currency: 'PEN',
      subtotal: 100,
      tax: 18,
      delivery: 5,
      minimum: 10,
      total: 123,
      meetsMinimum: true,
    });
  });
  it('aplica descuentos antes de calcular los impuestos', async () => {
    const { quote, promotions } = setup();
    promotions.findActivePromotionForProduct.mockResolvedValue({
      id: 1,
    } as never);
    expect(await quote()).toMatchObject({
      subtotal: 80,
      tax: 14.4,
      total: 99.4,
    });
  });
  it('informa el mínimo sin crear registros ni órdenes', async () => {
    const { quote, manager } = setup();
    manager.find.mockResolvedValue([{ ...product, price: 2 }]);
    expect(await quote([{ productId: 'p1', quantity: 1 }])).toMatchObject({
      subtotal: 2,
      meetsMinimum: false,
    });
  });
  it('mantiene el bloqueo de productos al crear órdenes', async () => {
    const { quote, manager } = setup();
    await quote(undefined, true);
    expect(manager.find).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        lock: { mode: 'pessimistic_write', tables: ['products'] },
      }),
    );
  });
  it.each(
    [
      [],
      [{ productId: 'p1', quantity: 0 }],
      [{ productId: 'p1', quantity: 1.5 }],
      [
        { productId: 'p1', quantity: 1 },
        { productId: 'p1', quantity: 1 },
      ],
    ].map((items) => ({ items })),
  )(
    'rechaza un carrito inválido antes de consultar precios',
    async ({ items }) => {
      const { quote, manager } = setup();
      await expect(quote(items)).rejects.toThrow();
      expect(manager.find).not.toHaveBeenCalled();
    },
  );
  it('rechaza productos no disponibles e importes superiores al límite financiero', async () => {
    const { quote, manager } = setup();
    manager.find.mockResolvedValueOnce([{ ...product, isAvailable: false }]);
    await expect(quote()).rejects.toThrow('Producto no disponible');
    await expect(
      quote([{ productId: 'p1', quantity: 2147483647 }]),
    ).rejects.toThrow('máximo');
  });
});
