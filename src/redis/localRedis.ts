import Redis from 'ioredis';
import { UrlModel, ClickModel, LogModel, db } from '../database/localDb';

// Safe Redis configuration
const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';

class LocalRedis {
  private redisClient: Redis | null = null;
  private isConnected = false;

  // In-memory fallbacks when Redis is not available
  private fallbackCache = new Map<string, { value: any; expiresAt: number }>();
  private fallbackRateLimits = new Map<string, { count: number; resetAt: number }>();

  // Queue properties
  private queue: Array<{ type: 'analytics' | 'cleanup' | 'cacheRefresh'; data: any }> = [];
  private isProcessingQueue = false;

  constructor() {
    this.initRedis();

    // Start background cron-like cleanups and workers
    setInterval(() => {
      this.cleanupExpiredCacheFallback();
    }, 10000); // Clean fallback cache every 10s

    setInterval(() => {
      this.pushJob('cleanup', {});
    }, 60000); // Run expired URL cleanup job every 1 min
  }

  private initRedis() {
    const redisUrl = process.env.REDIS_URL?.trim();
    if (!redisUrl) {
      console.log('[Redis] No REDIS_URL configured. Operating in in-memory fallback mode.');
      this.isConnected = false;
      this.redisClient = null;
      return;
    }

    try {
      console.log(`[Redis] Connecting to Redis instance at ${redisUrl}...`);
      
      this.redisClient = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        connectTimeout: 2000,
        reconnectOnError: () => true
      });

      this.redisClient.on('connect', () => {
        this.isConnected = true;
        console.log('[Redis] Connected to real Redis server successfully.');
      });

