/** Questions as native disclosures: keyboard and screen-reader friendly with no script. */
export function Faq({ items }: { items: { q: string; a: string }[] }) {
  return (
    <div className="border-t border-brand-line">
      {items.map(({ q, a }, i) => (
        <details key={q} open={i === 0} className="border-b border-brand-line">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-6 font-display text-xl font-bold transition-colors hover:text-brand-blue">
            {q}
            <span
              aria-hidden="true"
              className="ope-plus text-[28px] font-semibold text-brand-orange-strong"
            >
              +
            </span>
          </summary>
          <p className="mb-6 max-w-[720px] leading-relaxed text-brand-muted">{a}</p>
        </details>
      ))}
    </div>
  );
}
