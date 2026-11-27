import { Request } from 'express';
import geoip from 'geoip-lite';

export interface ClientMetadata {
  ip: string;
  country: string;
  city: string;
  browser: string;
  device: string;
  os: string;
  referrer: string;
  userAgent: string;
}

/**
 * Extracts client real IP from proxy headers or socket connection
 */
export function extractClientIp(req: Request): string {
  // Check Cloudflare or reverse-proxy forwarded headers first
  const cfConnectingIp = req.headers['cf-connecting-ip'];
  if (typeof cfConnectingIp === 'string') return cfConnectingIp.trim();

  const xForwardedFor = req.headers['x-forwarded-for'];
  if (typeof xForwardedFor === 'string') {
    const firstIp = xForwardedFor.split(',')[0].trim();
    if (firstIp) return firstIp;
  }

  const xRealIp = req.headers['x-real-ip'];
  if (typeof xRealIp === 'string') return xRealIp.trim();

  const socketIp = req.socket?.remoteAddress || req.ip || '127.0.0.1';
  // Normalize IPv4-mapped IPv6 address (e.g. ::ffff:127.0.0.1)
  return socketIp.replace(/^.*:/, '') || '127.0.0.1';
}

/**
 * Determines Country and City using geoip-lite with header fallback
 */
export function resolveGeoLocation(req: Request, ip: string): { country: string; city: string } {
  // Check CDN/Cloudflare country header first
  const cfCountry = req.headers['cf-ipcountry'];
  let country = typeof cfCountry === 'string' && cfCountry !== 'XX' ? cfCountry : '';
  let city = '';

  // Localhost / private IP handling
  const isPrivateOrLocal =
    ip === '127.0.0.1' ||
    ip === 'localhost' ||
    ip === '::1' ||
    ip.startsWith('10.') ||
    ip.startsWith('192.168.') ||
    ip.startsWith('172.16.') ||
    ip.startsWith('172.31.');

  if (isPrivateOrLocal) {
    return {
      country: country || 'Local Network',
      city: 'Development'
    };
  }

  try {
    const geo = geoip.lookup(ip);
    if (geo) {
      country = country || geo.country || 'Unknown';
      city = geo.city || 'Unknown';
    }
  } catch (err) {
    console.warn(`[GeoIP] Lookup failed for IP: ${ip}`, err);
  }

  return {
    country: country || 'Global',
    city: city || 'Unknown'
  };
}

/**
 * Extracts User Agent device, OS, and browser classifications
 */
export function parseUserAgent(ua: string): { browser: string; device: string; os: string } {
  if (!ua) {
    return { browser: 'Unknown', device: 'Desktop', os: 'Unknown' };
  }

  const lower = ua.toLowerCase();

  // 1. Device detection
  let device = 'Desktop';
  if (/mobile|iphone|ipod|android.*mobile|windows phone|blackberry/i.test(lower)) {
    device = 'Mobile';
  } else if (/ipad|tablet|android(?!.*mobile)/i.test(lower)) {
    device = 'Tablet';
  } else if (/bot|crawler|spider|curl|wget|python|postman/i.test(lower)) {
    device = 'Bot / API';
  }

  // 2. OS detection
  let os = 'Other';
  if (/windows nt 10/i.test(lower)) os = 'Windows 10/11';
  else if (/windows nt/i.test(lower)) os = 'Windows';
  else if (/macintosh|mac os x/i.test(lower)) os = 'macOS';
  else if (/android/i.test(lower)) os = 'Android';
  else if (/iphone|ipad|ipod/i.test(lower)) os = 'iOS';
  else if (/linux/i.test(lower)) os = 'Linux';

  // 3. Browser detection
  let browser = 'Other';
  if (/edg\//i.test(lower)) browser = 'Edge';
  else if (/chrome|crios/i.test(lower) && !/edg\//i.test(lower)) browser = 'Chrome';
  else if (/firefox|fxios/i.test(lower)) browser = 'Firefox';
  else if (/safari/i.test(lower) && !/chrome|crios|edg\//i.test(lower)) browser = 'Safari';
  else if (/opera|opr\//i.test(lower)) browser = 'Opera';
  else if (/curl|postman|insomnia/i.test(lower)) browser = 'API Client';

  return { browser, device, os };
}

/**
 * Gathers complete, sanitized client metadata for analytics
 */
export function parseClientMetadata(req: Request): ClientMetadata {
  const ip = extractClientIp(req);
  const { country, city } = resolveGeoLocation(req, ip);
  const userAgent = (req.headers['user-agent'] as string) || '';
  const { browser, device, os } = parseUserAgent(userAgent);
  const rawReferrer = (req.headers['referer'] || req.headers['referrer'] || '') as string;
  let referrer = 'Direct';

  if (rawReferrer) {
    try {
      const parsed = new URL(rawReferrer);
      referrer = parsed.hostname;
    } catch {
      referrer = rawReferrer.substring(0, 50);
    }
  }

  return {
    ip,
    country,
    city,
    browser,
    device,
    os,
    referrer,
    userAgent
  };
}
