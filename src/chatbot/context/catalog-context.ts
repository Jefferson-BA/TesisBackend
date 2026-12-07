import type { Product } from '../../products/entities/product.entity';

const MAX_CATALOG_CHARACTERS = 16_000;
const STOP_WORDS = new Set([
  'para',
  'con',
  'que',
  'una',
  'unos',
  'unas',
  'los',
  'las',
  'del',
  'por',
  'como',
  'quiero',
  'quisiera',
  'recomienda',
  'recomiendas',
  'recomendacion',
  'tengo',
  'puedes',
  'algo',
]);
const words = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .match(/[a-z0-9]+/g) ?? [];

/** Public data only. Bound input size and prioritize text matching this question. */
export function catalogContext(
  products: Product[],
  total: number,
  question: string,
) {
  const query = [
    ...new Set(
      words(question).filter(
        (word) => word.length >= 3 && !STOP_WORDS.has(word),
      ),
    ),
  ];
  const ranked = products
    .map((product, index) => {
      const name = new Set(words(product.name));
      const category = new Set(words(product.category?.name ?? ''));
      const description = new Set(words(product.description ?? ''));
      const score = query.reduce(
        (value, word) =>
          value +
          (name.has(word) ? 3 : 0) +
          (category.has(word) ? 2 : 0) +
          (description.has(word) ? 1 : 0),
        0,
      );
      const detail = product.description?.trim() ?? '';
      return {
        score,
        index,
        entry: {
          id: product.id,
          name: product.name.slice(0, 150),
          category: product.category?.name?.slice(0, 100) ?? null,
          description: detail.slice(0, 300) || null,
          descriptionTruncated: detail.length > 300,
          pricePEN: Number(product.price),
          available: product.isAvailable,
        },
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.entry.available) - Number(a.entry.available) ||
        a.index - b.index,
    );
  const items: (typeof ranked)[number]['entry'][] = [];
  let size = 2;
  for (const { entry } of ranked) {
    const length = JSON.stringify(entry).length + (items.length ? 1 : 0);
    if (size + length > MAX_CATALOG_CHARACTERS) continue;
    items.push(entry);
    size += length;
  }
  return { items, partial: total > items.length };
}
