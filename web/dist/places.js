// These demo endpoints are suitable for a low-volume preview, not production SLA.
export const SEARCH_URL = 'https://photon.komoot.io/api/';
export const WALK_URL = 'https://valhalla1.openstreetmap.de/route';
let nextRequest = 0;

async function limitedFetch(url, options = {}) {
  // Keep calls from this browser spaced apart; providers may also rate-limit.
  const now = Date.now(), delay = Math.max(0, nextRequest - now);
  nextRequest = Math.max(now, nextRequest) + 1100;
  if (delay) await new Promise(resolve => setTimeout(resolve, delay));
  const response = await fetch(url, {...options, signal: AbortSignal.timeout(15000)});
  if (!response.ok) throw new Error(`Service returned ${response.status}`);
  return response.json();
}

export async function searchPlaces(query) {
  const url = new URL(SEARCH_URL);
  url.search = new URLSearchParams({q: query, bbox: '-74.30,40.48,-73.65,40.95', lat: '40.7128', lon: '-74.0060', limit: '6'});
  const data = await limitedFetch(url);
  const places = (data.features || []).filter(feature => feature.geometry?.type === 'Point').map(feature => {
    const p = feature.properties || {}, [lon, lat] = feature.geometry.coordinates;
    const address = [p.housenumber, p.street].filter(Boolean).join(' ');
    const name = p.name || address || 'Unnamed location';
    const detail = [address !== name ? address : '', p.district || p.city, p.state].filter(Boolean).join(', ');
    return {name, detail, lat, lon};
  }).filter(place => Number.isFinite(place.lat) && Number.isFinite(place.lon));
  const seen = new Set();
  return places.filter(place => {
    const key = `${place.name}|${place.detail}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}

export function decodeShape(encoded) {
  let index = 0, lat = 0, lon = 0;
  const points = [];
  const read = () => {
    let result = 0, shift = 0, byte;
    do {
      if (index >= encoded.length || shift > 30) throw new Error('Invalid walking route geometry');
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) throw new Error('Invalid walking route geometry');
      result |= (byte & 0x1f) << shift; shift += 5;
    } while (byte >= 0x20);
    return (result & 1) ? ~(result >> 1) : result >> 1;
  };
  while (index < encoded.length) { lat += read(); lon += read(); points.push([lat / 1e6, lon / 1e6]); }
  return points;
}

export async function walkingRoute(from, to) {
  const url = new URL(WALK_URL);
  url.searchParams.set('json', JSON.stringify({locations: [{lat: from.lat, lon: from.lon}, {lat: to.lat, lon: to.lon}], costing: 'pedestrian', units: 'miles'}));
  const data = await limitedFetch(url, {headers: {'X-Client-Id': 'ryanhoran.dev-subway-planner'}});
  const leg = data.trip?.legs?.[0];
  if (!leg?.shape || !leg.maneuvers) throw new Error('No walking route found');
  return {points: decodeShape(leg.shape), miles: leg.summary.length, minutes: Math.ceil(leg.summary.time / 60), instructions: leg.maneuvers.map(m => m.instruction).filter(Boolean)};
}
