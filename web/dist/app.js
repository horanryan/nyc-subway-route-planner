import {distanceMeters, planTrip} from './routing.js';
import {searchPlaces, walkingRoute} from './places.js';

const $ = id => document.getElementById(id);
const results = $('results'), submit = $('submit');
const fields = {
  origin: {input: $('origin'), options: $('origin-options'), selected: null, revision: 0},
  destination: {input: $('destination'), options: $('destination-options'), selected: null, revision: 0}
};
let data, map, paths, highlights, routeRevision = 0;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function message(title, description) {
  results.replaceChildren(el('div', 'empty-icon', '↗'), el('h2', '', title), el('p', '', description));
}

function selectPlace(field, place) {
  field.selected = place;
  field.input.value = place.detail ? `${place.name}, ${place.detail}` : place.name;
  field.options.replaceChildren(el('p', 'place-confirmation', 'Location selected'));
  routeRevision++;
}

async function search(field) {
  if (!data) return;
  const query = field.input.value.trim();
  if (query.length < 2) { field.options.replaceChildren(el('p', 'place-message', 'Enter an address, place, or station.')); return; }
  const revision = ++field.revision;
  routeRevision++;
  field.selected = null;
  field.options.replaceChildren(el('p', 'place-message', 'Searching nearby places…'));
  const stationMatches = Object.entries(data.stations).filter(([, station]) => station.name.toLowerCase().includes(query.toLowerCase())).slice(0, 4)
    .map(([id, station]) => ({name: station.name, detail: `Subway station [${id}]`, lat: station.lat, lon: station.lon}));
  let matches = stationMatches, error = false;
  try { matches = [...stationMatches, ...await searchPlaces(query)]; }
  catch { error = true; }
  if (revision !== field.revision) return;
  field.options.replaceChildren();
  if (!matches.length) {
    field.options.append(el('p', 'place-message', error ? 'Place search is unavailable. Try again.' : 'No places found. Try a more specific search.'));
    return;
  }
  field.options.append(el('p', 'place-message', error ? 'Place search unavailable. Matching stations:' : 'Choose a location:'));
  for (const place of matches) {
    const option = el('button', 'place-option'); option.type = 'button';
    option.append(el('strong', '', place.name), el('span', '', place.detail || 'New York area'));
    option.addEventListener('click', () => selectPlace(field, place));
    field.options.append(option);
  }
}

for (const [name, field] of Object.entries(fields)) {
  field.input.addEventListener('input', () => { field.selected = null; field.revision++; routeRevision++; field.options.replaceChildren(); });
  field.input.addEventListener('keydown', event => { if (event.key === 'Enter' && !field.selected) { event.preventDefault(); search(field); } });
  $(`search-${name}`).addEventListener('click', () => search(field));
}

$('use-location').addEventListener('click', () => {
  const field = fields.origin, revision = ++field.revision;
  field.selected = null;
  routeRevision++;
  if (!navigator.geolocation) { field.options.replaceChildren(el('p', 'place-message', 'Location is unavailable. Search for your starting point instead.')); return; }
  field.options.replaceChildren(el('p', 'place-message', 'Getting your location…'));
  navigator.geolocation.getCurrentPosition(position => {
    if (revision !== field.revision) return;
    selectPlace(field, {name: 'Current location', detail: '', lat: position.coords.latitude, lon: position.coords.longitude});
  }, error => {
    if (revision !== field.revision) return;
    const text = error.code === 1 ? 'Location permission denied. Search for a starting point instead.' : 'Could not determine your location. Search for a starting point instead.';
    field.options.replaceChildren(el('p', 'place-message', text));
  }, {enableHighAccuracy: false, timeout: 12000, maximumAge: 60000});
});

function addLeg(badgeText, title, description, instructions = []) {
  const item = el('div', 'route-leg'), badge = el('div', 'route-badge', badgeText), body = el('div');
  body.append(el('strong', '', title), el('p', '', description));
  if (instructions.length) {
    const detail = el('details'), summary = el('summary', '', badgeText === '↗' ? 'Walking directions' : 'View stops'), list = el('ol');
    for (const instruction of instructions) list.append(el('li', '', instruction));
    detail.append(summary, list); body.append(detail);
  }
  item.append(badge, body); results.append(item);
}

function addWalk(from, to, walk, label) {
  const distance = distanceMeters(from, to);
  if (distance < 20) { addLeg('↗', label, 'At this location.'); return; }
  if (walk) {
    addLeg('↗', label, `${walk.minutes} min · ${walk.miles.toFixed(2)} miles`, walk.instructions);
    if (map && walk.points.length) L.polyline(walk.points, {color: '#f4f1eb', weight: 4, dashArray: '5 7'}).addTo(paths);
  } else {
    addLeg('↗', label, `Walking directions unavailable. Approx. ${(distance / 1609.344).toFixed(2)} miles in a straight line.`);
    if (map) L.polyline([[from.lat, from.lon], [to.lat, to.lon]], {color: '#f4f1eb', weight: 3, dashArray: '2 8'}).addTo(paths);
  }
}

