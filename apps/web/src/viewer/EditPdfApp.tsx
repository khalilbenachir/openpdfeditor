'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@ope/ui';
import { Editor } from '@/editor/Editor';
import { fileId, getDraft, latestDraft, type Draft } from '@/editor/drafts';
import { initialDoc, type EditorDoc } from '@/editor/model';
import type { Tool } from '@/editor/context';
import { takeHandoff } from '@/site/handoff';
import { PdfEngine } from './engine';

type Loaded = {
  name: string;
  bytes: ArrayBuffer;
  id: string;
  pageCount: number;
  hasForm: boolean;
  doc: EditorDoc;
  password?: string;
};
type State =
  | { step: 'pick'; error?: 'not-pdf' | 'failed' }
  | { step: 'opening'; name: string }
  | { step: 'password'; name: string; bytes: ArrayBuffer; wrong: boolean }
  | { step: 'restore'; file: Loaded; draft: Draft }
  | { step: 'edit'; file: Loaded; session: number };

/** The signing tools: signature, initials, text, date and marks. */
const SIGN_TOOLS: readonly Tool[] = [
  'select',
  'sign',
  'initials',
  'text',
  'date',
  'check',
  'cross',
];

/**
 * The /edit-pdf tool (and /sign-pdf, the same editor with only the signing tools):
 * pick a file, unlock it if needed, then edit it. Files never leave the device.
 */
