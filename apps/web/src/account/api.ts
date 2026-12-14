/**
 * The browser side of accounts, the paywall and billing. Every call carries
 * the session cookie (`credentials: 'include'`); the API sets it HttpOnly, so
 * page scripts never see it.
 */
'use client';

import type { Decision, Entitlements, Interval, Me, PublicPlans, SavedFile } from '@ope/billing';
import { useEffect, useState } from 'react';
import { API_URL } from '@/tools/server';

export class AccountError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${API_URL}${path}`, {
      ...init,
      credentials: 'include',
      headers: init?.body ? { 'Content-Type': 'application/json', ...init.headers } : init?.headers,
    });
  } catch {
    throw new AccountError('offline', 0);
  }
  if (!r.ok) {
    const body = (await r.json().catch(() => ({}))) as { error?: string };
    throw new AccountError(body.error ?? 'failed', r.status);
  }
  return r.status === 204 ? (undefined as T) : ((await r.json()) as T);
}

const post = <T>(path: string, body?: unknown) =>
  call<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

// ----- who is signed in -----

export type MeState = { user: Me | null; google: boolean };

let meCache: Promise<MeState> | null = null;
const listeners = new Set<(m: MeState) => void>();

/** One request per page load, shared by every component that asks. */
export function loadMe(force = false): Promise<MeState> {
  if (!meCache || force) {
    meCache = call<MeState>('/auth/me').catch(() => ({ user: null, google: false }));
    void meCache.then((m) => listeners.forEach((l) => l(m)));
  }
  return meCache;
}

export function setMe(user: Me | null) {
  const next = meCache
    ? meCache.then((m) => ({ ...m, user }))
    : Promise.resolve({ user, google: false });
  meCache = next;
  void next.then((m) => listeners.forEach((l) => l(m)));
}

/** `undefined` while loading. */
export function useMe(): MeState | undefined {
  const [me, set] = useState<MeState>();
  useEffect(() => {
    listeners.add(set);
    void loadMe().then(set);
    return () => {
      listeners.delete(set);
    };
  }, []);
  return me;
}

export const signInEmail = (email: string, locale: string, next?: string) =>
  post<{ sent: true }>('/auth/email', { email, locale, next });

export const verifyLink = (token: string) =>
  post<{ user: Me; next: string | null }>('/auth/email/verify', { token });

export const googleUrl = (locale: string, next?: string) =>
  `${API_URL}/auth/google?${new URLSearchParams({ locale, ...(next ? { next } : {}) })}`;

export async function signOut() {
  await post('/auth/signout');
  setMe(null);
}

export async function deleteAccount() {
  await call('/account', { method: 'DELETE' });
  setMe(null);
}

// ----- plans and the paywall -----

export const getPlans = () => call<PublicPlans>('/billing/plans');
export const getEntitlements = () => call<Entitlements>('/account/entitlements');

/**
 * Asks the API whether this visitor may download, and counts it. When the API
 * cannot be reached the tools keep working (they run on the device, and the
 * app works offline).
 */
export async function askUse(tool: string, maxBytes: number): Promise<Decision> {
  try {
    return await post<Decision>('/account/use', { tool, maxBytes });
  } catch (e) {
    if (e instanceof AccountError && (e.status === 0 || e.status >= 500)) return { ok: true };
    throw e;
  }
}

export const checkout = (interval: Interval, locale: string) =>
  post<{ url: string }>('/billing/checkout', { plan: 'pro', interval, locale });
export const cancelPlan = () => post<Me>('/billing/cancel');
export const resumePlan = () => post<Me>('/billing/resume');
export const portal = () => post<{ url: string | null }>('/billing/portal');

// ----- saved files -----

export type FileList = { files: SavedFile[]; usedBytes: number; limitBytes: number };
export const listFiles = () => call<FileList>('/account/files');
export const deleteFile = (id: string) => call(`/account/files/${id}`, { method: 'DELETE' });

/** Uploads a result to "My files". */
export async function saveFile(name: string, bytes: Uint8Array, type: string) {
  const { id, upload } = await post<{
    id: string;
    upload: { url: string; headers: Record<string, string> };
  }>('/account/files', { name, size: bytes.length, type });
  const r = await fetch(upload.url, {
    method: 'PUT',
    headers: upload.headers,
    body: bytes as Uint8Array<ArrayBuffer>,
  });
  if (!r.ok) throw new AccountError('upload-failed', r.status);
  return post<SavedFile>(`/account/files/${id}/done`);
}