function showTrip(trip, from, to, firstWalk, lastWalk) {
  paths.clearLayers(); highlights.clearLayers(); results.replaceChildren();
  const path = trip?.path || [];
  if (!trip) {
    $('result-count').textContent = 'WALK';
    addWalk(from, to, firstWalk, `Walk to ${to.name}`);
  } else {
    const start = data.stations[trip.start], end = data.stations[trip.end];
    const groups = [];
    for (const step of path) {
      const [id, route, dir, headsign] = step.edge, previous = groups.at(-1);
      if (route !== null && previous && previous.route === route && previous.dir === dir) previous.stops.push(id);
      else groups.push({from: step.from, route, dir, headsign, stops: [id]});
      const a = data.stations[step.from], b = data.stations[id];
      if (map) L.polyline([[a.lat, a.lon], [b.lat, b.lon]], {color: route === null ? '#f4f1eb' : '#ff715e', weight: 4, dashArray: route === null ? '5 7' : null}).addTo(paths);
    }
    const rides = groups.filter(g => g.route !== null), stops = path.filter(s => s.edge[1] !== null).length;
    const transfers = Math.max(0, rides.length - 1);
    $('result-count').textContent = `${stops} ${stops === 1 ? 'STOP' : 'STOPS'}`;
    results.append(el('div', 'route-summary', `${stops} ${stops === 1 ? 'stop' : 'stops'} · ${transfers} ${transfers === 1 ? 'transfer' : 'transfers'}`));
    addWalk(from, start, firstWalk, `Walk to ${start.name} station`);
    for (const group of groups) {
      if (group.route === null) {
        addLeg('↗', 'Transfer between stations', `${data.stations[group.from].name} → ${data.stations[group.stops[0]].name}. Follow station transfer signs.`);
      } else {
        const line = data.routes[group.route] || group.route, exit = data.stations[group.stops.at(-1)].name;
        addLeg(line, `Take ${line} toward ${group.headsign || 'your destination'}`, `Board at ${data.stations[group.from].name}. Get off at ${exit} · ${group.stops.length} ${group.stops.length === 1 ? 'stop' : 'stops'}.`, group.stops.map(id => data.stations[id].name));
      }
    }
    addWalk(end, to, lastWalk, `Walk from ${end.name} to ${to.name}`);
    results.append(el('p', '', 'Subway lines connect stations and do not trace the tracks. Station positions may not mark the closest entrance.'));
  }
  if (map) {
    [from, to].forEach((point, i) => L.circleMarker([point.lat, point.lon], {radius: 8, color: '#121314', weight: 3, fillColor: i ? '#ff715e' : '#f4f1eb', fillOpacity: 1}).bindTooltip(point.name).addTo(highlights));
    const bounds = L.featureGroup([paths, highlights]).getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, {padding: [50, 50], maxZoom: 15});
  }
}

async function init() {
  try {
    const response = await fetch('transit.json');
    if (!response.ok) throw new Error('Station data request failed');
    data = await response.json();
    $('feed-version').textContent = `FEED ${data.feed.feed_version || 'UNKNOWN'}`;
    submit.disabled = false;
    $('search-origin').disabled = $('search-destination').disabled = false;
  } catch {
    message('Station data unavailable.', 'Refresh the page or try again later.'); $('result-count').textContent = 'DATA ERROR'; return;
  }
  try {
    map = L.map('map', {zoomControl: false}).setView([40.7128, -73.99], 10);
    L.control.zoom({position: 'topright'}).addTo(map);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · Routing: <a href="https://valhalla.openstreetmap.de/">Valhalla</a>'}).addTo(map);
    tiles.on('tileerror', () => { $('map-error').hidden = false; });
    for (const station of Object.values(data.stations)) L.circleMarker([station.lat, station.lon], {radius: 3, color: '#f4f1eb', weight: 1, fillColor: '#383838', fillOpacity: .95}).bindTooltip(station.name).addTo(map);
    paths = L.featureGroup().addTo(map); highlights = L.featureGroup().addTo(map);
  } catch {
    $('map-error').hidden = false;
    paths = highlights = {clearLayers() {}}; map = null;
  }
}

$('route-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!data) return;
  const from = fields.origin.selected, to = fields.destination.selected;
  if (!from || !to) { $('result-count').textContent = 'SELECT PLACES'; message('Choose your locations.', 'Search for each address or place and select a result, or use your current location.'); return; }
  const revision = ++routeRevision;
  submit.disabled = true; message('Finding your route…', 'Checking nearby stations and walking directions.');
  try {
    const directWalk = distanceMeters(from, to) < 800;
    const trip = directWalk ? null : planTrip(data, from, to);
    if (!directWalk && !trip) { $('result-count').textContent = 'NO ROUTE'; message('No nearby subway route found.', 'Try locations closer to New York City subway stations.'); return; }
    const walkingTargets = trip ? [[from, data.stations[trip.start]], [data.stations[trip.end], to]] : [[from, to]];
    const walks = [];
    for (const [a, b] of walkingTargets) {
      if (revision !== routeRevision) return;
      if (distanceMeters(a, b) < 20) { walks.push(null); continue; }
      try { walks.push(await walkingRoute(a, b)); } catch { walks.push(null); }
    }
    if (revision === routeRevision) showTrip(trip, from, to, walks[0], walks[1]);
  } catch {
    if (revision === routeRevision) { $('result-count').textContent = 'ROUTE ERROR'; message('Could not plan this trip.', 'Please try again or choose different locations.'); }
  } finally { submit.disabled = false; }
});

init();
