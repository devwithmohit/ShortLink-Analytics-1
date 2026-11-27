import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import helmet from 'helmet';
import compression from 'compression';
import pino from 'pino';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { createServer as createViteServer } from 'vite';

import {
  connectDatabase,
  UserModel,
  UrlModel,
  ClickModel,
  ApiKeyModel,
  LogModel,
  db
} from './src/database/localDb';
import { redis } from './src/redis/localRedis';
import { queueService } from './src/services/queue.service';
import { swaggerDocument } from './src/docs/swagger';
import {
  requireAuth,
  requireAdmin,
  requireAuthOrApiKey,
  optionalAuth,
  signAccessToken,
  signRefreshToken,
  verifyJwtToken,
  revokeToken,
  AuthenticatedRequest
} from './src/middleware/auth';
import {
  RegisterSchema,
  LoginSchema,
  RefreshTokenSchema,
  ChangePasswordSchema,
  ForgotPasswordSchema,
  ResetPasswordSchema,
  UpdateProfileSchema,
  CreateUrlSchema,
  UpdateUrlSchema,
  UnlockUrlSchema,
  CreateApiKeySchema,
  BlockUserSchema,
  validateBody
} from './src/validations/schemas';
import { redirectRouter, rootRedirectHandler } from './src/routes/redirect.routes';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Initialize Structured Logger (Pino)
const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  formatters: {
    level: (label) => ({ level: label })
  },
  timestamp: pino.stdTimeFunctions.isoTime
});

const httpLogger = pinoHttp({
  logger,
  autoLogging: {
    ignore: (req) =>
      Boolean(
        req.url?.startsWith('/src') ||
          req.url?.startsWith('/@vite') ||
          req.url?.startsWith('/assets') ||
          req.url?.startsWith('/favicon.ico') ||
          req.url === '/health'
      )
  }
});

// Trust proxy for reverse proxies / Cloud Run container ingress
app.set('trust proxy', true);

// ==================== SECURITY & BASE MIDDLEWARE ====================

app.use(
  helmet({
    contentSecurityPolicy: false, // Permit Vite runtime scripts and dev preview
    crossOriginEmbedderPolicy: false
  })
);
app.use(compression());
app.use(express.json({ limit: '1mb' }));
app.use(httpLogger);

// CORS configuration
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Api-Key');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// ==================== RATE LIMITING MIDDLEWARE ====================

async function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    const apiKeyHeader = req.headers['x-api-key'] as string | undefined;

    let limitKey = `rate:ip:${req.ip || '127.0.0.1'}`;
    let limitCount = 60; // default 60 req/min for anonymous IP
    let limitType = 'IP';

    if (apiKeyHeader) {
      limitKey = `rate:apikey:${apiKeyHeader}`;
      limitCount = 300; // 300 req/min for developer API keys
      limitType = 'APIKey';
    } else if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const decoded = verifyJwtToken(token);
      if (decoded && decoded.id) {
        limitKey = `rate:user:${decoded.id}`;
        limitCount = 120; // 120 req/min for authenticated users
        limitType = 'User';
      }
    }

    const limiter = await redis.limitRate(limitKey, limitCount, 60000);

    res.setHeader('X-RateLimit-Limit', limitCount);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, limitCount - limiter.current));
    res.setHeader('X-RateLimit-Reset', Math.ceil(limiter.resetTime / 1000));

    if (!limiter.allowed) {
      await db.log('warn', `Rate limit exceeded for ${limitType}: ${limitKey}`, { ip: req.ip });
      return res.status(429).json({
        error: 'Too Many Requests',
        message: `Rate limit of ${limitCount} requests per minute exceeded for this ${limitType}.`
      });
    }

    next();
  } catch (err) {
    next(err);
  }
}

app.use(rateLimitMiddleware);

// ==================== OBSERVABILITY / PROBES ====================

app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
});

