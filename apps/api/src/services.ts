import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { QUEUES, type QueueName } from '@ope/jobs';
import { createDb, JobsRepo, loadConfig, makeQueue, Storage, type Config } from '@ope/jobs/server';
import type { Queue } from 'bullmq';
import { Redis } from 'ioredis';

/**
 * Connections the API uses: Postgres, Redis, BullMQ queues and storage. Each is
 * made on first use, so routes that need none of them (health) work without them.
 */
@Injectable()
export class Services implements OnModuleDestroy {
  readonly config: Config = loadConfig();
  private _repo?: JobsRepo;
  private _redis?: Redis;
  private _storage?: Storage;
  private readonly queues = new Map<QueueName, Queue>();

  get repo(): JobsRepo {
    return (this._repo ??= new JobsRepo(createDb(this.config.databaseUrl)));
  }

  get redis(): Redis {
    return (this._redis ??= new Redis(this.config.redisUrl, { maxRetriesPerRequest: 2 }));
  }

  get storage(): Storage {
    return (this._storage ??= new Storage(this.config.s3));
  }

  queue(name: QueueName): Queue {
    let q = this.queues.get(name);
    if (!q) {
      if (!QUEUES.includes(name)) throw new Error(`Unknown queue ${name}`);
      q = makeQueue(name, this.config.redisUrl);
      this.queues.set(name, q);
    }
    return q;
  }

  async onModuleDestroy() {
    await Promise.all([...this.queues.values()].map((q) => q.close()));
    this._redis?.disconnect();
    this._storage?.destroy();
    await this._repo?.close();
  }
}
