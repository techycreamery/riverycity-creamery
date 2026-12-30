import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import HeroBanner from '../HeroBanner';
import { EVERYDAY, HOLIDAYS, YEAR, bannerIdOn, extraRuns, nextShowings, yearRuns } from '../bannerDates';
import { BUILT_IN, bannerContent, bannerImage, builtInContent, toHero } from '../homeBanners';
import { defaultLayout } from '../orderLayout';
import InfoTip from './InfoTip';
import { uploadFile } from './MediaManager';
import PaneDivider from './PaneDivider';
import { useUnsavedChanges } from './UnsavedChanges';
import './Banners.css';

// Back office → Website → Banners: every home page banner through the year, with a
// preview. Change one's picture, words, buttons or dates, show it more than once a
// year, turn it off, put it back to the original, or add one with its own dates. The server keeps only the changes.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PAGES = [['/order', 'Order page'], ['/scoop-shops', 'Scoop shops (hours and location)'], ['/about', 'Our story'], ['/login', 'Rewards sign-in']];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pad = (n) => String(n).padStart(2, '0');
const isoDay = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const nameOf = (id, saved) => BUILT_IN[id]?.name || saved.find((banner) => banner.id === id)?.name || 'Banner';

function rangeLabel(span) {
  if (!span) return '';
  const year = new Date().getFullYear();
  const show = (date, withYear) => date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) });
  const split = span.from.getFullYear() !== span.to.getFullYear();
  if (span.from.getTime() === span.to.getTime()) return show(span.from, span.from.getFullYear() !== year);
  return `${show(span.from, split)} – ${show(span.to, split || span.to.getFullYear() !== year)}`;
}

function toForm(id, saved) {
  const change = saved.find((banner) => banner.id === id) || {};
  const content = bannerContent(id, saved);
  if (change.extra) return { id, extra: true, name: change.name, runs: extraRuns(change), repeat: change.repeat, off: Boolean(change.off), content };
  return { id, extra: false, off: Boolean(change.off), runs: id === EVERYDAY ? null : yearRuns(id, change), content };
}

function weekFrom(date) {
  return { from: isoDay(date), to: isoDay(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 6)) };
}

// Another run to start from: the week after an added banner's last one, or for a
// year's banner a week that ends two weeks after its last one.
function anotherRun(form, showings) {
  if (form.extra) {
    const last = form.runs.map((run) => run.to).sort().at(-1);
    const [year, month, day] = (last || isoDay(new Date())).split('-').map(Number);
    return weekFrom(new Date(year, month - 1, day + 1));
  }
  const last = showings.at(-1)?.to || new Date();
  const end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 14);
  return { start: null, end: { month: end.getMonth() + 1, day: end.getDate() } };
}

function newForm() {
  return { id: '', extra: true, name: '', runs: [weekFrom(new Date())], repeat: false, off: false, content: { ...builtInContent(EVERYDAY), eyebrow: '', title: '' } };
}

// What the server keeps for this form: for a built-in banner, only what differs.
function toSaved(form) {
  if (form.extra) return { name: form.name, runs: form.runs, repeat: form.repeat, off: form.off, content: form.content };
  const original = builtInContent(form.id);
  const content = Object.fromEntries(Object.entries(form.content).filter(([key, value]) => !same(value, original[key])));
  return {
    content,
    ...(form.off ? { off: true } : {}),
    ...(form.runs && !same(form.runs, yearRuns(form.id)) ? { runs: form.runs } : {})
  };
}

// The banner drawn in a frame of its own, so it lays itself out for that width
// (a computer or a phone) rather than for this page, then scaled to fit.
// The frame is as tall as the banner, so nothing in the banner may be sized from the
// frame's own height or the two chase each other. The doctype matters: without it
// (quirks mode) Safari does that to the picture. The vh sizes are set for a usual screen.
const FRAME = '<!doctype html><html lang="en"><head></head><body></body></html>';
const FRAME_STYLE = 'body{margin:0;overflow:hidden;background:#fff}.jh-hero{min-height:560px}@media(max-width:900px){.jh-hero{min-height:0}.jh-hero-media{max-height:560px}}';

