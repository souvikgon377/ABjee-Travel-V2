import { NextRequest, NextResponse } from 'next/server';
import dns from 'node:dns/promises';
import net from 'node:net';
import { checkRateLimit } from '@/lib/server/rateLimiter';

export const runtime = 'nodejs';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);
const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);
const MAX_REDIRECTS = 3;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const FETCH_TIMEOUT_MS = 8000;

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8, 10.0.0.0/8, loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();
  const version = net.isIP(normalized);
  if (version === 4) {
    return isPrivateOrReservedIpv4(normalized);
  }
  if (version === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) return true; // fe80::/10
    if (normalized.startsWith('ff')) return true; // multicast
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped);
    }
    return false;
  }
  return true;
}

async function assertSafeTargetUrl(rawUrl: string): Promise<URL> {
  const targetUrl = new URL(rawUrl);
  if (!ALLOWED_PROTOCOLS.has(targetUrl.protocol)) {
    throw new Error('Only http/https URLs are allowed');
  }
  if (targetUrl.username || targetUrl.password) {
    throw new Error('Credentials in URL are not allowed');
  }
  const hostname = targetUrl.hostname.toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Blocked hostname');
  }

  const literalIp = net.isIP(hostname.replace(/^\[|\]$/g, ''));
  if (literalIp) {
    if (isPrivateOrReservedIp(hostname.replace(/^\[|\]$/g, ''))) {
      throw new Error('Blocked IP address');
    }
    return targetUrl;
  }

  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error('Unable to resolve hostname');
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('Blocked resolved IP address');
    }
  }
  return targetUrl;
}

async function readBodyWithLimit(response: Response, maxBytes: number): Promise<Uint8Array> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Error('IMAGE_TOO_LARGE');
    }
  }

  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error('IMAGE_TOO_LARGE');
    return buf;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('IMAGE_TOO_LARGE');
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export async function GET(req: NextRequest) {
  try {
    const ip = (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
    const rate = await checkRateLimit(`imgproxy:${ip}`, 60, 60);
    if (!rate.success) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
    }

    const { searchParams } = new URL(req.url);
    const rawUrl = searchParams.get('url');

    if (!rawUrl || !rawUrl.trim()) {
      return NextResponse.json({ error: 'Missing url query parameter' }, { status: 400 });
    }

    let currentUrl: URL;
    try {
      currentUrl = await assertSafeTargetUrl(rawUrl.trim());
    } catch {
      return NextResponse.json({ error: 'URL is invalid or not permitted' }, { status: 400 });
    }

    let upstream: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        cache: 'no-store',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          'User-Agent': 'ABjeeTravelImageProxy/1.0',
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === MAX_REDIRECTS) {
          return NextResponse.json({ error: 'Too many redirects or invalid redirect' }, { status: 502 });
        }
        try {
          currentUrl = await assertSafeTargetUrl(new URL(location, currentUrl).toString());
        } catch {
          return NextResponse.json({ error: 'Redirect target is not permitted' }, { status: 400 });
        }
        continue;
      }

      upstream = response;
      break;
    }

    if (!upstream || !upstream.ok) {
      return NextResponse.json(
        { error: `Upstream fetch failed with status ${upstream?.status ?? 502}` },
        { status: 502 },
      );
    }

    const contentType = (upstream.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
    if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
      return NextResponse.json({ error: 'Upstream resource is not a supported raster image' }, { status: 415 });
    }

    const bytes = await readBodyWithLimit(upstream, MAX_IMAGE_BYTES);
    const normalizedType = contentType === 'image/jpg' ? 'image/jpeg' : contentType;

    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        'Content-Type': normalizedType,
        'Content-Disposition': 'inline',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'public, max-age=300, s-maxage=300',
      },
    });
  } catch (error: any) {
    if (error?.message === 'IMAGE_TOO_LARGE') {
      return NextResponse.json({ error: 'Image exceeds maximum allowed size' }, { status: 413 });
    }
    return NextResponse.json({ error: 'Failed to proxy image' }, { status: 500 });
  }
}
