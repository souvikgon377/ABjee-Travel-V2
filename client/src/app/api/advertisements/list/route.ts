import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { checkRateLimit } from '@/lib/server/rateLimiter';
import { ok, fail, withCacheHeaders } from '@/lib/server/http';
import { SearchService } from '@/modules/search/SearchService';

export const runtime = 'nodejs';

const MAX_PUBLIC_ADS_LIMIT = 1000;
const DEFAULT_PUBLIC_ADS_LIMIT = 200;

const PRIVATE_AD_FIELDS = new Set([
  'idProof',
  'idProofUrl',
  'additionalIdProofs',
  'adminComment',
  'ownerUid',
  'userId',
  'paymentId',
  'paymentStatus',
  'razorpayOrderId',
  'razorpayPaymentId',
  'razorpaySignature',
  'verificationNotes',
]);

function stripPrivateAdFields(ad: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(ad)) {
    if (!PRIVATE_AD_FIELDS.has(key)) {
      safe[key] = value;
    }
  }
  return safe;
}

/**
 * GET /api/advertisements/list
 *
 * Public advertisements endpoint. Powered by Typesense.
 * Strips KYC/admin/payment fields and restricts forceRefresh to admins.
 */
export async function GET(req: NextRequest) {
  try {
    const ip = (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
    const rate = await checkRateLimit(`ads:list:${ip}`, 60, 60);
    if (!rate.success) {
      return fail('Too many requests. Please try again shortly.', 429);
    }

    let isAdmin = false;
    if (req.headers.get('authorization')?.startsWith('Bearer ')) {
      try {
        const user = await authenticateRequest(req);
        isAdmin = user.role === 'admin' || user.role === 'owner';
      } catch {
        isAdmin = false;
      }
    }

    const params = req.nextUrl.searchParams;
    const search = (params.get('search') || '').trim().slice(0, 120);
    const category = (params.get('category') || 'all').trim().slice(0, 80);
    const page = Math.max(1, Number(params.get('page') || '1') || 1);
    const requestedLimit = Number(params.get('limit') || String(DEFAULT_PUBLIC_ADS_LIMIT));
    const limit = Number.isFinite(requestedLimit)
      ? Math.max(1, Math.min(MAX_PUBLIC_ADS_LIMIT, Math.floor(requestedLimit)))
      : DEFAULT_PUBLIC_ADS_LIMIT;
    const forceRefresh = isAdmin && params.get('forceRefresh') === 'true';

    const result = await SearchService.searchAdvertisements({
      query: search,
      category,
      status: 'approved', // Public API only returns approved ads
      page,
      limit,
      forceRefresh,
    });

    const sanitizedRows = isAdmin
      ? result.results
      : result.results.map((row) => stripPrivateAdFields(row as Record<string, unknown>));

    const response = ok({
      data: sanitizedRows,
      rows: sanitizedRows,
      total: result.totalCount,
      totalCount: result.totalCount,
      page,
      hasMore: result.hasMore,
      source: result.source,
      latencyMs: result.latencyMs,
    });

    if (isAdmin || forceRefresh) {
      response.headers.set('Cache-Control', 'private, no-store');
      return response;
    }

    return withCacheHeaders(response, 60, 300);
  } catch (error: any) {
    console.error('[API/Advertisements/List] GET error:', error);
    return fail('Failed to fetch advertisements', 500);
  }
}
