import React, { useEffect, useState } from 'react';
import { DEFAULTS, EASY, TEXT_SIZES, isEasy, saveDisplay, useDisplay } from '../lib/displaySettings';
import { useDialogFocus } from '../lib/useDialogFocus';

const OPTIONS = [
  ['contrast', 'High contrast', 'Black text on white, with clear outlines'],
  ['font', 'Plain font', 'A simple typeface with more space between lines'],
  ['links', 'Underline links', 'So links stand out without color'],
  ['still', 'Stop motion', 'No moving bands or sliding pictures']
];

// The choices themselves; also shown on the accessibility page.
export function DisplayControls() {
  const value = useDisplay();
  const easy = isEasy(value);
  return (
    <div className="display-controls">
      <button type="button" className="choice-button display-easy" aria-pressed={easy} onClick={() => saveDisplay(easy ? DEFAULTS : EASY)}>
        {easy ? 'Easy-to-see version is on. Turn off' : 'Turn on the easy-to-see version'}
      </button>
      <fieldset className="display-sizes">
        <legend>Text size</legend>
        {TEXT_SIZES.map((size) => (
          <label key={size}>
            <input type="radio" name="display-text" checked={value.text === size} onChange={() => saveDisplay({ ...value, text: size })} />
            <span>{size}%</span>
          </label>
        ))}
      </fieldset>
      {OPTIONS.map(([key, title, text]) => (
        <label className="choice-row" key={key}>
          <span>
            <strong>{title}</strong>
            <span>{text}</span>
          </span>
          <span className="choice-switch">
            <input type="checkbox" checked={value[key]} onChange={(event) => saveDisplay({ ...value, [key]: event.target.checked })} />
          </span>
        </label>
      ))}
    </div>
  );
}

function DisplayDialog({ onClose }) {
  const dialogRef = useDialogFocus(true, onClose);
  return (
    <div className="choice-backdrop" onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} className="choice-dialog" role="dialog" aria-modal="true" aria-labelledby="display-options-title" onClick={(event) => event.stopPropagation()}>
        <div className="choice-head">
          <h2 id="display-options-title">Accessibility options</h2>
          <button type="button" className="cart-close" onClick={onClose} aria-label="Close"><span aria-hidden="true">×</span></button>
        </div>
        <DisplayControls />
        <p className="choice-more"><a href="/accessibility">Accessibility statement and how to get help</a></p>
      </div>
    </div>
  );
}

function DisplayOptions() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('sb-display-options', show);
    return () => window.removeEventListener('sb-display-options', show);
  }, []);
  return open ? <DisplayDialog onClose={() => setOpen(false)} /> : null;
}

export default DisplayOptions;