export function EditPdfApp({
  mode = 'edit',
  chrome,
}: {
  mode?: 'edit' | 'sign';
  /** The site header, the text under the tool and the footer, shown until a file is open. */
  chrome?: { header: ReactNode; content: ReactNode; footer: ReactNode };
}) {
  const t = useTranslations('editPdf');
  const tm = useTranslations(mode === 'sign' ? 'signPdf' : 'editPdf');
  // Sign drafts are kept apart from Edit PDF drafts of the same file.
  const prefix = mode === 'sign' ? 'sign:' : '';
  const [engine, setEngine] = useState<PdfEngine | null>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<State>({ step: 'pick' });
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [resume, setResume] = useState<Draft | null>(null);

  // Offer to continue the last draft on this device (after a reload, for example).
  useEffect(() => {
    if (state.step !== 'pick') return;
    latestDraft(prefix)
      .then((d) => setResume(d ?? null))
      .catch(() => setResume(null));
  }, [state.step, prefix]);

  // Start the worker (and download the WASM) as soon as the tool page opens.
  useEffect(() => {
    const e = new PdfEngine();
    setEngine(e);
    void e.ready.then(() => setReady(true));
    return () => e.destroy();
  }, []);

  const open = useCallback(
    async (name: string, bytes: ArrayBuffer, password?: string, restore?: Draft) => {
      if (!engine) return;
      setState({ step: 'opening', name });
      try {
        await engine.ready;
        const result = await engine.open(bytes, password);
        if (result.status === 'ok') {
          const id = restore?.id ?? prefix + (await fileId(bytes));
          const file: Loaded = {
            name,
            bytes,
            id,
            pageCount: result.pageCount,
            hasForm: result.hasForm,
            doc: initialDoc(result.sizes),
            password,
          };
          if (restore)
            return setState({
              step: 'edit',
              file: { ...file, doc: restore.doc },
              session: Date.now(),
            });
          const draft = await getDraft(id).catch(() => undefined);
          const changed =
            draft &&
            (draft.doc.items.length > 0 ||
              Object.keys(draft.doc.fields ?? {}).length > 0 ||
              draft.doc.pages.length !== result.pageCount ||
              draft.doc.pages.some((p, i) => p.source !== i || p.rotation));
          setState(
            changed
              ? { step: 'restore', file, draft }
              : { step: 'edit', file, session: Date.now() },
          );
        } else if (result.status === 'needs-password' || result.status === 'wrong-password')
          setState({ step: 'password', name, bytes, wrong: result.status === 'wrong-password' });
        else setState({ step: 'pick', error: 'not-pdf' });
      } catch (e) {
        console.error(e);
        setState({ step: 'pick', error: 'failed' });
      }
    },
    [engine, prefix],
  );

  const openFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      await open(file.name, await file.arrayBuffer());
    },
    [open],
  );

  // A PDF picked on the home page opens straight away.
  useEffect(() => {
    if (!engine) return;
    const handed = takeHandoff();
    if (handed) void openFile(handed);
  }, [engine, openFile]);

  const wrap = (node: ReactNode) =>
    chrome ? (
      <>
        {chrome.header}
        <main id="main">
          {node}
          {chrome.content}
        </main>
        {chrome.footer}
      </>
    ) : (
      <main id="main">{node}</main>
    );

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void openFile(e.dataTransfer.files[0]);
  };

  if (state.step === 'edit' && engine) {
    const f = state.file;
    return (
      <Editor
        key={state.session}
        engine={engine}
        fileName={f.name}
        draftId={f.id}
        bytes={f.bytes}
        pageCount={f.pageCount}
        hasForm={f.hasForm}
        initial={f.doc}
        password={f.password}
        onClose={() => setState({ step: 'pick' })}
        tools={mode === 'sign' ? SIGN_TOOLS : undefined}
        suffix={mode === 'sign' ? '-signed' : '-edited'}
      />
    );
  }

  if (state.step === 'restore') {
    const { file, draft } = state;
    return wrap(
      <div className="mx-auto flex min-h-[calc(100dvh-4.5rem)] max-w-md flex-col justify-center gap-4 px-6">
        <div className="flex flex-col gap-4 rounded-xl bg-white p-6 shadow-sm ring-1 ring-black/10">
          <h1 className="font-display text-2xl font-extrabold">{t('restore.title')}</h1>
          <p className="text-sm text-black/70">
            {t('restore.body', { name: file.name, date: new Date(draft.savedAt) })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() =>
                setState({ step: 'edit', file: { ...file, doc: draft.doc }, session: Date.now() })
              }
            >
              {t('restore.restore')}
            </Button>
            <button
              type="button"
              className="min-h-11 rounded-md px-4 font-semibold hover:bg-black/5"
              onClick={() => setState({ step: 'edit', file, session: Date.now() })}
            >
              {t('restore.startOver')}
            </button>
          </div>
        </div>
      </div>,
    );
  }

  if (state.step === 'password') {
    const submit = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const password = new FormData(e.currentTarget).get('password');
      void open(state.name, state.bytes, typeof password === 'string' ? password : '');
    };
    return wrap(
      <div className="mx-auto flex min-h-[calc(100dvh-4.5rem)] max-w-md flex-col justify-center gap-4 px-6">
        <form
          onSubmit={submit}
          className="flex flex-col gap-4 rounded-xl bg-white p-6 shadow-sm ring-1 ring-black/10"
        >
          <h1 className="font-display text-2xl font-extrabold">{t('password.title')}</h1>
          <p className="text-sm text-black/70">{t('password.body', { name: state.name })}</p>
          <label className="flex flex-col gap-1 text-sm font-semibold" htmlFor="pdf-password">
            {t('password.label')}
          </label>
          <input
            id="pdf-password"
            name="password"
            type="password"
            autoComplete="off"
            autoFocus
            className="rounded-md border border-black/20 px-3 py-2"
            aria-invalid={state.wrong}
            aria-describedby={state.wrong ? 'pdf-password-error' : undefined}
          />
          {state.wrong && (
            <p id="pdf-password-error" role="alert" className="text-sm font-semibold text-red-700">
              {t('password.wrong')}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit">{t('password.submit')}</Button>
            <button
              type="button"
              className="min-h-11 rounded-md px-4 font-semibold hover:bg-black/5"
              onClick={() => setState({ step: 'pick' })}
            >
              {t('password.cancel')}
            </button>
          </div>
        </form>
      </div>,
    );
  }

  const opening = state.step === 'opening';
  return wrap(
    <div className="mx-auto flex min-h-[calc(100dvh-4.5rem)] max-w-3xl flex-col justify-center gap-6 px-6 py-12">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-4xl font-extrabold tracking-tight">{tm('title')}</h1>
        <p className="text-lg text-black/70">{tm('subtitle')}</p>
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
        {opening ? (
          <p role="status" className="font-semibold">
            {t('opening', { name: state.name })}
          </p>
        ) : (
          <>
            <p className="font-semibold">{t('dropHere')}</p>
            <p className="text-sm text-black/60">{t('or')}</p>
            <Button onClick={() => inputRef.current?.click()} disabled={!ready}>
              {t('choose')}
            </Button>
            {resume && (
              <button
                type="button"
                className="text-sm font-semibold text-brand-blue underline-offset-2 hover:underline disabled:opacity-50"
                disabled={!ready}
                onClick={() => void open(resume.name, resume.bytes, undefined, resume)}
              >
                {t('continue', { name: resume.name })}
              </button>
            )}
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="file-input"
          onChange={(e) => {
            void openFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      {state.step === 'pick' && state.error && (
        <p role="alert" className="font-semibold text-red-700">
          {state.error === 'not-pdf' ? t('errors.notPdf') : t('errors.failed')}
        </p>
      )}
      <p className="text-sm text-black/60">{t('privacy')}</p>
    </div>,
  );
}