function BannerPreview({ hero, width }) {
  const box = useRef(null);
  const frame = useRef(null);
  const [body, setBody] = useState(null);
  const [room, setRoom] = useState(0);
  const [height, setHeight] = useState(width > 900 ? 560 : 640);

  const ready = useCallback(() => {
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    doc.head.replaceChildren(...[...document.querySelectorAll('link[rel="stylesheet"], style')].map((node) => node.cloneNode(true)));
    const own = doc.createElement('style');
    own.textContent = FRAME_STYLE;
    doc.head.append(own);
    setBody(doc.body);
  }, []);
  useEffect(() => {
    const measure = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width));
    measure.observe(box.current);
    return () => measure.disconnect();
  }, []);
  useEffect(() => {
    const inner = body?.firstElementChild;
    if (!inner) return undefined;
    const measure = new ResizeObserver(() => setHeight(Math.ceil(inner.getBoundingClientRect().height)));
    measure.observe(inner);
    return () => measure.disconnect();
  }, [body]);

  const scale = room ? Math.min(1, room / width) : 1;
  return (
    <div className="banner-preview" ref={box} style={{ height: height * scale }}>
      <iframe ref={frame} title="Banner preview" srcDoc={FRAME} onLoad={ready} style={{ width, height, transform: `scale(${scale})`, marginLeft: Math.max(0, (room - width * scale) / 2) }} />
      {body ? createPortal(
        <div style={{ paddingBottom: 14 }} onClickCapture={(event) => event.preventDefault()} inert>
          <HeroBanner hero={hero} />
        </div>,
        body
      ) : null}
    </div>
  );
}

