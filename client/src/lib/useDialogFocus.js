import { useEffect, useLayoutEffect, useRef } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Keyboard behavior for a drawer or dialog: focus moves in when it opens, Tab stays
// inside, Escape closes it, and focus goes back to what opened it.
// Put the returned ref on the dialog element (with tabIndex={-1}).
export function useDialogFocus(open, onClose) {
  const ref = useRef(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  useLayoutEffect(() => {
    if (!open) return undefined;
    const box = ref.current;
    const opener = document.activeElement;
    box?.focus({ preventScroll: true });
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = [...box.querySelectorAll(FOCUSABLE)].filter((item) => item.getClientRects().length && getComputedStyle(item).visibility !== 'hidden');
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (event.shiftKey && (at === first || at === box)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && at === last) {
        event.preventDefault();
        first.focus();
      }
    };
    box?.addEventListener('keydown', onKeyDown);
    return () => {
      box?.removeEventListener('keydown', onKeyDown);
      // Only if focus is still in the dialog (or was lost), not if it has moved on.
      const at = document.activeElement;
      if (opener?.isConnected && (!at || at === document.body || box?.contains(at))) opener.focus({ preventScroll: true });
    };
  }, [open]);

  return ref;
}
