import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Agent as HttpAgent } from 'node:http';
import { Agent as HttpsAgent } from 'node:https';
import type { Config } from './config.js';

/** Where a job's files go. Everything of one job sits under one prefix. */
export const jobPrefix = (id: string) => `jobs/${id}/`;
export const inputKey = (id: string, i: number) => `${jobPrefix(id)}in/${i}`;
export const outputKey = (id: string, i: number) => `${jobPrefix(id)}out/${i}`;

/** Upload and download links live this long (seconds). */
const LINK_TTL = 15 * 60;

/** S3-compatible storage: Cloudflare R2 in production, a local S3 server in development. */
export class Storage {
  private readonly s3: S3Client;
  /** Signs links for the browser, whose host may differ from the one the server uses. */
  private readonly signer: S3Client;
  readonly bucket: string;

  constructor(cfg: Config['s3']) {
    const base = {
      region: cfg.region,
      forcePathStyle: cfg.forcePathStyle,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
      // R2 and small S3 servers do not all speak the newer checksum headers.
      requestChecksumCalculation: 'WHEN_REQUIRED' as const,
      responseChecksumValidation: 'WHEN_REQUIRED' as const,
    };
    this.s3 = new S3Client({ ...base, endpoint: cfg.endpoint, ...proxied() });
    this.signer = new S3Client({ ...base, endpoint: cfg.publicEndpoint ?? cfg.endpoint });
    this.bucket = cfg.bucket;
  }

  /** Dev: make the bucket and let the web app upload to it from the browser. */
  async ensureBucket(origins: string[]) {
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      await this.s3.send(new CreateBucketCommand({ Bucket: this.bucket }));
    }
    await this.s3.send(
      new PutBucketCorsCommand({
        Bucket: this.bucket,
        CORSConfiguration: {
          CORSRules: [
            {
              AllowedOrigins: origins,
              AllowedMethods: ['PUT', 'GET'],
              AllowedHeaders: ['*'],
              ExposeHeaders: ['ETag'],
              MaxAgeSeconds: 3600,
            },
          ],
        },
      }),
    );
  }

  /** A PUT link that only accepts exactly `size` bytes. */
  async uploadUrl(key: string, size: number) {
    const url = await getSignedUrl(
      this.signer,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentLength: size,
        ContentType: 'application/octet-stream',
      }),
      { expiresIn: LINK_TTL, signableHeaders: new Set(['content-length', 'content-type']) },
    );
    return { url, headers: { 'Content-Type': 'application/octet-stream' } };
  }

  async downloadUrl(key: string, name: string, type: string) {
    return getSignedUrl(
      this.signer,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentType: type,
        ResponseContentDisposition: contentDisposition(name),
      }),
      { expiresIn: LINK_TTL },
    );
  }

  /** Size of an object, or null when it is not there. */
  async size(key: string): Promise<number | null> {
    try {
      const r = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return r.ContentLength ?? 0;
    } catch {
      return null;
    }
  }

  async get(key: string): Promise<Uint8Array> {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return r.Body!.transformToByteArray();
  }

  async put(key: string, bytes: Uint8Array, type: string) {
    await this.s3.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: bytes, ContentType: type }),
    );
  }

  /** Every key under a prefix, with its last change. */
  async list(prefix: string): Promise<{ key: string; modified: Date }[]> {
    const out: { key: string; modified: Date }[] = [];
    let token: string | undefined;
    do {
      const r = await this.s3.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }),
      );
      for (const o of r.Contents ?? [])
        if (o.Key) out.push({ key: o.Key, modified: o.LastModified ?? new Date(0) });
      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
    return out;
  }

  async deleteKeys(keys: string[]) {
    for (let i = 0; i < keys.length; i += 1000) {
      const chunk = keys.slice(i, i + 1000);
      if (!chunk.length) continue;
      await this.s3.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: { Objects: chunk.map((Key) => ({ Key })), Quiet: true },
        }),
      );
    }
  }

  async deletePrefix(prefix: string) {
    await this.deleteKeys((await this.list(prefix)).map((o) => o.key));
  }

  destroy() {
    this.s3.destroy();
    this.signer.destroy();
  }
}

/** `attachment` with an ASCII fallback and the real (UTF-8) name. */
export function contentDisposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * In production the workers have no route to the internet except an egress proxy
 * that only lets storage (and error reports) through. The SDK makes its own
 * agents, which ignore NODE_USE_ENV_PROXY, so hand it agents that use the proxy.
 */
function proxied() {
  if (!process.env.HTTPS_PROXY && !process.env.HTTP_PROXY) return {};
  const proxyEnv = {
    HTTPS_PROXY: process.env.HTTPS_PROXY,
    HTTP_PROXY: process.env.HTTP_PROXY,
    NO_PROXY: process.env.NO_PROXY,
  };
  return {
    requestHandler: {
      httpAgent: new HttpAgent({ keepAlive: true, proxyEnv }),
      httpsAgent: new HttpsAgent({ keepAlive: true, proxyEnv }),
    },
  };
}
