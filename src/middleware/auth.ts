import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { redis } from '../redis/localRedis';
import { UserModel, ApiKeyModel } from '../database/localDb';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: 'user' | 'admin';
  name?: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  apiKeyContext?: any;
  token?: string;
}

const JWT_SECRET = process.env.JWT_SECRET || 'slk-jwt-super-secret-key-102938';
const ACCESS_TOKEN_TTL_SECONDS = 3600; // 1 hour
const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 3600; // 7 days

// ==================== JWT UTILITIES ====================

export function signAccessToken(payload: { id: string; email: string; role: 'user' | 'admin'; name?: string }): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const exp = Math.floor(Date.now() / 1000) + ACCESS_TOKEN_TTL_SECONDS;
  const jti = crypto.randomUUID();
  const tokenPayload = { ...payload, exp, jti, tokenType: 'access' };

  const base64Header = Buffer.from(JSON.stringify(header)).toString('base64url');
  const base64Payload = Buffer.from(JSON.stringify(tokenPayload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${base64Header}.${base64Payload}`)
    .digest('base64url');

  return `${base64Header}.${base64Payload}.${signature}`;
}

export function signRefreshToken(userId: string): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const exp = Math.floor(Date.now() / 1000) + REFRESH_TOKEN_TTL_SECONDS;
  const jti = crypto.randomUUID();
  const tokenPayload = { id: userId, exp, jti, tokenType: 'refresh' };

  const base64Header = Buffer.from(JSON.stringify(header)).toString('base64url');
  const base64Payload = Buffer.from(JSON.stringify(tokenPayload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${base64Header}.${base64Payload}`)
    .digest('base64url');

  return `${base64Header}.${base64Payload}.${signature}`;
}

export function verifyJwtToken(token: string): any | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [base64Header, base64Payload, signature] = parts;

    const expectedSignature = crypto
      .createHmac('sha256', JWT_SECRET)
      .update(`${base64Header}.${base64Payload}`)
      .digest('base64url');

    if (signature !== expectedSignature) return null;

    const payload = JSON.parse(Buffer.from(base64Payload, 'base64url').toString('utf-8'));
    if (payload.exp && Date.now() / 1000 > payload.exp) return null;

    return payload;
  } catch {
    return null;
  }
}

/**
 * Revokes a token by storing its signature/jti in Redis blacklist until expiry
 */
export async function revokeToken(token: string, explicitTtlSeconds?: number): Promise<void> {
  try {
    const decoded = verifyJwtToken(token);
    const ttl = explicitTtlSeconds || (decoded && decoded.exp ? Math.max(1, decoded.exp - Math.floor(Date.now() / 1000)) : 3600);
    const key = `blacklist:${token}`;
    await redis.set(key, { revokedAt: new Date().toISOString() }, ttl);

    if (decoded && decoded.jti) {
      await redis.set(`blacklist:jti:${decoded.jti}`, { revokedAt: new Date().toISOString() }, ttl);
    }
  } catch (err) {
    console.error('[Auth] Failed to revoke token in Redis:', err);
  }
}

// ==================== AUTH MIDDLEWARES ====================

/**
 * Dual Authentication Middleware: accepts either Bearer JWT or X-Api-Key
 */
