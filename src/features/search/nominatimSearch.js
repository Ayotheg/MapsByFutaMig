import { CAMPUS_BOUNDS } from '../../lib/campusBounds';

const MAX_CACHE_ENTRIES = 60;
const nominatimCache = new Map();

function mapNominatimResults(data) {
  return (data || [])
    .map((d) => {
      const parts = String(d.display_name || '').split(',');
      return {
        lat: parseFloat(d.lat),
        lng: parseFloat(d.lon),
        name: (parts[0] || '').trim(),
        desc: parts.slice(1, 3).join(',').trim(),
        type: 'osm',
        subtype: 'osm',
        source: 'osm',
      };
    })
    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng) && r.name);
}

/**
 * Shared Nominatim (OpenStreetMap) geocoding helper scoped to FUTA campus
 * with session caching and request cancellation (`signal`).
 */
export async function fetchNominatim(query, { limit = 4, signal } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];

  const cacheKey = q.toLowerCase();
  if (nominatimCache.has(cacheKey)) {
    const cached = nominatimCache.get(cacheKey);
    if (cached.limit >= limit || cached.results.length < cached.limit) {
      if (signal?.aborted) {
        throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
      }
      nominatimCache.delete(cacheKey);
      nominatimCache.set(cacheKey, cached);
      return cached.results.slice(0, limit);
    }
  }

  const vb = `${CAMPUS_BOUNDS.getWest()},${CAMPUS_BOUNDS.getSouth()},${CAMPUS_BOUNDS.getEast()},${CAMPUS_BOUNDS.getNorth()}`;
  const url =
    `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q + ' FUTA Akure Nigeria')}` +
    `&viewbox=${vb}&bounded=0&limit=${limit}`;

  const res = await fetch(url, { headers: { 'Accept-Language': 'en' }, signal });
  if (!res.ok) throw new Error(`Nominatim responded ${res.status}`);
  const data = await res.json();
  const results = mapNominatimResults(data);

  nominatimCache.delete(cacheKey);
  if (nominatimCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = nominatimCache.keys().next().value;
    if (oldestKey !== undefined) nominatimCache.delete(oldestKey);
  }
  nominatimCache.set(cacheKey, { limit, results });
  return results.slice(0, limit);
}

/**
 * Reverse-geocode a lat/lng via the same Nominatim (OSM) service
 * `fetchNominatim` above already talks to — no new API, no key. Used by
 * the "Find my location" speech announcement (see
 * `features/navigation/announceLocation.js`) to turn a raw GPS fix into
 * a road name + surrounding town/state, for students traveling in from
 * other states who need "which expressway/town am I on" more than a
 * coordinate pair.
 */
export async function reverseGeocode(lat, lng) {
  const url =
    `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}` +
    `&zoom=17&addressdetails=1`;

  const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
  const data = await res.json();
  if (!data || data.error) return null;

  return {
    displayName: data.display_name || '',
    address: data.address || {},
  };
}
