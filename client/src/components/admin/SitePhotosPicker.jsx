import React from 'react';
import { defaultFlavorPhotos, extraFlavorPhotos, photoUrl } from '../flavorPhotos';

// Products form: which pictures the flavor's card on the website shows, in what
// order, and how they change: on hover (main picture, then a second when the
// pointer is over it; two at most) or as a carousel (any number, swipe or arrows).
// Until any are chosen the card keeps the website's own pictures.
function SitePhotosPicker({ flavor, media = [], sitePhotos = [], photoStyle = 'hover', onChange, canEdit }) {
  const defaults = defaultFlavorPhotos(flavor);
  const custom = sitePhotos.length > 0;
  const chosen = custom ? sitePhotos : defaults;
  const uploads = media.filter((entry) => entry.type === 'image').map((entry) => entry.file);
  const candidates = [...new Set([...defaults, ...extraFlavorPhotos(flavor), ...uploads, ...chosen])].filter((ref) => photoUrl(ref));
  const style = chosen.length > 2 ? 'carousel' : photoStyle;

  const update = (next, nextStyle = style) => onChange(next, next.length > 2 ? 'carousel' : nextStyle);
  const toggle = (ref) => {
    if (chosen.includes(ref)) {
      const next = chosen.filter((entry) => entry !== ref);
      if (next.length) update(next);
    } else {
      update([...chosen, ref]);
    }
  };
  const move = (ref, by) => {
    const next = [...chosen];
    const from = next.indexOf(ref);
    const to = from + by;
    if (to < 0 || to >= next.length) return;
    [next[from], next[to]] = [next[to], next[from]];
    update(next);
  };
  const label = (ref) => (ref.startsWith('asset:') ? (ref.includes('containers/') ? 'Container' : ref.includes('scoops/') ? 'Scoop' : ref.includes('illustrations/') ? 'Drawing' : 'Photo') : 'Uploaded');

  return (
    <fieldset className="site-photos">
      <legend>Pictures on the website</legend>
      <p className="admin-muted">
        {custom ? 'The card shows the pictures ticked below, in order.' : 'The card shows the website’s own pictures (ticked). Tick others, or upload photos below, to choose your own.'}
        {' '}The first is the main picture.
      </p>
      <div className="site-photos-grid">
        {candidates.map((ref) => {
          const at = chosen.indexOf(ref);
          return (
            <div key={ref} className={`site-photo${at >= 0 ? ' is-chosen' : ''}`}>
              <label>
                <img src={photoUrl(ref)} alt="" loading="lazy" />
                <span className="site-photo-pick">
                  <input type="checkbox" checked={at >= 0} onChange={() => toggle(ref)} disabled={!canEdit || (at >= 0 && chosen.length === 1)} />
                  {at >= 0 ? `${at + 1}${at === 0 ? ' · Main' : ''}` : 'Use'}
                </span>
              </label>
              <span className="site-photo-meta">
                {label(ref)}
                {at >= 0 && canEdit && chosen.length > 1 ? (
                  <span className="order-page-layout-arrows">
                    <button type="button" onClick={() => move(ref, -1)} disabled={at === 0} aria-label="Show earlier">
                      ←
                    </button>
                    <button type="button" onClick={() => move(ref, 1)} disabled={at === chosen.length - 1} aria-label="Show later">
                      →
                    </button>
                  </span>
                ) : null}
              </span>
            </div>
          );
        })}
      </div>
      <div className="site-photos-style" role="radiogroup" aria-label="How the pictures change">
        <label className="admin-inline-check">
          <input type="radio" name="site-photo-style" checked={style === 'hover'} onChange={() => update(chosen, 'hover')} disabled={!canEdit || chosen.length > 2} />
          Hover
        </label>
        <label className="admin-inline-check">
          <input type="radio" name="site-photo-style" checked={style === 'carousel'} onChange={() => update(chosen, 'carousel')} disabled={!canEdit} />
          Carousel
        </label>
        <small className="admin-muted">
          {chosen.length > 2
            ? 'More than two pictures show as a carousel. Hover shows only the main picture and one more.'
            : chosen.length === 1
              ? 'One picture: it just shows.'
              : style === 'hover'
                ? 'The second picture shows when a customer points at the card. Phones show the first.'
                : 'Customers swipe or use the arrows to see each picture.'}
        </small>
      </div>
      {custom && canEdit ? (
        <button type="button" className="admin-link-button" onClick={() => onChange([], 'hover')}>
          Use the website&rsquo;s own pictures again
        </button>
      ) : null}
    </fieldset>
  );
}

export default SitePhotosPicker;
