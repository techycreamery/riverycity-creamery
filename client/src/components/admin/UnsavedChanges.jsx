import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// One editor at a time can hold unsaved changes. The back office menu asks it
// before switching sections (confirmLeave), so nothing is lost by accident.
let leaveGuard = null;
export function confirmLeave() {
  return leaveGuard ? leaveGuard() : Promise.resolve(true);
}

// isDirty: the open form differs from what was last loaded or saved.
// onSave: saves the form; resolves true when it saved.
// guard(action) runs action now, or after the person saves or discards.
export function useUnsavedChanges({ isDirty, onSave, name }) {
  const [pending, setPending] = useState(null);
  const [saving, setSaving] = useState(false);
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;

  const ask = useCallback(() => new Promise((resolve) => setPending({ resolve })), []);

  const guard = useCallback(
    async (action) => {
      if (!dirtyRef.current) return action();
      if (await ask()) action();
    },
    [ask]
  );

  useEffect(() => {
    if (!isDirty) return undefined;
    const guardFn = () => ask();
    leaveGuard = guardFn;
    const onUnload = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      if (leaveGuard === guardFn) leaveGuard = null;
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [isDirty, ask]);

  const finish = (result) => {
    pending?.resolve(result);
    setPending(null);
  };

  const saveAndGo = async () => {
    setSaving(true);
    const saved = await onSave();
    setSaving(false);
    finish(Boolean(saved));
  };

  const dialog = pending
    ? createPortal(
        <div className="admin-dialog-backdrop" role="presentation">
          <div className="admin-dialog unsaved-dialog" role="alertdialog" aria-modal="true" aria-labelledby="unsaved-title">
            <h2 id="unsaved-title">Save your changes?</h2>
            <p>
              {name ? <strong>{name}</strong> : 'This'} has changes that haven&rsquo;t been saved. If you leave now, they&rsquo;ll be lost.
            </p>
            <div className="admin-actions">
              <button type="button" className="admin-button admin-button-primary" onClick={saveAndGo} disabled={saving} autoFocus>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
              <button type="button" className="admin-button" onClick={() => finish(true)} disabled={saving}>
                Don&rsquo;t save
              </button>
              <button type="button" className="admin-link-button" onClick={() => finish(false)} disabled={saving}>
                Keep editing
              </button>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  return { guard, dialog };
}
