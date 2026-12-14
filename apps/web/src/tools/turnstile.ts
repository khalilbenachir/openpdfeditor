/**
 * Cloudflare Turnstile, only when a site key is set (NEXT_PUBLIC_TURNSTILE_SITE_KEY).
 * The widget appears only while a server job starts, and only if Cloudflare
 * wants the person to click; most of the time it stays invisible.
 */
type Turnstile = {
  render(
    el: HTMLElement,
    opts: {
      sitekey: string;
      callback: (token: string) => void;
      'error-callback': () => void;
      'expired-callback'?: () => void;
    },
  ): string;
  remove(id: string): void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading: Promise<Turnstile> | null = null;

function load(): Promise<Turnstile> {
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile'));
    s.onerror = () => {
      loading = null;
      reject(new Error('turnstile'));
    };
    document.head.append(s);
  });
  return loading;
}

export async function getTurnstileToken(): Promise<string | undefined> {
  if (!SITE_KEY) return undefined;
  const ts = await load();
  const box = document.createElement('div');
  box.className = 'fixed bottom-4 end-4 z-50';
  document.body.append(box);
  try {
    return await new Promise<string>((resolve, reject) => {
      const id = ts.render(box, {
        sitekey: SITE_KEY,
        callback: (token) => {
          resolve(token);
          ts.remove(id);
        },
        'error-callback': () => reject(new Error('turnstile')),
      });
    });
  } finally {
    box.remove();
  }
}
