import React, { useEffect, useId, useState } from 'react';

// Tags in use anywhere, most used first, shared by every editor on the page.
let suggestionCache = null;
export async function loadTagSuggestions(request, refresh = false) {
  if (!suggestionCache || refresh) {
    suggestionCache = request('/tags')
      .then((payload) => (payload.tags || []).map((entry) => entry.tag))
      .catch(() => []);
  }
  return suggestionCache;
}

export function TagChips({ tags }) {
  if (!tags?.length) return null;
  return (
    <span className="admin-tag-list">
      {tags.map((tag) => (
        <span key={tag} className="admin-tag">{tag}</span>
      ))}
    </span>
  );
}

// Type a tag and press Enter (or a comma) to add it; × removes it. Saves right away.
function TagEditor({ request, tags = [], onSave }) {
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const listId = useId();

  useEffect(() => {
    let live = true;
    loadTagSuggestions(request).then((list) => live && setSuggestions(list));
    return () => {
      live = false;
    };
  }, [request]);

  const save = async (next) => {
    setSaving(true);
    try {
      await onSave(next);
      loadTagSuggestions(request, true).then(setSuggestions);
    } finally {
      setSaving(false);
    }
  };

  const add = (raw) => {
    const tag = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    setText('');
    if (!tag || tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) return;
    // Reuse the spelling already in use ("VIP", not "vip").
    const known = suggestions.find((existing) => existing.toLowerCase() === tag.toLowerCase());
    save([...tags, known || tag]);
  };

  const onKeyDown = (event) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      add(text);
    } else if (event.key === 'Backspace' && !text && tags.length) {
      save(tags.slice(0, -1));
    }
  };

  const unused = suggestions.filter((tag) => !tags.some((existing) => existing.toLowerCase() === tag.toLowerCase()));

  return (
    <div className="admin-tag-editor" aria-busy={saving}>
      {tags.map((tag) => (
        <span key={tag} className="admin-tag">
          {tag}
          <button type="button" aria-label={`Remove tag ${tag}`} onClick={() => save(tags.filter((existing) => existing !== tag))} disabled={saving}>
            ×
          </button>
        </span>
      ))}
      <input
        value={text}
        list={listId}
        aria-label="Add a tag"
        placeholder={tags.length ? 'Add another tag' : 'Add a tag, like VIP or Nut allergy'}
        maxLength={30}
        onChange={(event) => {
          const value = event.target.value;
          // Picking a suggestion from the list adds it straight away.
          if (unused.includes(value)) add(value);
          else setText(value);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => text.trim() && add(text)}
        disabled={saving}
      />
      <datalist id={listId}>
        {unused.map((tag) => (
          <option key={tag} value={tag} />
        ))}
      </datalist>
    </div>
  );
}

export default TagEditor;
