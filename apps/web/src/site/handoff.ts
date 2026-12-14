/**
 * A PDF chosen on the home page, waiting for /edit-pdf to open it. Kept in memory:
 * the home page moves to the editor with client-side navigation, so the file
 * never leaves the tab (and never touches storage).
 */
let pending: File | null = null;

export function handOff(file: File) {
  pending = file;
}

export function takeHandoff(): File | null {
  const f = pending;
  pending = null;
  return f;
}
