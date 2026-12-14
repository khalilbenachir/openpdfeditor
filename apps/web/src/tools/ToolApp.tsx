'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type DragEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@ope/ui';
import { SERVER_TOOLS } from '@ope/jobs';
import { ToolError, ToolsClient, type ToolErrorCode, type ToolRunner } from './client';
import {
  bundle,
  formatBytes,
  isImage,
  isPdf,
  isWord,
  newId,
  saveFile,
  toPdfImage,
  type Output,
  type ToolFile,
} from './files';
import { isDenial } from '@ope/billing';
import { usePaywall } from '@/account/Paywall';
import { SaveToFiles } from '@/account/SaveToFiles';
import { RemoteToolsClient, type ServerProgress } from './server';
import { Thumb } from './Thumb';

export type ToolId =
  | 'merge'
  | 'split'
  | 'organize'
  | 'compress'
  | 'protect'
  | 'unlock'
  | 'pdfToJpg'
  | 'jpgToPdf'
  | 'wordToPdf';

export type ToolResult = {
  outputs: Output[];
  /** Name of the ZIP when there are several outputs. */
  zipName: string;
  /** Extra line under the result title (already translated). */
  summary?: string;
};

export type OptionsProps<O> = {
  options: O;
  setOptions: (o: O) => void;
  files: ToolFile[];
  client: ToolsClient;
};

export type ToolDef<O> = {
  id: ToolId;
  accept: 'pdf' | 'image' | 'word';
  multiple: boolean;
  /** Files needed before the tool can run (default 1). */
  minFiles?: number;
  /**
   * Largest file (bytes) handled on the device. Larger files go to the server
   * (up to the server's limit), which runs the same pdf-ops call.
   */
  maxBytes: number;
  /** "always": a server tool (Word to PDF); `maxBytes` is then the server's limit. */
  server?: 'always';
  initial: O;
  /** The options panel. */
  Options?: ComponentType<OptionsProps<O>>;
  /** Replaces the file list (Organize shows the pages instead). */
  Workspace?: ComponentType<OptionsProps<O>>;
  /** A message key under `tools.<id>` when the options are not ready, else null. */
  check?: (options: O, files: ToolFile[]) => string | null;
  run: (
    client: ToolRunner,
    files: ToolFile[],
    options: O,
    t: (key: string, values?: Record<string, string | number>) => string,
    remote: RemoteToolsClient,
  ) => Promise<ToolResult>;
};

type Step = 'files' | 'working' | 'done';
type PageError = ToolErrorCode | 'wrong-type' | 'too-big' | 'not-encrypted' | 'too-many';

export const MB = 1_000_000;

/** Largest file the server takes for the page tools. */
const SERVER_MAX = SERVER_TOOLS['pdf-tool'].maxBytes;

/**
 * The device limit, which tests lower (localStorage "ope.deviceMaxBytes") to
 * send small files through the server path.
 */
function deviceLimit(tool: { maxBytes: number }): number {
  try {
    const v = Number(window.localStorage.getItem('ope.deviceMaxBytes'));
    if (v > 0) return Math.min(v, tool.maxBytes);
  } catch {
    /* storage blocked */
  }
  return tool.maxBytes;
}

const camel = (s: string) => s.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

const iconBtn =
  'inline-flex h-9 w-9 items-center justify-center rounded-md text-black/70 hover:bg-black/5 disabled:opacity-30';

