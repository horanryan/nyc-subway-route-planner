"""Load a static MTA GTFS feed and find station-to-station journeys."""
from collections import defaultdict
from dataclasses import dataclass
import csv
import heapq
import io
from pathlib import Path
import zipfile


class FeedError(Exception):
    pass


@dataclass(frozen=True)
class Station:
    id: str
    name: str
    lat: float
    lon: float


@dataclass(frozen=True)
class Edge:
    destination: str
    route: str | None = None
    direction: str = ""
    headsign: str = ""


class TransitNetwork:
    def __init__(self):
        self.stations = {}
        self.edges = defaultdict(set)
        self.routes = {}
        self.feed_info = {}
        self.forbidden = set()

    @classmethod
    def from_zip(cls, path):
        network = cls()
        try:
            with zipfile.ZipFile(path) as archive:
                def rows(name, required):
                    with archive.open(name) as raw:
                        reader = csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8-sig", newline=""))
                        if not reader.fieldnames or not set(required) <= set(reader.fieldnames):
                            raise FeedError(f"{name} is missing required columns")
                        return list(reader)

                stops = rows('stops.txt', ['stop_id', 'stop_name', 'stop_lat', 'stop_lon', 'parent_station'])
                parents = {}
                for stop in stops:
                    sid = stop['stop_id']
                    parents[sid] = stop['parent_station'] or sid
                    if not stop['parent_station']:
                        network.stations[sid] = Station(sid, stop['stop_name'], float(stop['stop_lat']), float(stop['stop_lon']))
                for route in rows('routes.txt', ['route_id', 'route_short_name']):
                    network.routes[route['route_id']] = route['route_short_name'] or route['route_id']
                trips = {r['trip_id']: (r['route_id'], r.get('direction_id', ''), r.get('trip_headsign', ''))
                         for r in rows('trips.txt', ['trip_id', 'route_id']) if r['route_id'] in network.routes}
                stop_times = defaultdict(list)
                for row in rows('stop_times.txt', ['trip_id', 'stop_id', 'stop_sequence']):
                    if row['trip_id'] in trips and row['stop_id'] in parents:
                        stop_times[row['trip_id']].append((int(row['stop_sequence']), parents[row['stop_id']]))
                for trip, times in stop_times.items():
                    route, direction, headsign = trips[trip]
                    ordered = [station for _, station in sorted(times)]
                    for start, end in zip(ordered, ordered[1:]):
                        if start != end and start in network.stations and end in network.stations:
                            network.edges[start].add(Edge(end, route, direction, headsign))
                for row in rows('transfers.txt', ['from_stop_id', 'to_stop_id', 'transfer_type']):
                    start = parents.get(row['from_stop_id'])
                    end = parents.get(row['to_stop_id'])
                    if start in network.stations and end in network.stations:
                        if row['transfer_type'] == '3':
                            network.forbidden.add((start, end))
                        elif start != end:
                            network.edges[start].add(Edge(end))
                if 'feed_info.txt' in archive.namelist():
                    info = rows('feed_info.txt', [])
                    network.feed_info = info[0] if info else {}
            if not network.stations or not any(e.route for edges in network.edges.values() for e in edges):
                raise FeedError('The feed contains no usable subway stations or trips.')
            return network
        except FeedError:
            raise
        except (OSError, zipfile.BadZipFile, KeyError, ValueError, UnicodeError, csv.Error) as exc:
            raise FeedError(f'Cannot read GTFS feed {Path(path).name}: {exc}') from exc

    def find_route(self, origin, destination):
        """Return edges, minimizing line/direction changes, then train stops.

        A walk between stations preserves the previous line for transfer counting;
        changing direction on the same line is treated as a transfer.
        """
        if origin not in self.stations or destination not in self.stations:
            raise ValueError('Please choose valid stations.')
        if origin == destination:
            return []
        start = (origin, None, '', False)
        best = {start: (0, 0, 0)}
        previous = {}
        queue = [(0, 0, 0, 0, start)]
        serial = 0
        while queue:
            transfers, stops, walks, _, state = heapq.heappop(queue)
            if (transfers, stops, walks) != best.get(state):
                continue
            station, line, direction, walked = state
            if station == destination:
                path = []
                while state != start:
                    old, edge = previous[state]
                    path.append((old[0], edge))
                    state = old
                return list(reversed(path))
            for edge in self.edges.get(station, ()):
                if edge.route is None:
                    if (station, edge.destination) in self.forbidden:
                        continue
                    new = (edge.destination, line, direction, True)
                    cost = (transfers, stops, walks + 1)
                else:
                    changed = line is not None and (line != edge.route or direction != edge.direction or walked)
                    if changed and not walked and (station, station) in self.forbidden:
                        continue
                    new = (edge.destination, edge.route, edge.direction, False)
                    cost = (transfers + int(changed), stops + 1, walks)
                if cost < best.get(new, (float('inf'),) * 3):
                    best[new] = cost
                    previous[new] = (state, edge)
                    serial += 1
                    heapq.heappush(queue, (*cost, serial, new))
        return None
