import { NextRequest } from 'next/server';
import { authenticateRequest, AuthError } from '@/lib/server/auth';
import { fail } from '@/lib/server/http';

export const runtime = 'nodejs';

/**
 * Direct unverified subscription upgrades are disabled.
 * All plan upgrades must go through verified Razorpay checkout,
 * 100% coupon redemption, or wallet redemption endpoints.
 */
export async function POST(req: NextRequest) {
  try {
    await authenticateRequest(req);
    return fail(
      'Direct subscription upgrade is disabled. Please complete payment verification through checkout.',
      403,
    );
  } catch (error: any) {
    if (error instanceof AuthError) {
      return fail(error.message, error.status);
    }
    return fail('Failed to process subscription upgrade request', 500);
  }
}
