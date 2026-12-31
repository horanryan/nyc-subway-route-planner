"""Download the official static subway feed, validating it before replacing a copy."""
from datetime import datetime, timezone
from pathlib import Path
import tempfile
from urllib.request import urlopen

from transit import FeedError, TransitNetwork

URL = 'https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip'
TARGET = Path(__file__).resolve().parent / 'gtfs_subway.zip'


def main():
    temp = None
    try:
        with urlopen(URL, timeout=60) as response, tempfile.NamedTemporaryFile(dir=TARGET.parent, suffix='.zip', delete=False) as file:
            temp = Path(file.name)
            while chunk := response.read(1024 * 1024):
                file.write(chunk)
        network = TransitNetwork.from_zip(temp)
        temp.replace(TARGET)
        print(f'Downloaded {URL} at {datetime.now(timezone.utc).isoformat()}')
        print(f"Feed version: {network.feed_info.get('feed_version', 'unknown')}; stations: {len(network.stations)}")
    except (OSError, FeedError) as exc:
        print(f'Download failed: {exc}')
        raise SystemExit(1) from exc
    finally:
        if temp and temp.exists():
            temp.unlink()


if __name__ == '__main__':
    main()
