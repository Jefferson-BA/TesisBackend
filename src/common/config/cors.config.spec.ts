import { createCorsOptions } from './cors.config';

describe('Frontend CORS configuration', () => {
  it('allows both local frontend hostnames by default', () => {
    expect(createCorsOptions().origin).toEqual(
      expect.arrayContaining([
        'http://localhost:4321',
        'http://127.0.0.1:4321',
      ]),
    );
  });
  it('uses the configured deployment origins without adding other domains', () => {
    expect(
      createCorsOptions(
        ' https://shop.example.com,https://preview.example.com ',
      ).origin,
    ).toEqual(['https://shop.example.com', 'https://preview.example.com']);
  });
  it.each([
    '*',
    'https://shop.example.com/admin',
    'ftp://example.com',
    'https://user:password@example.com',
  ])('rejects invalid origin %s', (value) => {
    expect(() => createCorsOptions(value)).toThrow();
  });
});
