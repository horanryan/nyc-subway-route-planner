"""Generate the browser's compact transit graph from the local GTFS archive."""
import json
from pathlib import Path
from transit import TransitNetwork

ROOT = Path(__file__).resolve().parent


def main():
    network = TransitNetwork.from_zip(ROOT / 'gtfs_subway.zip')
    data = {
        'stations': {key: {'name': station.name, 'lat': station.lat, 'lon': station.lon}
                     for key, station in network.stations.items()},
        'routes': network.routes,
        'edges': {key: [[edge.destination, edge.route, edge.direction, edge.headsign]
                        for edge in sorted(edges, key=lambda e: (e.destination, e.route or '', e.direction, e.headsign))]
                  for key, edges in network.edges.items()},
        'forbidden': [list(pair) for pair in sorted(network.forbidden)],
        'feed': network.feed_info,
    }
    output = ROOT / 'web' / 'dist' / 'transit.json'
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'Wrote {output} ({len(network.stations)} stations)')


if __name__ == '__main__':
    main()
