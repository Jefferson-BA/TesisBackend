import { BadRequestException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { Product } from '../../products/entities/product.entity';
import { PromotionsService } from '../../promotions/services/promotions.service';
import { SettingsService } from '../../settings/settings.service';

export interface BasketItem {
  productId: string;
  quantity: number;
}

/** Una sola regla para cotizar, reservar y crear órdenes. Nunca confía en precios del cliente. */
export async function priceBasket(
  manager: EntityManager,
  items: BasketItem[],
  promotions: PromotionsService,
  settings: SettingsService,
  lockProducts = false,
) {
  if (
    !items.length ||
    items.length > 100 ||
    items.some(
      (item) =>
        !Number.isSafeInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > 2147483647,
    )
  )
    throw new BadRequestException('Cantidades inválidas');
  if (new Set(items.map((item) => item.productId)).size !== items.length)
    throw new BadRequestException('Agrupa los productos repetidos');
  const products = await manager.find(Product, {
    where: { id: In(items.map((item) => item.productId)) },
    relations: ['category'],
    ...(lockProducts
      ? { lock: { mode: 'pessimistic_write' as const, tables: ['products'] } }
      : {}),
  });
  const rows: {
    productId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }[] = [];
  let subtotalCents = 0;
  for (const item of items) {
    const product = products.find(
      (candidate) => candidate.id === item.productId,
    );
    if (!product || !product.isActive || !product.isAvailable)
      throw new BadRequestException('Producto no disponible');
    const promotion = await promotions.findActivePromotionForProduct(
      product.id,
      product.category?.id,
      manager,
    );
    const unitPrice = promotion
      ? promotions.calculateDiscountedPrice(
          Number(product.price),
          promotion,
          item.quantity,
        )
      : Number(product.price);
    const lineCents = Math.round(unitPrice * 100) * item.quantity;
    if (!Number.isSafeInteger(lineCents) || lineCents < 0)
      throw new BadRequestException('Importe inválido');
    subtotalCents += lineCents;
    rows.push({
      productId: product.id,
      name: product.name,
      quantity: item.quantity,
      unitPrice,
      lineTotal: lineCents / 100,
    });
  }
  const totals = await settings.totals(subtotalCents / 100, manager);
  // payment_attempts almacena el monto en céntimos como int32.
  if (
    !Number.isFinite(totals.total) ||
    totals.total < 0 ||
    Math.round(totals.total * 100) > 2147483647
  )
    throw new BadRequestException('El importe supera el máximo permitido');
  return {
    currency: 'PEN' as const,
    items: rows,
    ...totals,
    meetsMinimum: totals.subtotal >= totals.minimum,
  };
}
