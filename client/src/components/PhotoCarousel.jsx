import React, { useRef, useState } from 'react';

// A flavor card's pictures, one at a time: swipe on phones, arrows on desktop,
// dots to jump. The strip scrolls with snap points, so a swipe lands on a picture.
// photos: [{ src, cutout }]; cutouts sit on the cream background, photos fill it.
function PhotoCarousel({ photos, alt }) {
  const stripRef = useRef(null);
  const [index, setIndex] = useState(0);

  const go = (next, event) => {
    event?.stopPropagation();
    const strip = stripRef.current;
    if (!strip) return;
    const to = (next + photos.length) % photos.length;
    strip.scrollTo({ left: to * strip.clientWidth, behavior: 'smooth' });
    setIndex(to);
  };

  const onScroll = () => {
    const strip = stripRef.current;
    if (strip?.clientWidth) setIndex(Math.round(strip.scrollLeft / strip.clientWidth));
  };

  return (
    <div className="photo-carousel" role="group" aria-roledescription="carousel" aria-label={`${alt} pictures`}>
      <div className="photo-carousel-strip" ref={stripRef} onScroll={onScroll} tabIndex={0} role="group" aria-label={`${alt} pictures, scroll sideways`}>
        {photos.map(({ src, cutout }, photoIndex) => (
          <img
            key={src}
            src={src}
            alt={photoIndex === 0 ? alt : ''}
            aria-hidden={photoIndex === index ? undefined : 'true'}
            // Only the first waits until the card is near: the browser never loads
            // lazy pictures that sit to the side inside a scrolling strip.
            loading={photoIndex === 0 ? 'lazy' : 'eager'}
            decoding="async"
            className={`photo-carousel-photo${cutout ? ' is-cutout' : ''}`}
          />
        ))}
      </div>
      <button type="button" className="photo-carousel-arrow photo-carousel-prev" onClick={(event) => go(index - 1, event)} aria-label="Previous picture">
        ‹
      </button>
      <button type="button" className="photo-carousel-arrow photo-carousel-next" onClick={(event) => go(index + 1, event)} aria-label="Next picture">
        ›
      </button>
      <div className="photo-carousel-dots">
        {photos.map(({ src }, dot) => (
          <button key={src} type="button" className={dot === index ? 'is-active' : ''} onClick={(event) => go(dot, event)} aria-label={`Picture ${dot + 1} of ${photos.length}`} />
        ))}
      </div>
    </div>
  );
}

export default PhotoCarousel;
