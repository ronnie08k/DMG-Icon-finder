// Shared geocoding logic used by api/submit.js and api/geocode.js.
//
// UK postcodes are precise enough on their own (a "full" postcode like
// "CM23 2EJ" typically covers a handful of buildings) that postcodes.io
// (free, no key, keyless, no published rate limit) is used as the reliable
// baseline for every submission. Nominatim/OpenStreetMap is then tried for a
// more precise rooftop/street-level match, but its free-text search can
// mismatch surprisingly badly (e.g. a misspelled or non-canonical city name
// can return zero results, or match a same-named street in a totally
// different part of the country) — so a Nominatim result is only trusted as
// "exact" if it falls within a few km of the postcode baseline. Otherwise we
// fall back to the postcode centroid rather than risk a wildly wrong pin.

const NOMINATIM_USER_AGENT = 'IconUKClinicFinder/1.0 (https://github.com/ronnie08k/DMG-Icon-finder)';
const MAX_PLAUSIBLE_DISTANCE_KM = 5;

// Haversine distance in km — just needs to be "roughly right" to sanity-check
// a geocoding result, not survey-grade.
function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

async function tryPostcodesIo(postcode) {
  if (!postcode) return null;
  const url = 'https://api.postcodes.io/postcodes/' + encodeURIComponent(postcode.trim());
  const res = await fetch(url);
  if (!res.ok) return null;
  const body = await res.json();
  if (!body || body.status !== 200 || !body.result) return null;

  const { latitude, longitude } = body.result;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  return { lat: latitude, lng: longitude };
}

// Deliberately omits the city name: testing showed that including a city
// whose spelling doesn't exactly match Nominatim's gazetteer entry (e.g.
// "Bishops Stortford" vs the canonical "Bishop's Stortford") can cause the
// whole query to return zero results, even though street + postcode alone
// resolves correctly. The postcode already disambiguates location, so the
// city adds risk without adding precision here.
async function tryNominatim(street, postcode) {
  const query = [street, postcode].filter(Boolean).join(', ');
  const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
    format: 'json',
    countrycodes: 'gb',
    limit: '1',
    q: query,
  });

  const res = await fetch(url, { headers: { 'User-Agent': NOMINATIM_USER_AGENT } });
  if (!res.ok) return null;
  const results = await res.json();
  if (!Array.isArray(results) || results.length === 0) return null;

  const hit = results[0];
  const lat = parseFloat(hit.lat);
  const lng = parseFloat(hit.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  return { lat, lng };
}

async function geocode({ street, postcode }) {
  let baseline = null;
  try {
    baseline = await tryPostcodesIo(postcode);
  } catch (err) {
    // treated the same as "no baseline" below
  }

  let precise = null;
  try {
    precise = await tryNominatim(street, postcode);
  } catch (err) {
    // treated the same as "no precise result" below
  }

  if (precise && baseline) {
    const km = distanceKm(precise.lat, precise.lng, baseline.lat, baseline.lng);
    if (km <= MAX_PLAUSIBLE_DISTANCE_KM) {
      return { lat: precise.lat, lng: precise.lng, approx: false, confidence: 'exact' };
    }
    // Nominatim's result doesn't plausibly match the postcode — trust the
    // postcode centroid instead rather than risk showing the wrong location.
    return { lat: baseline.lat, lng: baseline.lng, approx: true, confidence: 'postcode' };
  }

  if (baseline) {
    return { lat: baseline.lat, lng: baseline.lng, approx: true, confidence: 'postcode' };
  }

  if (precise) {
    // No postcode baseline to validate against (invalid/unrecognised
    // postcode) but Nominatim still found something off the street address.
    return { lat: precise.lat, lng: precise.lng, approx: true, confidence: 'unverified' };
  }

  return { lat: null, lng: null, approx: true, confidence: 'failed' };
}

module.exports = { geocode, distanceKm };
