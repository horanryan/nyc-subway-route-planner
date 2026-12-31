"""NYC subway route planner desktop interface."""
from pathlib import Path
import tkinter as tk
from tkinter import messagebox, ttk
from queue import Empty

from transit import FeedError, TransitNetwork

ROOT = Path(__file__).resolve().parent
FEED = ROOT / 'gtfs_subway.zip'


def main():
    root = tk.Tk()
    root.title('NYC Subway Route Planner')
    root.geometry('1200x800')
    root.minsize(850, 600)
    try:
        from map_tiles import SubwayMap
    except ImportError:
        messagebox.showerror('Setup required', 'Install the dependencies first: python -m pip install -r requirements.txt')
        root.destroy()
        return
    try:
        network = TransitNetwork.from_zip(FEED)
    except FeedError as exc:
        messagebox.showerror('Subway data unavailable', f'{exc}\n\nRun: python download_feed.py')
        root.destroy()
        return

    root.columnconfigure(0, weight=1)
    root.rowconfigure(2, weight=1)
    warning = ('Static service patterns only: routes may combine services that run at different times. '
               'Schedules, service changes, and disruptions are not included.')
    ttk.Label(root, text=warning, wraplength=1100, foreground='#8a3b00').grid(row=0, column=0, sticky='ew', padx=10, pady=6)
    controls = ttk.Frame(root, padding=8)
    controls.grid(row=1, column=0, sticky='ew')
    controls.columnconfigure(1, weight=1)
    controls.columnconfigure(3, weight=1)

    # IDs disambiguate stations with the same name and remain stable while filtering.
    labels = {f'{s.name} [{s.id}]': s.id for s in network.stations.values()}
    choices = sorted(labels, key=str.casefold)
    ttk.Label(controls, text='From').grid(row=0, column=0, padx=5)
    origin = ttk.Combobox(controls, values=choices)
    origin.grid(row=0, column=1, sticky='ew', padx=5)
    ttk.Label(controls, text='To').grid(row=0, column=2, padx=5)
    destination = ttk.Combobox(controls, values=choices)
    destination.grid(row=0, column=3, sticky='ew', padx=5)
    for box in (origin, destination):
        def filter_options(event, widget=box):
            if event.keysym in ('Up', 'Down', 'Return', 'Escape', 'Tab'):
                return
            query = widget.get().casefold()
            widget['values'] = [label for label in choices if query in label.casefold()]
        box.bind('<KeyRelease>', filter_options)

    pane = ttk.Panedwindow(root, orient='horizontal')
    pane.grid(row=2, column=0, sticky='nsew', padx=10, pady=5)
    map_frame = ttk.Frame(pane)
    details = ttk.Frame(pane, padding=8)
    pane.add(map_frame, weight=3)
    pane.add(details, weight=2)
    map_frame.rowconfigure(0, weight=1)
    map_frame.columnconfigure(0, weight=1)
    map_widget = SubwayMap(map_frame, cache_dir=ROOT / '.cache' / 'map_tiles', corner_radius=0)
    map_widget.grid(row=0, column=0, sticky='nsew')
    map_widget.set_position(40.7128, -74.0060)
    map_widget.set_zoom(10)
    map_widget.start_tiles()
    # Small dots stay legible at city scale; names remain in the selectors.
    station_icon = tk.PhotoImage(width=7, height=7)
    station_icon.put('#b91c1c', to=(0, 0, 7, 7))
    for station in network.stations.values():
        map_widget.set_marker(station.lat, station.lon, icon=station_icon)
    ttk.Label(map_frame, text='© OpenStreetMap contributors', background='white').grid(row=1, column=0, sticky='e')
    ttk.Label(details, text='Directions', font=('Segoe UI', 14, 'bold')).pack(anchor='w')
    ttk.Label(details, text='Map lines connect stations; they do not trace subway tracks.', wraplength=300).pack(anchor='w', pady=5)
    directions = tk.Text(details, wrap='word', width=36, state='disabled')
    directions.pack(fill='both', expand=True)
    status = tk.StringVar(value='Type a station name and select a result from each list.')
    ttk.Label(root, textvariable=status, wraplength=1100).grid(row=3, column=0, sticky='ew', padx=10, pady=6)
    paths = []

    def show_route():
        start, end = labels.get(origin.get()), labels.get(destination.get())
        if not start or not end:
            messagebox.showinfo('Select stations', 'Choose a station from each list.')
            return
        if start == end:
            messagebox.showinfo('Same station', 'Choose two different stations.')
            return
        route = network.find_route(start, end)
        for path in paths:
            path.delete()
        paths.clear()
        directions.configure(state='normal')
        directions.delete('1.0', 'end')
        if route is None:
            directions.insert('end', 'No route was found in this static feed.')
            status.set('No route found. Try another pair of stations.')
        else:
            previous_line = None
            previous_direction = None
            for from_id, edge in route:
                start_station = network.stations[from_id]
                end_station = network.stations[edge.destination]
                if edge.route is None:
                    directions.insert('end', f'\nTransfer: walk from {start_station.name} to {end_station.name}.\n')
                    previous_line = previous_direction = None
                else:
                    if (edge.route, edge.direction) != (previous_line, previous_direction):
                        name = network.routes.get(edge.route, edge.route)
                        directions.insert('end', f'\nTake {name} toward {edge.headsign or "the destination"} from {start_station.name}:\n')
                    directions.insert('end', f'  → {end_station.name}\n')
                    previous_line, previous_direction = edge.route, edge.direction
                paths.append(map_widget.set_path([(start_station.lat, start_station.lon), (end_station.lat, end_station.lon)], color='#dc2626', width=4))
            directions.insert('end', f'\nArrive at {network.stations[end].name}.')
            map_widget.set_position(network.stations[start].lat, network.stations[start].lon)
            status.set('Route found. Lines are straight station connections, not track geometry.')
        directions.configure(state='disabled')

    ttk.Button(controls, text='Find route', command=show_route).grid(row=0, column=4, padx=5)

    def check_tiles():
        try:
            map_widget.tile_errors.get_nowait()
        except Empty:
            pass
        else:
            status.set('Map tiles are unavailable or blocked. Check your connection; station routing still works.')
            while not map_widget.tile_errors.empty():
                map_widget.tile_errors.get_nowait()
        root.after(1000, check_tiles)
    root.after(1000, check_tiles)
    root.mainloop()


if __name__ == '__main__':
    main()
