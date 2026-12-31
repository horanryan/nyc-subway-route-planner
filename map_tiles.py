"""Map widget with identifiable, cached, viewport-only tile requests."""
import io
import os
from pathlib import Path
from queue import SimpleQueue
import re
import tempfile
import time

from PIL import Image, ImageTk
import requests
from tkintermapview import TkinterMapView


TILE_SERVER = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
USER_AGENT = 'NYCSubwayRoutePlanner/1.0 (+https://github.com/horanryan/nyc-subway-route-planner)'
MIN_CACHE_SECONDS = 7 * 24 * 60 * 60


class SubwayMap(TkinterMapView):
    def __init__(self, *args, cache_dir, **kwargs):
        self.cache_dir = Path(cache_dir)
        self.tile_errors = SimpleQueue()
        self.tiles_enabled = False
        super().__init__(*args, **kwargs)

    def pre_cache(self):
        # TkinterMapView normally prefetches many tiles beyond the viewport.
        # The OSM standard tile service does not permit that behavior.
        pass

    def start_tiles(self):
        self.tiles_enabled = True
        self.set_tile_server(TILE_SERVER, max_zoom=19)

    def request_image(self, zoom, x, y, db_cursor=None):
        if not self.tiles_enabled or not self.running:
            return self.empty_tile_image
        cache_file = self.cache_dir / str(zoom) / str(x) / f'{y}.png'
        try:
            if cache_file.exists() and cache_file.stat().st_mtime > time.time():
                image_data = cache_file.read_bytes()
            else:
                url = TILE_SERVER.format(z=zoom, x=x, y=y)
                response = requests.get(url, headers={'User-Agent': USER_AGENT}, timeout=10)
                response.raise_for_status()
                image_data = response.content
                # Validate before saving: providers can return error pages as images.
                with Image.open(io.BytesIO(image_data)) as candidate:
                    candidate.verify()
                match = re.search(r'\bmax-age=(\d+)', response.headers.get('Cache-Control', ''), re.IGNORECASE)
                lifetime = int(match.group(1)) if match else MIN_CACHE_SECONDS
                temp_name = None
                try:
                    cache_file.parent.mkdir(parents=True, exist_ok=True)
                    with tempfile.NamedTemporaryFile(dir=cache_file.parent, delete=False) as temp:
                        temp_name = temp.name
                        temp.write(image_data)
                    os.replace(temp_name, cache_file)
                    expiry = time.time() + lifetime
                    os.utime(cache_file, (expiry, expiry))
                except OSError:
                    # An unwritable cache must not prevent viewing the current tile.
                    pass
                finally:
                    if temp_name and os.path.exists(temp_name):
                        try:
                            os.unlink(temp_name)
                        except OSError:
                            pass
            image = Image.open(io.BytesIO(image_data))
            image.load()
            if not self.running:
                return self.empty_tile_image
            result = ImageTk.PhotoImage(image)
            self.tile_image_cache[f'{zoom}{x}{y}'] = result
            return result
        except (requests.RequestException, OSError, ValueError) as exc:
            self.tile_errors.put(str(exc))
            return self.empty_tile_image
