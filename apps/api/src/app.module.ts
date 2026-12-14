import { Module } from '@nestjs/common';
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
import { Services } from './services';

@Module({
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
  ],
})
export class AppModule {}
