import { and, eq, gt, gte, isNull, lt, sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type { Db } from './db.js';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Always lower case. */
  email: text('email').notNull().unique(),
  name: text('name'),
  googleSub: text('google_sub').unique(),
  /** Signed up while the paywall was off (for a possible discount). */
  earlyUser: boolean('early_user').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  // ----- subscription, as the payment provider's webhooks last told us -----
  billingCustomerId: text('billing_customer_id'),
  subscriptionId: text('subscription_id').unique(),
  /** Paid plan id ("pro"); null without a subscription. */
  subscriptionPlan: text('subscription_plan'),
  subscriptionInterval: text('subscription_interval'),
  subscriptionStatus: text('subscription_status'),
  periodEnd: timestamp('period_end', { withTimezone: true }),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
  /** Time of the provider event last applied, so an older event never undoes a newer one. */
  subscriptionUpdatedAt: timestamp('subscription_updated_at', { withTimezone: true }),
});
export type UserRow = typeof users.$inferSelect;

/** Signed-in browsers. The id is the SHA-256 of the cookie value, never the value. */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

/** Email sign-in links: SHA-256 of the token, single use. */
export const loginTokens = pgTable('login_tokens', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  next: text('next'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
});

/** Counted downloads and server jobs, per user ("u:<id>") or per guest IP hash ("ip:<hash>"). */
export const usage = pgTable(
  'usage',
  {
    subject: text('subject').notNull(),
    day: date('day').notNull(),
    files: integer('files').notNull().default(0),
    serverJobs: integer('server_jobs').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.subject, t.day] })],
);

