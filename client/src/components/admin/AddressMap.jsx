import React, { useEffect, useState } from 'react';
import GoogleMap from './GoogleMap';

export const milesText = (miles) => `${miles} mile${miles === 1 ? '' : 's'}`;
export const minutesText = (minutes) => (minutes >= 60 ? `${Math.floor(minutes / 60)} hr ${minutes % 60} min` : `${minutes} min`);

// Where one address is: a map, how far it is from the store, and links that open
// Google Maps. `load` answers { place } (see describe in server/lib/deliveryMaps.js).
// Give it a key so a different address starts fresh.
function AddressMap({ load }) {
  const [place, setPlace] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    load()
      .then((data) => current && setPlace(data.place))
      .catch((loadError) => current && setError(loadError.message));
    return () => {
      current = false;
    };
    // Loaded once per address: the parent changes the key for another one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) return <p className="admin-muted">{error}</p>;
  if (!place) return <p className="admin-muted">Finding it on the map…</p>;
  const embed = (
    <iframe className="maps-canvas" title={`Map of ${place.address}`} src={`https://www.google.com/maps?q=${encodeURIComponent(place.address)}&output=embed`} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
  );
  const markers = [
    ...(place.home ? [{ id: 'store', location: place.home, label: 'S', title: place.storeName }] : []),
    ...(place.location ? [{ id: 'address', location: place.location, label: '', title: place.address }] : [])
  ];
  return (
    <div className="maps-card">
      {place.miles !== null ? (
        <p className="maps-distance">
          <strong>{milesText(place.miles)}</strong> from {place.storeName} · about {minutesText(place.minutes)} drive
        </p>
      ) : null}
      {place.notFound ? <p className="maps-warning">Google couldn't find this address. Check it with the customer.</p> : null}
      {place.approximate ? <p className="maps-warning">Google only found the general area. Check the address with the customer.</p> : null}
      {place.location && !place.problem && place.miles === null ? <p className="maps-warning">Google found no driving route from {place.storeName}.</p> : null}
      {place.problem ? <p className="admin-muted">{place.problem.message}</p> : null}
      {place.browserKey && place.location ? <GoogleMap browserKey={place.browserKey} markers={markers} label={`Map of ${place.address}`} fallback={embed} /> : embed}
      <div className="admin-actions">
        <a className="admin-button" href={place.mapsUrl} target="_blank" rel="noreferrer">
          Open in Google Maps
        </a>
        <a className="admin-button" href={place.directionsUrl} target="_blank" rel="noreferrer">
          Directions
        </a>
      </div>
    </div>
  );
}

export default AddressMap;