export async function requireAuthOrApiKey(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const apiKey = (req.headers['x-api-key'] || req.query.api_key) as string | undefined;
    const authHeader = req.headers.authorization;

    // 1. Check API Key first
    if (apiKey && typeof apiKey === 'string') {
      const cacheKey = `apikey:val:${apiKey}`;
      let keyRecord = await redis.get<any>(cacheKey);

      if (!keyRecord) {
        keyRecord = await ApiKeyModel.findOne({ key: apiKey });
        if (keyRecord) {
          await redis.set(cacheKey, keyRecord, 300);
        }
      }

      if (!keyRecord) {
        return res.status(401).json({ error: 'Unauthorized', message: 'Invalid API Key provided.' });
      }

      const user = await UserModel.findOne({ id: keyRecord.userId });
      if (!user || user.isBlocked) {
        return res.status(403).json({ error: 'Forbidden', message: 'Associated developer account is suspended or invalid.' });
      }

      // Update API Key usage asynchronously
      ApiKeyModel.updateOne({ key: apiKey }, { $inc: { usageCount: 1 }, $set: { lastUsedAt: new Date().toISOString() } }).catch((e: any) =>
        console.error('[Auth] Failed to bump API key usage:', e)
      );

      req.user = { id: user.id, email: user.email, role: user.role, name: user.name };
      req.apiKeyContext = keyRecord;
      return next();
    }

    // 2. Check JWT Bearer Token
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Authentication required. Provide an Authorization header with Bearer token or an X-Api-Key.'
      });
    }

    const token = authHeader.split(' ')[1];

    // Check Redis Token Blacklist
    const isBlacklisted = await redis.get(`blacklist:${token}`);
    if (isBlacklisted) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Token has been revoked. Please log in again.' });
    }

    const decoded = verifyJwtToken(token);
    if (!decoded) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Token is invalid or expired.' });
    }

    if (decoded.jti) {
      const isJtiBlacklisted = await redis.get(`blacklist:jti:${decoded.jti}`);
      if (isJtiBlacklisted) {
        return res.status(401).json({ error: 'Unauthorized', message: 'Token session has been terminated.' });
      }
    }

    const user = await UserModel.findOne({ id: decoded.id });
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized', message: 'User account not found.' });
    }
    if (user.isBlocked) {
      return res.status(403).json({ error: 'Forbidden', message: 'User account has been suspended by administration.' });
    }

    req.user = { id: user.id, email: user.email, role: user.role, name: user.name };
    req.token = token;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Standard JWT Authentication Middleware
 */
export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Missing or malformed Bearer authorization token.' });
    }

    const token = authHeader.split(' ')[1];

    // Check Redis blacklist
    const isBlacklisted = await redis.get(`blacklist:${token}`);
    if (isBlacklisted) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Token has been revoked.' });
    }

    const decoded = verifyJwtToken(token);
    if (!decoded) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Invalid or expired session token.' });
    }

    if (decoded.jti) {
      const isJtiBlacklisted = await redis.get(`blacklist:jti:${decoded.jti}`);
      if (isJtiBlacklisted) {
        return res.status(401).json({ error: 'Unauthorized', message: 'Token session has been revoked.' });
      }
    }

    const user = await UserModel.findOne({ id: decoded.id });
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized', message: 'User does not exist.' });
    }
    if (user.isBlocked) {
      return res.status(403).json({ error: 'Forbidden', message: 'User account is deactivated.' });
    }

    req.user = { id: user.id, email: user.email, role: user.role, name: user.name };
    req.token = token;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Admin Role Authorization Middleware
 */
export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden', message: 'Administrator privileges required.' });
  }
  next();
}

/**
 * Optional Authentication Middleware:
 * Attaches user to req.user if valid JWT or API Key is provided.
 * Does not block if no credentials are provided.
 */
export async function optionalAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const apiKey = (req.headers['x-api-key'] || req.query.api_key) as string | undefined;
    const authHeader = req.headers.authorization;

    if (apiKey && typeof apiKey === 'string') {
      const cacheKey = `apikey:val:${apiKey}`;
      let keyRecord = await redis.get<any>(cacheKey);

      if (!keyRecord) {
        keyRecord = await ApiKeyModel.findOne({ key: apiKey });
        if (keyRecord) {
          await redis.set(cacheKey, keyRecord, 300);
        }
      }

      if (keyRecord) {
        const user = await UserModel.findOne({ id: keyRecord.userId });
        if (user && !user.isBlocked) {
          ApiKeyModel.updateOne({ key: apiKey }, { $inc: { usageCount: 1 }, $set: { lastUsedAt: new Date().toISOString() } }).catch((e: any) =>
            console.error('[Auth] Failed to bump API key usage:', e)
          );
          req.user = { id: user.id, email: user.email, role: user.role, name: user.name };
          req.apiKeyContext = keyRecord;
        }
      }
      return next();
    }

    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const isBlacklisted = await redis.get(`blacklist:${token}`);
      if (isBlacklisted) return next();

      const decoded = verifyJwtToken(token);
      if (!decoded) return next();

      if (decoded.jti) {
        const isJtiBlacklisted = await redis.get(`blacklist:jti:${decoded.jti}`);
        if (isJtiBlacklisted) return next();
      }

      const user = await UserModel.findOne({ id: decoded.id });
      if (user && !user.isBlocked) {
        req.user = { id: user.id, email: user.email, role: user.role, name: user.name };
        req.token = token;
      }
      return next();
    }

    next();
  } catch (err) {
    next(err);
  }
}
