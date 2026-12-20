import React, { useRef, useState } from 'react';
import { squarePhoto } from '../../lib/squarePhoto';

const initialsOf = (name = '') =>
  String(name)
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '?';

// A round photo, or initials when someone has none.
export function Avatar({ name, photoUrl, size = 32, className = '' }) {
  return (
    <span className={`staff-avatar ${className}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }} aria-hidden="true">
      {photoUrl ? <img src={photoUrl} alt="" /> : initialsOf(name)}
    </span>
  );
}

// Uploads a photo (shrunk to a 400px square first) to /api/admin<path>. Returns its address.
export async function uploadStaffPhoto(path, file, authHeaders) {
  const blob = await squarePhoto(file);
  const response = await fetch(`/api/admin${path}`, { method: 'PUT', headers: { ...authHeaders, 'Content-Type': 'image/jpeg' }, body: blob });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "That photo couldn't be saved.");
  return payload.photoUrl;
}

// A photo with "Change" / "Remove" for one person. path: '/me/photo' or '/users/<id>/photo'.
export function PhotoEditor({ name, photoUrl, path, request, authHeaders, onChange, size = 56 }) {
  const input = useRef(null);
  const [state, setState] = useState({ busy: false, error: '' });

  const choose = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setState({ busy: true, error: '' });
    try {
      onChange(await uploadStaffPhoto(path, file, authHeaders));
      setState({ busy: false, error: '' });
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  };

  const remove = async () => {
    setState({ busy: true, error: '' });
    try {
      await request(path, { method: 'DELETE' });
      onChange('');
      setState({ busy: false, error: '' });
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  };

  return (
    <span className="staff-photo-editor">
      <Avatar name={name} photoUrl={photoUrl} size={size} />
      <span className="staff-photo-actions">
        <button type="button" className="admin-link-button" disabled={state.busy} onClick={() => input.current?.click()}>
          {state.busy ? 'Saving…' : photoUrl ? 'Change photo' : 'Add photo'}
        </button>
        {photoUrl && !state.busy ? (
          <button type="button" className="admin-link-button" onClick={remove}>
            Remove
          </button>
        ) : null}
        {state.error ? <span className="account-error">{state.error}</span> : null}
      </span>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic" hidden onChange={choose} />
    </span>
  );
}
