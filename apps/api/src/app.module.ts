import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { SentryGlobalFilter, SentryModule } from '@sentry/nestjs/setup';
import { AccountController } from './accounts/account.controller';
import { AuthController } from './accounts/auth.controller';
import { AuthService } from './accounts/auth.service';
import { EntitlementsService } from './accounts/entitlements.service';
import { GoogleService } from './accounts/google.service';
import { MailService } from './accounts/mail.service';
import { SettingsService } from './accounts/settings.service';
import { BillingController } from './billing/billing.controller';
import { BillingService } from './billing/billing.service';
import { HealthController } from './health/health.controller';
import { JobsController } from './jobs/jobs.controller';
import { JobsService } from './jobs/jobs.service';
import { LimitsService } from './jobs/limits.service';
import { TurnstileService } from './jobs/turnstile.service';
import { MetricsService } from './metrics';
import { Services } from './services';

@Module({
  imports: [SentryModule.forRoot()],
  controllers: [
    HealthController,
    JobsController,
    AuthController,
    AccountController,
    BillingController,
  ],
  providers: [
    Services,
    JobsService,
    LimitsService,
    TurnstileService,
    AuthService,
    MailService,
    GoogleService,
    SettingsService,
    EntitlementsService,
    BillingService,
    MetricsService,
    // Reports errors that are not deliberate HTTP refusals (when SENTRY_DSN is set).
    // Nest logs a harmless warning about this class's missing metadata; its
    // adapter comes from property injection, which a factory would skip.
    { provide: APP_FILTER, useClass: SentryGlobalFilter },
  ],
})
export class AppModule {}
