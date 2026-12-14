/** Errors from @ope/pdf-ops. No MuPDF here, so the UI can use it on the main thread. */
export class PdfOpsError extends Error {
  constructor(
    message: string,
    readonly opIndex?: number,
  ) {
    super(message);
    this.name = 'PdfOpsError';
  }
}
