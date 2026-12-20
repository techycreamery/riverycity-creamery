import React, { useEffect, useRef, useState } from 'react';
import { Avatar, PhotoEditor } from './StaffPhoto';

// Your photo in the top bar; click it to add, change or remove it.
// Also your PIN for signing in on a store's kitchen tablet.
function MyPhoto({ request, authHeaders, profile, onChange, onPin }) {
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [pinNote, setPinNote] = useState('');
  const [pinError, setPinError] = useState('');
  const savePin = async (event) => {
    event.preventDefault();
    setPinNote('');
    setPinError('');
    try {
      const saved = await request('/me/pin', { method: 'PUT', body: { pin } });
      setPin('');
      setPinNote('Saved. Use it on your store’s kitchen tablet.');
      onPin?.(saved.hasPin);
    } catch (saveError) {
      setPinError(saveError.message);
    }
  };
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
          {profile.id !== 'env-owner' ? (
            <form className="my-pin" onSubmit={savePin}>
              <strong>Your tablet PIN</strong>
              <span className="admin-muted">{profile.hasPin ? 'You have one. Enter a new one to change it.' : 'For signing in on your store’s kitchen tablet: 4 to 8 digits.'}</span>
              <span className="my-pin-row">
                <input inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))} aria-label="New tablet PIN" placeholder="New PIN" />
                <button type="submit" className="admin-button" disabled={pin.length < 4}>Save PIN</button>
              </span>
              {pinNote ? <span className="admin-note">{pinNote}</span> : null}
              {pinError ? <span className="admin-error">{pinError}</span> : null}
            </form>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}

export default MyPhoto;