/** Settings that change without a deploy: `paywall`, `plans`. */
export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Payment provider events already handled ("<provider>:<event id>"); a replay is refused. */
export const webhookEvents = pgTable('webhook_events', {
  id: text('id').primaryKey(),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Files a signed-in user chose to keep. */
export const savedFiles = pgTable(
  'saved_files',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    name: text('name').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    type: text('type').notNull(),
    /** False until the browser says the upload finished. */
    ready: boolean('ready').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('saved_files_user_idx').on(t.userId)],
);
export type SavedFileRow = typeof savedFiles.$inferSelect;

export type SubscriptionUpdate = {
  customerId: string | null;
  subscriptionId: string;
  plan: string;
  interval: string | null;
  status: string;
  periodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  /** When the provider made the event. */
  at: Date;
};

export class AccountsRepo {
  constructor(readonly db: Db) {}

  // ----- users -----

  async userById(id: string): Promise<UserRow | undefined> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id));
    return row;
  }

  async userByEmail(email: string): Promise<UserRow | undefined> {
    const [row] = await this.db.select().from(users).where(eq(users.email, email.toLowerCase()));
    return row;
  }

  async userBySubscription(subscriptionId: string): Promise<UserRow | undefined> {
    const [row] = await this.db
      .select()
      .from(users)
      .where(eq(users.subscriptionId, subscriptionId));
    return row;
  }

  /** Finds the user with this email, or makes one. */
  async upsertUser(
    email: string,
    extra: { name?: string | null; earlyUser: boolean },
  ): Promise<UserRow> {
    const e = email.toLowerCase();
    const [row] = await this.db
      .insert(users)
      .values({ email: e, name: extra.name ?? null, earlyUser: extra.earlyUser })
      .onConflictDoUpdate({
        target: users.email,
        set: { name: sql`coalesce(${users.name}, excluded.name)` },
      })
      .returning();
    return row!;
  }

  /** Google account: matched by its subject first, then by (verified) email. */
  async upsertGoogleUser(sub: string, email: string, name: string | null, earlyUser: boolean) {
    const [bySub] = await this.db.select().from(users).where(eq(users.googleSub, sub));
    if (bySub) return bySub;
    const user = await this.upsertUser(email, { name, earlyUser });
    if (!user.googleSub)
      await this.db.update(users).set({ googleSub: sub }).where(eq(users.id, user.id));
    return user;
  }

  async deleteUser(id: string) {
    await this.db.delete(users).where(eq(users.id, id));
  }

  /** Applies a provider event unless a newer one was already applied. False when skipped. */
  async applySubscription(userId: string, u: SubscriptionUpdate): Promise<boolean> {
    const r = await this.db
      .update(users)
      .set({
        billingCustomerId: u.customerId ?? sql`${users.billingCustomerId}`,
        subscriptionId: u.subscriptionId,
        subscriptionPlan: u.plan,
        subscriptionInterval: u.interval,
        subscriptionStatus: u.status,
        periodEnd: u.periodEnd,
        cancelAtPeriodEnd: u.cancelAtPeriodEnd,
        subscriptionUpdatedAt: u.at,
      })
      .where(
        and(
          eq(users.id, userId),
          sql`(${users.subscriptionUpdatedAt} is null or ${users.subscriptionUpdatedAt} <= ${u.at})`,
        ),
      )
      .returning({ id: users.id });
    return r.length === 1;
  }

  // ----- sessions -----

  async createSession(id: string, userId: string, expiresAt: Date) {
    await this.db.insert(sessions).values({ id, userId, expiresAt });
  }

  async session(id: string, now = new Date()) {
    const [row] = await this.db
      .select({ session: sessions, user: users })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.id, id), gt(sessions.expiresAt, now)));
    return row;
  }

  async extendSession(id: string, expiresAt: Date) {
    await this.db.update(sessions).set({ expiresAt }).where(eq(sessions.id, id));
  }

  async deleteSession(id: string) {
    await this.db.delete(sessions).where(eq(sessions.id, id));
  }

  // ----- email links -----

  async createLoginToken(id: string, email: string, next: string | null, expiresAt: Date) {
    await this.db.insert(loginTokens).values({ id, email: email.toLowerCase(), next, expiresAt });
  }

  /** Marks the token used and returns it; undefined when unknown, used or expired. */
  async useLoginToken(id: string, now = new Date()) {
    const [row] = await this.db
      .update(loginTokens)
      .set({ usedAt: now })
      .where(
        and(eq(loginTokens.id, id), isNull(loginTokens.usedAt), gt(loginTokens.expiresAt, now)),
      )
      .returning();
    return row;
  }

  /** Expired sessions and links. */
  async sweepAuth(now = new Date()) {
    await this.db.delete(sessions).where(lt(sessions.expiresAt, now));
    await this.db.delete(loginTokens).where(lt(loginTokens.expiresAt, now));
  }

  // ----- usage -----

  async usage(subject: string, day: string, month: string) {
    const [today] = await this.db
      .select({ files: usage.files })
      .from(usage)
      .where(and(eq(usage.subject, subject), eq(usage.day, day)));
    const [m] = await this.db
      .select({ jobs: sql<string>`coalesce(sum(${usage.serverJobs}), 0)` })
      .from(usage)
      .where(and(eq(usage.subject, subject), gte(usage.day, `${month}-01`)));
    return { filesToday: today?.files ?? 0, serverJobsThisMonth: Number(m?.jobs ?? 0) };
  }

  async addUsage(subject: string, day: string, server: boolean) {
    await this.db
      .insert(usage)
      .values({ subject, day, files: 1, serverJobs: server ? 1 : 0 })
      .onConflictDoUpdate({
        target: [usage.subject, usage.day],
        set: {
          files: sql`${usage.files} + 1`,
          serverJobs: sql`${usage.serverJobs} + ${server ? 1 : 0}`,
        },
      });
  }

  // ----- settings -----

  async setting<T>(key: string): Promise<T | undefined> {
    const [row] = await this.db.select().from(settings).where(eq(settings.key, key));
    return row?.value as T | undefined;
  }

  async setSetting(key: string, value: unknown) {
    await this.db
      .insert(settings)
      .values({ key, value })
      .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
  }

  async deleteSetting(key: string) {
    await this.db.delete(settings).where(eq(settings.key, key));
  }

  // ----- webhooks -----

  /** True the first time an event id is seen, false on a replay. */
  async firstSeen(eventId: string): Promise<boolean> {
    const r = await this.db
      .insert(webhookEvents)
      .values({ id: eventId })
      .onConflictDoNothing()
      .returning({ id: webhookEvents.id });
    return r.length === 1;
  }

  // ----- saved files -----

  async addFile(row: {
    id: string;
    userId: string;
    key: string;
    name: string;
    size: number;
    type: string;
  }) {
    await this.db.insert(savedFiles).values(row);
  }

  async markFileReady(userId: string, id: string): Promise<SavedFileRow | undefined> {
    const [row] = await this.db
      .update(savedFiles)
      .set({ ready: true })
      .where(and(eq(savedFiles.id, id), eq(savedFiles.userId, userId)))
      .returning();
    return row;
  }

  async files(userId: string): Promise<SavedFileRow[]> {
    return this.db
      .select()
      .from(savedFiles)
      .where(and(eq(savedFiles.userId, userId), eq(savedFiles.ready, true)))
      .orderBy(sql`${savedFiles.createdAt} desc`);
  }

  async file(userId: string, id: string): Promise<SavedFileRow | undefined> {
    const [row] = await this.db
      .select()
      .from(savedFiles)
      .where(and(eq(savedFiles.id, id), eq(savedFiles.userId, userId)));
    return row;
  }

  /** Bytes in use, counting unfinished uploads so they cannot be used to go over. */
  async storageUsed(userId: string): Promise<number> {
    const [r] = await this.db
      .select({ n: sql<string>`coalesce(sum(${savedFiles.size}), 0)` })
      .from(savedFiles)
      .where(eq(savedFiles.userId, userId));
    return Number(r?.n ?? 0);
  }

  async deleteFile(userId: string, id: string): Promise<SavedFileRow | undefined> {
    const [row] = await this.db
      .delete(savedFiles)
      .where(and(eq(savedFiles.id, id), eq(savedFiles.userId, userId)))
      .returning();
    return row;
  }

  /** Uploads never finished, older than the cut-off. */
  async staleUploads(before: Date): Promise<SavedFileRow[]> {
    return this.db
      .select()
      .from(savedFiles)
      .where(and(eq(savedFiles.ready, false), lt(savedFiles.createdAt, before)));
  }

  async dropFileRow(id: string) {
    await this.db.delete(savedFiles).where(eq(savedFiles.id, id));
  }
}
