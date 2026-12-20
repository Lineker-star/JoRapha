/*
 * Map of the facilities already found (playbook Step 2.4, plan C3). The list stays the reference: the map is opened on
 * demand, shows only the places in the current results, and needs the network for its tiles (OpenStreetMap, which
 * sees the area shown, as the notice says). The person's own position is never drawn or sent.
 */

export interface MapPlace {
  id: string;
  name: string;
  lat?: number | null;
  lng?: number | null;
}

export interface PlacedFacility {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

/** The places that have a usable position. */
export function placedFacilities(list: readonly MapPlace[]): PlacedFacility[] {
  return list.flatMap((f) =>
    typeof f.lat === 'number' &&
    typeof f.lng === 'number' &&
    Number.isFinite(f.lat) &&
    Number.isFinite(f.lng) &&
    Math.abs(f.lat) <= 90 &&
    Math.abs(f.lng) <= 180
      ? [{ id: f.id, name: f.name, lat: f.lat, lng: f.lng }]
      : [],
  );
}

/** Smallest box shown (about 2 km), so that one place, or places very close together, is not zoomed in to a street. */
const MIN_SPAN_DEG = 0.02;

/** [west, south, east, north] around the places, never smaller than MIN_SPAN_DEG. */
export function boundsOf(
  places: readonly PlacedFacility[],
): [number, number, number, number] | null {
  if (places.length === 0) return null;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const p of places) {
    west = Math.min(west, p.lng);
    east = Math.max(east, p.lng);
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
  }
  if (east - west < MIN_SPAN_DEG) {
    const mid = (east + west) / 2;
    west = mid - MIN_SPAN_DEG / 2;
    east = mid + MIN_SPAN_DEG / 2;
  }
  if (north - south < MIN_SPAN_DEG) {
    const mid = (north + south) / 2;
    south = mid - MIN_SPAN_DEG / 2;
    north = mid + MIN_SPAN_DEG / 2;
  }
  return [west, south, east, north];
}

export const FACILITY_LAYER = 'facilities';

/** Same tiles and attribution as the website's map. */
export const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors';
/** Requests to this host carry the app's own User-Agent (MapLibre's default names only the library). */
export const OSM_TILE_HOST = String.raw`^https://tile\.openstreetmap\.org/`;

/** The app's name and version, and where to reach the project: nothing about the person or the phone. */
export function tileUserAgent(version: string | undefined): string {
  const v = version && /^[0-9A-Za-z.+-]{1,32}$/.test(version) ? version : 'unknown';
  return `JoRapha-patient/${v} (cm.jorapha.patient; +https://jo-rapha.vercel.app)`;
}

/** A MapLibre style: OpenStreetMap tiles under one dot per facility (light blue with a white ring). */
export function facilityMapStyle(places: readonly PlacedFacility[]) {
  return {
    version: 8 as const,
    sources: {
      osm: {
        type: 'raster' as const,
        tiles: [OSM_TILES],
        tileSize: 256,
        maxzoom: 19,
        attribution: OSM_ATTRIBUTION,
      },
      places: {
        type: 'geojson' as const,
        data: {
          type: 'FeatureCollection' as const,
          features: places.map((p) => ({
            type: 'Feature' as const,
            id: p.id,
            properties: { id: p.id },
            geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
          })),
        },
      },
    },
    layers: [
      { id: 'osm', type: 'raster' as const, source: 'osm' },
      {
        id: FACILITY_LAYER,
        type: 'circle' as const,
        source: 'places',
        paint: {
          'circle-radius': 9,
          'circle-color': '#0284c7',
          'circle-stroke-width': 3,
          'circle-stroke-color': '#ffffff',
        },
      },
    ],
  };
}

/** The facility a tapped feature stands for, if it is one of the places shown. */
export function tappedPlace(
  places: readonly PlacedFacility[],
  features: readonly { properties?: Record<string, unknown> | null }[],
): PlacedFacility | null {
  for (const f of features) {
    const id = f.properties?.id;
    const found = typeof id === 'string' ? places.find((p) => p.id === id) : undefined;
    if (found) return found;
  }
  return null;
}
