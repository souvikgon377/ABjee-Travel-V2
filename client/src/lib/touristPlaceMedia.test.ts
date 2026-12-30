import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getTouristPlacePhotoCount, hasTouristPlacePhotos } from './touristPlaceMedia';

describe('touristPlaceMedia helpers', () => {
  it('counts coverImage, media, photos, and videos as photo-bearing content', () => {
    assert.equal(getTouristPlacePhotoCount({ coverImage: 'https://img.test/a.jpg' }), 1);
    assert.equal(getTouristPlacePhotoCount({ media: [{}, {}] }), 2);
    assert.equal(getTouristPlacePhotoCount({ photos: [{}, {}], videos: [{}] }), 3);
    assert.equal(hasTouristPlacePhotos({ coverImage: 'https://img.test/a.jpg' }), true);
    assert.equal(hasTouristPlacePhotos({ media: [], photos: [], videos: [] }), false);
  });
});
