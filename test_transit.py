import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from transit import Edge, FeedError, Station, TransitNetwork


class RoutingTests(unittest.TestCase):
    def setUp(self):
        self.net = TransitNetwork()
        for name in 'ABCDEFZ':
            self.net.stations[name] = Station(name, name, 0, 0)
        self.net.edges['A'].update({Edge('B', '1', '0'), Edge('D', '2', '0')})
        self.net.edges['B'].add(Edge('C', '1', '0'))
        self.net.edges['D'].add(Edge('C', '3', '0'))
        self.net.edges['C'].add(Edge('E'))
        self.net.edges['E'].add(Edge('F', '4', '0'))

    def test_direct_and_minimizes_transfers_before_stops(self):
        path = self.net.find_route('A', 'C')
        self.assertEqual([edge.route for _, edge in path], ['1', '1'])

    def test_transfer_and_direction(self):
        path = self.net.find_route('A', 'F')
        self.assertEqual([edge.route for _, edge in path], ['1', '1', None, '4'])
        self.assertIsNone(self.net.find_route('C', 'A'))

    def test_transfer_restriction(self):
        self.net.forbidden.add(('C', 'E'))
        self.assertIsNone(self.net.find_route('A', 'F'))

    def test_same_and_unreachable_and_invalid(self):
        self.assertEqual(self.net.find_route('A', 'A'), [])
        self.assertIsNone(self.net.find_route('A', 'Z'))
        with self.assertRaises(ValueError):
            self.net.find_route('missing', 'A')


class FeedTests(unittest.TestCase):
    def test_missing_and_bad_feed(self):
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaises(FeedError):
                TransitNetwork.from_zip(Path(folder) / 'missing.zip')
            path = Path(folder) / 'bad.zip'
            with ZipFile(path, 'w') as archive:
                archive.writestr('stops.txt', 'wrong,column\n1,2\n')
            with self.assertRaises(FeedError):
                TransitNetwork.from_zip(path)

    def test_feed_directed_trip_and_transfer(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'feed.zip'
            files = {
                'stops.txt': 'stop_id,stop_name,stop_lat,stop_lon,parent_station\nA,A,1,2,\nAN,A,1,2,A\nB,B,2,3,\nBN,B,2,3,B\nC,C,3,4,\nCN,C,3,4,C\n',
                'routes.txt': 'route_id,route_short_name\n1,1\n2,2\n',
                'trips.txt': 'trip_id,route_id,direction_id,trip_headsign\nt1,1,0,B\nt2,2,0,C\n',
                'stop_times.txt': 'trip_id,stop_id,stop_sequence\nt1,BN,2\nt1,AN,1\nt2,CN,2\nt2,BN,1\n',
                'transfers.txt': 'from_stop_id,to_stop_id,transfer_type\nB,B,2\n',
            }
            with ZipFile(path, 'w') as archive:
                for name, content in files.items():
                    archive.writestr(name, content)
            net = TransitNetwork.from_zip(path)
            self.assertEqual([e.route for _, e in net.find_route('A', 'C')], ['1', '2'])
            self.assertIsNone(net.find_route('C', 'A'))


if __name__ == '__main__':
    unittest.main()
