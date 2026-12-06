import { Module } from '@nestjs/common';
import { databaseOptions } from './common/config/database.config';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AppController } from './app.controller';
import { AppService } from './app.service';

import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { ProductsModule } from './products/products.module';
import { CategoriesModule } from './categories/categories.module';
import { CartModule } from './cart/cart.module';
import { OrdersModule } from './orders/orders.module';
import { RolesModule } from './roles/roles.module';
import { PromotionsModule } from './promotions/promotions.module';
import { ReservationsModule } from './reservations/reservations.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { ChatbotModule } from './chatbot/chatbot.module';
import { SuperadminModule } from './superadmin/superadmin.module';
import { APP_GUARD } from '@nestjs/core';
import { SettingsModule } from './settings/settings.module';
import { MaintenanceGuard } from './settings/maintenance.guard';
import { NotificationsModule } from './notifications/notifications.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: (env: Record<string, unknown>) => {
        if (
          typeof env.JWT_SECRET !== 'string' ||
          env.JWT_SECRET.trim().length < 32
        )
          throw new Error('JWT_SECRET debe contener al menos 32 caracteres');
        if (
          env.NODE_ENV === 'production' &&
          String(env.TYPEORM_SYNC).toLowerCase() === 'true'
        )
          throw new Error('TYPEORM_SYNC debe estar desactivado en producción');
        return env;
      },
    }),

    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        ...databaseOptions((key) => configService.get<string>(key)),
        autoLoadEntities: true,
        synchronize:
          !configService.get<string>('DATABASE_URL') &&
          ['localhost', '127.0.0.1', '::1'].includes(
            configService.get<string>('DB_HOST', 'localhost'),
          ) &&
          configService.get<string>('TYPEORM_SYNC', '').toLowerCase() ===
            'true',
      }),
    }),

    SettingsModule,
    NotificationsModule,
    AuthModule,
    UsersModule,
    ProductsModule,
    CategoriesModule,
    CartModule,
    OrdersModule,
    RolesModule,
    PromotionsModule,
    ReservationsModule,
    DashboardModule,
    ChatbotModule,
    SuperadminModule,
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: MaintenanceGuard }],
})
export class AppModule {}