app.get('/ready', async (req, res) => {
  const isDbReady = UserModel.isConnected();
  const isRedisReady = redis.isLive();
  const queueLength = await queueService.getQueueLength();

  res.status(isDbReady ? 200 : 503).json({
    status: isDbReady ? 'ready' : 'degraded',
    database: isDbReady ? 'connected' : 'in-memory-fallback',
    redis: isRedisReady ? 'connected' : 'in-memory-fallback',
    pendingQueueJobs: queueLength,
    timestamp: new Date().toISOString()
  });
});

app.get('/live', (req, res) => {
  res.status(200).send('OK');
});

// ==================== SWAGGER / OPENAPI DOCS ====================

app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
app.get('/docs', (req, res) => res.redirect('/api/docs'));

// ==================== API ROUTER ====================

const apiRouter = express.Router();

// Mirror observability under /api for consistency
apiRouter.get('/health', (req, res) => {
  res.json({ status: 'healthy', uptime: process.uptime(), timestamp: new Date().toISOString() });
});
apiRouter.get('/ready', async (req, res) => {
  const isDbReady = UserModel.isConnected();
  res.status(isDbReady ? 200 : 503).json({
    status: isDbReady ? 'ready' : 'degraded',
    database: isDbReady ? 'connected' : 'fallback'
  });
});
apiRouter.get('/live', (req, res) => res.status(200).send('OK'));

// ---------- AUTHENTICATION MODULE ----------