function Icon({ d, flip }: { d: string; flip?: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={flip ? 'rtl:-scale-x-100' : undefined}
    >
      <path
        d={d}
        stroke="currentColor"
        strokeWidth="1.6"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const ICONS = {
  up: 'M4 10l4-4 4 4',
  down: 'M4 6l4 4 4-4',
  left: 'M10 4L6 8l4 4',
  right: 'M6 4l4 4-4 4',
  remove: 'M4 4l8 8M12 4l-8 8',
  rotateLeft: 'M5 3v3h3M5.5 6A5 5 0 1 1 4 9.5',
  rotateRight: 'M11 3v3H8M10.5 6A5 5 0 1 0 12 9.5',
  lock: 'M4 7h8v6H4zM6 7V5a2 2 0 014 0v2',
  plus: 'M8 3v10M3 8h10',
  doc: 'M4 2h5l3 3v9H4zM9 2v3h3M6 8h4M6 10.5h4',
};

export function IconButton({
  label,
  icon,
  onClick,
  disabled,
}: {
  label: string;
  icon: keyof typeof ICONS;
  onClick: () => void;
  disabled?: boolean;
}) {
  // Arrows that mean "earlier" and "later" point the other way in right-to-left languages.
  const flip = icon === 'left' || icon === 'right';
  return (
    <button
      type="button"
      className={iconBtn}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      data-tip={label}
    >
      <Icon d={ICONS[icon]} flip={flip} />
    </button>
  );
}

/** One tool page: pick files, set options, run on the device, download. */
export function ToolApp<O>({ tool }: { tool: ToolDef<O> }) {
  const t = useTranslations('tools');
  const paywall = usePaywall();
  const tt = useTranslations(`tools.${tool.id}`);
  const locale = useLocale();
  const [client, setClient] = useState<ToolsClient | null>(null);
  const [ready, setReady] = useState(false);
  const [files, setFiles] = useState<ToolFile[]>([]);
  const [options, setOptions] = useState<O>(tool.initial);
  const [step, setStep] = useState<Step>('files');
  const [error, setError] = useState<{ code: PageError; name?: string; text?: string } | null>(
    null,
  );
  const [result, setResult] = useState<(ToolResult & { file: Output; server: boolean }) | null>(
    null,
  );
  const [progress, setProgress] = useState<ServerProgress | null>(null);
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const c = new ToolsClient();
    setClient(c);
    void c.ready.then(() => setReady(true));
    return () => c.destroy();
  }, []);

  // Free image previews when files go away.
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const now = new Set(files.map((f) => f.url).filter(Boolean) as string[]);
    for (const u of urls.current) if (!now.has(u)) URL.revokeObjectURL(u);
    urls.current = now;
  }, [files]);

  const addFiles = useCallback(
    async (list: FileList | File[] | null | undefined) => {
      if (!client || !list) return;
      const picked = Array.from(list);
      if (!picked.length) return;
      setError(null);
      setAdding(true);
      const added: ToolFile[] = [];
      try {
        for (const file of tool.multiple ? picked : picked.slice(0, 1)) {
          const ok =
            tool.accept === 'pdf'
              ? isPdf(file)
              : tool.accept === 'word'
                ? isWord(file)
                : isImage(file);
          if (!ok) {
            setError({ code: 'wrong-type', name: file.name });
            continue;
          }
          const max = tool.server === 'always' ? tool.maxBytes : SERVER_MAX;
          if (file.size > max) {
            setError({ code: 'too-big', name: file.name });
            continue;
          }
          // Too large for the device: the server runs the same tool.
          const server = tool.server !== 'always' && file.size > deviceLimit(tool);
          if (tool.accept === 'word') {
            added.push({
              id: newId(),
              name: file.name,
              bytes: new Uint8Array(await file.arrayBuffer()),
              kind: 'word',
            });
            continue;
          }
          if (tool.accept === 'image') {
            try {
              const bytes = await toPdfImage(file);
              added.push({
                id: newId(),
                name: file.name,
                bytes,
                kind: 'image',
                url: URL.createObjectURL(file),
                server,
              });
            } catch {
              setError({ code: 'bad-image', name: file.name });
            }
            continue;
          }
          const bytes = new Uint8Array(await file.arrayBuffer());
          const info = await client.call('info', bytes);
          if (info.status === 'not-pdf') {
            setError({ code: 'not-pdf', name: file.name });
            continue;
          }
          const f: ToolFile = { id: newId(), name: file.name, bytes, kind: 'pdf', server };
          if (info.status === 'ok') {
            Object.assign(f, { pages: info.pages, sizes: info.sizes, encrypted: info.encrypted });
            await client.call('load', f.id, bytes);
          } else Object.assign(f, { locked: true, encrypted: true });
          added.push(f);
        }
      } finally {
        setAdding(false);
      }
      if (added.length) setFiles((old) => (tool.multiple ? [...old, ...added] : added.slice(0, 1)));
    },
    [client, tool],
  );

  const unlockFile = async (id: string, password: string) => {
    const f = files.find((x) => x.id === id);
    if (!f || !client) return;
    const info = await client.call('info', f.bytes, password);
    if (info.status === 'ok') {
      await client.call('load', f.id, f.bytes, password);
      setFiles((old) =>
        old.map((x) =>
          x.id === id
            ? {
                ...x,
                locked: false,
                wrongPassword: false,
                password,
                pages: info.pages,
                sizes: info.sizes,
              }
            : x,
        ),
      );
    } else setFiles((old) => old.map((x) => (x.id === id ? { ...x, wrongPassword: true } : x)));
  };

  const move = (i: number, d: -1 | 1) =>
    setFiles((old) => {
      const next = [...old];
      const [f] = next.splice(i, 1);
      next.splice(i + d, 0, f!);
      return next;
    });

  const onServer = tool.server === 'always' || files.some((f) => f.server);

  const run = async () => {
    if (!client) return;
    setError(null);
    // On the device the paywall is asked here; a server job is checked by the API.
    if (
      !onServer &&
      !(await paywall.gate(tool.id, Math.max(0, ...files.map((f) => f.bytes.length))))
    )
      return;
    setStep('working');
    const remote = new RemoteToolsClient(setProgress);
    try {
      const r = await tool.run(
        onServer ? remote : client,
        files,
        options,
        (k, v) => tt(k, v),
        remote,
      );
      if (!r.outputs.length) {
        setStep('files');
        setError({ code: 'failed', text: r.summary });
        return;
      }
      setResult({ ...r, file: bundle(r.outputs, r.zipName), server: onServer });
      setStep('done');
    } catch (e) {
      console.error(e);
      setStep('files');
      if (e instanceof ToolError && e.code === 'paywall') {
        paywall.show(isDenial(e.message) ? e.message : 'upgrade');
        return;
      }
      setError({ code: e instanceof ToolError ? e.code : 'failed' });
    } finally {
      setProgress(null);
    }
  };

  const startOver = () => {
    setFiles([]);
    setOptions(tool.initial);
    setResult(null);
    setError(null);
    setStep('files');
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void addFiles(e.dataTransfer.files);
  };

  const errorText = (code: PageError, name?: string) => {
    switch (code) {
      case 'wrong-type':
        return t(
          tool.accept === 'pdf'
            ? 'errors.notPdfType'
            : tool.accept === 'word'
              ? 'errors.notWordType'
              : 'errors.notImageType',
          { name: name ?? '' },
        );
      case 'too-big':
        return t('errors.tooBig', {
          name: name ?? '',
          limit: formatBytes(tool.server === 'always' ? tool.maxBytes : SERVER_MAX, locale),
        });
      case 'rate-limited':
      case 'busy':
      case 'server-too-big':
      case 'server-down':
      case 'convert-failed':
      case 'timeout':
      case 'too-many-pages':
      case 'captcha':
        return t(`errors.${camel(code)}`);
      case 'not-pdf':
        return t('errors.notPdf', { name: name ?? '' });
      case 'bad-image':
        return t('errors.badImage', { name: name ?? '' });
      case 'needs-password':
      case 'wrong-password':
        return t('errors.password');
      default:
        return t('errors.failed');
    }
  };

  const accept =
    tool.accept === 'pdf'
      ? 'application/pdf,.pdf'
      : tool.accept === 'word'
        ? '.docx,.doc,.odt,.rtf'
        : 'image/*,.jpg,.jpeg,.png,.gif,.bmp,.webp,.tif,.tiff';
  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept={accept}
      multiple={tool.multiple}
      className="sr-only"
      tabIndex={-1}
      aria-hidden="true"
      data-testid="file-input"
      onChange={(e) => {
        void addFiles(e.target.files);
        e.target.value = '';
      }}
    />
  );
  const chooseLabel = t(
    tool.accept === 'image'
      ? 'chooseImages'
      : tool.accept === 'word'
        ? 'chooseWord'
        : tool.multiple
          ? 'choosePdfs'
          : 'choosePdf',
  );
  const privacy = t(onServer || result?.server ? 'privacyServer' : 'privacy');
  const errorLine = error && (
    <p role="alert" className="font-semibold text-red-700">
      {error.text ?? errorText(error.code, error.name)}
    </p>
  );

  if (step === 'done' && result) {
    return (
      <div className="mx-auto flex min-h-[calc(100dvh-4.5rem)] max-w-xl flex-col justify-center gap-6 px-6 py-12">
        <div className="flex flex-col gap-4 rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-black/10">
          <h1 className="font-display text-3xl font-extrabold tracking-tight">{tt('done')}</h1>
          {result.summary && (
            <p className="text-black/70" data-testid="result-summary">
              {result.summary}
            </p>
          )}
          <p className="text-sm text-black/60" data-testid="result-file">
            {result.file.name} · {formatBytes(result.file.bytes.length, locale)}
          </p>
          <Button className="mx-auto min-w-48 text-lg" onClick={() => saveFile(result.file)}>
            {t('download')}
          </Button>
          <SaveToFiles
            className="justify-center"
            get={async () => ({
              name: result.file.name,
              bytes: result.file.bytes,
              type: result.file.mime,
            })}
          />
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              className="min-h-11 rounded-md px-4 font-semibold hover:bg-black/5"
              onClick={() => {
                setResult(null);
                setStep('files');
              }}
            >
              {t('back')}
            </button>
            <button
              type="button"
              className="min-h-11 rounded-md px-4 font-semibold hover:bg-black/5"
              onClick={startOver}
            >
              {t('startOver')}
            </button>
          </div>
        </div>
        <p className="text-center text-sm text-black/60">{privacy}</p>
      </div>
    );
  }

  if (files.length === 0) {
    return (
      <div className="mx-auto flex min-h-[calc(100dvh-4.5rem)] max-w-3xl flex-col justify-center gap-6 px-6 py-12">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-4xl font-extrabold tracking-tight">{tt('title')}</h1>
          <p className="text-lg text-black/70">{tt('subtitle')}</p>
        </div>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          data-testid="drop-zone"
          className={`flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed px-6 py-16 text-center transition-colors ${
            dragging ? 'border-brand-blue bg-brand-blue/5' : 'border-black/20 bg-white'
          }`}
        >
          {adding ? (
            <p role="status" className="font-semibold">
              {t('opening')}
            </p>
          ) : (
            <>
              <p className="font-semibold">
                {t(
                  tool.accept === 'image'
                    ? 'dropImages'
                    : tool.accept === 'word'
                      ? 'dropWord'
                      : tool.multiple
                        ? 'dropPdfs'
                        : 'dropPdf',
                )}
              </p>
              <p className="text-sm text-black/60">{t('or')}</p>
              <Button onClick={() => inputRef.current?.click()} disabled={!ready}>
                {chooseLabel}
              </Button>
            </>
          )}
          {fileInput}
        </div>
        {errorLine}
        <p className="text-sm text-black/60">{privacy}</p>
      </div>
    );
  }

  const locked = files.some((f) => f.locked);
  const need = tool.minFiles ?? 1;
  const problem =
    files.length < need
      ? t('needMore', { count: need })
      : locked
        ? t('unlockFirst')
        : tool.check
          ? (() => {
              const k = tool.check(options, files);
              return k ? tt(k) : null;
            })()
          : null;
  const working = step === 'working';
  const props: OptionsProps<O> = { options, setOptions, files, client: client! };
  const Workspace = tool.Workspace;
  const Options = tool.Options;

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-4.5rem)] max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
      {paywall.dialog}
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-extrabold tracking-tight">{tt('title')}</h1>
        <p className="text-black/70">{tt('subtitle')}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <section aria-label={t('files')} className="flex min-w-0 flex-col gap-3">
          {Workspace ? (
            <Workspace {...props} />
          ) : (
            <FileList
              files={files}
              client={client!}
              reorder={tool.multiple}
              onMove={move}
              onRemove={(id) => setFiles((old) => old.filter((f) => f.id !== id))}
              onUnlock={unlockFile}
            />
          )}
          {Workspace &&
            files
              .filter((f) => f.locked)
              .map((f) => <LockedFile key={f.id} file={f} onUnlock={unlockFile} />)}
          <div className="flex flex-wrap items-center gap-2">
            {tool.multiple && (
              <button
                type="button"
                className="inline-flex min-h-11 items-center gap-2 rounded-md px-3 font-semibold text-brand-blue hover:bg-brand-blue/5 disabled:opacity-50"
                onClick={() => inputRef.current?.click()}
                disabled={adding || working}
              >
                <Icon d={ICONS.plus} />
                {t(tool.accept === 'image' ? 'addImages' : 'addPdfs')}
              </button>
            )}
            {!tool.multiple && (
              <button
                type="button"
                className="min-h-11 rounded-md px-3 font-semibold text-black/70 hover:bg-black/5"
                onClick={startOver}
                disabled={working}
              >
                {t('otherFile')}
              </button>
            )}
            {adding && (
              <span role="status" className="text-sm text-black/60">
                {t('opening')}
              </span>
            )}
          </div>
          {fileInput}
        </section>
        <aside
          aria-label={t('options')}
          className="flex h-fit flex-col gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/10 lg:sticky lg:top-6"
        >
          {Options && <Options {...props} />}
          {tool.server !== 'always' && onServer && (
            <p className="rounded-lg bg-brand-blue/5 p-3 text-sm" data-testid="server-notice">
              {t('serverNotice')}
            </p>
          )}
          {problem && <p className="text-sm text-black/70">{problem}</p>}
          {errorLine}
          <Button
            className="w-full text-lg"
            onClick={() => void run()}
            disabled={!!problem || working || adding}
          >
            {working ? t('working') : tt('action')}
          </Button>
          {working && (
            <p
              role="status"
              className={progress ? 'text-center text-sm text-black/70' : 'sr-only'}
              data-testid="work-status"
            >
              {progress
                ? t(`server.${progress.stage}`, { percent: progress.percent ?? 0 })
                : t('working')}
            </p>
          )}
          <p className="text-xs text-black/60">{privacy}</p>
        </aside>
      </div>
    </div>
  );
}

