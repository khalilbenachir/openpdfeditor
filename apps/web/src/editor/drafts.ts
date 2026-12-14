/**
 * Drafts on the device (IndexedDB): the original file plus the editor
 * document, saved as the user works. Nothing is uploaded. Also keeps saved
 * signatures.
 */
import type { EditorDoc } from './model';

export type Draft = {
  /** SHA-256 of the original file. */
  id: string;
  name: string;
  bytes: ArrayBuffer;
  doc: EditorDoc;
  pageCount: number;
  savedAt: number;
};

const DB = 'openpdfeditor';
const VERSION = 1;

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('drafts')) d.createObjectStore('drafts', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('signatures'))
        d.createObjectStore('signatures', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(
  store: string,
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const d = await db();
  return new Promise<T>((resolve, reject) => {
    const t = d.transaction(store, mode);
    const req = run(t.objectStore(store));
    t.oncomplete = () => {
      d.close();
      resolve(req.result);
    };
    t.onerror = () => {
      d.close();
      reject(t.error);
    };
  });
}

export async function fileId(bytes: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const saveDraft = (d: Draft) => tx('drafts', 'readwrite', (s) => s.put(d));
export const getDraft = (id: string) =>
  tx<Draft | undefined>('drafts', 'readonly', (s) => s.get(id));
export const deleteDraft = (id: string) => tx('drafts', 'readwrite', (s) => s.delete(id));

/** The most recently saved draft, for "Continue where you left off". */
/** The newest draft whose id starts with `prefix` ("sign:" for the Sign tool, "" for Edit PDF). */
export async function latestDraft(prefix = ''): Promise<Draft | undefined> {
  const all = await tx<Draft[]>('drafts', 'readonly', (s) => s.getAll());
  return all
    .filter((d) => (prefix ? d.id.startsWith(prefix) : !d.id.includes(':')))
    .sort((a, b) => b.savedAt - a.savedAt)[0];
}

export type SavedSignature = {
  id: string;
  label: 'signature' | 'initials';
  /** A ready-made item without position: ink strokes, typed text, or an image. */
  item:
    | { kind: 'ink'; strokes: [number, number][][]; aspect: number }
    | { kind: 'text'; text: string }
    | { kind: 'image'; bytes: Uint8Array; mime: string; aspect: number };
  savedAt: number;
};

export const saveSignature = (s: SavedSignature) =>
  tx('signatures', 'readwrite', (st) => st.put(s));
export const deleteSignature = (id: string) => tx('signatures', 'readwrite', (s) => s.delete(id));
export async function listSignatures(): Promise<SavedSignature[]> {
  const all = await tx<SavedSignature[]>('signatures', 'readonly', (s) => s.getAll());
  return all.sort((a, b) => b.savedAt - a.savedAt);
}
