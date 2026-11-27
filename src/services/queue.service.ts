import { redis } from '../redis/localRedis';
import { UrlModel, ClickModel, LogModel, db } from '../database/localDb';

export interface ClickJobPayload {
  urlId: string;
  shortCode: string;
  ip: string;
  userAgent: string;
  referrer: string;
  country: string;
  city: string;
  browser: string;
  device: string;
  os: string;
}

export interface CleanupJobPayload {
  triggeredBy?: string;
}

export interface CacheRefreshPayload {
  shortCode: string;
}

export type QueueJob =
  | { id: string; type: 'analytics'; data: ClickJobPayload; attempts: number; timestamp: number }
  | { id: string; type: 'cleanup'; data: CleanupJobPayload; attempts: number; timestamp: number }
  | { id: string; type: 'cacheRefresh'; data: CacheRefreshPayload; attempts: number; timestamp: number };

const REDIS_QUEUE_KEY = 'queue:shortlink:jobs';
const REDIS_FAILED_KEY = 'queue:shortlink:failed';
const MAX_ATTEMPTS = 3;

export class QueueService {
  private isRunning = false;
  private workerTimeout: NodeJS.Timeout | null = null;
  private fallbackQueue: QueueJob[] = [];
  private isProcessing = false;

  constructor() {
    this.start();
  }

