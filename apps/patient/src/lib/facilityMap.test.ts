import { describe, expect, it } from 'vitest';

import {
  boundsOf,
  FACILITY_LAYER,
  facilityMapStyle,
  OSM_ATTRIBUTION,
  placedFacilities,
  tappedPlace,
} from './facilityMap';

const list = [
  { id: 'a', name: 'Hôpital A', lat: 4.58, lng: 13.68 },
  { id: 'b', name: 'Centre B', lat: 4.6, lng: 13.7 },
  { id: 'c', name: 'No position' },
  { id: 'd', name: 'Bad', lat: Number.NaN, lng: 13 },
  { id: 'e', name: 'Out of range', lat: 95, lng: 13 },
  { id: 'f', name: 'Null', lat: null, lng: null },
];

describe('the facility map in the phone app', () => {
  it('shows only places with a usable position', () => {
    expect(placedFacilities(list).map((p) => p.id)).toEqual(['a', 'b']);
    expect(placedFacilities([])).toEqual([]);
  });

  it('fits the places, and never zooms one place in to a street', () => {
    const [w, s, e, n] = boundsOf(placedFacilities(list))!;
    expect([w, s, e, n]).toEqual([13.68, 4.58, 13.7, 4.6]);
    const one = boundsOf([{ id: 'a', name: 'A', lat: 4.58, lng: 13.68 }])!;
    expect(one[2] - one[0]).toBeCloseTo(0.02);
    expect(one[3] - one[1]).toBeCloseTo(0.02);
    expect((one[0] + one[2]) / 2).toBeCloseTo(13.68);
    expect(boundsOf([])).toBeNull();
  });

  it('uses OpenStreetMap tiles with their attribution and one dot per place, with no position of the person', () => {
    const style = facilityMapStyle(placedFacilities(list));
    expect(style.sources.osm.attribution).toBe(OSM_ATTRIBUTION);
    expect(style.sources.places.data.features).toHaveLength(2);
    expect(style.sources.places.data.features[0]!.geometry.coordinates).toEqual([13.68, 4.58]);
    expect(style.layers.map((l) => l.id)).toEqual(['osm', FACILITY_LAYER]);
    expect(JSON.stringify(style)).not.toContain('Hôpital');
  });

  it('names the place that was tapped, and ignores anything else', () => {
    const places = placedFacilities(list);
    expect(tappedPlace(places, [{ properties: { id: 'b' } }])?.name).toBe('Centre B');
    expect(tappedPlace(places, [{ properties: { id: 'zz' } }, { properties: null }])).toBeNull();
  });
});
