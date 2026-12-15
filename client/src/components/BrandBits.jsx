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
export function RivetBand({ items = ['Steel Barrel Creamery', 'Small-batch ice cream', 'Missoula, MT', 'Colored just outside the lines'] }) {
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
