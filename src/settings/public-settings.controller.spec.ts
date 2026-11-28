import { PublicSettingsController } from './public-settings.controller';
import { SettingsService } from './settings.service';
describe('Configuración pública', () => {
  it('expone únicamente las tres claves de contacto autorizadas', async () => {
    const get = jest.fn((key: string) =>
      Promise.resolve(
        (
          {
            SUPPORT_PHONE: '+51 987654321',
            SUPPORT_EMAIL: 'info@example.com',
            SUPPORT_ADDRESS: 'Lima',
            CULQI_SECRET_KEY: 'secreto',
          } as Record<string, string>
        )[key] || '',
      ),
    );
    const controller = new PublicSettingsController({
      get,
    } as unknown as SettingsService);
    expect(await controller.contact()).toEqual({
      phone: '+51 987654321',
      email: 'info@example.com',
      address: 'Lima',
    });
    expect(get.mock.calls.map(([key]) => key)).toEqual([
      'SUPPORT_PHONE',
      'SUPPORT_EMAIL',
      'SUPPORT_ADDRESS',
    ]);
  });
});
