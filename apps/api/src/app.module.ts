import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller';
import { JobsController } from './jobs/jobs.controller';
import { JobsService } from './jobs/jobs.service';
import { LimitsService } from './jobs/limits.service';
import { TurnstileService } from './jobs/turnstile.service';
import { Services } from './services';

@Module({
  controllers: [HealthController, JobsController],
  providers: [Services, JobsService, LimitsService, TurnstileService],
})
export class AppModule {}