  public async enqueue(type: 'analytics', data: ClickJobPayload): Promise<string>;
  public async enqueue(type: 'cleanup', data: CleanupJobPayload): Promise<string>;
  public async enqueue(type: 'cacheRefresh', data: CacheRefreshPayload): Promise<string>;
  public async enqueue(type: QueueJob['type'], data: any): Promise<string> {
    const job: QueueJob = {
      id: `job-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
      type: type as any,
      data,
      attempts: 0,
      timestamp: Date.now()
    };

    const serialized = JSON.stringify(job);

    if (redis.isLive()) {
      await redis.rpush(REDIS_QUEUE_KEY, serialized);
    } else {
      this.fallbackQueue.push(job);
    }

    // Trigger immediate loop if idle
    this.scheduleNextTick(10);
    return job.id;
  }

  public async enqueueAnalytics(data: ClickJobPayload) {
    return this.enqueue('analytics', data);
  }

  public async enqueueCleanup() {
    return this.enqueue('cleanup', {});
  }

  public async enqueueCacheRefresh(shortCode: string) {
    return this.enqueue('cacheRefresh', { shortCode });
  }

  public start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.scheduleNextTick(100);

    // Periodic cleanup trigger every 60s
    setInterval(() => {
      this.enqueueCleanup().catch((err) => console.error('[QueueService] Cleanup cron trigger error:', err));
    }, 60000);
  }

  public stop() {
    this.isRunning = false;
    if (this.workerTimeout) {
      clearTimeout(this.workerTimeout);
      this.workerTimeout = null;
    }
  }

  private scheduleNextTick(delayMs: number = 50) {
    if (!this.isRunning || this.workerTimeout) return;
    this.workerTimeout = setTimeout(() => {
      this.workerTimeout = null;
      this.processQueueLoop();
    }, delayMs);
  }

  private async processQueueLoop() {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      let job: QueueJob | null = null;

      // 1. Check Redis queue first
      if (redis.isLive()) {
        // Flush any fallback items into Redis if reconnected
        while (this.fallbackQueue.length > 0) {
          const item = this.fallbackQueue.shift();
          if (item) {
            await redis.rpush(REDIS_QUEUE_KEY, JSON.stringify(item));
          }
        }

        const raw = await redis.lpop(REDIS_QUEUE_KEY);
        if (raw) {
          try {
            job = JSON.parse(raw);
          } catch {
            console.error('[QueueService] Corrupt job payload popped from Redis:', raw);
          }
        }
      } else if (this.fallbackQueue.length > 0) {
        job = this.fallbackQueue.shift() || null;
      }

      if (job) {
        await this.handleJob(job);
        // Continue processing aggressively while items exist
        this.isProcessing = false;
        this.scheduleNextTick(10);
        return;
      }
    } catch (err) {
      console.error('[QueueService] Error in worker processing loop:', err);
    } finally {
      this.isProcessing = false;
    }

    // If queue is empty, idle check every 250ms
    this.scheduleNextTick(250);
  }

  private async handleJob(job: QueueJob) {
    job.attempts += 1;
    try {
      switch (job.type) {
        case 'analytics':
          await this.processAnalytics(job.data);
          break;
        case 'cleanup':
          await this.processCleanup();
          break;
        case 'cacheRefresh':
          await this.processCacheRefresh(job.data.shortCode);
          break;
      }
    } catch (err) {
      console.error(`[QueueService] Job ${job.id} (${job.type}) failed attempt ${job.attempts}/${MAX_ATTEMPTS}:`, err);
      if (job.attempts < MAX_ATTEMPTS) {
        // Re-queue with exponential backoff delay
        if (redis.isLive()) {
          await redis.rpush(REDIS_QUEUE_KEY, JSON.stringify(job));
        } else {
          this.fallbackQueue.push(job);
        }
      } else {
        console.error(`[QueueService] Job ${job.id} exhausted all ${MAX_ATTEMPTS} retries. Moving to dead letter queue.`);
        if (redis.isLive()) {
          await redis.rpush(REDIS_FAILED_KEY, JSON.stringify({ ...job, failedAt: new Date().toISOString(), error: String(err) }));
        }
        await db.log('error', `Background job permanently failed: ${job.type}`, { jobId: job.id, error: String(err) });
      }
    }
  }

  private async processAnalytics(data: ClickJobPayload) {
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

    const existingClick = await ClickModel.findOne({
      shortCode: data.shortCode,
      ip: data.ip,
      timestamp: { $gte: twentyFourHoursAgo }
    });

    const isUnique = !existingClick;

    const clickRecord = {
      id: `click-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      urlId: data.urlId,
      shortCode: data.shortCode,
      timestamp: new Date().toISOString(),
      ip: data.ip,
      userAgent: data.userAgent || 'Unknown',
      referrer: data.referrer || 'Direct',
      country: data.country || 'Unknown',
      city: data.city || 'Unknown',
      browser: data.browser || 'Other',
      device: data.device || 'Desktop',
      os: data.os || 'Other',
      isUnique
    };

    // Save click record
    await ClickModel.create(clickRecord);

    // Increment URL counter in MongoDB
    const updatedUrl = await UrlModel.findOneAndUpdate(
      { id: data.urlId },
      { $inc: { clicksCount: 1 }, $set: { updatedAt: new Date().toISOString() } },
      { new: true }
    );

    if (updatedUrl) {
      // Refresh Redis redirect cache
      await redis.set(`url:redirect:${data.shortCode}`, updatedUrl, 300);
      if (updatedUrl.customAlias && updatedUrl.customAlias !== data.shortCode) {
        await redis.set(`url:redirect:${updatedUrl.customAlias}`, updatedUrl, 300);
      }
    }

    await db.log('api', `Processed analytics click for /${data.shortCode}`, { clickId: clickRecord.id, isUnique });
  }

  private async processCleanup() {
    const now = new Date().toISOString();
    const expiredUrls = await UrlModel.find({
      isEnabled: true,
      expiresAt: { $exists: true, $ne: null, $lt: now }
    });

    let count = 0;
    for (const url of expiredUrls) {
      url.isEnabled = false;
      url.updatedAt = new Date().toISOString();
      await url.save();
      count++;

      await redis.del(`url:redirect:${url.shortCode}`);
      if (url.customAlias) {
        await redis.del(`url:redirect:${url.customAlias}`);
      }
    }

    if (count > 0) {
      await db.log('info', `Automated job deactivated and evicted ${count} expired short links.`);
    }
  }

  private async processCacheRefresh(shortCode: string) {
    const url = await UrlModel.findOne({ shortCode, isEnabled: true, isDeleted: false });
    if (url) {
      await redis.set(`url:redirect:${shortCode}`, url, 600);
      if (url.customAlias) {
        await redis.set(`url:redirect:${url.customAlias}`, url, 600);
      }
    }
  }

  public async getQueueLength(): Promise<number> {
    if (redis.isLive()) {
      return await redis.llen(REDIS_QUEUE_KEY);
    }
    return this.fallbackQueue.length;
  }
}

export const queueService = new QueueService();
