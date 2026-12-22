// Links that open Google Maps with a whole run of stops. They need no key.
// A link takes up to 9 stops between its start and end, so longer runs are split.
const LINK_STOPS = 9;

function directionsLink(origin, destination, stops) {
  const parts = ['https://www.google.com/maps/dir/?api=1'];
  if (origin) parts.push(`origin=${encodeURIComponent(origin)}`);
  parts.push(`destination=${encodeURIComponent(destination)}`);
  if (stops.length) parts.push(`waypoints=${encodeURIComponent(stops.join('|'))}`);
  parts.push('travelmode=driving');
  return parts.join('&');
}

// Store → stops → store. With no store address it starts from wherever the driver
// is and ends at the last stop.
export function routeLinks(home, addresses) {
  if (!addresses.length) return [];
  const points = home ? [home, ...addresses, home] : ['', ...addresses];
  const links = [];
  let start = 0;
  while (start < points.length - 1) {
    const end = Math.min(points.length - 1, start + LINK_STOPS + 1);
    links.push({ url: directionsLink(points[start], points[end], points.slice(start + 1, end)), from: start, to: end });
    start = end;
  }
  return links;
}

// Google packs a route's line into text; this unpacks it to points.
export function decodePolyline(text) {
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const next = () => {
    let shift = 0;
    let value = 0;
    let byte;
    do {
      byte = text.charCodeAt(index) - 63;
      index += 1;
      value |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (index < text.length) {
    lat += next();
    lng += next();
    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}
