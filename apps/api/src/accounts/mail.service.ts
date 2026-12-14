import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { Services } from '../services';

type Locale = 'en' | 'fr' | 'es' | 'pt' | 'nl' | 'ar';

/** Sign-in email in each language (machine drafts, like the site's other translations). */
const TEXT: Record<Locale, { subject: string; intro: string; button: string; ignore: string }> = {
  en: {
    subject: 'Your OpenPDFEditor sign-in link',
    intro: 'Click the button to sign in. The link works once, for 15 minutes.',
    button: 'Sign in',
    ignore: 'If you did not ask for this, you can ignore this email.',
  },
  fr: {
    subject: 'Votre lien de connexion OpenPDFEditor',
    intro:
      'Cliquez sur le bouton pour vous connecter. Le lien fonctionne une fois, pendant 15 minutes.',
    button: 'Se connecter',
    ignore: "Si vous n'avez rien demandé, ignorez cet e-mail.",
  },
  es: {
    subject: 'Tu enlace para iniciar sesión en OpenPDFEditor',
    intro:
      'Haz clic en el botón para iniciar sesión. El enlace funciona una vez, durante 15 minutos.',
    button: 'Iniciar sesión',
    ignore: 'Si no lo pediste, puedes ignorar este correo.',
  },
  pt: {
    subject: 'Seu link de acesso ao OpenPDFEditor',
    intro: 'Clique no botão para entrar. O link funciona uma vez, durante 15 minutos.',
    button: 'Entrar',
    ignore: 'Se você não pediu isto, pode ignorar este e-mail.',
  },
  nl: {
    subject: 'Je inloglink voor OpenPDFEditor',
    intro: 'Klik op de knop om in te loggen. De link werkt één keer, 15 minuten lang.',
    button: 'Inloggen',
    ignore: 'Heb je dit niet aangevraagd? Dan kun je deze e-mail negeren.',
  },
  ar: {
    subject: 'رابط تسجيل الدخول إلى OpenPDFEditor',
    intro: 'انقر على الزر لتسجيل الدخول. يعمل الرابط مرة واحدة لمدة 15 دقيقة.',
    button: 'تسجيل الدخول',
    ignore: 'إذا لم تطلب ذلك، يمكنك تجاهل هذه الرسالة.',
  },
};

export type SentMail = { to: string; subject: string; text: string; link: string; at: string };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly log = new Logger('Mail');
  private transport?: Transporter;
  /** Last emails, for GET /auth/dev/outbox (only when DEV_OUTBOX is on). */
  readonly outbox: SentMail[] = [];

  constructor(private readonly s: Services) {}

  async sendSignIn(to: string, link: string, locale: Locale) {
    const t = TEXT[locale] ?? TEXT.en;
    const dir = locale === 'ar' ? 'rtl' : 'ltr';
    const text = `${t.intro}\n\n${link}\n\n${t.ignore}`;
    const html = `<!doctype html><html lang="${locale}" dir="${dir}"><body style="font-family:system-ui,sans-serif;color:#0B1B3F;padding:24px">
<p style="font-size:16px">${esc(t.intro)}</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#1546D6;color:#fff;padding:12px 22px;border-radius:8px;font-weight:700;text-decoration:none">${esc(t.button)}</a></p>
<p style="font-size:13px;color:#555">${esc(t.ignore)}</p></body></html>`;
    const mail = { to, subject: t.subject, text, link, at: new Date().toISOString() };
    const cfg = this.s.accountsConfig;
    if (cfg.devOutbox) {
      this.outbox.push(mail);
      if (this.outbox.length > 50) this.outbox.shift();
    }
    if (!cfg.smtpUrl) {
      this.log.log(`Sign-in email for ${to}: ${link}`);
      return;
    }
    this.transport ??= createTransport(cfg.smtpUrl);
    await this.transport.sendMail({ from: cfg.mailFrom, to, subject: t.subject, text, html });
  }

  onModuleDestroy() {
    this.transport?.close();
  }
}
