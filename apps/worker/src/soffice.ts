import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export class ConvertError extends Error {
  constructor(
    readonly code: 'convert-failed' | 'timeout',
    message: string,
  ) {
    super(message);
    this.name = 'ConvertError';
  }
}

/**
 * LibreOffice profiles, one per conversion running at the same time. Making a
 * profile takes a few seconds, so each is kept and reused; two soffice processes
 * must never share one.
 */
class ProfilePool {
  private free: string[] = [];
  private count = 0;

  take(): string {
    return this.free.pop() ?? join(tmpdir(), `lo-profile-${process.pid}-${this.count++}`);
  }

  give(dir: string, healthy: boolean) {
    if (healthy) this.free.push(dir);
    else void rm(dir, { recursive: true, force: true });
  }
}

const profiles = new ProfilePool();

export const SOFFICE = process.env.SOFFICE ?? 'soffice';

/** Run soffice, killing it (and anything it started) after `timeoutMs`. */
function run(args: string[], timeoutMs: number): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(SOFFICE, args, {
      detached: true, // own process group, so a timeout kills soffice.bin too
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, HOME: tmpdir(), SAL_USE_VCLPLUGIN: 'svp' },
    });
    let output = '';
    child.stdout.on('data', (d: Buffer) => (output += d.toString()));
    child.stderr.on('data', (d: Buffer) => (output += d.toString()));
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {
        /* already gone */
      }
    }, timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new ConvertError('convert-failed', `soffice did not start: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) reject(new ConvertError('timeout', `soffice took more than ${timeoutMs} ms`));
      else resolve({ code, output });
    });
  });
}

/**
 * A Word (or ODT, RTF) document as PDF, with LibreOffice headless. The file is
 * written under a neutral name so nothing in its name reaches the command line.
 */
export async function officeToPdf(
  bytes: Uint8Array,
  ext: string,
  timeoutMs: number,
): Promise<Uint8Array> {
  if (!/^[a-z0-9]{1,5}$/.test(ext)) throw new ConvertError('convert-failed', 'bad extension');
  const dir = await mkdtemp(join(tmpdir(), 'convert-'));
  const profile = profiles.take();
  let healthy = false;
  try {
    await mkdir(profile, { recursive: true });
    const input = join(dir, `input.${ext}`);
    const outDir = join(dir, 'out');
    await writeFile(input, bytes);
    const { code, output } = await run(
      [
        '--headless',
        '--invisible',
        '--nologo',
        '--nodefault',
        '--nofirststartwizard',
        '--nolockcheck',
        '--norestore',
        `-env:UserInstallation=${pathToFileURL(profile).href}`,
        '--convert-to',
        'pdf:writer_pdf_Export',
        '--outdir',
        outDir,
        input,
      ],
      timeoutMs,
    );
    const files = await readdir(outDir).catch(() => [] as string[]);
    if (code !== 0 || !files.includes('input.pdf'))
      throw new ConvertError(
        'convert-failed',
        `soffice exit ${code}: ${output.trim().slice(-500)}`,
      );
    healthy = true;
    return new Uint8Array(await readFile(join(outDir, 'input.pdf')));
  } finally {
    profiles.give(profile, healthy);
    await rm(dir, { recursive: true, force: true });
  }
}