// A day of the year: a date, or some days before a holiday that moves.
function DayField({ label, value, onChange, none }) {
  const kind = !value ? '' : value.holiday || 'date';
  const choose = (next) => {
    if (!next) onChange(null);
    else if (next === 'date') onChange({ month: value?.month || new Date().getMonth() + 1, day: value?.day || 1 });
    else onChange({ holiday: next, before: value?.before || 0 });
  };
  return (
    <div className="banner-day">
      <label>
        {label}
        <select value={kind} onChange={(event) => choose(event.target.value)}>
          {none ? <option value="">{none}</option> : null}
          <option value="date">The same date every year</option>
          {Object.entries(HOLIDAYS).map(([id, holiday]) => <option key={id} value={id}>{holiday.label} (moves each year)</option>)}
        </select>
      </label>
      {kind === 'date' ? (
        <span className="banner-day-pick">
          <select value={value.month} onChange={(event) => onChange({ month: Number(event.target.value), day: Math.min(value.day, new Date(2024, Number(event.target.value), 0).getDate()) })} aria-label={`${label}: month`}>
            {MONTHS.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}
          </select>
          <select value={value.day} onChange={(event) => onChange({ ...value, day: Number(event.target.value) })} aria-label={`${label}: day`}>
            {[...Array(new Date(2024, value.month, 0).getDate())].map((_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}
          </select>
        </span>
      ) : null}
      {value?.holiday ? (
        <select value={value.before || 0} onChange={(event) => onChange({ ...value, before: Number(event.target.value) })} aria-label={`${label}: days before`}>
          {[...new Set([0, 1, 2, 3, 5, 7, 10, 14, 21, 28, 42, 60, value.before || 0])].sort((a, b) => a - b).map((days) => (
            <option key={days} value={days}>{days === 0 ? 'On the day' : `${days} day${days === 1 ? '' : 's'} before`}</option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

// A button's words, and where it goes: a page picked from a list, or any address.
function ButtonField({ label, value, onChange, filters, optional }) {
  const pages = [...PAGES, ...filters.map((name) => [`/order?filter=${encodeURIComponent(name)}`, `Order page: ${name}`])];
  const listed = pages.some(([href]) => href === value.href);
  const [custom, setCustom] = useState(Boolean(value.href) && !listed);
  return (
    <div className="admin-field-row banner-button">
      <label>
        {label}
        <input value={value.label} maxLength={40} placeholder={optional ? 'Leave empty for none' : ''} onChange={(event) => onChange({ ...value, href: value.href || '/order', label: event.target.value })} />
      </label>
      {optional && !value.label ? null : (
      <label>
        Goes to
        <select value={custom || !listed ? 'custom' : value.href} onChange={(event) => { setCustom(event.target.value === 'custom'); if (event.target.value !== 'custom') onChange({ ...value, href: event.target.value }); }}>
          {pages.map(([href, name]) => <option key={href} value={href}>{name}</option>)}
          <option value="custom">Another address…</option>
        </select>
        {custom || !listed ? <input value={value.href} onChange={(event) => onChange({ ...value, href: event.target.value.trim() })} placeholder="/order or https://…" aria-label={`${label} address`} /> : null}
      </label>
      )}
    </div>
  );
}

function PictureField({ content, onChange, authHeaders }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState('');
  const [choosing, setChoosing] = useState(false);
  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy('Uploading…');
    try {
      const media = await uploadFile(file, authHeaders);
      onChange({ image: media.url, imageAlt: '' });
      setBusy('');
    } catch (error) {
      setBusy(error.message);
    }
  };
  return (
    <>
      <div className="banner-picture">
        <img src={bannerImage(content.image)} alt="" />
        <div>
          <div className="admin-actions">
            <button type="button" className="admin-button" onClick={() => fileRef.current?.click()} disabled={busy === 'Uploading…'}>Upload a picture…</button>
            <button type="button" className="admin-button" onClick={() => setChoosing((open) => !open)} aria-expanded={choosing}>Use one of ours</button>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={upload} />
          </div>
          <p className="admin-muted">{busy || 'Square works best, at least 1400 pixels wide. Phones trim a little off the top and bottom.'}</p>
        </div>
      </div>
      {choosing ? (
        <div className="banner-choices">
          {Object.entries(BUILT_IN).map(([id, banner]) => (
            <button key={id} type="button" className={content.image === `builtin:${id}` ? 'is-selected' : ''} onClick={() => { onChange({ image: `builtin:${id}`, imageAlt: banner.imageAlt }); setChoosing(false); }}>
              <img src={banner.image} alt="" loading="lazy" />
              <span>{banner.name}</span>
            </button>
          ))}
        </div>
      ) : null}
      <label>
        Picture description
        <input value={content.imageAlt} maxLength={200} onChange={(event) => onChange({ imageAlt: event.target.value })} placeholder="What the picture shows, for people who can’t see it" />
      </label>
    </>
  );
}

function BannersPanel({ request, authHeaders }) {
  const [saved, setSaved] = useState(null);
  const [form, setForm] = useState(null);
  const [opened, setOpened] = useState(null);
  const [view, setView] = useState('desktop');
  const [filters, setFilters] = useState(() => defaultLayout([]).filters.map((filter) => filter.name));
  const [tested, setTested] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const show = (next) => {
    setForm(next);
    setOpened(next);
  };

  useEffect(() => {
    request('/home-banners')
      .then(({ banners }) => setSaved(banners))
      .catch((loadError) => setError(loadError.message));
    fetch('/api/menu/order-layout').then((response) => (response.ok ? response.json() : null)).then((payload) => {
      if (payload?.layout?.filters) setFilters(payload.layout.filters.map((filter) => filter.name));
    }).catch(() => {});
    // An A/B test on the home page (or its winner) shows over the banner's own words.
    fetch('/api/site-config').then((response) => (response.ok ? response.json() : null)).then((config) => {
      const slots = [...(config?.experiments || []).map((entry) => entry.slot), ...Object.keys(config?.winners || {})];
      setTested(slots.some((slot) => slot.startsWith('home.')));
    }).catch(() => {});
  }, [request]);

  const dirty = Boolean(form) && !same(form, opened);
  const save = async () => {
    setSaving(true);
    setError('');
    setNote('');
    try {
      const payload = await request(`/home-banners${form.id ? `/${form.id}` : ''}`, { method: form.id ? 'PUT' : 'POST', body: toSaved(form) });
      setSaved(payload.banners);
      show(toForm(payload.saved?.id || form.id, payload.banners));
      setNote('Saved. The website shows it within a minute or two.');
      return true;
    } catch (saveError) {
      setError(saveError.message);
      return false;
    } finally {
      setSaving(false);
    }
  };
  const { guard, dialog } = useUnsavedChanges({ isDirty: dirty, onSave: save, name: form ? (form.extra ? form.name || 'The new banner' : `The ${nameOf(form.id, saved || [])} banner`) : '' });

  const open = (next) => guard(() => {
    setNote('');
    setError('');
    show(next);
  });

  const remove = async () => {
    const question = form.extra
      ? `Remove "${opened.name}"? This can’t be undone. To keep it for later, turn it off instead.`
      : `Put the ${nameOf(form.id, saved)} banner back to the original picture, words and dates? Your changes to it will be lost.`;
    if (!window.confirm(question)) return;
    setError('');
    try {
      const payload = await request(`/home-banners/${form.id}`, { method: 'DELETE' });
      setSaved(payload.banners);
      show(form.extra ? null : toForm(form.id, payload.banners));
      setNote(form.extra ? '' : 'Back to the original.');
    } catch (removeError) {
      setError(removeError.message);
    }
  };

  // Today's banner, and each one's next dates, in the order they come up.
  const rows = useMemo(() => {
    if (!saved) return [];
    const ids = [...YEAR.map((rule) => rule.id), ...saved.filter((banner) => banner.extra).map((banner) => banner.id)];
    return ids
      .map((id) => ({ id, change: saved.find((banner) => banner.id === id), spans: nextShowings(id, saved) }))
      .sort((a, b) => (a.spans[0]?.from.getTime() ?? Infinity) - (b.spans[0]?.from.getTime() ?? Infinity) || 0)
      .concat({ id: EVERYDAY, change: saved.find((banner) => banner.id === EVERYDAY), spans: [] });
  }, [saved]);

  if (!saved) return error ? <p className="account-error">{error}</p> : <p className="admin-muted">Loading…</p>;
  const today = bannerIdOn(new Date(), saved);
  const set = (changes) => { setNote(''); setForm((current) => ({ ...current, ...changes })); };
  const setContent = (changes) => { setNote(''); setForm((current) => ({ ...current, content: { ...current.content, ...changes } })); };
  // The dates as they'd be with what's in the form.
  const draftId = form?.id || 'new';
  const draftSpans = form && form.id !== EVERYDAY
    ? nextShowings(draftId, [...saved.filter((banner) => banner.id !== draftId), { ...toSaved(form), id: draftId, extra: form.extra }])
    : [];
  const setRun = (index, changes) => set({ runs: form.runs.map((run, at) => (at === index ? { ...run, ...changes } : run)) });
  const changed = form?.id && !form.extra && saved.some((banner) => banner.id === form.id);

  return (
    <div className={`admin-split messages-split${form ? '' : ' is-single'}`}>
      {dialog}
      <div className="admin-card admin-split-list">
        <div className="admin-panel-head">
          <div className="info-tip-heading">
            <h2>Banners</h2>
            <InfoTip label="About banners" title="Home page banners">
              <span>The big picture and words at the top of the home page. They change by themselves through the year: each starts the day after the one before it ends.</span>
              <span>A banner can show more than once a year: open it and choose “Show it another time”. Winter shows before and after Valentine’s Day.</span>
              <span>Add a banner for an event or a sale: it shows instead of the year’s banner on its dates, then the year carries on.</span>
              <span>The everyday banner shows on any day no other one does.</span>
            </InfoTip>
          </div>
          <button type="button" className="admin-button admin-button-primary" onClick={() => open(newForm())}>+ New banner</button>
        </div>
        <p className="admin-muted">The top of the home page through the year. Open one to change its picture, words or dates.</p>
        {tested ? <p className="messages-locked">An A/B test is changing the home page’s words or picture, so visitors may see its version instead of what’s here. See Reports → A/B tests.</p> : null}
        {error && !form ? <p className="account-error" role="alert">{error}</p> : null}
        <div className="admin-rows">
          {rows.map(({ id, change, spans }) => {
            const off = Boolean(change?.off);
            const dates = id === EVERYDAY ? 'Any day no other banner shows' : off ? 'Turned off' : spans.length ? spans.map(rangeLabel).join(' and ') : change?.extra ? `Over (ended ${extraRuns(change).map((run) => run.to).sort().at(-1)})` : 'Never shows with these dates';
            return (
              <button key={id} type="button" className={`admin-row banner-row${form?.id === id ? ' is-selected' : ''}${off || (!spans.length && id !== EVERYDAY) ? ' is-muted' : ''}`} onClick={() => open(toForm(id, saved))}>
                <img src={bannerImage(bannerContent(id, saved).image)} alt="" loading="lazy" />
                <span className="admin-row-main">
                  <strong>{nameOf(id, saved)}</strong>
                  <span>{dates}</span>
                  <span>{bannerContent(id, saved).title}{change?.extra ? ` · Added${change.repeat ? ', every year' : ''}` : change ? ' · Changed' : ''}</span>
                </span>
                {id === today ? <span className="admin-row-side"><span className="admin-pill admin-pill-ready">Showing now</span></span> : null}
              </button>
            );
          })}
        </div>
      </div>

      {form ? (
        <form className="admin-card admin-split-detail admin-form-card messages-editor" onSubmit={(event) => { event.preventDefault(); save(); }}>
          <PaneDivider name="banners" />
          <div className="admin-panel-head">
            <div>
              <h2>{form.id ? nameOf(form.id, saved) : 'New banner'}</h2>
              <p className="admin-muted">
                {form.id === EVERYDAY ? 'Shows on any day no other banner does.' : form.off ? 'Turned off: it won’t show.' : draftSpans.length ? `${draftSpans[0].from <= new Date() ? 'Showing' : 'Next shows'} ${draftSpans.map(rangeLabel).join(', then ')}` : 'Never shows with these dates.'}
              </p>
            </div>
            <button type="button" className="admin-button" onClick={() => guard(() => show(null))}>Close</button>
          </div>

          <div className="messages-mode" role="group" aria-label="Preview size">
            <button type="button" className={view === 'desktop' ? 'is-active' : ''} aria-pressed={view === 'desktop'} onClick={() => setView('desktop')}>Computer</button>
            <button type="button" className={view === 'phone' ? 'is-active' : ''} aria-pressed={view === 'phone'} onClick={() => setView('phone')}>Phone</button>
          </div>
          <BannerPreview key={view} hero={toHero(form.content)} width={view === 'phone' ? 390 : 1280} />

          {form.extra ? (
            <label>
              Name (only staff see it)
              <input value={form.name} maxLength={60} onChange={(event) => set({ name: event.target.value })} placeholder="Homecoming weekend" required />
            </label>
          ) : null}

          <fieldset className="messages-channel">
            <legend>Picture</legend>
            <PictureField key={draftId} content={form.content} onChange={setContent} authHeaders={authHeaders} />
          </fieldset>

          <fieldset className="messages-channel">
            <legend>Words</legend>
            <label>
              Small words above the headline
              <input value={form.content.eyebrow} maxLength={60} onChange={(event) => setContent({ eyebrow: event.target.value })} />
            </label>
            <label>
              Headline
              <input value={form.content.title} maxLength={90} onChange={(event) => setContent({ title: event.target.value })} required />
            </label>
            <label>
              Words under the headline
              <textarea rows={3} value={form.content.copy} maxLength={300} onChange={(event) => setContent({ copy: event.target.value })} />
            </label>
            <ButtonField key={`${draftId}-primary`} label="Main button" value={form.content.primary} onChange={(primary) => setContent({ primary })} filters={filters} />
            <ButtonField key={`${draftId}-secondary`} label="Second link" value={form.content.secondary} onChange={(secondary) => setContent({ secondary })} filters={filters} optional />
          </fieldset>

          {form.id !== EVERYDAY ? (
            <fieldset className="messages-channel">
              <legend>When it shows</legend>
              {form.runs.map((run, index) => {
                const span = draftSpans.find((entry) => entry.run === index);
                const many = form.runs.length > 1;
                const which = many ? ` (time ${index + 1})` : '';
                return (
                  <div key={index} className={many ? 'banner-run' : 'banner-run is-only'}>
                    {many ? (
                      <div className="banner-run-head">
                        <strong>{span ? rangeLabel(span) : form.off ? 'Turned off' : form.extra ? 'Over' : 'Never shows with these dates'}</strong>
                        <button type="button" className="admin-link-button" onClick={() => set({ runs: form.runs.filter((_, at) => at !== index) })} aria-label={`Remove time ${index + 1}`}>Remove</button>
                      </div>
                    ) : null}
                    {form.extra ? (
                      <div className="admin-field-row">
                        <label>First day<input type="date" value={run.from} aria-label={`First day${which}`} onChange={(event) => setRun(index, { from: event.target.value })} required /></label>
                        <label>Last day<input type="date" value={run.to} min={run.from} aria-label={`Last day${which}`} onChange={(event) => setRun(index, { to: event.target.value })} required /></label>
                      </div>
                    ) : (
                      <>
                        <DayField label="First day" value={run.start} onChange={(start) => setRun(index, { start })} none="The day after the banner before it ends" />
                        <DayField label="Last day" value={run.end} onChange={(end) => setRun(index, { end })} />
                      </>
                    )}
                  </div>
                );
              })}
              {form.runs.length < 12 ? <button type="button" className="admin-button banner-run-add" onClick={() => set({ runs: [...form.runs, anotherRun(form, draftSpans)] })}>+ Show it another time</button> : null}
              {form.extra ? (
                <>
                  <label className="admin-inline-check"><input type="checkbox" checked={form.repeat} onChange={(event) => set({ repeat: event.target.checked })} /> Every year on these dates</label>
                  <p className="admin-muted">Shows instead of the year’s banner on these days.</p>
                </>
              ) : <p className="admin-muted">Change the last day and the next banner’s first day moves with it. With a later first day, the everyday banner fills the gap.</p>}
              <label className="admin-inline-check"><input type="checkbox" checked={!form.off} onChange={(event) => set({ off: !event.target.checked })} /> On</label>
              {form.off && !form.extra ? <p className="admin-muted">While it’s off, the banner after it starts earlier to fill its days.</p> : null}
            </fieldset>
          ) : null}

          {error ? <p className="account-error" role="alert">{error}</p> : null}
          {note && !dirty ? <p className="admin-success" role="status">{note}</p> : null}
          <div className="admin-actions">
            <button type="submit" className="admin-button admin-button-primary" disabled={saving || (!dirty && Boolean(form.id))}>{saving ? 'Saving…' : form.id ? 'Save' : 'Add banner'}</button>
            {dirty && form.id ? <button type="button" className="admin-button" onClick={() => setForm(opened)}>Discard changes</button> : null}
            {changed ? <button type="button" className="admin-link-button" onClick={remove}>Put back the original</button> : null}
            {form.id && form.extra ? <button type="button" className="admin-link-button" onClick={remove}>Remove</button> : null}
          </div>
        </form>
      ) : null}
    </div>
  );
}

export default BannersPanel;
