import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { setupApp } from './setup';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  await setupApp(app, { prepare: process.env.MIGRATE !== '0' });
  await app.listen(process.env.PORT ?? 4000);
}

void bootstrap();
