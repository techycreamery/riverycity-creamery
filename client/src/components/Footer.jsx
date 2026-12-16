import React, { useEffect, useState } from 'react';
import { RivetBand } from './BrandBits';

function Footer() {
  const year = new Date().getFullYear();
  const [socials, setSocials] = useState([]);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/socials')
      .then((response) => (response.ok ? response.json() : { accounts: [] }))
      .then((payload) => { if (!cancelled) setSocials(payload.accounts || []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  return (
    <footer className="footer" id="visit">
      <RivetBand items={['Steel Barrel Creamery', 'Scooping happiness.', 'Missoula, MT', 'Made in small batches']} />
      <div className="footer-panel">
        <div>
          <p>Steel Barrel Creamery</p>
          <p>Missoula, MT</p>
          <p>Daily 12 PM to 10 PM</p>
          {socials.length ? (
            <p className="footer-socials">
              {socials.map((account, index) => (
                <React.Fragment key={account.url}>
                  {index ? <span aria-hidden="true"> · </span> : null}
                  <a href={account.url} target="_blank" rel="noreferrer" aria-label={`${account.label}${account.handle ? ` @${account.handle}` : ''} (opens in a new tab)`}>
                    {account.label}
                  </a>
                </React.Fragment>
              ))}
            </p>
          ) : null}
        </div>
        <div>
          <p>
            <a href="mailto:info@steelbarrelcreamery.com">info@steelbarrelcreamery.com</a>
          </p>
          <p>
            <a href="tel:+14062186410">(406) 218-6410</a>
          </p>
          <p>&copy; {year} Steel Barrel, Inc.</p>
          <p className="footer-legal">
            <a href="/privacy">Privacy Policy</a>
            <span aria-hidden="true"> · </span>
            <a href="/terms">Terms &amp; Conditions</a>
          </p>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
