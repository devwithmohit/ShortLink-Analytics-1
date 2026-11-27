import request from 'supertest';
import { app } from '../server';

describe('ShortLink Analytics Platform - Integration Test Suite', () => {
  let authToken = '';
  let refreshToken = '';
  let testUrlId = '';
  let testShortCode = '';
  let testApiKey = '';
  const testEmail = `tester.${Date.now()}@slk.io`;
  const testPassword = 'StrongPassword123';

  // 1. Observability Probes
  describe('Observability & Probes', () => {
    it('GET /health - returns 200 with healthy status', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('healthy');
      expect(typeof res.body.uptime).toBe('number');
    });

    it('GET /ready - returns 200 or 503 readiness probe', async () => {
      const res = await request(app).get('/ready');
      expect([200, 503]).toContain(res.status);
      expect(res.body).toHaveProperty('status');
      expect(res.body).toHaveProperty('database');
    });
  });

  // 2. Authentication & Validation
  describe('Authentication & Token Security', () => {
    it('POST /api/auth/register - fails with 400 when body violates Zod schema', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'A', // too short (< 2 chars)
        email: 'invalid-email-string',
        password: 'short' // too short (< 8 chars)
      });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Bad Request');
      expect(Array.isArray(res.body.details)).toBe(true);
    });

    it('POST /api/auth/register - successfully registers new user and issues JWT', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Integration Tester',
        email: testEmail,
        password: testPassword
      });
      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty('token');
      expect(res.body).toHaveProperty('refreshToken');
      expect(res.body.user.email).toBe(testEmail);
    });

    it('POST /api/auth/register - returns 409 Conflict when registering duplicate email', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Duplicate Tester',
        email: testEmail,
        password: testPassword
      });
      expect(res.status).toBe(409);
      expect(res.body.error).toBe('Conflict');
    });

    it('POST /api/auth/login - authenticates user and issues fresh session tokens', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: testEmail,
        password: testPassword
      });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('token');
      expect(res.body).toHaveProperty('refreshToken');
      authToken = res.body.token;
      refreshToken = res.body.refreshToken;
    });

    it('POST /api/auth/login - rejects invalid credentials with 401 Unauthorized', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: testEmail,
        password: 'IncorrectPassword999'
      });
      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Unauthorized');
    });

    it('POST /api/auth/refresh - exchanges refresh token for fresh access token', async () => {
      const res = await request(app).post('/api/auth/refresh').send({
        refreshToken
      });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('token');
      authToken = res.body.token;
    });
  });

  // 3. URL Generation, Concurrency & API Keys
  describe('URL Shortener Engine & Concurrency', () => {
    it('POST /api/url - creates short URL with Bearer token', async () => {
      const customSlug = `test-alias-${Date.now().toString().slice(-6)}`;
      const res = await request(app)
        .post('/api/url')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          originalUrl: 'https://developer.mozilla.org/en-US/docs/Web/HTTP',
          customAlias: customSlug
        });

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty('shortCode');
      expect(res.body.shortCode).toBe(customSlug);
      expect(res.body.originalUrl).toBe('https://developer.mozilla.org/en-US/docs/Web/HTTP');
      testUrlId = res.body.id;
      testShortCode = res.body.shortCode;
    });

    it('POST /api/url - enforces unique alias constraint with 409 Conflict', async () => {
      const res = await request(app)
        .post('/api/url')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          originalUrl: 'https://github.com/nodejs/node',
          customAlias: testShortCode
        });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('Conflict');
    });

    it('POST /api/apikeys - creates developer API key', async () => {
      const res = await request(app)
        .post('/api/apikeys')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: 'CI/CD Automated Testing Key' });

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty('key');
      expect(res.body.key).toMatch(/^slk_live_/);
      testApiKey = res.body.key;
    });

    it('POST /api/url - accepts X-Api-Key header in place of Bearer token', async () => {
      const res = await request(app)
        .post('/api/url')
        .set('X-Api-Key', testApiKey)
        .send({
          originalUrl: 'https://redis.io/documentation'
        });

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty('shortCode');
      expect(res.body.originalUrl).toBe('https://redis.io/documentation');
    });
  });

  // 4. Redirection, Caching & Queue Dispatch
  describe('High-Performance Redirection Engine', () => {
    it('GET /r/:shortCode - redirects to original destination with 302 Found', async () => {
      const res = await request(app).get(`/r/${testShortCode}`);
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe('https://developer.mozilla.org/en-US/docs/Web/HTTP');
    });

    it('GET /:shortCode - root redirect routes cleanly with 302 Found', async () => {
      const res = await request(app).get(`/${testShortCode}`);
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe('https://developer.mozilla.org/en-US/docs/Web/HTTP');
    });

    it('GET /nonexistent-slug-xyz - returns 404 when link does not exist', async () => {
      const res = await request(app).get('/r/nonexistent-slug-xyz');
      expect(res.status).toBe(404);
    });
  });

  // 5. Analytics Aggregations
  describe('Telemetry & Bucketing Analytics', () => {
    it('GET /api/analytics/:urlId - includes daily, weekly, and monthly bucket aggregations', async () => {
      const res = await request(app)
        .get(`/api/analytics/${testUrlId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('totalClicks');
      expect(res.body).toHaveProperty('uniqueVisitors');
      expect(res.body).toHaveProperty('aggregations');
      expect(Array.isArray(res.body.aggregations.daily)).toBe(true);
      expect(Array.isArray(res.body.aggregations.weekly)).toBe(true);
      expect(Array.isArray(res.body.aggregations.monthly)).toBe(true);
      expect(res.body).toHaveProperty('breakdowns');
    });
  });

  // 6. Token Revocation & Logout
  describe('Token Revocation & Logout', () => {
    it('POST /api/auth/logout - revokes token in Redis blacklist', async () => {
      const res = await request(app)
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toContain('revoked');
    });

    it('GET /api/user/profile - rejects revoked token with 401 Unauthorized', async () => {
      const res = await request(app)
        .get('/api/user/profile')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(401);
      expect(res.body.message).toContain('revoked');
    });
  });

  // 7. Rate Limiting Headers
  describe('Rate Limiter', () => {
    it('returns rate limit telemetry headers on API responses', async () => {
      const res = await request(app).get('/api/health');
      expect(res.headers).toHaveProperty('x-ratelimit-limit');
      expect(res.headers).toHaveProperty('x-ratelimit-remaining');
      expect(res.headers).toHaveProperty('x-ratelimit-reset');
    });
  });
});
