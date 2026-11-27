import { Router, Request, Response, NextFunction } from 'express';
import { redis } from '../redis/localRedis';
import { UrlModel } from '../database/localDb';
import { parseClientMetadata } from '../utils/geo';
import { queueService } from '../services/queue.service';

export const redirectRouter = Router();

// Reserved route names that must never be treated as short codes
export const RESERVED_PREFIXES = new Set([
  'api',
  'docs',
  'assets',
  'health',
  'ready',
  'live',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml'
]);

export async function handleRedirect(shortCode: string, req: Request, res: Response): Promise<void> {
  try {
    const cacheKey = `url:redirect:${shortCode}`;

    // 1. Cache-first lookup (Redis)
    let url = await redis.get<any>(cacheKey);

    // 2. Fallback to MongoDB
    if (!url) {
      url = await UrlModel.findOne({
        $or: [{ shortCode }, { customAlias: shortCode }],
        isDeleted: false
      });

      if (url) {
        // Cache for 10 minutes
        await redis.set(cacheKey, url, 600);
      }
    }

    // 3. Not Found
    if (!url || url.isDeleted) {
      res.status(404).send(`
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>Link Not Found - ShortLink</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
            .card { background: #1e293b; padding: 2.5rem; border-radius: 1rem; text-align: center; max-width: 420px; box-shadow: 0 10px 25px rgba(0,0,0,0.3); }
            h1 { color: #f43f5e; margin-bottom: 0.5rem; }
            p { color: #94a3b8; font-size: 0.95rem; line-height: 1.5; margin-bottom: 1.5rem; }
            a { background: #3b82f6; color: white; text-decoration: none; padding: 0.6rem 1.25rem; border-radius: 0.5rem; font-weight: 500; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>404 - Link Not Found</h1>
            <p>The short link <strong>/${shortCode}</strong> does not exist or has been removed by its owner.</p>
            <a href="/">Go to Homepage</a>
          </div>
        </body>
        </html>
      `);
      return;
    }

    // 4. Disabled
    if (url.isEnabled === false) {
      res.status(410).send(`
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>Link Disabled - ShortLink</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
            .card { background: #1e293b; padding: 2.5rem; border-radius: 1rem; text-align: center; max-width: 420px; box-shadow: 0 10px 25px rgba(0,0,0,0.3); }
            h1 { color: #f59e0b; margin-bottom: 0.5rem; }
            p { color: #94a3b8; font-size: 0.95rem; line-height: 1.5; margin-bottom: 1.5rem; }
            a { background: #3b82f6; color: white; text-decoration: none; padding: 0.6rem 1.25rem; border-radius: 0.5rem; font-weight: 500; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>Link Suspended</h1>
            <p>This short link has been temporarily disabled by its creator.</p>
            <a href="/">Go to Homepage</a>
          </div>
        </body>
        </html>
      `);
      return;
    }

    // 5. Expiration Check
    if (url.expiresAt && new Date(url.expiresAt) < new Date()) {
      // Invalidate cache immediately
      await redis.del(cacheKey);
      await UrlModel.updateOne({ id: url.id }, { $set: { isEnabled: false } });

      res.status(410).send(`
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>Link Expired - ShortLink</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
            .card { background: #1e293b; padding: 2.5rem; border-radius: 1rem; text-align: center; max-width: 420px; box-shadow: 0 10px 25px rgba(0,0,0,0.3); }
            h1 { color: #ef4444; margin-bottom: 0.5rem; }
            p { color: #94a3b8; font-size: 0.95rem; line-height: 1.5; margin-bottom: 1.5rem; }
            a { background: #3b82f6; color: white; text-decoration: none; padding: 0.6rem 1.25rem; border-radius: 0.5rem; font-weight: 500; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>Link Expired</h1>
            <p>This short link expired on ${new Date(url.expiresAt).toLocaleDateString()}.</p>
            <a href="/">Go to Homepage</a>
          </div>
        </body>
        </html>
      `);
      return;
    }

    // 6. Password Protected URL
    if (url.passwordHash) {
      if (req.headers.accept && req.headers.accept.includes('application/json')) {
        res.status(403).json({
          isPasswordProtected: true,
          shortCode,
          message: 'Password authentication required to unlock this link.'
        });
        return;
      }

      // Render password unlock prompt
      res.status(200).send(`
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>Password Protected Link - ShortLink</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
            .card { background: #1e293b; padding: 2.5rem; border-radius: 1rem; text-align: center; max-width: 400px; width: 90%; box-shadow: 0 10px 25px rgba(0,0,0,0.3); }
            h1 { color: #38bdf8; margin-bottom: 0.5rem; font-size: 1.5rem; }
            p { color: #94a3b8; font-size: 0.9rem; margin-bottom: 1.5rem; }
            input { width: 100%; box-sizing: border-box; padding: 0.75rem 1rem; border-radius: 0.5rem; border: 1px solid #334155; background: #0f172a; color: white; margin-bottom: 1rem; font-size: 1rem; }
            input:focus { outline: none; border-color: #38bdf8; }
            button { width: 100%; background: #0284c7; color: white; border: none; padding: 0.75rem 1rem; border-radius: 0.5rem; font-size: 1rem; font-weight: 600; cursor: pointer; }
            button:hover { background: #0369a1; }
            #error { color: #f43f5e; font-size: 0.85rem; margin-top: 0.75rem; display: none; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>Protected Link</h1>
            <p>Enter the access password to continue to the destination.</p>
            <form id="unlockForm">
              <input type="password" id="pass" placeholder="Enter password..." required autofocus />
              <button type="submit" id="submitBtn">Unlock & Redirect</button>
              <div id="error">Invalid password. Please try again.</div>
            </form>
          </div>
          <script>
            document.getElementById('unlockForm').addEventListener('submit', async (e) => {
              e.preventDefault();
              const pass = document.getElementById('pass').value;
              const btn = document.getElementById('submitBtn');
              const err = document.getElementById('error');
              btn.innerText = 'Unlocking...';
              btn.disabled = true;
              err.style.display = 'none';

              try {
                const res = await fetch('/api/url/unlock', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ shortCode: '${shortCode}', password: pass })
                });
                const data = await res.json();
                if (res.ok && data.destination) {
                  window.location.href = data.destination;
                } else {
                  err.style.display = 'block';
                  btn.innerText = 'Unlock & Redirect';
                  btn.disabled = false;
                }
              } catch {
                err.style.display = 'block';
                btn.innerText = 'Unlock & Redirect';
                btn.disabled = false;
              }
            });
          </script>
        </body>
        </html>
      `);
      return;
    }

    // 7. Fire Asynchronous Analytics to Durable Queue (Non-blocking)
    const clientMeta = parseClientMetadata(req);
    queueService.enqueueAnalytics({
      urlId: url.id,
      shortCode: url.shortCode,
      ...clientMeta
    }).catch((queueErr) => {
      console.error('[Redirect] Failed to enqueue analytics:', queueErr);
    });

    // 8. Execute HTTP 302 Found Redirect
    res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
    res.redirect(302, url.originalUrl);
  } catch (error) {
    console.error(`[Redirect] Failed to process redirect for /${shortCode}:`, error);
    res.status(500).send('Internal Server Error while redirecting.');
  }
}

// Redirect endpoints:
// Primary: GET /r/:shortCode
redirectRouter.get('/r/:shortCode', async (req: Request, res: Response) => {
  await handleRedirect(req.params.shortCode, req, res);
});

// Root handler middleware function for GET /:shortCode
export function rootRedirectHandler(req: Request, res: Response, next: NextFunction) {
  const path = req.path;
  const segments = path.split('/').filter(Boolean);

  // If root "/" or deeper nested path like "/api/..." or starts with reserved prefix
  if (segments.length !== 1) {
    return next();
  }

  const shortCode = segments[0];
  if (RESERVED_PREFIXES.has(shortCode.toLowerCase())) {
    return next();
  }

  // Handle root redirect
  handleRedirect(shortCode, req, res).catch(next);
}
