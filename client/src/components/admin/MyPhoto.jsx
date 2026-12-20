import React, { useEffect, useRef, useState } from 'react';
import { Avatar, PhotoEditor } from './StaffPhoto';

// Your photo in the top bar; click it to add, change or remove it.
function MyPhoto({ request, authHeaders, profile, onChange }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const away = (event) => {
      if (box.current && !box.current.contains(event.target)) setOpen(false);
    };
    const escape = (event) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  if (!profile?.id) return null;
  return (
    <span className="my-photo" ref={box}>
      <button type="button" className="my-photo-button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label="Your photo">
        <Avatar name={profile.name || profile.email} photoUrl={profile.photoUrl} size={30} />
      </button>
      {open ? (
        <span className="my-photo-pop">
          <strong>Your photo</strong>
          <span className="admin-muted">Shown to your team in tasks, Team Chat and Users.</span>
          <PhotoEditor name={profile.name || profile.email} photoUrl={profile.photoUrl} path="/me/photo" request={request} authHeaders={authHeaders} onChange={onChange} size={72} />
        </span>
      ) : null}
    </span>
  );
}

export default MyPhoto;