// POST /api/auth/register
apiRouter.post('/auth/register', validateBody(RegisterSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name, email, password } = req.body;

    const existing = await UserModel.findOne({ email });
    if (existing) {
      return res.status(409).json({ error: 'Conflict', message: 'An account with this email address already exists.' });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const newUser = {
      id: `usr-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      email,
      passwordHash,
      name,
      role: 'user' as const,
      isBlocked: false,
      isVerified: true,
      createdAt: new Date().toISOString()
    };

    try {
      await UserModel.create(newUser);
    } catch (createErr: any) {
      if (createErr && createErr.code === 11000) {
        return res.status(409).json({ error: 'Conflict', message: 'An account with this email already exists.' });
      }
      throw createErr;
    }

    const token = signAccessToken({ id: newUser.id, email: newUser.email, role: newUser.role, name: newUser.name });
    const refreshToken = signRefreshToken(newUser.id);

    await db.log('auth', `New user registered: ${newUser.email}`, { userId: newUser.id });

    res.status(201).json({
      message: 'Account successfully registered.',
      token,
      refreshToken,
      user: {
        id: newUser.id,
        email: newUser.email,
        name: newUser.name,
        role: newUser.role,
        createdAt: newUser.createdAt
      }
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
apiRouter.post('/auth/login', validateBody(LoginSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password } = req.body;

    const user = await UserModel.findOne({ email });
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Invalid credentials provided.' });
    }

    if (user.isBlocked) {
      return res.status(403).json({ error: 'Forbidden', message: 'This account has been suspended by administration.' });
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Invalid credentials provided.' });
    }

    const token = signAccessToken({ id: user.id, email: user.email, role: user.role, name: user.name });
    const refreshToken = signRefreshToken(user.id);

    await db.log('auth', `User logged in: ${user.email}`, { userId: user.id });

    res.json({
      message: 'Authentication successful.',
      token,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        createdAt: user.createdAt
      }
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout
apiRouter.post('/auth/logout', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      await revokeToken(token);
    }
    res.json({ message: 'Successfully logged out. Session has been revoked.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/refresh
apiRouter.post('/auth/refresh', validateBody(RefreshTokenSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { refreshToken } = req.body;
    const decoded = verifyJwtToken(refreshToken);

    if (!decoded || decoded.tokenType !== 'refresh') {
      return res.status(401).json({ error: 'Unauthorized', message: 'Refresh token is expired or invalid.' });
    }

    const user = await UserModel.findOne({ id: decoded.id });
    if (!user || user.isBlocked) {
      return res.status(403).json({ error: 'Forbidden', message: 'Associated account is invalid or suspended.' });
    }

    const newToken = signAccessToken({ id: user.id, email: user.email, role: user.role, name: user.name });
    const newRefreshToken = signRefreshToken(user.id);

    res.json({
      token: newToken,
      refreshToken: newRefreshToken
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/change-password
apiRouter.post(
  '/auth/change-password',
  requireAuth,
  validateBody(ChangePasswordSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { currentPassword, newPassword } = req.body;
      const user = await UserModel.findOne({ id: req.user!.id });
      if (!user) {
        return res.status(404).json({ error: 'Not Found', message: 'User not found.' });
      }

      const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!isMatch) {
        return res.status(400).json({ error: 'Bad Request', message: 'Current password does not match.' });
      }

      const salt = await bcrypt.genSalt(10);
      user.passwordHash = await bcrypt.hash(newPassword, salt);
      await user.save();

      // Invalidate current JWT session
      if (req.token) {
        await revokeToken(req.token);
      }

      await db.log('auth', `Password changed for user: ${user.email}`);
      res.json({ message: 'Password updated successfully. Please log in again.' });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/auth/forgot-password (Fixed redundant /api prefix)
apiRouter.post(
  '/auth/forgot-password',
  validateBody(ForgotPasswordSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email } = req.body;
      const user = await UserModel.findOne({ email });

      // Always respond with success to prevent user enumeration
      if (!user) {
        return res.json({
          message: 'If an account exists with that email, a 6-digit reset code has been dispatched.'
        });
      }

      const resetCode = Math.floor(100000 + Math.random() * 900000).toString();
      await redis.set(`pwdreset:${email}`, { code: resetCode }, 900); // 15 min TTL

      await db.log('auth', `Password reset code requested for ${email}: [${resetCode}]`, {
        email,
        demoCode: resetCode
      });

      res.json({
        message: 'Password reset code generated and sent.',
        demoCode: resetCode
      });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/auth/reset-password (Fixed redundant /api prefix)
apiRouter.post(
  '/auth/reset-password',
  validateBody(ResetPasswordSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, code, newPassword } = req.body;
      const user = await UserModel.findOne({ email });
      if (!user) {
        return res.status(400).json({ error: 'Bad Request', message: 'Invalid or expired password reset request.' });
      }

      const cached = await redis.get<{ code: string }>(`pwdreset:${email}`);

      if (!cached || cached.code !== code) {
        return res.status(400).json({ error: 'Bad Request', message: 'Invalid or expired 6-digit reset code.' });
      }

      const salt = await bcrypt.genSalt(10);
      user.passwordHash = await bcrypt.hash(newPassword, salt);
      await user.save();

      await redis.del(`pwdreset:${email}`);
      await db.log('auth', `Password successfully reset for account: ${email}`);

      res.json({ message: 'Password has been reset successfully. You can now log in.' });
    } catch (err) {
      next(err);
    }
  }
);

// ---------- USER MANAGEMENT MODULE ----------

// GET /api/user/profile
apiRouter.get('/user/profile', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const user = await UserModel.findOne({ id: req.user!.id });
    if (!user) return res.status(404).json({ error: 'User not found' });

    res.json({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      isVerified: user.isVerified,
      createdAt: user.createdAt
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/user/profile
apiRouter.put(
  '/user/profile',
  requireAuth,
  validateBody(UpdateProfileSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { name, email } = req.body;
      const user = await UserModel.findOne({ id: req.user!.id });
      if (!user) return res.status(404).json({ error: 'User not found' });

      if (email && email !== user.email) {
        const conflict = await UserModel.findOne({ email });
        if (conflict) {
          return res.status(409).json({ error: 'Conflict', message: 'Email already taken by another account.' });
        }
        user.email = email;
      }
      if (name) user.name = name;

      await user.save();
      res.json({
        message: 'Profile updated successfully.',
        user: { id: user.id, email: user.email, name: user.name, role: user.role }
      });
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/user/profile (Account Self-Deletion)
apiRouter.delete('/user/profile', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const user = await UserModel.findOne({ id: req.user!.id });
    if (!user) return res.status(404).json({ error: 'User not found' });

    // Soft delete associated URLs
    const urls = await UrlModel.find({ userId: user.id });
    for (const url of urls) {
      url.isDeleted = true;
      await url.save();
      await redis.del(`url:redirect:${url.shortCode}`);
      if (url.customAlias) await redis.del(`url:redirect:${url.customAlias}`);
    }

    await UserModel.deleteOne({ id: user.id });
    if (req.token) {
      await revokeToken(req.token);
    }

    await db.log('admin', `User deleted their account: ${user.email}`);
    res.json({ message: 'Account and associated links successfully purged.' });
  } catch (err) {
    next(err);
  }
});

// ---------- SHORT URL MANAGEMENT MODULE ----------

// Helper: base64url slug generator
function generateSlug(length: number = 6): string {
  return crypto.randomBytes(length).toString('base64url').substring(0, length);
}

// POST /api/url (Supports guest creation, Bearer JWT, or X-Api-Key)
apiRouter.post(
  '/url',
  optionalAuth,
  validateBody(CreateUrlSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { originalUrl, customAlias, expiresAt, password } = req.body;
      const userId = req.user ? req.user.id : null;

      let shortCode = customAlias ? customAlias.trim() : '';

      // Check custom alias conflict
      if (shortCode) {
        const collision = await UrlModel.findOne({ shortCode, isDeleted: false });
        if (collision) {
          return res.status(409).json({ error: 'Conflict', message: 'This custom alias code is already in use.' });
        }
      } else {
        // Generate unique 6-character slug with collision avoidance
        let unique = false;
        let attempts = 0;
        while (!unique && attempts < 5) {
          shortCode = generateSlug(6);
          const existing = await UrlModel.findOne({ shortCode, isDeleted: false });
          if (!existing) unique = true;
          attempts++;
        }
        if (!unique) {
          shortCode = `${generateSlug(5)}${Date.now().toString().slice(-2)}`;
        }
      }

      let passwordHash: string | undefined = undefined;
      if (password && password.trim()) {
        const salt = await bcrypt.genSalt(10);
        passwordHash = await bcrypt.hash(password.trim(), salt);
      }

      const newUrl = {
        id: `url-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        userId,
        originalUrl,
        shortCode,
        customAlias: customAlias || undefined,
        expiresAt: expiresAt || undefined,
        passwordHash,
        isEnabled: true,
        isDeleted: false,
        clicksCount: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      try {
        await UrlModel.create(newUrl);
      } catch (err: any) {
        // Concurrency catch for duplicate key (E11000)
        if (err && (err.code === 11000 || err.message?.includes('duplicate key'))) {
          return res.status(409).json({
            error: 'Conflict',
            message: 'A short link with this slug or alias was just claimed. Please choose a different alias.'
          });
        }
        throw err;
      }

      // Pre-warm Redis cache
      await redis.set(`url:redirect:${shortCode}`, newUrl, 600);
      if (customAlias && customAlias !== shortCode) {
        await redis.set(`url:redirect:${customAlias}`, newUrl, 600);
      }

      await db.log('api', `Created short URL: /${shortCode} -> ${originalUrl}`, {
        urlId: newUrl.id,
        shortCode,
        creator: req.user?.email || (userId ? userId : 'Guest')
      });

      const host = req.get('host') || `localhost:${PORT}`;
      const shortUrl = `${req.protocol}://${host}/${shortCode}`;

      res.status(201).json({
        ...newUrl,
        shortUrl,
        isPasswordProtected: Boolean(passwordHash),
        url: newUrl
      });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/url (List, Search, Sort & Paginate URLs)
apiRouter.get('/url', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { search, sortBy = 'createdAt', order = 'desc', page = '1', limit = '10', isEnabled, isDeleted } = req.query as any;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
    const skip = (pageNum - 1) * limitNum;

    const query: any = { userId };

    if (isDeleted === 'true') {
      query.isDeleted = true;
    } else if (isDeleted === 'all') {
      // no isDeleted filter
    } else {
      query.isDeleted = false;
    }

    if (isEnabled === 'true') {
      query.isEnabled = true;
    } else if (isEnabled === 'false') {
      query.isEnabled = false;
    }

    if (search && typeof search === 'string' && search.trim()) {
      const q = search.trim();
      query.$or = [
        { shortCode: { $regex: q, $options: 'i' } },
        { customAlias: { $regex: q, $options: 'i' } },
        { originalUrl: { $regex: q, $options: 'i' } }
      ];
    }

    const sortOrder = order === 'asc' ? 1 : -1;
    const sortField = ['createdAt', 'clicksCount', 'shortCode'].includes(sortBy) ? sortBy : 'createdAt';

    const total = await UrlModel.countDocuments(query);
    const urls = await UrlModel.find(query)
      .sort({ [sortField]: sortOrder })
      .skip(skip)
      .limit(limitNum);

    const host = req.get('host') || `localhost:${PORT}`;

    const enrichedUrls = urls.map((u: any) => ({
      ...u,
      shortUrl: `${req.protocol}://${host}/${u.shortCode}`,
      isPasswordProtected: Boolean(u.passwordHash)
    }));

    res.json({
      urls: enrichedUrls,
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum)
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/url/:id (Update URL)
apiRouter.put(
  '/url/:id',
  requireAuth,
  validateBody(UpdateUrlSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const url = await UrlModel.findOne({ id, userId: req.user!.id, isDeleted: false });
      if (!url) {
        return res.status(404).json({ error: 'Not Found', message: 'URL not found or access denied.' });
      }

      const { originalUrl, isEnabled, expiresAt, password } = req.body;

      if (originalUrl) url.originalUrl = originalUrl;
      if (typeof isEnabled === 'boolean') url.isEnabled = isEnabled;
      if (expiresAt !== undefined) url.expiresAt = expiresAt;

      if (password) {
        const salt = await bcrypt.genSalt(10);
        url.passwordHash = await bcrypt.hash(password.trim(), salt);
      } else if (password === null) {
        url.passwordHash = undefined;
      }

      url.updatedAt = new Date().toISOString();
      await url.save();

      // Invalidate & update cache
      await redis.set(`url:redirect:${url.shortCode}`, url, 600);
      if (url.customAlias) {
        await redis.set(`url:redirect:${url.customAlias}`, url, 600);
      }

      res.json({
        message: 'Short URL updated successfully.',
        url: {
          ...url,
          isPasswordProtected: Boolean(url.passwordHash)
        }
      });
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/url/:id (Soft Delete)
apiRouter.delete('/url/:id', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const url = await UrlModel.findOne({ id, userId: req.user!.id });
    if (!url) {
      return res.status(404).json({ error: 'Not Found', message: 'URL not found.' });
    }

    url.isDeleted = true;
    url.isEnabled = false;
    url.updatedAt = new Date().toISOString();
    await url.save();

    // Evict from Redis Cache
    await redis.del(`url:redirect:${url.shortCode}`);
    if (url.customAlias) {
      await redis.del(`url:redirect:${url.customAlias}`);
    }

    await db.log('api', `Short link soft-deleted: /${url.shortCode}`);
    res.json({ message: 'Short link moved to trash.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/url/:id/restore
apiRouter.post('/url/:id/restore', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const url = await UrlModel.findOne({ id, userId: req.user!.id });
    if (!url) {
      return res.status(404).json({ error: 'Not Found', message: 'URL not found in trash.' });
    }

    url.isDeleted = false;
    url.isEnabled = true;
    url.updatedAt = new Date().toISOString();
    await url.save();

    // Pre-warm cache again
    await redis.set(`url:redirect:${url.shortCode}`, url, 600);

    res.json({ message: 'Short link restored successfully.', url });
  } catch (err) {
    next(err);
  }
});

// POST /api/url/unlock
apiRouter.post('/url/unlock', validateBody(UnlockUrlSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { shortCode, password } = req.body;
    const url = await UrlModel.findOne({
      $or: [{ shortCode }, { customAlias: shortCode }],
      isDeleted: false
    });

    if (!url || !url.passwordHash) {
      return res.status(404).json({ error: 'Not Found', message: 'Protected short link not found.' });
    }

    const matches = await bcrypt.compare(password, url.passwordHash);
    if (!matches) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Incorrect access password.' });
    }

    // Queue analytics asynchronously
    queueService.enqueueAnalytics({
      urlId: url.id,
      shortCode: url.shortCode,
      ip: req.ip || '127.0.0.1',
      userAgent: req.headers['user-agent'] || 'Direct Unlock',
      referrer: req.headers['referer'] || 'Direct',
      country: 'Direct',
      city: 'Direct',
      browser: 'Web Form',
      device: 'Desktop',
      os: 'Other'
    }).catch(console.error);

    res.json({
      success: true,
      destination: url.originalUrl,
      originalUrl: url.originalUrl
    });
  } catch (err) {
    next(err);
  }
});

// ---------- ANALYTICS & TELEMETRY MODULE ----------

// GET /api/analytics/:urlId
apiRouter.get('/analytics/:urlId', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { urlId } = req.params;
    const url = await UrlModel.findOne({ id: urlId, userId: req.user!.id });
    if (!url) {
      return res.status(404).json({ error: 'Not Found', message: 'URL not found or access denied.' });
    }

    const urlClicks = await ClickModel.find({ urlId });
    const totalClicks = urlClicks.length;
    const uniqueVisitors = urlClicks.filter((c: any) => c.isUnique).length;

    const browserStats: { [key: string]: number } = {};
    const deviceStats: { [key: string]: number } = {};
    const osStats: { [key: string]: number } = {};
    const countryStats: { [key: string]: number } = {};
    const referrerStats: { [key: string]: number } = {};

    urlClicks.forEach((c: any) => {
      browserStats[c.browser] = (browserStats[c.browser] || 0) + 1;
      deviceStats[c.device] = (deviceStats[c.device] || 0) + 1;
      osStats[c.os] = (osStats[c.os] || 0) + 1;
      countryStats[c.country] = (countryStats[c.country] || 0) + 1;
      referrerStats[c.referrer] = (referrerStats[c.referrer] || 0) + 1;
    });

    // 1. Daily clicks (last 14 days)
    const dailyTimeline: { date: string; clicks: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 3600 * 1000);
      const dateStr = d.toISOString().slice(0, 10);
      const dayClicks = urlClicks.filter((c: any) => c.timestamp.startsWith(dateStr)).length;
      dailyTimeline.push({ date: dateStr, clicks: dayClicks });
    }

    // 2. Weekly clicks (last 8 weeks)
    const weeklyTimeline: { week: string; clicks: number }[] = [];
    for (let i = 7; i >= 0; i--) {
      const start = new Date(Date.now() - (i + 1) * 7 * 24 * 3600 * 1000);
      const end = new Date(Date.now() - i * 7 * 24 * 3600 * 1000);
      const weekClicks = urlClicks.filter((c: any) => {
        const t = new Date(c.timestamp).getTime();
        return t >= start.getTime() && t < end.getTime();
      }).length;
      weeklyTimeline.push({ week: `W-${start.toISOString().slice(5, 10)}`, clicks: weekClicks });
    }

    // 3. Monthly clicks (last 6 months)
    const monthlyTimeline: { month: string; clicks: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const monthStr = d.toISOString().slice(0, 7);
      const monthClicks = urlClicks.filter((c: any) => c.timestamp.startsWith(monthStr)).length;
      monthlyTimeline.push({ month: monthStr, clicks: monthClicks });
    }

    res.json({
      url,
      totalClicks,
      uniqueVisitors,
      clickTimeline: dailyTimeline,
      aggregations: {
        daily: dailyTimeline,
        weekly: weeklyTimeline,
        monthly: monthlyTimeline
      },
      breakdowns: {
        browser: Object.entries(browserStats).map(([name, value]) => ({ name, value })),
        device: Object.entries(deviceStats).map(([name, value]) => ({ name, value })),
        os: Object.entries(osStats).map(([name, value]) => ({ name, value })),
        country: Object.entries(countryStats).map(([name, value]) => ({ name, value })),
        referrer: Object.entries(referrerStats).map(([name, value]) => ({ name, value }))
      }
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/dashboard/stats
apiRouter.get('/dashboard/stats', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const userUrls = await UrlModel.find({ userId, isDeleted: false });

    const totalUrls = userUrls.length;
    const now = new Date();
    const activeUrls = userUrls.filter((u: any) => u.isEnabled && (!u.expiresAt || new Date(u.expiresAt) > now)).length;
    const expiredUrls = userUrls.filter((u: any) => u.expiresAt && new Date(u.expiresAt) <= now).length;
    const totalClicks = userUrls.reduce((acc: number, u: any) => acc + (u.clicksCount || 0), 0);

    const sortedUrls = [...userUrls].sort((a: any, b: any) => (b.clicksCount || 0) - (a.clicksCount || 0));
    const topUrls = sortedUrls.slice(0, 5);

    const urlIds = userUrls.map((u: any) => u.id);
    const allUserClicks = await ClickModel.find({ urlId: { $in: urlIds } });
    const recentClicks = allUserClicks.sort({ timestamp: -1 }).slice(0, 15);

    res.json({
      totalUrls,
      activeUrls,
      expiredUrls,
      totalClicks,
      topUrls,
      recentClicks
    });
  } catch (err) {
    next(err);
  }
});

// ---------- DEVELOPER API KEYS MODULE ----------

// GET /api/apikeys
apiRouter.get('/apikeys', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const keys = await ApiKeyModel.find({ userId: req.user!.id });
    res.json(keys);
  } catch (err) {
    next(err);
  }
});

// POST /api/apikeys
apiRouter.post(
  '/apikeys',
  requireAuth,
  validateBody(CreateApiKeySchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { name } = req.body;
      const keyString = `slk_live_${crypto.randomBytes(24).toString('hex')}`;

      const newApiKey = {
        id: `key-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        userId: req.user!.id,
        key: keyString,
        name: name.trim(),
        usageCount: 0,
        createdAt: new Date().toISOString()
      };

      await ApiKeyModel.create(newApiKey);
      await redis.set(`apikey:val:${keyString}`, newApiKey, 300);

      await db.log('api', `Generated developer API key: "${newApiKey.name}"`, { keyId: newApiKey.id });
      res.status(201).json(newApiKey);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/apikeys/:id/rotate
apiRouter.post('/apikeys/:id/rotate', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const apiKey = await ApiKeyModel.findOne({ id, userId: req.user!.id });
    if (!apiKey) {
      return res.status(404).json({ error: 'Not Found', message: 'API Key not found.' });
    }

    // Evict old key from Redis cache
    await redis.del(`apikey:val:${apiKey.key}`);

    const newKeyString = `slk_live_${crypto.randomBytes(24).toString('hex')}`;
    apiKey.key = newKeyString;
    apiKey.lastUsedAt = undefined;
    await apiKey.save();

    await redis.set(`apikey:val:${newKeyString}`, apiKey, 300);
    await db.log('api', `Rotated API key credentials for: "${apiKey.name}"`);

    res.json({ message: 'API Key rotated successfully.', apiKey });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/apikeys/:id
apiRouter.delete('/apikeys/:id', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const apiKey = await ApiKeyModel.findOne({ id, userId: req.user!.id });
    if (!apiKey) {
      return res.status(404).json({ error: 'Not Found', message: 'API Key not found.' });
    }

    await redis.del(`apikey:val:${apiKey.key}`);
    await ApiKeyModel.deleteOne({ id });

    await db.log('api', `Revoked API Key: "${apiKey.name}"`);
    res.json({ message: 'API Key revoked and deleted successfully.' });
  } catch (err) {
    next(err);
  }
});

// ---------- ADMIN MODULE ----------

// GET /api/admin/users
apiRouter.get('/admin/users', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const users = await UserModel.find({});
    const safeUsers = users.map((u: any) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      isBlocked: u.isBlocked,
      isVerified: u.isVerified,
      createdAt: u.createdAt
    }));
    res.json(safeUsers);
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/users/:id/block
apiRouter.post(
  '/admin/users/:id/block',
  requireAuth,
  requireAdmin,
  validateBody(BlockUserSchema),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const { isBlocked } = req.body;

      const user = await UserModel.findOne({ id });
      if (!user) return res.status(404).json({ error: 'User not found.' });

      if (user.role === 'admin' && isBlocked) {
        return res.status(400).json({ error: 'Bad Request', message: 'Cannot block administrator accounts.' });
      }

      user.isBlocked = isBlocked;
      await user.save();

      await db.log('admin', `Admin updated block status for ${user.email}: isBlocked=${isBlocked}`);
      res.json({ message: `User account has been ${isBlocked ? 'suspended' : 'reactivated'}.`, user });
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/admin/users/:id (Fixed redundant /api prefix)
apiRouter.delete('/admin/users/:id', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const user = await UserModel.findOne({ id });
    if (!user) return res.status(404).json({ error: 'User not found.' });

    if (user.role === 'admin') {
      return res.status(400).json({ error: 'Bad Request', message: 'Cannot delete administrator accounts.' });
    }

    const urls = await UrlModel.find({ userId: user.id });
    for (const url of urls) {
      await redis.del(`url:redirect:${url.shortCode}`);
      if (url.customAlias) await redis.del(`url:redirect:${url.customAlias}`);
      await ClickModel.deleteMany({ urlId: url.id });
    }
    await UrlModel.deleteMany({ userId: user.id });
    await ApiKeyModel.deleteMany({ userId: user.id });
    await UserModel.deleteOne({ id });

    await db.log('admin', `Admin purged user account: ${user.email}`);
    res.json({ message: 'User account and all associated resources permanently deleted.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/analytics
apiRouter.get('/admin/analytics', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const totalUsers = await UserModel.countDocuments({});
    const totalUrls = await UrlModel.countDocuments({ isDeleted: false });
    const totalClicks = await ClickModel.countDocuments({});
    const totalApiKeys = await ApiKeyModel.countDocuments({});
    const logs = await LogModel.find({}).sort({ timestamp: -1 }).limit(50);
    const queueLength = await queueService.getQueueLength();

    const metrics = {
      totalSystemUsers: totalUsers,
      totalSystemUrls: totalUrls,
      totalSystemClicks: totalClicks,
      totalSystemApiKeys: totalApiKeys,
      pendingQueueJobs: queueLength
    };

    res.json({
      totalUsers,
      totalUrls,
      totalClicks,
      totalApiKeys,
      pendingQueueJobs: queueLength,
      metrics,
      logs
    });
  } catch (err) {
    next(err);
  }
});

// Mount /api router
app.use('/api', apiRouter);

// Mount dedicated /r/:shortCode router
app.use(redirectRouter);

// Root high-performance redirection GET /:shortCode
app.use(rootRedirectHandler);

// ==================== GLOBAL ERROR HANDLER ====================

app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  logger.error({ err, path: req.path, method: req.method }, 'Unhandled API exception');

  const status = err.status || err.statusCode || 500;
  res.status(status).json({
    error: err.name || 'InternalServerError',
    message: err.message || 'An unexpected server error occurred.',
    ...(process.env.NODE_ENV !== 'production' && { stack: err.stack })
  });
});

// ==================== FRONTEND & SERVER STARTUP ====================

let serverInstance: any = null;

export async function startServer() {
  await connectDatabase();

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/r/')) {
        return res.status(404).json({ error: 'Not Found', message: `Cannot ${req.method} ${req.path}` });
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  serverInstance = app.listen(PORT, '0.0.0.0', () => {
    logger.info(`[ShortLink Server] Server running actively on http://0.0.0.0:${PORT}`);
  });

  return serverInstance;
}

// Graceful Shutdown handling
function handleGracefulShutdown(signal: string) {
  logger.info(`Received ${signal}. Shutting down gracefully...`);
  queueService.stop();

  if (serverInstance) {
    serverInstance.close(() => {
      logger.info('HTTP server closed.');
      process.exit(0);
    });
  } else {
    process.exit(0);
  }

  // Force exit after 10 seconds if lingering connections exist
  setTimeout(() => {
    logger.warn('Forcing immediate shutdown after timeout.');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => handleGracefulShutdown('SIGTERM'));
process.on('SIGINT', () => handleGracefulShutdown('SIGINT'));

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

export { app };
