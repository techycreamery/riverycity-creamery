import { useEffect, useRef, useState } from 'react';

// Google's own "Sign in with Google" button. Google hands the browser a signed
// token; `endpoint` on our server checks it and returns a session. Shows nothing
// until GOOGLE_CLIENT_ID is set on the server.
let scriptPromise = null;
function loadGoogleScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = resolve;
      script.onerror = () => {
        scriptPromise = null;
        reject(new Error('Google sign-in could not load.'));
      };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

export default function GoogleSignInButton({ endpoint, onSession, text = 'continue_with', divider }) {
  const holder = useRef(null);
  const [clientId, setClientId] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const onSessionRef = useRef(onSession);
  onSessionRef.current = onSession;

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/google-config')
      .then((response) => (response.ok ? response.json() : {}))
      .then((config) => { if (!cancelled) setClientId(config.clientId || null); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!clientId) return undefined;
    let cancelled = false;
    loadGoogleScript()
      .then(() => {
        if (cancelled || !holder.current) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          ux_mode: 'popup',
          callback: async ({ credential }) => {
            setError('');
            setBusy(true);
            try {
              const response = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ credential })
              });
              const payload = await response.json().catch(() => ({ error: "We can't reach the creamery right now. Please try again." }));
              if (!response.ok) throw new Error(payload.error || 'Google sign-in did not work. Please try again.');
              onSessionRef.current(payload);
            } catch (signInError) {
              setError(signInError.message);
              setBusy(false);
            }
          }
        });
        holder.current.innerHTML = '';
        window.google.accounts.id.renderButton(holder.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          shape: 'pill',
          text,
          logo_alignment: 'center',
          width: Math.min(400, holder.current.offsetWidth || 320)
        });
      })
      .catch((loadError) => setError(loadError.message));
    return () => { cancelled = true; };
  }, [clientId, endpoint, text]);

  if (!clientId) return null;
  return (
    <>
      <div className="google-signin">
        <div ref={holder} className="google-signin-button" aria-busy={busy} />
        {busy ? <p className="account-helper">Signing you in...</p> : null}
        {error ? <p className="account-error">{error}</p> : null}
      </div>
      {divider ? (
        <div className="account-divider">
          <span>{divider}</span>
        </div>
      ) : null}
    </>
  );
}
