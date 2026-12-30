import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/server/firebaseAdminFirestore';
import { awardReviewRebate, calculateReviewRebate, awardPlaceRequestRebate } from './rebateWallet';

afterEach(() => {
  mock.restoreAll();
});

function mockFirestoreForRebateTest() {
  mock.method(adminDb, 'collection', ((name: string) => ({
    doc: (id?: string) => {
      const docId = id ?? `doc-${Math.random().toString(36).slice(2, 8)}`;
      const path = `${name}/${docId}`;
      return {
        id: docId,
        __path: path,
        get: async () => ({
          exists: true,
          data: () => ({}),
        }),
        collection: (childName: string) => ({
          doc: (childId?: string) => {
            const nestedId = childId ?? `doc-${Math.random().toString(36).slice(2, 8)}`;
            const nestedPath = `${path}/${childName}/${nestedId}`;
            return {
              id: nestedId,
              __path: nestedPath,
              collection: (nextName: string) => ({
                doc: (nextId?: string) => {
                  const idVal = nextId ?? `doc-${Math.random().toString(36).slice(2, 8)}`;
                  return {
                    id: idVal,
                    __path: `${nestedPath}/${nextName}/${idVal}`,
                  };
                },
              }),
            };
          },
        }),
      };
    },
  })) as unknown as typeof adminDb.collection);

  mock.method(adminDb, 'runTransaction', (async (cb: (tx: any) => Promise<any>) => {
    const transaction = {
      get: async (ref: { __path?: string }) => {
        if ((ref.__path ?? '').startsWith('users/')) {
          return {
            exists: true,
            data: () => ({
              wallet: {
                availablePoints: 0,
                lifetimeEarnedPoints: 0,
                lifetimeRedeemedPoints: 0,
                lifetimeRedeemedRupees: 0,
                monthly: {
                  monthKey: '2099-01',
                  redeemedPoints: 0,
                  redeemedRupees: 0,
                  monthlyCapRupees: 30,
                },
              },
              subscription: {
                type: 'premium',
                isActive: true,
                endDate: '2099-12-31T00:00:00.000Z',
              },
            }),
          };
        }
        return { exists: false, data: () => ({}) };
      },
      set: () => undefined,
      delete: () => undefined,
    };

    return cb(transaction);
  }) as unknown as typeof adminDb.runTransaction);
}

describe('calculateReviewRebate', () => {
  it('returns 2 points for free user with text and media', () => {
    const result = calculateReviewRebate({ subscription: { type: 'free', isActive: false }, text: 'hello', mediaCount: 1 });
    assert.equal(result.textPoints, 1);
    assert.equal(result.mediaPoints, 1);
    assert.equal(result.totalPoints, 2);
  });

  it('returns 5 points for premium user with text and media', () => {
    const result = calculateReviewRebate({ subscription: { type: 'premium', isActive: true }, text: 'hello', mediaCount: 2 });
    assert.equal(result.textPoints, 2);
    assert.equal(result.mediaPoints, 3);
    assert.equal(result.totalPoints, 5);
  });

  it('returns text points only when no media', () => {
    const result = calculateReviewRebate({ subscription: { type: 'pro', isActive: true }, text: 'some', mediaCount: 0 });
    assert.equal(result.textPoints, 2);
    assert.equal(result.mediaPoints, 0);
    assert.equal(result.totalPoints, 2);
  });

  it('returns 0 for empty text and mediaCount 0', () => {
    const result = calculateReviewRebate({ subscription: { type: 'free', isActive: false }, text: '', mediaCount: 0 });
    assert.equal(result.textPoints, 0);
    assert.equal(result.mediaPoints, 0);
    assert.equal(result.totalPoints, 0);
  });
});

describe('awardReviewRebate', () => {
  it('awards 5 points for active premium user with text and media', async () => {
    mockFirestoreForRebateTest();
    const result = await awardReviewRebate({
      userId: 'user-1',
      placeId: 'place-1',
      reviewData: {
        text: 'Great place',
        rating: 5,
        media: [{ type: 'image' }],
        author: 'Traveller',
        userId: 'user-1',
        createdAt: new Date('2099-01-01T00:00:00.000Z'),
      },
    });

    assert.equal(result.ABJee.textPoints, 2);
    assert.equal(result.ABJee.mediaPoints, 3);
    assert.equal(result.ABJee.totalPoints, 5);
    assert.equal(result.wallet.availablePoints, 5);
  });
});

describe('awardPlaceRequestRebate', () => {
  it('awards 5 points for requesting a place', async () => {
    mockFirestoreForRebateTest();
    const result = await awardPlaceRequestRebate({
      userId: 'user-1',
      placeId: 'place-1',
    });

    assert.equal(result.points, 5);
    assert.equal(result.wallet.availablePoints, 5);
  });
});