      this.redisClient.on('error', (err) => {
        if (this.isConnected) {
          console.warn('[Redis] Connection lost. Falling back to in-memory state.', err.message);
        }
        this.isConnected = false;
      });
    } catch (err) {
      console.error('[Redis] Failed to initialize Redis client. Operating in fallback mode.', err);
      this.isConnected = false;
    }
  }

  // --- 1. Cache Implementation ---
  public async get<T>(key: string): Promise<T | null> {
    if (this.isConnected && this.redisClient) {
      try {
        const val = await this.redisClient.get(key);
        return val ? JSON.parse(val) as T : null;
      } catch (err) {
        console.error('[Redis] GET failed, reading from fallback cache:', err);
      }
    }

    // Fallback logic
    const entry = this.fallbackCache.get(key);
    if (!entry) return null;

    if (Date.now() > entry.expiresAt) {
      this.fallbackCache.delete(key);
      return null;
    }

    return entry.value as T;
  }

  public async set(key: string, value: any, ttlSeconds: number = 3600): Promise<void> {
    const stringified = JSON.stringify(value);

    if (this.isConnected && this.redisClient) {
      try {
        await this.redisClient.set(key, stringified, 'EX', ttlSeconds);
        return;
      } catch (err) {
        console.error('[Redis] SET failed, saving to fallback cache:', err);
      }
    }

    // Fallback logic
    this.fallbackCache.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000
    });
  }

  public getClient(): Redis | null {
    return this.redisClient;
  }

  public isLive(): boolean {
    return this.isConnected && this.redisClient !== null;
  }

  public async rpush(key: string, value: string): Promise<number> {
    if (this.isConnected && this.redisClient) {
      try {
        return await this.redisClient.rpush(key, value);
      } catch (err) {
        console.error('[Redis] RPUSH failed:', err);
      }
    }
    return 0;
  }

  public async lpop(key: string): Promise<string | null> {
    if (this.isConnected && this.redisClient) {
      try {
        return await this.redisClient.lpop(key);
      } catch (err) {
        console.error('[Redis] LPOP failed:', err);
      }
    }
    return null;
  }

  public async llen(key: string): Promise<number> {
    if (this.isConnected && this.redisClient) {
      try {
        return await this.redisClient.llen(key);
      } catch (err) {
        console.error('[Redis] LLEN failed:', err);
      }
    }
    return 0;
  }

  public async del(key: string): Promise<void> {
    if (this.isConnected && this.redisClient) {
      try {
        await this.redisClient.del(key);
        return;
      } catch (err) {
        console.error('[Redis] DEL failed, removing from fallback cache:', err);
      }
    }

    // Fallback logic
    this.fallbackCache.delete(key);
  }

  public async keys(pattern: string): Promise<string[]> {
    if (this.isConnected && this.redisClient) {
      try {
        return await this.redisClient.keys(pattern);
      } catch (err) {
        console.error('[Redis] KEYS failed, fallback querying:', err);
      }
    }

    // Fallback logic
    const regex = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$');
    return Array.from(this.fallbackCache.keys()).filter(k => regex.test(k));
  }

  private cleanupExpiredCacheFallback() {
    const now = Date.now();
    for (const [key, entry] of this.fallbackCache.entries()) {
      if (now > entry.expiresAt) {
        this.fallbackCache.delete(key);
      }
    }
  }

  // --- 2. Rate Limiting ---
  public async limitRate(key: string, limit: number, windowMs: number): Promise<{
    allowed: boolean;
    current: number;
    limit: number;
    resetTime: number;
  }> {
    if (this.isConnected && this.redisClient) {
      try {
        const count = await this.redisClient.incr(key);
        if (count === 1) {
          await this.redisClient.pexpire(key, windowMs);
        }
        const ttl = await this.redisClient.pttl(key);
        const resetTime = Date.now() + (ttl > 0 ? ttl : windowMs);
        const allowed = count <= limit;
        return { allowed, current: count, limit, resetTime };
      } catch (err) {
        console.error('[Redis] limitRate failed, using fallback rate limiter:', err);
      }
    }

    // Fallback Rate Limiter (sliding window simulation)
    const now = Date.now();
    const limiter = this.fallbackRateLimits.get(key);

    if (!limiter || now > limiter.resetAt) {
      const resetAt = now + windowMs;
      this.fallbackRateLimits.set(key, { count: 1, resetAt });
      return { allowed: true, current: 1, limit, resetTime: resetAt };
    }

    limiter.count += 1;
    const allowed = limiter.count <= limit;
    return {
      allowed,
      current: limiter.count,
      limit,
      resetTime: limiter.resetAt
    };
  }

  // --- 3. Redis Queue & Background Workers ---
  public pushJob(type: 'analytics' | 'cleanup' | 'cacheRefresh', data: any) {
    this.queue.push({ type, data });
    this.processQueue();
  }

  private async processQueue() {
    if (this.isProcessingQueue) return;
    this.isProcessingQueue = true;

    while (this.queue.length > 0) {
      const job = this.queue.shift();
      if (!job) continue;

      try {
        switch (job.type) {
          case 'analytics':
            await this.handleAnalyticsJob(job.data);
            break;
          case 'cleanup':
            await this.handleExpiredUrlsJob();
            break;
          case 'cacheRefresh':
            await this.handleCacheRefreshJob(job.data);
            break;
        }
      } catch (err) {
        console.error(`Error processing background queue job (${job.type}):`, err);
        await db.log('error', `Background job failed: ${job.type}`, { error: String(err) });
      }
    }

    this.isProcessingQueue = false;
  }

  // Analytics worker: creates click log and updates URL counter asynchronously in MongoDB
  private async handleAnalyticsJob(data: {
    urlId: string;
    shortCode: string;
    ip: string;
    userAgent: string;
    referrer: string;
    country?: string;
    city?: string;
    browser: string;
    device: string;
    os: string;
  }) {
    // Determine uniqueness (e.g. unique IP per shortCode in the last 24h)
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    
    const existingClick = await ClickModel.findOne({
      shortCode: data.shortCode,
      ip: data.ip,
      timestamp: { $gte: twentyFourHoursAgo }
    });
    
    const isUnique = !existingClick;

    // Build click record
    const click = {
      id: `click-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      urlId: data.urlId,
      shortCode: data.shortCode,
      timestamp: new Date().toISOString(),
      ip: data.ip,
      userAgent: data.userAgent,
      referrer: data.referrer || 'Direct',
      country: data.country || 'United States',
      city: data.city || 'San Francisco',
      browser: data.browser,
      device: data.device,
      os: data.os,
      isUnique
    };

    // Save Click to MongoDB
    await ClickModel.create(click);

    // Update the URL click count
    const url = await UrlModel.findOneAndUpdate(
      { id: data.urlId },
      { $inc: { clicksCount: 1 }, $set: { updatedAt: new Date().toISOString() } },
      { new: true }
    );

    if (url) {
      // Update Redis cache for this URL as well to keep in sync
      const cacheKey = `url:redirect:${data.shortCode}`;
      await this.set(cacheKey, url, 300); // refresh 5 min TTL
    }

    await db.log('api', `Asynchronous analytics logged for click on: /${data.shortCode}`, { clickId: click.id });
  }

  // Expired URL cleanup job
  private async handleExpiredUrlsJob() {
    const now = new Date().toISOString();
    
    // Find URLs that are enabled but expired
    const expiredUrls = await UrlModel.find({
      isEnabled: true,
      expiresAt: { $exists: true, $ne: null, $lt: now }
    });

    let deactivatedCount = 0;
    for (const url of expiredUrls) {
      url.isEnabled = false;
      url.updatedAt = new Date().toISOString();
      await url.save();
      deactivatedCount++;
      
      // Evict from Redis Cache immediately
      await this.del(`url:redirect:${url.shortCode}`);
      if (url.customAlias) {
        await this.del(`url:redirect:${url.customAlias}`);
      }
    }

    if (deactivatedCount > 0) {
      await db.log('info', `Automated background job deactivated ${deactivatedCount} expired URLs.`);
    }
  }

  // Cache Refresh worker: pre-populates or updates popular key values
  private async handleCacheRefreshJob(data: { shortCode: string }) {
    const url = await UrlModel.findOne({ shortCode: data.shortCode, isEnabled: true, isDeleted: false });
    if (url) {
      await this.set(`url:redirect:${data.shortCode}`, url, 600); // 10 min cache
      await db.log('info', `Cache pre-warmed for key: url:redirect:${data.shortCode}`);
    }
  }
}

export const redis = new LocalRedis();
export default redis;
