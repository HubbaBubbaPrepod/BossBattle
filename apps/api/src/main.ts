import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.enableCors({
    credentials: true,
    origin: process.env.REALTIME_ALLOWED_ORIGINS?.split(',') ?? [
      'http://localhost:3000',
      'http://127.0.0.1:3000',
    ],
  });
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3001);
}
await bootstrap();
