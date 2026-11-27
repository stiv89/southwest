const CARTO_KEY = import.meta.env.VITE_CARTO_API_KEY?.trim() ?? "";

export const OSM_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

export function cartoTileUrl() {
  if (!CARTO_KEY) return null;
  return `https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=${encodeURIComponent(CARTO_KEY)}`;
}

export const CARTO_ATTRIBUTION =
  '&copy; <a href="https://carto.com/">CARTO</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

export const RADAR_TILES = "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png";
export const RADAR_ATTRIBUTION = 'NEXRAD composite &copy; <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>';
