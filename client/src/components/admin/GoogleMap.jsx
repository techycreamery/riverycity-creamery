import React, { useEffect, useRef, useState } from 'react';
import { decodePolyline } from '../../lib/mapLinks';
import './Maps.css';

// Google's map script is loaded once, the first time a map is shown.
let loading = null;
const failListeners = new Set();
let refused = false;

function loadGoogle(key) {
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      // Google calls this when the key is wrong, restricted or has no billing.
      window.gm_authFailure = () => {
        refused = true;
        failListeners.forEach((listener) => listener());
      };
      window.__sbMapsReady = async () => {
        try {
          const [maps, marker, core] = await Promise.all(['maps', 'marker', 'core'].map((name) => window.google.maps.importLibrary(name)));
          resolve({ Map: maps.Map, Polyline: maps.Polyline, Marker: marker.Marker, LatLngBounds: core.LatLngBounds });
        } catch (error) {
          reject(error);
        }
      };
      const script = document.createElement('script');
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&callback=__sbMapsReady`;
      script.async = true;
      script.onerror = () => {
        loading = null;
        script.remove();
        reject(new Error('offline'));
      };
      document.head.appendChild(script);
    });
  }
  return loading;
}

// markers: [{ id, location: { lat, lng }, label, title }]. line: Google's packed route.
// fallback: what to show when Google won't draw the map.
function GoogleMap({ browserKey, markers, line = '', label = 'Map', fallback = null }) {
  const holder = useRef(null);
  const map = useRef(null);
  const drawn = useRef([]);
  const [failed, setFailed] = useState(refused);
  const shown = JSON.stringify(markers);

  useEffect(() => {
    const listener = () => setFailed(true);
    failListeners.add(listener);
    return () => failListeners.delete(listener);
  }, []);

  useEffect(() => {
    if (failed) return undefined;
    let current = true;
    loadGoogle(browserKey)
      .then(({ Map, Polyline, Marker, LatLngBounds }) => {
        if (!current || !holder.current) return;
        if (!map.current) map.current = new Map(holder.current, { zoom: 13, center: markers[0]?.location || { lat: 46.8721, lng: -113.994 }, mapTypeControl: false, streetViewControl: false, fullscreenControl: true });
        drawn.current.forEach((item) => item.setMap(null));
        const bounds = new LatLngBounds();
        drawn.current = markers.map((entry) => {
          bounds.extend(entry.location);
          return new Marker({ map: map.current, position: entry.location, title: entry.title, label: entry.label ? { text: entry.label, color: '#ffffff', fontWeight: '700' } : undefined });
        });
        if (line) {
          const path = decodePolyline(line);
          path.forEach((point) => bounds.extend(point));
          drawn.current.push(new Polyline({ map: map.current, path, strokeColor: '#0f6893', strokeOpacity: 0.85, strokeWeight: 5 }));
        }
        if (markers.length > 1 || line) map.current.fitBounds(bounds, 48);
        else if (markers.length) {
          map.current.setCenter(markers[0].location);
          map.current.setZoom(15);
        }
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
    // `shown` stands in for markers, which is a new array each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [browserKey, shown, line, failed]);

  if (failed) return fallback;
  return <div className="maps-canvas" ref={holder} role="region" aria-label={label} />;
}

export default GoogleMap;
