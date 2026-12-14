import './instrument';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { productionProblems } from './production';
import { Services } from './services';
import { setupApp } from './setup';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_UNSAFE_CONFIG !== '1') {
    const s = app.get(Services);
    const problems = productionProblems(s.config, s.accountsConfig);
    if (problems.length) {
      console.error(`Refusing to start in production:\n- ${problems.join('\n- ')}`);
      process.exit(1);
    }
  }
  await setupApp(app, { prepare: process.env.MIGRATE !== '0' });
  await app.listen(process.env.PORT ?? 4000);
}

void bootstrap();
