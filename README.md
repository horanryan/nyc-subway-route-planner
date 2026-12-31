# NYC Subway Route Planner

A web app and Python desktop app for exploring New York City subway stations and finding a route between them. Inspired by a 2022 SUNY Polytechnic capstone by Adrian Martinez and Ryan Horan. This version is a complete rewrite.

Routes use **static service patterns**, not real-time service. They can combine trips that operate at different times and do not account for schedules, service changes, closures, or disruptions. Confirm your trip with the MTA. Lines on the map connect stations directly; they are not subway track geometry.

## Web app

The browser version is a static site; visitors don't need Python or a server-side routing service. To preview it on your computer, open PowerShell in this folder and run:

```powershell
py -3.14 -m http.server 8000 --directory web/dist
```

Open `http://localhost:8000` in a browser. Use **Use my current location**, or search for an address, place, or station and select a result. Search and select a destination, then choose **Find my route**. The planner chooses nearby stations and gives walking instructions before and after the train. Very short trips use walking only. Station coordinates are approximate and may not identify the closest entrance.

Address searches use the [Photon demo service](https://photon.komoot.io/); pedestrian routes use the [Valhalla public demo](https://valhalla.openstreetmap.de/). Selected locations are sent to Valhalla when planning a trip, and typed searches go to Photon when searching. Both services are best-effort and may be unavailable or throttled. In that case, walking distances are clearly labeled as straight-line estimates. Current location requires browser permission and HTTPS (or localhost). For a cross-origin iframe, the host must allow geolocation, for example with `allow="geolocation"`.

To host the app, upload the contents of `web/dist` to a static website host. Before a public launch, select reliable production geocoding and walking providers or follow the [Valhalla demo server's publication guidance](https://valhalla.github.io/valhalla/start/introduction/). Keep the files together so the map assets and transit data load correctly.

After updating `gtfs_subway.zip`, regenerate the web data and redeploy the static files:

```powershell
py -3.14 export_web_data.py
```

Run web routing tests with `cd web` followed by `node --test test-routing.js` (Node.js required).

## Desktop setup on Windows

Install Python 3.14 with Tkinter enabled from [python.org](https://www.python.org/downloads/), then open PowerShell in this project folder:

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe main.py
```

Type part of a station name in each box, select a matching station from the dropdown, and click **Find route**. The station ID distinguishes stations with the same name. An internet connection is needed for the map's OpenStreetMap tiles; routing itself uses the local feed. Map tiles already viewed are cached locally in `.cache/map_tiles` according to the tile server's cache lifetime.

## Data and updates

The included subway GTFS archive comes from [MTA static subway data](https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip), downloaded November 11, 2026. Its feed version is `20261028-fall-2026-pick-with-long-term-supplements`, covering November 1, 2026 through May 15, 2027.

Refresh the data with:

```powershell
.\.venv\Scripts\python.exe download_feed.py
```

The downloader validates the new feed before replacing the existing file and prints its version and download time. The app builds a directed graph of station connections from trips and stop times, plus permitted transfers. It minimizes line or direction changes first, then train stops. It does not check whether different trip patterns run at the same time. Missing or invalid feeds result in a setup error rather than a partial route.

## Tests

```powershell
.\.venv\Scripts\python.exe -m unittest -v
```
