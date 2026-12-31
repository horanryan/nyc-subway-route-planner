// Keep the browser's ordering and transfer rules in sync with transit.py.
function less(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

class MinHeap {
  constructor() { this.items = []; }
  push(item) {
    const a = this.items;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!less(a[i].cost, a[p].cost)) break;
      [a[i], a[p]] = [a[p], a[i]]; i = p;
    }
  }
  pop() {
    const a = this.items, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      while (true) {
        let best = i, left = i * 2 + 1, right = left + 1;
        if (left < a.length && less(a[left].cost, a[best].cost)) best = left;
        if (right < a.length && less(a[right].cost, a[best].cost)) best = right;
        if (best === i) break;
        [a[i], a[best]] = [a[best], a[i]]; i = best;
      }
    }
    return top;
  }
}

export function findRoute(data, origin, destination) {
  if (!data.stations[origin] || !data.stations[destination]) throw new Error('Choose valid stations from the list.');
  if (origin === destination) return [];
  const forbidden = new Set(data.forbidden.map(pair => JSON.stringify(pair)));
  const start = [origin, null, '', false], startKey = JSON.stringify(start);
  const best = new Map([[startKey, [0, 0, 0]]]), previous = new Map(), heap = new MinHeap();
  heap.push({state: start, cost: [0, 0, 0]});
  while (heap.items.length) {
    const {state, cost} = heap.pop(), key = JSON.stringify(state);
    if (less(best.get(key), cost)) continue;
    const [station, line, direction, walked] = state;
    if (station === destination) {
      const path = [];
      let cursor = key;
      while (cursor !== startKey) {
        const step = previous.get(cursor);
        path.push({from: step.from, edge: step.edge}); cursor = step.key;
      }
      return path.reverse();
    }
    for (const edge of data.edges[station] || []) {
      const [to, route, dir] = edge;
      let next, nextCost;
      if (route === null) {
        if (forbidden.has(JSON.stringify([station, to]))) continue;
        next = [to, line, direction, true];
        nextCost = [cost[0], cost[1], cost[2] + 1];
      } else {
        const changed = line !== null && (line !== route || direction !== dir || walked);
        if (changed && !walked && forbidden.has(JSON.stringify([station, station]))) continue;
        next = [to, route, dir, false];
        nextCost = [cost[0] + Number(changed), cost[1] + 1, cost[2]];
      }
      const nextKey = JSON.stringify(next), prior = best.get(nextKey);
      if (!prior || less(nextCost, prior)) {
        best.set(nextKey, nextCost);
        previous.set(nextKey, {key, from: station, edge});
        heap.push({state: next, cost: nextCost});
      }
    }
  }
  return null;
}

export function distanceMeters(a, b) {
  const radians = Math.PI / 180;
  const lat1 = a.lat * radians, lat2 = b.lat * radians;
  const dlat = (b.lat - a.lat) * radians, dlon = (b.lon - a.lon) * radians;
  const h = Math.sin(dlat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dlon / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Consider several nearby stations, so the nearest stop isn't always chosen
// when a short walk to another line would make for a simpler trip.
export function planTrip(data, from, to) {
  const nearest = point => Object.entries(data.stations)
    .map(([id, station]) => ({id, meters: distanceMeters(point, station)}))
    .filter(s => s.meters <= 2000)
    .sort((a, b) => a.meters - b.meters).slice(0, 4);
  const starts = nearest(from), ends = nearest(to);
  if (!starts.length || !ends.length) return null;
  let best = null;
  for (const start of starts) for (const end of ends) {
    if (start.id === end.id) continue;
    const found = findRoute(data, start.id, end.id);
    if (!found || !found.some(step => step.edge[1] !== null)) continue;
    // Walk directly to the first train and from the last train rather than
    // treating transfers before boarding or after alighting as station walks.
    const path = [...found];
    while (path.length && path[0].edge[1] === null) path.shift();
    while (path.length && path.at(-1).edge[1] === null) path.pop();
    const boardId = path[0].from, exitId = path.at(-1).edge[0];
    const firstWalk = distanceMeters(from, data.stations[boardId]);
    const lastWalk = distanceMeters(to, data.stations[exitId]);
    if (firstWalk > 2000 || lastWalk > 2000) continue;
    let previous = null, direction = '', walked = false, transfers = 0, stops = 0;
    for (const {edge} of path) {
      if (edge[1] === null) { walked = true; continue; }
      if (previous !== null && (previous !== edge[1] || direction !== edge[2] || walked)) transfers++;
      previous = edge[1]; direction = edge[2]; walked = false; stops++;
    }
    const score = firstWalk + lastWalk + transfers * 350 + stops * 60;
    if (!best || score < best.score) best = {start: boardId, end: exitId, path, score};
  }
  return best;
}
