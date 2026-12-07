import { catalogContext } from './catalog-context';
import { Product } from '../../products/entities/product.entity';
import { Category } from '../../categories/entities/category.entity';

const product = (
  id: string,
  name: string,
  description = '',
  available = true,
) =>
  Object.assign(new Product(), {
    id,
    name,
    description,
    price: 25,
    isAvailable: available,
    category: Object.assign(new Category(), { name: 'Parrillas' }),
  });

describe('Public recommendation context', () => {
  it('includes useful public descriptions and categories without serializing arbitrary data', () => {
    const item = Object.assign(
      product('one', 'Pollo', 'Preparado a la parrilla'),
      {
        privateToken: 'never-send-private-token',
        imageUrl: 'https://example.test/image?secret=never-send-url',
      },
    );
    const context = catalogContext([item], 1, 'Recomienda pollo');
    expect(context.items[0]).toMatchObject({
      name: 'Pollo',
      category: 'Parrillas',
      description: 'Preparado a la parrilla',
      pricePEN: 25,
    });
    expect(JSON.stringify(context)).not.toContain('never-send');
    expect(context.partial).toBe(false);
  });

  it('prioritizes matching product words including accents over unrelated entries', () => {
    const context = catalogContext(
      [product('one', 'Ensalada'), product('two', 'Menú de pollo')],
      2,
      'Quisiera un menu',
    );
    expect(context.items[0].id).toBe('two');
  });

  it('prioritizes available options on equal relevance and retains unavailable products as facts', () => {
    const context = catalogContext(
      [product('one', 'Pollo uno', '', false), product('two', 'Pollo dos')],
      2,
      'pollo',
    );
    expect(context.items.map((item) => item.id)).toEqual(['two', 'one']);
    expect(context.items[1].available).toBe(false);
  });

  it('marks truncated descriptions so omitted features cannot be treated as absent', () => {
    const context = catalogContext(
      [product('one', 'Pollo', 'A'.repeat(1000))],
      1,
      'pollo',
    );
    expect(context.items[0].description).toHaveLength(300);
    expect(context.items[0].descriptionTruncated).toBe(true);
  });

  it('bounds the full catalog payload and marks a reduced selection as partial', () => {
    const products = Array.from({ length: 100 }, (_, index) =>
      product(
        String(index),
        `Producto ${index} ${'N'.repeat(130)}`,
        'D'.repeat(1000),
      ),
    );
    const context = catalogContext(products, 100, 'productos');
    expect(JSON.stringify(context.items).length).toBeLessThanOrEqual(16000);
    expect(context.items.length).toBeLessThan(100);
    expect(context.partial).toBe(true);
  });

  it('distinguishes an empty catalog from an incomplete sample', () => {
    expect(catalogContext([], 0, 'menu')).toEqual({
      items: [],
      partial: false,
    });
    expect(
      catalogContext([product('one', 'Pollo')], 200, 'pollo').partial,
    ).toBe(true);
  });
});
