import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {findRoute, planTrip, distanceMeters} from './dist/routing.js';
import {decodeShape, walkingRoute, searchPlaces} from './dist/places.js';

const data = {stations: Object.fromEntries('ABCDEFZ'.split('').map(x => [x, {}])), forbidden: [], edges: {
  A: [['B', '1', '0', ''], ['D', '2', '0', '']], B: [['C', '1', '0', '']],
  D: [['C', '3', '0', '']], C: [['E', null, '', '']], E: [['F', '4', '0', '']]
}};
test('prioritizes transfers over stops and respects directed connections', () => {
  assert.deepEqual(findRoute(data, 'A', 'C').map(x => x.edge[1]), ['1', '1']);
  assert.deepEqual(findRoute(data, 'A', 'F').map(x => x.edge[1]), ['1', '1', null, '4']);
  assert.equal(findRoute(data, 'C', 'A'), null);
  assert.equal(findRoute(data, 'A', 'Z'), null);
  assert.deepEqual(findRoute(data, 'A', 'A'), []);
  assert.throws(() => findRoute(data, 'missing', 'A'));
});
test('honors prohibited transfers', () => {
  assert.equal(findRoute({...data, forbidden: [['C', 'E']]}, 'A', 'F'), null);
});
test('loads the real subway graph and finds a known direct ride', async () => {
  const real = JSON.parse(await readFile(new URL('./dist/transit.json', import.meta.url)));
  const path = findRoute(real, '101', '103');
  assert.equal(path.length, 1);
  assert.equal(path[0].edge[1], '1');
});
test('finds a subway trip between nearby places and removes transfers before and after the ride', () => {
  const stations = {A: {lat: 40, lon: -74}, B: {lat: 40.001, lon: -74}, C: {lat: 40.01, lon: -74}, D: {lat: 40.011, lon: -74}};
  const network = {stations, forbidden: [], edges: {A: [['B', null, '', '']], B: [['C', '1', '0', 'Downtown']], C: [['D', null, '', '']]}};
  const trip = planTrip(network, stations.A, stations.D);
  assert.equal(trip.start, 'B');
  assert.equal(trip.end, 'C');
  assert.deepEqual(trip.path.map(s => s.edge[1]), ['1']);
  assert.equal(planTrip(network, {lat: 0, lon: 0}, stations.D), null);
  assert.ok(distanceMeters(stations.A, stations.B) > 100);
});
test('decodes walking route geometry and rejects malformed polylines', () => {
  assert.deepEqual(decodeShape('??'), [[0, 0]]);
  assert.throws(() => decodeShape('_'));
});
test('parses place search and walking directions from provider responses', async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({url: String(url), options});
    if (String(url).includes('photon.komoot.io')) return {ok: true, json: async () => ({features: [{geometry: {type: 'Point', coordinates: [-74, 40]}, properties: {name: 'Park', city: 'New York'}}, {geometry: {type: 'Point', coordinates: [-74, 40]}, properties: {name: 'Park', city: 'New York'}}]})};
    return {ok: true, json: async () => ({trip: {legs: [{shape: '??', summary: {length: .2, time: 120}, maneuvers: [{instruction: 'Walk north.'}]}]}})};
  };
  try {
    const places = await searchPlaces('Park');
    assert.equal(places.length, 1);
    assert.equal(places[0].lat, 40);
    const walk = await walkingRoute({lat: 40, lon: -74}, {lat: 40.01, lon: -74});
    assert.deepEqual(walk.instructions, ['Walk north.']);
    assert.equal(walk.minutes, 2);
    assert.equal(calls[1].options.headers['X-Client-Id'], 'ryanhoran.dev-subway-planner');
  } finally { globalThis.fetch = original; }
});
test('reports an unavailable place service', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({ok: false, status: 503});
  try { await assert.rejects(searchPlaces('Park'), /503/); }
  finally { globalThis.fetch = original; }
});
