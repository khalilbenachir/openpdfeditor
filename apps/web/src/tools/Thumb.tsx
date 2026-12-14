'use client';

import { useEffect, useRef, useState } from 'react';
import type { ToolsClient } from './client';

/** A page picture, drawn by the worker when it scrolls into view. */
export function Thumb({
  client,
  fileKey,
  page,
  max,
  rotate = 0,
}: {
  client: ToolsClient;
  fileKey: string;
  page: number;
  max: number;
  rotate?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let gone = false;
    let made: string | null = null;
    void client
      .call('thumbnail', fileKey, page, max * 2)
      .then((t) => {
        if (gone || !t) return;
        made = URL.createObjectURL(
          new Blob([t.png as Uint8Array<ArrayBuffer>], { type: 'image/png' }),
        );
        setUrl(made);
      })
      .catch(() => {});
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [visible, client, fileKey, page, max]);

  return (
    <div
      ref={ref}
      className="flex items-center justify-center"
      style={{ width: max, height: max }}
      data-rendered={url ? 'true' : 'false'}
    >
      {url && (
        <img
          src={url}
          alt=""
          className="max-h-full max-w-full shadow-sm ring-1 ring-black/10 transition-transform"
          style={{ transform: rotate ? `rotate(${rotate}deg)` : undefined }}
        />
      )}
    </div>
  );
}
