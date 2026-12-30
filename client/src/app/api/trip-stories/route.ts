import { NextRequest } from 'next/server';
import { FieldValue, adminDb } from '@/lib/server/firebaseAdminFirestore';
import { authenticateRequest, AuthError } from '@/lib/server/auth';
import { checkRateLimit } from '@/lib/server/rateLimiter';
import { ok, fail } from '@/lib/server/http';
import { awardTripStoryRebate, reverseTripStoryRebate } from '@/lib/server/rebateWallet';

export const runtime = 'nodejs';

const toStringArray = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
};

const toMediaArray = (value: unknown) => (Array.isArray(value) ? value : []);

const isAdminUser = (user: Record<string, any>) => user.role === 'admin' || user.role === 'owner';

const isStoryOwner = (existingAuthorId: unknown, user: Record<string, any>) => {
  const ownerId = String(existingAuthorId || '').trim();
  if (!ownerId) return false;
  return ownerId === String(user.firebaseUid || '').trim() || ownerId === String(user.id || '').trim();
};

export async function POST(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    const rate = await checkRateLimit(`trip-stories:create:${user.firebaseUid || user.id}`, 10, 60);
    if (!rate.success) {
      return fail('Too many requests. Please wait before posting again.', 429);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const authorName = String(body.authorName || user.displayName || user.email || 'Traveler').trim().slice(0, 120);
    const destination = String(body.destination || '').trim().slice(0, 200);
    const title = String(body.title || '').trim().slice(0, 200);
    const description = String(body.description || '').trim().slice(0, 5000);

    if (!authorName || !destination || !title || !description) {
      return fail('Please fill in all required fields.', 400);
    }

    // Derive authoritative identity strictly from the verified session.
    const authorId = String(user.firebaseUid || user.id || '').trim();
    const authorEmail = String(user.email || '').trim();

    const story = {
      authorName,
      authorEmail,
      authorId,
      destination,
      title,
      description,
      fullStory: String(body.fullStory || '').trim(),
      tripHighlights: String(body.tripHighlights || '').trim(),
      dayByDay: String(body.dayByDay || '').trim(),
      bestPlaces: String(body.bestPlaces || '').trim(),
      localFood: String(body.localFood || '').trim(),
      travelTips: String(body.travelTips || '').trim(),
      duration: String(body.duration || '').trim(),
      budget: String(body.budget || '').trim(),
      travelType: String(body.travelType || 'Solo').trim(),
      startDate: String(body.startDate || '').trim(),
      endDate: String(body.endDate || '').trim(),
      coverImage: String(body.coverImage || '').trim(),
      photos: toMediaArray(body.photos),
      videos: toMediaArray(body.videos),
      likes: [] as string[],
      commentCount: 0,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    const docRef = await adminDb.collection('stories').add(story);

    if (authorId) {
      try {
        await awardTripStoryRebate({ userId: authorId, storyId: docRef.id });
      } catch (walletErr) {
        console.error('[TripStoriesAPI] Failed to award wallet rebate:', walletErr);
      }
    }

    try {
      const { SyncService } = await import('@/modules/search/SyncService');
      await SyncService.syncTripStory({
        id: docRef.id,
        ...story,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    } catch (syncErr) {
      console.error('[TripStoriesAPI] Failed to sync story to Typesense:', syncErr);
    }

    return ok({
      id: docRef.id,
      ...story,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }, 201);
  } catch (error) {
    if (error instanceof AuthError) return fail(error.message, error.status);
    console.error('[TripStoriesAPI] POST Error:', error);
    return fail('Failed to submit story.', 500);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    const storyId = req.nextUrl.searchParams.get('id')?.trim();
    if (!storyId) {
      return fail('Missing story ID.', 400);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const storyRef = adminDb.collection('stories').doc(storyId);

    const doc = await storyRef.get();
    if (!doc.exists) {
      return fail('Story not found.', 404);
    }

    const existingData = doc.data() || {};
    if (!isAdminUser(user) && !isStoryOwner(existingData.authorId, user)) {
      return fail('You can only edit your own story.', 403);
    }

    const authorName = String(body.authorName || existingData.authorName || '').trim().slice(0, 120);
    const destination = String(body.destination || existingData.destination || '').trim().slice(0, 200);
    const title = String(body.title || existingData.title || '').trim().slice(0, 200);
    const description = String(body.description || existingData.description || '').trim().slice(0, 5000);

    if (!authorName || !destination || !title || !description) {
      return fail('Please fill in all required fields.', 400);
    }

    // Preserve immutable ownership and engagement fields.
    const updatePayload = {
      authorName,
      authorEmail: String(existingData.authorEmail || '').trim(),
      authorId: String(existingData.authorId || '').trim(),
      destination,
      title,
      description,
      fullStory: String(body.fullStory !== undefined ? body.fullStory : (existingData.fullStory || '')).trim(),
      tripHighlights: String(body.tripHighlights !== undefined ? body.tripHighlights : (existingData.tripHighlights || '')).trim(),
      dayByDay: String(body.dayByDay !== undefined ? body.dayByDay : (existingData.dayByDay || '')).trim(),
      bestPlaces: String(body.bestPlaces !== undefined ? body.bestPlaces : (existingData.bestPlaces || '')).trim(),
      localFood: String(body.localFood !== undefined ? body.localFood : (existingData.localFood || '')).trim(),
      travelTips: String(body.travelTips !== undefined ? body.travelTips : (existingData.travelTips || '')).trim(),
      duration: String(body.duration !== undefined ? body.duration : (existingData.duration || '')).trim(),
      budget: String(body.budget !== undefined ? body.budget : (existingData.budget || '')).trim(),
      travelType: String(body.travelType !== undefined ? body.travelType : (existingData.travelType || 'Solo')).trim(),
      startDate: String(body.startDate !== undefined ? body.startDate : (existingData.startDate || '')).trim(),
      endDate: String(body.endDate !== undefined ? body.endDate : (existingData.endDate || '')).trim(),
      coverImage: String(body.coverImage !== undefined ? body.coverImage : (existingData.coverImage || '')).trim(),
      photos: toMediaArray(body.photos !== undefined ? body.photos : existingData.photos),
      videos: toMediaArray(body.videos !== undefined ? body.videos : existingData.videos),
      likes: toStringArray(existingData.likes),
      commentCount: Number.isFinite(Number(existingData.commentCount)) ? Number(existingData.commentCount) : 0,
      updatedAt: FieldValue.serverTimestamp(),
    };

    await storyRef.update(updatePayload);

    try {
      const { SyncService } = await import('@/modules/search/SyncService');
      await SyncService.syncTripStory({
        id: storyId,
        ...existingData,
        ...updatePayload,
        updatedAt: new Date().toISOString(),
      });
    } catch (syncErr) {
      console.error('[TripStoriesAPI] Failed to sync updated story to Typesense:', syncErr);
    }

    return ok({
      id: storyId,
      ...existingData,
      ...updatePayload,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    if (error instanceof AuthError) return fail(error.message, error.status);
    console.error('[TripStoriesAPI] PUT Error:', error);
    return fail('Failed to update story.', 500);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    const storyId = req.nextUrl.searchParams.get('id')?.trim();
    if (!storyId) {
      return fail('Missing story ID.', 400);
    }

    const storyRef = adminDb.collection('stories').doc(storyId);
    const docSnap = await storyRef.get();
    if (!docSnap.exists) {
      return fail('Story not found.', 404);
    }

    const storyData = docSnap.data() || {};
    if (!isAdminUser(user) && !isStoryOwner(storyData.authorId, user)) {
      return fail('You can only delete your own story.', 403);
    }

    const authorId = String(storyData.authorId || '').trim();
    await storyRef.delete();

    if (authorId) {
      try {
        await reverseTripStoryRebate({ userId: authorId, storyId });
      } catch (walletErr) {
        console.error('[TripStoriesAPI] Failed to reverse wallet rebate:', walletErr);
      }
    }

    try {
      const { SyncService } = await import('@/modules/search/SyncService');
      await SyncService.delete('trip_stories', storyId);
    } catch (syncErr) {
      console.error('[TripStoriesAPI] Failed to delete story from Typesense:', syncErr);
    }

    return ok({ success: true, message: 'Story deleted successfully.' });
  } catch (error) {
    if (error instanceof AuthError) return fail(error.message, error.status);
    console.error('[TripStoriesAPI] DELETE Error:', error);
    return fail('Failed to delete story.', 500);
  }
}
