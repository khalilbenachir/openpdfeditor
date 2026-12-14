'use client';

import { createContext, useContext } from 'react';
import type { PdfEngine } from '@/viewer/engine';
import type { BoxItem, EditorDoc, FontFamily, Item, RGB } from './model';

export type Tool =
  | 'select'
  | 'editText'
  | 'text'
  | 'image'
  | 'draw'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'whiteout'
  | 'highlight'
  | 'underline'
  | 'strikeout'
  | 'check'
  | 'cross'
  | 'dot'
  | 'date'
  | 'sign'
  | 'initials'
  | 'note';

/** Style used for new items; the properties panel edits it when nothing is selected. */
export type Style = {
  color: RGB;
  strokeWidth: number;
  fill: RGB | null;
  family: FontFamily;
  size: number;
  bold: boolean;
  italic: boolean;
  highlight: RGB;
};

export type EditorApi = {
  engine: PdfEngine;
  doc: EditorDoc;
  tool: Tool;
  setTool: (t: Tool) => void;
  style: Style;
  setStyle: (s: Style) => void;
  selected: Set<string>;
  select: (ids: string[], mode?: 'replace' | 'toggle') => void;
  editing: string | null;
  setEditing: (id: string | null) => void;
  /** Replace the document. Pass record: false for live updates during a drag (after checkpoint()). */
  set: (doc: EditorDoc, record?: boolean) => void;
  checkpoint: () => void;
  update: (id: string, patch: Partial<Item>, record?: boolean) => void;
  add: (item: Item, opts?: { edit?: boolean }) => void;
  scale: number;
  /** Show a short message in the status line. */
  notify: (text: string, kind?: 'info' | 'error') => void;
  /** The date as the user's language writes it, for the Date tool. */
  today: string;
  /** The file has form fields. */
  hasForm: boolean;
  /** Ask for a picture to replace the selected image from the file. */
  replaceImage: (id: string) => void;
};

export const EditorContext = createContext<EditorApi | null>(null);

export function useEditor(): EditorApi {
  const api = useContext(EditorContext);
  if (!api) throw new Error('useEditor outside the editor');
  return api;
}

export const isMovable = (i: Item): i is BoxItem => i.kind !== 'mark';
