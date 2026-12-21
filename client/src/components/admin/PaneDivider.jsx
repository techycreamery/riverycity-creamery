import React, { useCallback, useEffect, useRef, useState } from 'react';

// The line between a two-pane screen's list and its right pane: drag it (or
// use the arrow keys) to make the list wider or narrower, double-click to put
// it back, and press the button on it to give the right pane the whole width.
// Each screen remembers its own width and full-width choice on this computer.
//
// Put it first inside the right pane (.admin-split-detail). It sets data
// attributes on the .admin-split around it (never its class, which the screen
// itself sets), and the CSS in App.css does the rest.
const KEY = 'sb_split_';
const MIN_LEFT = 240;
const MIN_RIGHT = 380;
const GAP = 20;

const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // private browsing: works until the page reloads
  }
};

function PaneDivider({ name }) {
  const ref = useRef(null);
  const [wide, setWide] = useState(() => read(`${KEY}${name}_wide`) === '1');
  const [width, setWidth] = useState(() => Number(read(`${KEY}${name}`)) || 0);
  const splitOf = () => ref.current?.closest('.admin-split');

  // Keeps the list's width between the two minimums for the space there is.
  const clamp = useCallback((px) => {
    const split = splitOf();
    if (!split) return px;
    const max = split.getBoundingClientRect().width - MIN_RIGHT - GAP;
    return Math.round(Math.max(MIN_LEFT, Math.min(px, max)));
  }, []);

  useEffect(() => {
    const split = splitOf();
    if (!split) return undefined;
    if (width) {
      split.style.setProperty('--split-left', `${width}px`);
      split.setAttribute('data-split-width', '');
    } else {
      split.style.removeProperty('--split-left');
      split.removeAttribute('data-split-width');
    }
    if (wide) split.setAttribute('data-wide', '');
    else split.removeAttribute('data-wide');
    return () => {
      split.style.removeProperty('--split-left');
      split.removeAttribute('data-split-width');
      split.removeAttribute('data-wide');
    };
  }, [width, wide]);

  const save = (px) => {
    setWidth(px);
    write(`${KEY}${name}`, px ? String(px) : null);
  };

  const startDrag = (event) => {
    if (wide || event.button !== 0) return;
    const split = splitOf();
    if (!split) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture?.(event.pointerId);
    const left = split.getBoundingClientRect().left;
    let latest = width;
    document.body.classList.add('is-resizing-panes');
    const move = (moveEvent) => {
      latest = clamp(moveEvent.clientX - left - GAP / 2);
      split.style.setProperty('--split-left', `${latest}px`);
      split.setAttribute('data-split-width', '');
    };
    const stop = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', stop);
      handle.removeEventListener('pointercancel', stop);
      document.body.classList.remove('is-resizing-panes');
      if (latest) save(latest);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
  };

  const onKey = (event) => {
    if (wide) return;
    const current = width || splitOf()?.querySelector(':scope > .admin-split-list')?.getBoundingClientRect().width || MIN_LEFT;
    const step = event.shiftKey ? 80 : 24;
    if (event.key === 'ArrowLeft') save(clamp(current - step));
    else if (event.key === 'ArrowRight') save(clamp(current + step));
    else if (event.key === 'Home') save(clamp(MIN_LEFT));
    else if (event.key === 'Enter') save(0);
    else return;
    event.preventDefault();
  };

  const toggleWide = () => {
    setWide((current) => {
      write(`${KEY}${name}_wide`, current ? null : '1');
      return !current;
    });
  };

  return (
    <div className="pane-divider" ref={ref}>
      {wide ? null : (
        <div
          className="pane-divider-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label="Drag to resize the list. Double-click to reset."
          title="Drag to resize · double-click to reset"
          tabIndex={0}
          onPointerDown={startDrag}
          onDoubleClick={() => save(0)}
          onKeyDown={onKey}
        />
      )}
      <button type="button" className="pane-divider-toggle" onClick={toggleWide} aria-pressed={wide} title={wide ? 'Show the list again' : 'Use the full width'} aria-label={wide ? 'Show the list again' : 'Use the full width for this pane'}>
        {wide ? '›' : '‹'}
      </button>
    </div>
  );
}

export default PaneDivider;
