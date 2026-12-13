// Stand-in for Node built-ins that MuPDF only imports when it runs under Node.
export function createRequire(): never {
  throw new Error('Node built-in not available in the browser');
}
