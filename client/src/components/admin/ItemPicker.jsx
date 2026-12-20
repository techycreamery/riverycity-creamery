import { useEffect, useId, useMemo, useRef, useState } from 'react';

// A type-to-search picker for long lists like "ingredient or recipe". Shows
// the chosen item's name; typing filters every group at once. Up/Down move,
// Enter picks, Escape closes. groups: [{ label, items: [{ _id, name, disabled, note }] }].
function ItemPicker({ value, onChange, groups, disabled = false, ariaLabel, placeholder = 'Type to search…' }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrapRef = useRef(null);
  const listRef = useRef(null);
  const listId = useId();

  const chosen = useMemo(() => {
    for (const group of groups) {
      const found = group.items.find((item) => item._id === value);
      if (found) return found;
    }
    return null;
  }, [groups, value]);

  // Everything that matches, in group order, with the group label kept for headings.
  const matches = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = [];
    groups.forEach((group) => {
      group.items
        .filter((item) => words.every((word) => item.name.toLowerCase().includes(word)))
        .forEach((item) => rows.push({ ...item, group: group.label }));
    });
    return rows;
  }, [groups, query]);
  const pickable = matches.filter((item) => !item.disabled);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (!wrapRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const start = () => {
    if (disabled) return;
    setQuery('');
    setActive(0);
    setOpen(true);
  };
  const pick = (item) => {
    if (!item || item.disabled) return;
    onChange(item._id);
    setOpen(false);
    setQuery('');
  };
  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return start();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => Math.max(0, Math.min(pickable.length - 1, current + step)));
    } else if (event.key === 'Enter') {
      if (!open) return;
      event.preventDefault();
      pick(pickable[active]);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  const activeId = pickable[active]?._id;
  let lastGroup = null;

  return (
    <div className="item-picker" ref={wrapRef}>
      <input
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        value={open ? query : chosen?.name || ''}
        placeholder={open ? (chosen ? chosen.name : placeholder) : 'Choose…'}
        onFocus={start}
        onClick={() => (!open ? start() : null)}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          if (!open) setOpen(true);
        }}
        onKeyDown={onKeyDown}
        disabled={disabled}
        autoComplete="off"
      />
      {open ? (
        <div className="item-picker-list" role="listbox" id={listId} ref={listRef}>
          {matches.length ? (
            matches.map((item) => {
              const heading = item.group !== lastGroup ? item.group : null;
              lastGroup = item.group;
              const isActive = item._id === activeId;
              return (
                <div key={`${item.group}-${item._id}`}>
                  {heading ? <div className="item-picker-group">{heading}</div> : null}
                  <div
                    role="option"
                    aria-selected={item._id === value}
                    aria-disabled={item.disabled || undefined}
                    data-active={isActive}
                    className={`item-picker-option${isActive ? ' is-active' : ''}${item.disabled ? ' is-disabled' : ''}${item._id === value ? ' is-chosen' : ''}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => !item.disabled && setActive(pickable.indexOf(pickable.find((entry) => entry._id === item._id)))}
                    onClick={() => pick(item)}
                  >
                    {item.name}
                    {item.note ? <span className="item-picker-note"> {item.note}</span> : null}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="item-picker-empty">Nothing matches “{query}”.</div>
          )}
        </div>
      ) : null}
    </div>
  );
}

export default ItemPicker;