function LockedFile({
  file,
  onUnlock,
}: {
  file: ToolFile;
  onUnlock: (id: string, password: string) => Promise<void>;
}) {
  const t = useTranslations('tools');
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const pw = new FormData(e.currentTarget).get('password');
    void onUnlock(file.id, typeof pw === 'string' ? pw : '');
  };
  const id = `pw-${file.id}`;
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2 rounded-lg bg-amber-50 p-3">
      <label htmlFor={id} className="flex w-full flex-col gap-1 text-sm font-semibold sm:w-auto">
        {t('passwordFor', { name: file.name })}
        <input
          id={id}
          name="password"
          type="password"
          autoComplete="off"
          className="rounded-md border border-black/20 px-3 py-2 font-normal"
          aria-invalid={file.wrongPassword}
        />
      </label>
      <button
        type="submit"
        className="min-h-11 rounded-md bg-black/80 px-4 font-semibold text-white"
      >
        {t('unlockFile')}
      </button>
      {file.wrongPassword && (
        <p role="alert" className="w-full text-sm font-semibold text-red-700">
          {t('wrongPassword')}
        </p>
      )}
    </form>
  );
}

function FileList({
  files,
  client,
  reorder,
  onMove,
  onRemove,
  onUnlock,
}: {
  files: ToolFile[];
  client: ToolsClient;
  reorder: boolean;
  onMove: (i: number, d: -1 | 1) => void;
  onRemove: (id: string) => void;
  onUnlock: (id: string, password: string) => Promise<void>;
}) {
  const t = useTranslations('tools');
  const locale = useLocale();
  return (
    <ol className="flex flex-col gap-2" data-testid="file-list">
      {files.map((f, i) => (
        <li
          key={f.id}
          data-file={f.name}
          className="flex flex-col gap-2 rounded-xl bg-white p-3 shadow-sm ring-1 ring-black/10"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-16 w-14 shrink-0 items-center justify-center overflow-hidden rounded bg-black/5">
              {f.kind === 'image' && f.url ? (
                <img src={f.url} alt="" className="max-h-16 max-w-14 object-contain" />
              ) : f.kind === 'word' ? (
                <Icon d={ICONS.doc} />
              ) : f.locked ? (
                <Icon d={ICONS.lock} />
              ) : (
                <Thumb client={client} fileKey={f.id} page={0} max={64} />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{f.name}</p>
              <p className="text-sm text-black/60">
                {f.pages !== undefined && <>{t('pageCount', { count: f.pages })} · </>}
                {formatBytes(f.bytes.length, locale)}
              </p>
            </div>
            <div className="flex shrink-0 items-center">
              {reorder && (
                <>
                  <IconButton
                    label={t('moveUp', { name: f.name })}
                    icon="up"
                    onClick={() => onMove(i, -1)}
                    disabled={i === 0}
                  />
                  <IconButton
                    label={t('moveDown', { name: f.name })}
                    icon="down"
                    onClick={() => onMove(i, 1)}
                    disabled={i === files.length - 1}
                  />
                </>
              )}
              <IconButton
                label={t('remove', { name: f.name })}
                icon="remove"
                onClick={() => onRemove(f.id)}
              />
            </div>
          </div>
          {f.locked && <LockedFile file={f} onUnlock={onUnlock} />}
        </li>
      ))}
    </ol>
  );
}

/** A labelled group of radio choices, used by most tools' options. */
export function Choice<V extends string>({
  legend,
  name,
  value,
  onChange,
  choices,
}: {
  legend: string;
  name: string;
  value: V;
  onChange: (v: V) => void;
  choices: { value: V; label: string; hint?: string }[];
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-semibold">{legend}</legend>
      {choices.map((c) => (
        <label
          key={c.value}
          className={`flex cursor-pointer items-start gap-3 rounded-lg p-3 ring-1 ${
            value === c.value
              ? 'bg-brand-blue/5 ring-2 ring-brand-blue'
              : 'ring-black/10 hover:bg-black/5'
          }`}
        >
          <input
            type="radio"
            name={name}
            value={c.value}
            checked={value === c.value}
            onChange={() => onChange(c.value)}
            className="mt-1 accent-brand-blue"
          />
          <span className="flex flex-col">
            <span className="font-semibold">{c.label}</span>
            {c.hint && <span className="text-sm text-black/60">{c.hint}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      {children}
    </label>
  );
}

export const inputClass = 'rounded-md border border-black/20 px-3 py-2 font-normal';
