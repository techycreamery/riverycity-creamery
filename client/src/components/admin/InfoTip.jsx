import React, { useId, useRef, useState } from 'react';

// An (i) button that shows help text on hover or keyboard focus. The text is
// placed with fixed positioning so scrolling panels don't cut it off.
function InfoTip({ label, title, children }) {
  const id = useId();
  const button = useRef(null);
  const [place, setPlace] = useState(null);
  const show = () => {
    const box = button.current.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - 24);
    setPlace({ top: box.bottom + 8, left: Math.max(12, Math.min(box.left - 10, window.innerWidth - width - 12)), width });
  };
  const hide = () => setPlace(null);
  return (
    <span className="info-tip" onMouseEnter={show} onMouseLeave={hide}>
      <button ref={button} type="button" className="info-tip-icon" aria-label={label} aria-describedby={id} onFocus={show} onBlur={hide}>
        i
      </button>
      <span className="info-tip-bubble" role="tooltip" id={id} style={place ? { ...place, display: 'flex' } : undefined}>
        {title ? <strong className="info-tip-title">{title}</strong> : null}
        {children}
      </span>
    </span>
  );
}

export default InfoTip;
