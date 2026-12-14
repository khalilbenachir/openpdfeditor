import { z } from 'zod';

const flag = (d: boolean) =>
  z
    .enum(['0', '1', 'true', 'false', ''])
    .optional()
    .transform((v) => (v === undefined || v === '' ? d : v === '1' || v === 'true'));
const int = (d: number) => z.coerce.number().int().min(0).default(d);

const schema = z.object({
  DATABASE_URL: z.string().default('postgres://ope:ope@localhost:5432/ope'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  /** Local default: the compose file's RustFS. */
  S3_ENDPOINT: z.string().default('http://localhost:9000'),
  /** Endpoint the browser uses for presigned URLs (the signature includes the host). */
  S3_PUBLIC_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('ope-jobs'),
  S3_ACCESS_KEY_ID: z.string().default('ope'),
  S3_SECRET_ACCESS_KEY: z.string().default('ope-secret'),
  S3_FORCE_PATH_STYLE: flag(true),
  /** Make the bucket and its CORS rule at start (default: on outside production). */
  S3_CREATE_BUCKET: flag(process.env.NODE_ENV !== 'production'),
  /** Seconds a job's files live (inputs and outputs). */
  FILE_TTL_SECONDS: int(3600),
  /** Server jobs per IP per hour. */
  RATE_LIMIT_PER_HOUR: int(30),
  /** Server jobs per UTC day for everyone together; 0 turns server jobs off. */
  DAILY_JOB_BUDGET: int(20_000),
  /** Cloudflare Turnstile secret; when empty, tokens are not checked (dev). */
  TURNSTILE_SECRET: z.string().default(''),
  /** Origins allowed to call the API and upload (comma-separated). */
  WEB_ORIGINS: z.string().default('http://localhost:3000,http://localhost:3100'),
  /** Largest page count of an input or a result. */
  MAX_PAGES: int(2000),
  CONVERT_TIMEOUT_MS: int(120_000),
  /** Salt for hashing IP addresses before they are stored. */
  IP_SALT: z.string().default('dev-salt'),
  /** BullMQ: how long a worker holds a job lock before the job counts as stalled. */
  LOCK_MS: int(30_000),
});

export type Config = {
  databaseUrl: string;
  redisUrl: string;
  s3: {
    endpoint: string;
    publicEndpoint?: string;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    forcePathStyle: boolean;
    createBucket: boolean;
  };
  fileTtlSeconds: number;
  rateLimitPerHour: number;
  dailyJobBudget: number;
  turnstileSecret: string;
  webOrigins: string[];
  maxPages: number;
  convertTimeoutMs: number;
  ipSalt: string;
  lockMs: number;
};

/** Settings from environment variables, with local-development defaults. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const e = schema.parse(env);
  return {
    databaseUrl: e.DATABASE_URL,
    redisUrl: e.REDIS_URL,
    s3: {
      endpoint: e.S3_ENDPOINT,
      publicEndpoint: e.S3_PUBLIC_ENDPOINT ?? e.S3_ENDPOINT,
      region: e.S3_REGION,
      bucket: e.S3_BUCKET,
      accessKeyId: e.S3_ACCESS_KEY_ID,
      secretAccessKey: e.S3_SECRET_ACCESS_KEY,
      forcePathStyle: e.S3_FORCE_PATH_STYLE,
      createBucket: e.S3_CREATE_BUCKET,
    },
    fileTtlSeconds: e.FILE_TTL_SECONDS,
    rateLimitPerHour: e.RATE_LIMIT_PER_HOUR,
    dailyJobBudget: e.DAILY_JOB_BUDGET,
    turnstileSecret: e.TURNSTILE_SECRET,
    webOrigins: e.WEB_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    maxPages: e.MAX_PAGES,
    convertTimeoutMs: e.CONVERT_TIMEOUT_MS,
    ipSalt: e.IP_SALT,
    lockMs: e.LOCK_MS,
  };
}
