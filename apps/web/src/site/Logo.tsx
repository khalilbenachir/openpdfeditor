/* eslint-disable i18next/no-literal-string -- the brand name is not translated */

/** The Pure Fold mark and the OpenPDFEditor wordmark. */
export function LogoMark({ size = 32, animate = false }: { size?: number; animate?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="flex-none">
      <path fill="#1D5BFF" d="M18 6H36L52 22V52Q52 58 46 58H18Q12 58 12 52V12Q12 6 18 6Z" />
      <path className={animate ? 'ope-fold' : undefined} fill="#FFFFFF" d="M36 6V22H52Z" />
    </svg>
  );
}

export function Wordmark() {
  // The name always reads left to right, also on Arabic pages.
  return (
    <span dir="ltr" className="font-display font-extrabold tracking-[-0.04em]">
      Open<span className="text-brand-blue">PDF</span>Editor
    </span>
  );
}
