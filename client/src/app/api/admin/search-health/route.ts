import { NextRequest } from 'next/server';
import { authenticateRequest, AuthError, requireAdmin } from '@/lib/server/auth';
import { checkAdminRateLimit } from '@/lib/server/rateLimiter';
import { fail, ok } from '@/lib/server/http';
import { getRedis } from '@/lib/server/redis';

export const runtime = 'nodejs';

/**
 * Admin Search Health Check
 */
export async function GET(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    requireAdmin(user);
    const rate = await checkAdminRateLimit(String(user.id));
    if (!rate.success) {
      return fail('Too many requests. Please wait.', 429);
    }

    const redis = getRedis();
    if (!redis) {
      return ok({ status: 'degraded', mode: 'snapshot', confidence: 'degraded', reason: 'Redis Offline' });
    }

    const tStart = Date.now();
    const [version, shardCountStr, lastReason, lastSuccess, locked, history] = await Promise.all([
      redis.get<string>('places:version').catch(() => '0'),
      redis.get<string>('places:min:shards').catch(() => '0'),
      redis.get<string>('rebuild:last_reason').catch(() => 'unknown'),
      redis.get<string>('rebuild:last_success_ts').catch(() => null),
      redis.exists('lock:full_reindex').catch(() => 0),
      redis.lrange('rebuild:history', 0, 9).catch(() => []),
    ]);
    const latency = Date.now() - tStart;
    const shardCount = parseInt(shardCountStr || '0', 10);

    // Confidence scoring
    const { getInMemorySnapshot, getSnapshotVersion } = await import('@/lib/server/sharedPlacesCache');
    const snapshotSize = getInMemorySnapshot().length;
    const snapVersion = getSnapshotVersion();
    const versionDrift = (version && snapVersion) ? Math.abs(Number(version) - Number(snapVersion)) : 0;
    
    const healthy = shardCount > 0 && version !== '0';

    return ok({
      status: healthy ? 'ok' : 'degraded',
      confidence: (healthy && locked === 0 && versionDrift <= 1) ? 'high' : 'degraded',
      mode: 'redis',
      shardCount,
      rebuilding: locked === 1,
      lastRebuildReason: lastReason,
      lastSuccessTs: lastSuccess,
      latency,
      version,
      versionDrift,
      snapshotSize,
      history: history.map((h: string) => {
        try { return JSON.parse(h); } catch { return h; }
      }),
      timestamp: Date.now()
    });
  } catch (err: any) {
    if (err instanceof AuthError) return fail(err.message, err.status);
    console.error('[SearchHealth] CRITICAL ERROR:', err);
    return ok({ status: 'degraded', cause: 'exception', mode: 'snapshot', confidence: 'degraded' });
  }
}
