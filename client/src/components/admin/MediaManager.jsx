import React, { useRef, useState } from 'react';

// Photos are shrunk in the browser before upload (at most 2000 px on the long
// side), since they're kept in the database and shown on the website.
const MAX_SIDE = 2000;
async function shrinkPhoto(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || typeof createImageBitmap !== 'function') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // PNGs may be cutouts with see-through edges: WebP keeps that; photos go to JPEG.
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.86));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[a-z0-9]+$/i, type === 'image/jpeg' ? '.jpg' : '.webp'), { type });
  } catch {
    return file;
  }
}

// Uploads one file to the back office and returns its media entry.
export async function uploadFile(original, authHeaders) {
  const file = await shrinkPhoto(original);
  const response = await fetch('/api/admin/media', {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
    body: file
  });
  let payload = {};
  try {
    payload = await response.json();
  } catch {
    throw new Error("Can't reach the server right now. Is the API running?");
  }
  if (!response.ok) throw new Error(`${file.name}: ${payload.error || 'Upload failed.'}`);
  return payload.media;
}

// A row of photo/video tiles with an upload button. Each tile has a caption and a
// "Training" tag; `defaultTraining` sets the tag for new uploads (steps use true).
function MediaManager({ media = [], onChange, authHeaders, canEdit, defaultTraining = false, label = 'Photos and videos', showTraining = true }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const add = async (files) => {
    setError('');
    let next = [...media];
    for (const [index, file] of [...files].entries()) {
      setBusy(`Uploading ${index + 1} of ${files.length}...`);
      try {
        const saved = await uploadFile(file, authHeaders);
        next = [...next, { ...saved, caption: '', training: defaultTraining }];
        onChange(next);
      } catch (uploadError) {
        setError(uploadError.message);
      }
    }
    setBusy('');
    if (inputRef.current) inputRef.current.value = '';
  };

  const update = (index, changes) => onChange(media.map((entry, i) => (i === index ? { ...entry, ...changes } : entry)));
  const remove = (index) => onChange(media.filter((_, i) => i !== index));
  const move = (index, step) => {
    const target = index + step;
    if (target < 0 || target >= media.length) return;
    const next = [...media];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <div className="admin-media">
      {label ? <span className="admin-media-label">{label}</span> : null}
      {media.length ? (
        <div className="admin-media-grid">
          {media.map((entry, index) => (
            <figure key={entry.file} className={`admin-media-tile${entry.training ? ' is-training' : ''}`}>
              <div className="admin-media-preview">
                {entry.type === 'video' ? (
                  <video src={entry.url} controls preload="metadata" playsInline />
                ) : (
                  <a href={entry.url} target="_blank" rel="noreferrer">
                    <img src={entry.url} alt={entry.caption || entry.name || 'Photo'} loading="lazy" />
                  </a>
                )}
                {entry.training ? <span className="admin-media-badge">Training</span> : null}
              </div>
              {canEdit ? (
                <>
                  <input
                    className="admin-media-caption"
                    value={entry.caption || ''}
                    onChange={(event) => update(index, { caption: event.target.value })}
                    placeholder="Caption"
                    aria-label="Caption"
                  />
                  <div className="admin-media-controls">
                    {showTraining ? (
                      <label className="admin-media-check">
                        <input type="checkbox" checked={Boolean(entry.training)} onChange={(event) => update(index, { training: event.target.checked })} />
                        Training
                      </label>
                    ) : <span />}
                    <span>
                      <button type="button" className="admin-link-button" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Move earlier">
                        ←
                      </button>
                      <button type="button" className="admin-link-button" onClick={() => move(index, 1)} disabled={index === media.length - 1} aria-label="Move later">
                        →
                      </button>
                      <button type="button" className="admin-link-button" onClick={() => remove(index)}>
                        Remove
                      </button>
                    </span>
                  </div>
                </>
              ) : entry.caption ? (
                <figcaption>{entry.caption}</figcaption>
              ) : null}
            </figure>
          ))}
        </div>
      ) : null}
      {canEdit ? (
        <div className="admin-media-actions">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm"
            multiple
            hidden
            onChange={(event) => event.target.files?.length && add(event.target.files)}
          />
          <button type="button" className="admin-button" onClick={() => inputRef.current?.click()} disabled={Boolean(busy)}>
            {busy || '+ Add photo or video'}
          </button>
        </div>
      ) : null}
      {error ? <p className="account-error">{error}</p> : null}
    </div>
  );
}

export default MediaManager;
