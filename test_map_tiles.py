import io
from pathlib import Path
from queue import SimpleQueue
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from PIL import Image
import requests

from map_tiles import SubwayMap, USER_AGENT


class MapTileTests(unittest.TestCase):
    def test_identified_request_is_cached_and_reused(self):
        image = io.BytesIO()
        Image.new('RGB', (1, 1), 'red').save(image, format='PNG')
        response = SimpleNamespace(content=image.getvalue(), headers={'Cache-Control': 'max-age=3600'}, raise_for_status=lambda: None)
        with tempfile.TemporaryDirectory() as folder:
            widget = SimpleNamespace(cache_dir=Path(folder), tile_errors=SimpleQueue(), tiles_enabled=True,
                                     running=True, empty_tile_image=None, tile_image_cache={})
            with patch('map_tiles.requests.get', return_value=response) as get, patch('map_tiles.ImageTk.PhotoImage', return_value='tile'):
                self.assertEqual(SubwayMap.request_image(widget, 10, 301, 385), 'tile')
                self.assertEqual(SubwayMap.request_image(widget, 10, 301, 385), 'tile')
                get.assert_called_once()
                self.assertEqual(get.call_args.kwargs['headers']['User-Agent'], USER_AGENT)

    def test_blocked_tile_reports_error(self):
        with tempfile.TemporaryDirectory() as folder:
            widget = SimpleNamespace(cache_dir=Path(folder), tile_errors=SimpleQueue(), tiles_enabled=True,
                                     running=True, empty_tile_image='blank', tile_image_cache={})
            with patch('map_tiles.requests.get', side_effect=requests.HTTPError('403')):
                self.assertEqual(SubwayMap.request_image(widget, 10, 301, 385), 'blank')
                self.assertIn('403', widget.tile_errors.get_nowait())


if __name__ == '__main__':
    unittest.main()
