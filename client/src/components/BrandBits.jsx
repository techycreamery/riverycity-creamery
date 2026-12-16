// Small pieces of the Steel Barrel label style for the website.

const MARK_TONES = ['rose', 'sky', 'butter', 'mint', 'lavender', 'copper'];

// Puts a color block behind the last word of a heading, like the flavor labels.
export function MarkLast({ text, tone }) {
  const words = String(text).trim().split(' ');
  if (words.length < 2) return <span className="sb-mark sb-mark-rose">{text}</span>;
  const last = words.pop();
  const pick = tone || MARK_TONES[text.length % MARK_TONES.length];
  return (
    <>
      {words.join(' ')}{' '}
      <span className={`sb-mark sb-mark-${pick}`}>{last}</span>
    </>
  );
}

// The riveted navy band from the container wraps, with scrolling text.
export function RivetBand({ items = ['Steel Barrel Creamery', 'Small-batch ice cream', 'Missoula, MT', 'Scooping happiness.'] }) {
  const line = (copy) => items.map((item) => (
    <span key={`${copy}-${item}`}>
      {item}
      <i aria-hidden="true">✦</i>
    </span>
  ));
  return (
    <div className="sb-band" aria-hidden="true">
      <div className="sb-band-track">
        <div className="sb-band-run">{line('a')}{line('b')}</div>
        <div className="sb-band-run">{line('c')}{line('d')}</div>
      </div>
    </div>
  );
}

// Small copies of every scoop picture, mixed up so neighboring colors differ.
const SCOOPS = Object.entries(import.meta.glob('../assets/scoops-small/*.webp', { eager: true, import: 'default' }))
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, url]) => url)
  .map((url, index, list) => list[(index * 23) % list.length]);

// The riveted navy band with every scoop scrolling across it.
export function ScoopBand() {
  const run = (copy) =>
    SCOOPS.map((url, index) => (
      <img key={`${copy}-${index}`} src={url} alt="" loading="lazy" decoding="async" className={index % 2 ? 'sb-scoop-tilt-right' : 'sb-scoop-tilt-left'} />
    ));
  return (
    <div className="sb-band sb-scoop-band" aria-hidden="true">
      <div className="sb-band-track">
        <div className="sb-band-run">{run('a')}</div>
        <div className="sb-band-run">{run('b')}</div>
      </div>
    </div>
  );
}
