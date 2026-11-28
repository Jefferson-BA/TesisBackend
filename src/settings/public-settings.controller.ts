import { Controller, Get } from '@nestjs/common';
import { SettingsService } from './settings.service';

@Controller('settings')
export class PublicSettingsController {
  constructor(private readonly settings: SettingsService) {}
  @Get('public')
  async contact() {
    // Lista explícita: nunca serializar el repositorio de configuración ni secretos.
    const [phone, email, address] = await Promise.all([
      this.settings.get('SUPPORT_PHONE'),
      this.settings.get('SUPPORT_EMAIL'),
      this.settings.get('SUPPORT_ADDRESS'),
    ]);
    return {
      phone: phone.trim(),
      email: email.trim(),
      address: address.trim(),
    };
  }
}
