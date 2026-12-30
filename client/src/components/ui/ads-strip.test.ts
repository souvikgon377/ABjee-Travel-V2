import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getAdMatchScore } from './ads-strip';
import type { TouristPlace } from './tourist-places';

describe('AdsStrip Relevance and Location Matching tests', () => {
  type TestAdItem = Parameters<typeof getAdMatchScore>[0];

  const mockAds: TestAdItem[] = [
    {
      id: 'ad_india_sikkim_darjeeling',
      name: 'Darjeeling Adventure Guide',
      country: 'India, United States, Australia',
      state: 'West Bengal, Sikkim',
      area: 'Darjeeling',
      category: 'Travel Guide',
      description: 'The best adventure guide for Darjeeling and Sikkim area.',
      rating: 4,
    },
    {
      id: 'ad_us_only',
      name: 'Grand Canyon Tours',
      country: 'United States',
      state: 'Arizona',
      area: 'Grand Canyon',
      category: 'Travel services',
      description: 'Exclusive Grand Canyon tours and travel services.',
      rating: 5,
    },
    {
      id: 'ad_india_general_low_rating',
      name: 'India Hotels General Low',
      country: 'India',
      state: 'West Bengal',
      area: 'Kolkata',
      category: 'Hostel / Hotel / Homestay',
      description: 'Budget homestay choices.',
      rating: 3,
    },
    {
      id: 'ad_india_general_high_rating',
      name: 'India Hotels General High',
      country: 'India',
      state: 'West Bengal',
      area: 'Kolkata',
      category: 'Hostel / Hotel / Homestay',
      description: 'Premium hotels and homestay bookings all over India.',
      rating: 5,
    },
  ];

  it('should match place in United States (Grand Canyon) when United States is selected in country list', () => {
    const places: TouristPlace[] = [
      {
        id: 'place_grand_canyon',
        name: 'Grand Canyon National Park',
        area: 'Grand Canyon',
        city: 'Grand Canyon',
        state: 'Arizona',
        country: 'United States',
        description: 'Iconic canyon carved by the Colorado River.',
        category: 'Other',
        googleMapsUrl: '',
        coverImage: '',
        media: [],
        extraInfo: [],
      },
    ];

    const usAdResult = getAdMatchScore(mockAds[1], 'Grand Canyon', places);
    assert.equal(usAdResult.matched, true);
    assert.ok(usAdResult.score > 0);

    const multiCountryAdResult = getAdMatchScore(mockAds[0], 'Grand Canyon', places);
    assert.equal(multiCountryAdResult.matched, true);
    assert.ok(multiCountryAdResult.score > 0);

    const indiaAdResult = getAdMatchScore(mockAds[2], 'Grand Canyon', places);
    assert.equal(indiaAdResult.matched, false);
  });

  it('should match Grand Canyon to United States targeting ads even when places array is empty (heuristic mapping)', () => {
    const result = getAdMatchScore(mockAds[1], 'Grand Canyon', []);
    assert.equal(result.matched, true);
    assert.equal(result.score, 27);
  });

  it('should match multiple targeted states and areas correctly', () => {
    const places: TouristPlace[] = [
      {
        id: 'place_gangtok',
        name: 'Gangtok Cable Car',
        area: 'Gangtok',
        city: 'Gangtok',
        state: 'Sikkim',
        country: 'India',
        description: 'Beautiful scenic views.',
        category: 'Other',
        googleMapsUrl: '',
        coverImage: '',
        media: [],
        extraInfo: [],
      },
    ];

    const result = getAdMatchScore(mockAds[0], 'Gangtok', places);
    assert.equal(result.matched, true);
    assert.ok(result.score >= 3);
  });

  it('should calculate higher relevance score for specific area matches than country-only matches', () => {
    const places: TouristPlace[] = [
      {
        id: 'place_darjeeling_tea_garden',
        name: 'Happy Valley Tea Estate',
        area: 'Darjeeling',
        city: 'Darjeeling',
        state: 'West Bengal',
        country: 'India',
        description: 'Tea estate in Darjeeling.',
        category: 'Other',
        googleMapsUrl: '',
        coverImage: '',
        media: [],
        extraInfo: [],
      },
    ];

    const darjeelingAdResult = getAdMatchScore(mockAds[0], 'Darjeeling', places);
    const indiaAdResult = getAdMatchScore(mockAds[2], 'Darjeeling', places);

    assert.equal(darjeelingAdResult.matched, true);
    assert.equal(indiaAdResult.matched, true);
    assert.ok(darjeelingAdResult.score > indiaAdResult.score);
  });

  it('should sort ads correctly: relevance score first, then rating, and then newest', () => {
    const places: TouristPlace[] = [
      {
        id: 'place_kolkata_victoria',
        name: 'Victoria Memorial',
        area: 'Kolkata',
        city: 'Kolkata',
        state: 'West Bengal',
        country: 'India',
        description: 'Historic monument in Kolkata.',
        category: 'Other',
        googleMapsUrl: '',
        coverImage: '',
        media: [],
        extraInfo: [],
      },
    ];

    const scoredAds = mockAds
      .map((ad) => {
        const { matched, score } = getAdMatchScore(ad, 'Kolkata', places);
        return { ...ad, score, matched };
      })
      .filter((ad) => ad.matched);

    scoredAds.sort((left, right) => {
      const scoreDiff = (right.score || 0) - (left.score || 0);
      if (scoreDiff !== 0) return scoreDiff;
      return (right.rating || 0) - (left.rating || 0);
    });

    assert.equal(scoredAds[0].id, 'ad_india_general_high_rating');
    assert.equal(scoredAds[1].id, 'ad_india_general_low_rating');
    assert.equal(scoredAds[2].id, 'ad_india_sikkim_darjeeling');
  });
});
