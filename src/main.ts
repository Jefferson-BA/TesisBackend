import { NestFactory, Reflector } from '@nestjs/core';
import { ClassSerializerInterceptor } from '@nestjs/common';
import { createValidationPipe } from './common/pipes/validation.pipe';
import { createCorsOptions } from './common/config/cors.config';
import { ConfigService } from '@nestjs/config';

import { AppModule } from './app.module';
import { SensitiveDataInterceptor } from './common/interceptors/sensitive-data.interceptor';

import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const env = app.get(ConfigService);
  app.enableCors(createCorsOptions(env.get<string>('CORS_ORIGINS')));

  // ✅ Validaciones globales
  app.useGlobalPipes(createValidationPipe());

  // ✅ Interceptor global
  app.useGlobalInterceptors(
    new SensitiveDataInterceptor(),
    new ClassSerializerInterceptor(app.get(Reflector)),
  );

  // ✅ Configuración de Swagger
  const config = new DocumentBuilder()
    .setTitle('Mi API')
    .setDescription('Documentación de la API')
    .setVersion('1.0')
    .addBearerAuth() // 👈 para JWT/Auth
    .build();

  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup('api', app, document);

  // ✅ Puerto dinámico para producción en Render
  const port = process.env.PORT || 3000;
  await app.listen(port);

  console.log(`🚀 Servidor corriendo en el puerto: ${port}`);
  console.log(`📚 Swagger disponible en: /api`);
}

bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Error de inicio');
  process.exitCode = 1;
});
