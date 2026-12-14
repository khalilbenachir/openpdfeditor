'use client';

import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useEditor } from './context';
import { fontsVersion, loadFont, originalFontCss, subscribeFonts, tracking } from './existing';
import {
  CSS_FAMILY,
  SYMBOLS,
  arrowHead,
  isChanged,
  isImageChanged,
  lineEnds,
  type Asset,
  type ExistingItem,
  type Item,
} from './model';
import { toHex } from './geometry';
import { clipPolygon } from './ExistingImages';

const urls = new WeakMap<Uint8Array, string>();
function assetUrl(asset: Asset) {
  let u = urls.get(asset.bytes);
  if (!u) {
    u = URL.createObjectURL(
      new Blob([asset.bytes as Uint8Array<ArrayBuffer>], { type: asset.mime }),
    );
    urls.set(asset.bytes, u);
  }
  return u;
}

/** Draws one item on screen exactly as it will be drawn in the PDF. Interaction is handled by the overlay. */
function ItemViewImpl({ item, scale, asset }: { item: Item; scale: number; asset?: Asset }) {
  const url = useMemo(() => (asset ? assetUrl(asset) : undefined), [asset]);

  if (item.kind === 'mark') {
    return (
      <>
        {item.quads.map((q, i) => {
          const xs = [q[0]!, q[2]!, q[4]!, q[6]!];
          const ys = [q[1]!, q[3]!, q[5]!, q[7]!];
          const x0 = Math.min(...xs);
          const y0 = Math.min(...ys);
          const w = Math.max(...xs) - x0;
          const h = Math.max(...ys) - y0;
          const color = toHex(item.color);
          const style =
            item.mark === 'highlight'
              ? {
                  top: y0 * scale,
                  height: h * scale,
                  background: color,
                  opacity: 0.4,
                  mixBlendMode: 'multiply' as const,
                }
              : item.mark === 'underline'
                ? {
                    top: (y0 + h * 0.9) * scale,
                    height: Math.max(1, h * 0.07 * scale),
                    background: color,
                  }
                : {
                    top: (y0 + h * 0.5) * scale,
                    height: Math.max(1, h * 0.07 * scale),
                    background: color,
                  };
          return (
            <div
              key={i}
              className="pointer-events-none absolute"
              style={{ left: x0 * scale, width: w * scale, ...style }}
            />
          );
        })}
      </>
    );
  }

  if (item.kind === 'existing') return <ExistingView item={item} scale={scale} />;

  const box = {
    left: item.x * scale,
    top: item.y * scale,
    width: item.w * scale,
    height: item.h * scale,
  };
  switch (item.kind) {
    case 'text':
      return (
        <div
          className="pointer-events-none absolute whitespace-pre-wrap break-words"
          dir="auto"
          style={{
            ...box,
            height: 'auto',
            minHeight: box.height,
            fontFamily: CSS_FAMILY[item.family],
            fontSize: item.size * scale,
            lineHeight: item.lineHeight,
            color: toHex(item.color),
            fontWeight: item.bold ? 700 : 400,
            fontStyle: item.italic ? 'italic' : 'normal',
            textAlign: item.align,
          }}
        >
          {item.text}
        </div>
      );
    case 'image':
      return (
        <img
          src={url}
          alt=""
          draggable={false}
          className="pointer-events-none absolute select-none"
          style={{ ...box, opacity: item.opacity, transform: `rotate(${item.rotate}deg)` }}
        />
      );
    case 'pdfImage': {
      // Unchanged images are in the page render; changed ones are drawn here instead.
      if (item.deleted || !isImageChanged(item)) return null;
      const mirrored = item.original.flipped && !item.replace;
      return (
        <img
          src={url}
          alt=""
          draggable={false}
          className="pointer-events-none absolute select-none"
          data-pdf-image={item.original.index}
          style={{
            ...box,
            transform: `rotate(${item.rotate}deg)${mirrored ? ' scaleY(-1)' : ''}`,
            clipPath: clipPolygon(item.original, mirrored),
          }}
        />
      );
    }
    case 'note':
      return (
        <svg
          className="pointer-events-none absolute overflow-visible"
          style={box}
          viewBox="0 0 20 20"
          aria-hidden="true"
        >
          <path
            d="M2 3.5A1.5 1.5 0 013.5 2h13A1.5 1.5 0 0118 3.5v9a1.5 1.5 0 01-1.5 1.5H8l-4 4v-4h-.5A1.5 1.5 0 012 12.5z"
            fill={toHex(item.color)}
            stroke="#3a3a3a"
            strokeWidth="0.8"
          />
          <path d="M5.5 6h9M5.5 9h6" stroke="#3a3a3a" strokeWidth="1" strokeLinecap="round" />
        </svg>
      );
    case 'whiteout':
      return <div className="pointer-events-none absolute bg-white" style={box} />;
    default:
      return (
        <svg
          className="pointer-events-none absolute overflow-visible"
          style={box}
          viewBox={`${item.x} ${item.y} ${Math.max(item.w, 0.01)} ${Math.max(item.h, 0.01)}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <SvgBody item={item} />
        </svg>
      );
  }
}

function SvgBody({ item }: { item: Item }) {
  const stroke = {
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    vectorEffect: 'non-scaling-stroke' as const,
  };
  if (item.kind === 'ink') {
    return (
      <>
        {item.strokes.map((s, i) => (
          <polyline
            key={i}
            points={s.map(([u, v]) => `${item.x + u * item.w},${item.y + v * item.h}`).join(' ')}
            fill="none"
            stroke={toHex(item.color)}
            strokeWidth={item.width}
            {...stroke}
            vectorEffect={undefined}
          />
        ))}
      </>
    );
  }
  if (item.kind === 'symbol') {
    if (item.symbol === 'dot') {
      const r = Math.min(item.w, item.h) * 0.3;
      return (
        <circle cx={item.x + item.w / 2} cy={item.y + item.h / 2} r={r} fill={toHex(item.color)} />
      );
    }
    return (
      <>
        {SYMBOLS[item.symbol].map((s, i) => (
          <polyline
            key={i}
            points={s.map(([u, v]) => `${item.x + u * item.w},${item.y + v * item.h}`).join(' ')}
            fill="none"
            stroke={toHex(item.color)}
            strokeWidth={Math.max(1, Math.min(item.w, item.h) * 0.12)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </>
    );
  }
  if (item.kind === 'shape') {
    const common = {
      stroke: item.width > 0 ? toHex(item.stroke) : 'none',
      strokeWidth: item.width,
      strokeLinecap: 'round' as const,
      strokeLinejoin: 'round' as const,
    };
    if (item.shape === 'rect')
      return (
        <rect
          x={item.x}
          y={item.y}
          width={item.w}
          height={item.h}
          fill={item.fill ? toHex(item.fill) : 'none'}
          {...common}
        />
      );
    if (item.shape === 'ellipse')
      return (
        <ellipse
          cx={item.x + item.w / 2}
          cy={item.y + item.h / 2}
          rx={item.w / 2}
          ry={item.h / 2}
          fill={item.fill ? toHex(item.fill) : 'none'}
          {...common}
        />
      );
    const [a, b] = lineEnds(item);
    const head = item.shape === 'arrow' ? arrowHead(a, b, item.width) : null;
    return (
      <>
        <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} {...common} />
        {head && (
          <polyline
            points={`${head[0].join(',')} ${b.join(',')} ${head[1].join(',')}`}
            fill="none"
            {...common}
          />
        )}
      </>
    );
  }
  return null;
}

export const ItemView = memo(ItemViewImpl);

/** Changed existing text: the old glyphs covered with the background, the new text on top. */
function ExistingView({ item, scale }: { item: ExistingItem; scale: number }) {
  const api = useEditor();
  useSyncExternalStore(subscribeFonts, fontsVersion, fontsVersion);
  const o = item.original;
  const source = api.doc.pages.find((p) => p.key === item.page)?.source ?? null;
  useEffect(() => {
    if (source !== null) void loadFont(api.engine, source, o.font);
  }, [api.engine, source, o.font]);

  // A single line stays on one line and shrinks to fit its box, as it will in the PDF.
  const single = o.lines === 1 && !item.text.includes('\n');
  const grows = single && o.align === 'start';
  const ref = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState(1);
  const fontCss = originalFontCss(o.font);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!single || grows || !el) return setFit(1);
    const natural = el.scrollWidth / fit;
    const box = item.w * scale;
    setFit(natural > box ? Math.max(0.5, box / natural) : 1);
  }, [single, grows, item.text, item.size, item.w, scale, fontCss.fontFamily]);

  if (!isChanged(item)) return null;
  return (
    <>
      {o.quads.map((q, i) => {
        const xs = [q[0]!, q[2]!, q[4]!, q[6]!];
        const ys = [q[1]!, q[3]!, q[5]!, q[7]!];
        const x0 = Math.min(...xs) - 1;
        const y0 = Math.min(...ys) - 0.5;
        return (
          <div
            key={i}
            className="pointer-events-none absolute"
            style={{
              left: x0 * scale,
              top: y0 * scale,
              width: (Math.max(...xs) + 1 - x0) * scale,
              height: (Math.max(...ys) + 0.5 - y0) * scale,
              background: toHex(item.background),
            }}
          />
        );
      })}
      {!item.deleted && (
        <div
          className={`pointer-events-none absolute ${single ? 'flex whitespace-pre' : 'whitespace-pre-wrap break-words'}`}
          dir={o.rtl ? 'rtl' : 'auto'}
          data-existing-text={item.id}
          style={{
            left: item.x * scale,
            top: item.y * scale,
            width: item.w * scale,
            ...fontCss,
            fontSize: item.size * scale * fit,
            letterSpacing: tracking(o, fontCss) * (item.size / o.size) * scale * fit,
            lineHeight: single ? `${o.lineHeight * item.size * scale}px` : o.lineHeight,
            color: toHex(item.color),
            textAlign: o.align,
            justifyContent:
              o.align === 'center' ? 'center' : o.align === 'end' ? 'flex-end' : 'flex-start',
          }}
        >
          {single ? (
            <span ref={ref} className="shrink-0">
              {item.text}
            </span>
          ) : (
            item.text
          )}
        </div>
      )}
    </>
  );
}
