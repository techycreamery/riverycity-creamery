import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { currency, shortDate } from './adminApi';

// Back office: Pricing. Prices are worked out by formulas: a pricing category's
// formula, then the company rules (the price at each store, and how far a store can
// move it), then any local price. Customers pay the approved price.

const VIEWS = [
  ['prices', 'Prices'],
  ['formulas', 'Formulas'],
  ['territories', 'Territories'],
  ['waiting', 'Waiting & history']
];

const STATUS = {
  approved: ['Approved', 'is-ok'],
  changed: ['Change waiting', 'is-warn'],
  new: ['Not approved yet', 'is-warn']
};

const NAMES = [
  ['cost', 'What one of this size costs to make or buy'],
  ['price', 'The price typed on the product'],
  ['size', 'The size\'s name, e.g. "Pint"'],
  ['ounces', 'How many ounces it holds (fluid or weight)'],
  ['quantity', 'How much it holds, in its own unit'],
  ['unit', 'That unit, e.g. "pint"'],
  ['product', 'The product\'s name'],
  ['category', 'Its product category, e.g. "Ice cream"'],
  ['tags', 'Its tags (use tags has "Sorbet")'],
  ['madeHere', 'true if its category is made here'],
  ['categoryCost', 'Average cost of this size across its product category (a base cost for the category)'],
  ['categoryCount', 'How many products that average comes from'],
  ['store', 'The store the price is for'],
  ['city', 'That store\'s city'],
  ['state', 'That store\'s state'],
  ['territory', 'The territory the store is in'],
  ['groups', 'Its territory and every group that sits inside (use groups has "West")']
];
const BASE_NAME = ['base', 'The price from the product\'s own formula'];
const SUGGESTED_NAME = ['suggested', 'The price for this store, before any price it sets itself'];
// [what it shows, what it does, what clicking it inserts]
const HELPERS = [
  ['margin(cost, 70)', 'The price that keeps 70% as margin', 'margin(cost, 70)'],
  ['markup(cost, 200)', 'Cost plus 200%', 'markup(cost, 200)'],
  ['endIn(x, 0.95)', 'Up to the next price ending in .95', 'endIn(cost * 3, 0.95)'],
  ['roundTo(x, 0.25)', 'Nearest 25¢', 'roundTo(cost * 3, 0.25)'],
  ['roundUp(x, 0.5) / roundDown(x, 0.5)', 'Up or down to a step', 'roundUp(cost * 3, 0.5)'],
  ['min(a, b) / max(a, b)', 'The lower / higher', 'max(cost * 3, price)'],
  ['between(x, 5, 9)', 'Kept between 5 and 9', 'between(cost * 3, 5, 9)'],
  ['lookup(size, ["Pint", 7.95, "Quart", 11.95], 0)', 'Pick from a list', 'lookup(size, ["Pint", 7.95, "Quart", 11.95], price)'],
  ['contains(product, "mint")', 'Text includes', 'contains(product, "mint")'],
  ['size in ["Pint", "Quart"]', 'One of', 'size in ["Pint", "Quart"]'],
  ['if … then … else …', 'Pick by a condition', 'if size = "Pint" then 7.95\nelse price'],
  ['and / or / not', 'Combine conditions', ' and ']
];
// Ready-made formulas to start from.
const STARTERS = [
  ['Markup on cost', '# Three times what it costs, ending in .95.\nendIn(cost * 3, 0.95)'],
  ['Target margin', '# Keep 70% of the price as margin, ending in .95.\nendIn(margin(cost, 70), 0.95)'],
  ['Category base cost', '# Every product in a category priced from the same base:\n# the average cost of this size across the category.\nendIn(categoryCost * 3, 0.95)'],
  ['Price by size', '# A set price for each size; anything else keeps its typed price.\nlookup(size, ["Pint", 7.95, "Quart", 11.95, "Half Gallon", 19.95], price)'],
  ['Markup, never below typed', '# Cost × 3, but never less than the typed price.\nmax(endIn(cost * 3, 0.95), price)']
];
// "Line 3: ..." → 3.
const errorLine = (message) => Number(/^Line (\d+):/.exec(message || '')?.[1]) || 0;
const VALUE_LABEL = { cost: 'cost', price: 'price', size: 'size', ounces: 'ounces', quantity: 'quantity', unit: 'unit', product: 'product', category: 'category', tags: 'tags', madehere: 'madeHere', categorycost: 'categoryCost', categorycount: 'categoryCount' };
const MONEY = ['cost', 'price', 'categorycost', 'base', 'suggested'];
const valueText = (key, value) =>
  value === null || value === undefined ? '—' : Array.isArray(value) ? (value.length ? value.join(', ') : 'none') : typeof value === 'number' && MONEY.includes(key) ? currency(value) : String(value);
const quoted = (name) => (!name.includes('"') ? `"${name}"` : !name.includes("'") ? `'${name}'` : `“${name.replace(/”/g, '')}”`);
// Ready-made company rules, written with this company's own territories and stores.
const ruleStarters = (id, data) => {
  const territory = quoted(data.territories[0]?.name || 'West');
  const store = quoted((data.allStores[1] || data.allStores[0])?.name || 'Downtown');
  if (id === 'adjust') {
    return [
      ['Same price everywhere', 'base'],
      ['A % for each territory', `# 1.08 is 8% more. Territories not listed stay the same.\nbase * lookup(territory, [${territory}, 1.08], 1)`],
      ['A % for each store', `# 1.03 is 3% more. Stores not listed stay the same.\nbase * lookup(store, [${store}, 1.03], 1)`],
      ['A % for each state', '# 1.05 is 5% more. States not listed stay the same.\nbase * lookup(state, ["ID", 1.05, "WA", 1.1], 1)']
    ];
  }
  const low = id === 'lowest';
  return [
    [low ? '10% below' : '10% above', `suggested * ${low ? '0.9' : '1.1'}`],
    [low ? '$1 below' : '$1 above', low ? 'max(suggested - 1, 0)' : 'suggested + 1'],
    ['A % for each territory', `# ${low ? '0.95 is 5% below' : '1.05 is 5% above'}. Territories not listed get 10%.\nsuggested * lookup(territory, [${territory}, ${low ? '0.95' : '1.05'}], ${low ? '0.9' : '1.1'})`],
    ...(low ? [['Never under a 60% margin', '# 10% below, but always keeping 60% of the price as margin.\nmin(suggested, max(suggested * 0.9, margin(cost, 60)))']] : []),
    ['No changes without approval', 'suggested']
  ];
};
const EXAMPLE = `# A price for each size, worked out from what it costs.
if tags has "Sorbet" then endIn(cost * 3, 0.95)
else if size = "Pint" then max(endIn(cost * 3.5, 0.95), 7.95)
else if ounces >= 64 then endIn(cost * 3, 0.95)
else endIn(cost * 3.2, 0.95)`;


function Steps({ row }) {
  return (
    <span className="pricing-steps">
      {row.steps.map((step, index) => (
        <span key={index}>
          {index ? <span aria-hidden="true"> → </span> : null}
          {step.label} <strong>{currency(step.price)}</strong>
        </span>
      ))}
      {row.error ? <span className="pricing-error"> · {row.error}</span> : null}
      {row.adjustError ? <span className="pricing-error"> · “Price at each store” had a problem: {row.adjustError}</span> : null}
    </span>
  );
}

function LocalPriceEditor({ row, store, territory, request, onDone, onCancel }) {
  const [place, setPlace] = useState(row.local?.place || `store:${row.storeId}`);
  const [price, setPrice] = useState(row.local ? String(row.local.price) : String(row.charged));
  const [note, setNote] = useState(row.local?.note || '');
  const [state, setState] = useState({ busy: false, error: '', message: '' });
  const outside = Number(price) < row.lowest || Number(price) > row.highest;

  const save = async (remove = false) => {
    setState({ busy: true, error: '', message: '' });
    try {
      const result = await request('/pricing/local', { method: 'PUT', body: { place, productId: row.productId, lineId: row.lineId, price: remove ? '' : price, note } });
      onDone(result.status === 'pending' ? 'Outside the allowed range, so it waits for approval. Customers keep paying the approved price until then.' : remove ? 'Local price removed.' : 'Saved. Customers pay it now.');
    } catch (error) {
      setState({ busy: false, error: error.message, message: '' });
    }
  };

  return (
    <div className="pricing-local-editor">
      <label>
        For
        <select value={place} onChange={(event) => setPlace(event.target.value)}>
          <option value={`store:${row.storeId}`}>{store?.name || 'This store'} only</option>
          {territory ? <option value={`territory:${territory._id}`}>Every store in {territory.name}</option> : null}
        </select>
      </label>
      <label>
        Price
        <input type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} />
      </label>
      <label className="pricing-local-note">
        Why (optional)
        <input value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Rent is higher downtown" />
      </label>
      <p className={outside ? 'pricing-error' : 'admin-muted'}>
        {row.lowest === row.highest ? `Suggested: ${currency(row.suggested)}.` : `Allowed: ${currency(row.lowest)} – ${currency(row.highest)} (suggested ${currency(row.suggested)}).`}
        {outside ? ' Outside that, the price needs approval.' : ' This price applies at once.'}
        {row.rangeError ? ` The allowed range couldn’t be worked out: ${row.rangeError}` : ''}
      </p>
      {state.error ? <p className="account-error">{state.error}</p> : null}
      <div className="pricing-actions">
        <button type="button" className="button button-primary" disabled={state.busy || price === ''} onClick={() => save(false)}>
          {state.busy ? 'Saving…' : 'Save Local Price'}
        </button>
        {row.local ? (
          <button type="button" className="button button-secondary" disabled={state.busy} onClick={() => save(true)}>
            Remove Local Price
          </button>
        ) : null}
        <button type="button" className="admin-link-button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function PricesView({ data, request, reload, storeId, setStoreId }) {
  const [show, setShow] = useState('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const store = data.stores.find((entry) => entry._id === storeId);
  const territory = data.territories.find((entry) => (entry.storeIds || []).includes(storeId));
  const waiting = data.rows.filter((row) => row.status !== 'approved');
  const rows = data.rows.filter((row) => (show === 'waiting' ? row.status !== 'approved' : show === 'local' ? row.local : true) && (!search || `${row.product} ${row.size} ${row.category}`.toLowerCase().includes(search.toLowerCase())));

  const approve = async (lines) => {
    setError('');
    try {
      const { count } = await request('/pricing/approve', { method: 'POST', body: lines ? { lines } : { storeIds: [storeId] } });
      setMessage(`${count} price${count === 1 ? '' : 's'} approved. Customers pay ${count === 1 ? 'it' : 'them'} now.`);
      reload();
    } catch (approveError) {
      setError(approveError.message);
    }
  };

  return (
    <div className="admin-card">
      <div className="pricing-toolbar">
        {data.stores.length > 1 ? (
          <label>
            Store
            <select value={storeId} onChange={(event) => setStoreId(event.target.value)}>
              {data.stores.map((entry) => (
                <option key={entry._id} value={entry._id}>
                  {entry.name}
                  {entry.waiting ? ` (${entry.waiting} waiting)` : ''}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <strong>{store?.name}</strong>
        )}
        <span className="admin-muted">
          {territory ? territory.name : 'No territory'}
        </span>
        <input type="search" placeholder="Find a product" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Find a product" />
        <div className="admin-segmented" role="group" aria-label="Show">
          {[
            ['all', 'All'],
            ['waiting', `Waiting (${waiting.length})`],
            ['local', 'Local prices']
          ].map(([id, label]) => (
            <button key={id} type="button" className={show === id ? 'is-active' : ''} onClick={() => setShow(id)}>
              {label}
            </button>
          ))}
        </div>
        {data.can.approve && waiting.length ? (
          <button type="button" className="button button-primary" onClick={() => approve(null)}>
            Approve {waiting.length} Change{waiting.length === 1 ? '' : 's'}
          </button>
        ) : null}
      </div>
      {message ? <p className="admin-note">{message}</p> : null}
      {error ? <p className="account-error">{error}</p> : null}
      <div className="pricing-table" role="table" aria-label="Prices">
        <div className="pricing-row pricing-head" role="row">
          <span role="columnheader">Product</span>
          <span role="columnheader">Cost</span>
          <span role="columnheader">Suggested</span>
          <span role="columnheader">Customers pay</span>
          <span role="columnheader">Margin</span>
          <span role="columnheader" aria-label="Actions" />
        </div>
        {rows.map((row) => {
          const key = `${row.productId}|${row.lineId}`;
          const [label, tone] = STATUS[row.status];
          return (
            <div key={key} className={`pricing-row${row.status !== 'approved' ? ' is-waiting' : ''}`} role="row">
              <span role="cell" className="pricing-product">
                <strong>{row.product}</strong> {row.size !== 'Each' ? <span>{row.size}</span> : null}
                <span className="admin-muted">{row.category}</span>
              </span>
              <span role="cell">{row.cost == null ? '—' : currency(row.cost)}</span>
              <span role="cell" className="pricing-suggested">
                <strong>{currency(row.proposed)}</strong>
                <Steps row={row} />
                {row.local?.status === 'pending' ? <span className="pricing-error">Local price {currency(row.local.price)} waits for approval (outside the allowed range)</span> : null}
              </span>
              <span role="cell">
                <strong>{currency(row.charged)}</strong>
                <span className={`pricing-status ${tone}`}>{label}</span>
              </span>
              <span role="cell" className={row.margin != null && row.margin < 0 ? 'pricing-error' : ''}>
                {row.margin == null ? '—' : `${Math.round(row.margin * 100)}%`}
              </span>
              <span role="cell" className="pricing-row-actions">
                {data.can.approve && row.status !== 'approved' && row.local?.status !== 'pending' ? (
                  <button type="button" className="admin-link-button" onClick={() => approve([{ storeId, productId: row.productId, lineId: row.lineId }])}>
                    Approve {currency(row.proposed)}
                  </button>
                ) : null}
                {data.can.local ? (
                  <button type="button" className="admin-link-button" onClick={() => setEditing(editing === key ? '' : key)}>
                    {row.local ? 'Change local price' : 'Set local price'}
                  </button>
                ) : null}
              </span>
              {editing === key ? (
                <LocalPriceEditor
                  row={row}
                  store={store}
                  territory={territory}
                  request={request}
                  onCancel={() => setEditing('')}
                  onDone={(text) => {
                    setEditing('');
                    setMessage(text);
                    reload();
                  }}
                />
              ) : null}
            </div>
          );
        })}
        {!rows.length ? <p className="admin-muted">Nothing to show.</p> : null}
      </div>
    </div>
  );
}

// The formula box: text, starters, a store or territory to add, the problem if there
// is one, and the names and helpers to click in.
function FormulaBox({ id, value, onChange, locked, preview, names, starters, original, data }) {
  const textRef = useRef(null);
  // Puts text where the cursor is (or over what's selected) and keeps typing there.
  const insert = (text) => {
    if (locked) return;
    const el = textRef.current;
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    onChange(value.slice(0, start) + text + value.slice(end));
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + text.length, start + text.length);
    });
  };
  const startFrom = (text) => {
    if (!text || locked) return;
    if (value.trim() && value !== EXAMPLE && value !== original && !window.confirm('Replace the formula you have with this one?')) return;
    onChange(text);
  };
  // Selects the line an error is on.
  const goToLine = (line) => {
    const el = textRef.current;
    if (!el || !line) return;
    const lines = value.split('\n');
    const start = lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0);
    el.focus();
    el.setSelectionRange(start, start + (lines[line - 1] || '').length);
  };
  return (
    <div className="pricing-formula-body">
      <div className="pricing-formula-text">
        <div className="pricing-formula-top">
          <label htmlFor={id}>Formula</label>
          {!locked ? (
            <span className="pricing-formula-tools">
              <select value="" onChange={(event) => startFrom(event.target.value)} aria-label="Start from a ready-made formula">
                <option value="">Start from…</option>
                {starters.map(([label, text]) => (
                  <option key={label} value={text}>{label}</option>
                ))}
              </select>
              <select value="" onChange={(event) => event.target.value && insert(event.target.value)} aria-label="Add a store or territory name">
                <option value="">Add a place…</option>
                <optgroup label="Stores">
                  {data.allStores.map((entry) => (
                    <option key={entry._id} value={quoted(entry.name)}>{entry.name}</option>
                  ))}
                </optgroup>
                {data.territories.length ? (
                  <optgroup label="Territories">
                    {data.territories.map((entry) => (
                      <option key={entry._id} value={quoted(entry.name)}>{entry.name}</option>
                    ))}
                  </optgroup>
                ) : null}
              </select>
            </span>
          ) : null}
        </div>
        <textarea id={id} ref={textRef} value={value} disabled={locked} spellCheck={false} rows={Math.max(6, value.split('\n').length + 1)} onChange={(event) => onChange(event.target.value)} />
        {preview.error ? (
          <span className="pricing-error">
            {preview.error}
            {errorLine(preview.error) ? (
              <>
                {' '}
                <button type="button" className="admin-link-button" onClick={() => goToLine(errorLine(preview.error))}>
                  Show me
                </button>
              </>
            ) : null}
          </span>
        ) : (
          <>
            <UnknownPlaces names={preview.unknownPlaces} />
            {!locked && !preview.unknownPlaces?.length ? <span className="admin-muted">Looks right. Click a name or helper to add it where the cursor is.</span> : null}
          </>
        )}
      </div>
      <div className="pricing-help">
        <strong>You can use</strong>
        <dl>
          {names.map(([name, help]) => (
            <React.Fragment key={name}>
              <dt>
                <button type="button" className="pricing-chip" onClick={() => insert(name)} disabled={locked} title={`Add ${name}`}>
                  {name}
                </button>
              </dt>
              <dd>{help}</dd>
            </React.Fragment>
          ))}
        </dl>
        <strong>Helpers</strong>
        <dl className="pricing-helpers">
          {HELPERS.map(([name, help, text]) => (
            <React.Fragment key={name}>
              <dt>
                <button type="button" className="pricing-chip" onClick={() => insert(text)} disabled={locked} title={`Add ${text.replace('\n', ' ')}`}>
                  {name}
                </button>
              </dt>
              <dd>{help}</dd>
            </React.Fragment>
          ))}
        </dl>
        <span className="admin-muted">
          Write <code>if … then … else if … then … else …</code>; every if needs a final else. <code>#</code> starts a note.
        </span>
      </div>
    </div>
  );
}

function UnknownPlaces({ names }) {
  if (!names?.length) return null;
  return <span className="pricing-error">There’s no store or territory called {names.map((name) => `“${name}”`).join(' or ')}, so that part never applies.</span>;
}

// Tries the formula on real products as it's typed.
function useFormulaPreview(request, body) {
  const [preview, setPreview] = useState({ error: '', rows: [] });
  const key = JSON.stringify(body);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const result = await request('/pricing/preview', { method: 'POST', body: JSON.parse(key) });
        if (current) setPreview(result);
      } catch (error) {
        if (current) setPreview({ error: error.message, rows: [] });
      }
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, request]);
  return preview;
}

function PreviewRows({ title, preview, fromLabel, data, storeId, setStoreId }) {
  const [openRow, setOpenRow] = useState(-1);
  const problemRows = preview.rows.filter((row) => row.error).length;
  const warnings = [...new Set(preview.rows.map((row) => row.warning).filter(Boolean))];
  return (
    <div className="pricing-preview">
      <div className="pricing-preview-top">
        <strong>{title}</strong>
        {data.stores.length > 1 ? (
          <label>
            at
            <select value={storeId} onChange={(event) => setStoreId(event.target.value)}>
              {data.stores.map((entry) => (
                <option key={entry._id} value={entry._id}>{entry.name}</option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {preview.rows.length ? (
        <span className="admin-muted pricing-preview-summary">
          {preview.rows.length} size{preview.rows.length === 1 ? '' : 's'} priced
          {problemRows ? <span className="pricing-error"> · {problemRows} can’t be worked out</span> : null}
          {warnings.map((warning) => (
            <span key={warning} className="pricing-error"> · {preview.rows.filter((row) => row.warning === warning).length} {warning.toLowerCase()}</span>
          ))}
          {' · '}click a row to see the values it used
        </span>
      ) : null}
      <div className="pricing-preview-rows">
        {preview.rows.slice(0, 60).map((row, index) => (
          <React.Fragment key={index}>
            <button type="button" className={`pricing-preview-row${openRow === index ? ' is-open' : ''}`} onClick={() => setOpenRow(openRow === index ? -1 : index)} aria-expanded={openRow === index}>
              <span>
                {row.product} {row.size !== 'Each' ? row.size : ''}
              </span>
              <span className="admin-muted">{row.cost == null ? 'no cost' : `cost ${currency(row.cost)}`}</span>
              <span className="admin-muted">{fromLabel} {currency(row.from)}</span>
              {row.error ? <span className="pricing-error">{row.error}</span> : <strong>{currency(row.price)}</strong>}
              {row.warning ? <span className="pricing-error">{row.warning}</span> : <span className="admin-muted">{row.branches}</span>}
            </button>
            {openRow === index && row.values ? (
              <dl className="pricing-preview-values">
                {Object.entries(row.values).map(([key, value]) => (
                  <div key={key}>
                    <dt><code>{VALUE_LABEL[key] || key}</code></dt>
                    <dd>{valueText(key, value)}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

// A company rule: one formula that runs for every product at every store.
function RuleEditor({ rule, data, request, onSaved, onClose }) {
  const locked = !(rule._id === 'adjust' ? data.can.formulas : data.can.territories);
  const [text, setText] = useState(rule.formula);
  const [storeId, setStoreId] = useState(data.storeId);
  const [state, setState] = useState({ busy: false, error: '' });
  const preview = useFormulaPreview(request, { rule: rule._id, formula: text, storeId });
  const names = [BASE_NAME, ...(rule._id === 'adjust' ? [] : [SUGGESTED_NAME]), ...NAMES];
  const save = async () => {
    setState({ busy: true, error: '' });
    try {
      await request(`/pricing/rules/${rule._id}`, { method: 'PUT', body: { formula: text } });
      onSaved(rule._id === 'adjust' ? 'Saved. Any price it changes waits for approval under Prices.' : 'Saved. It applies the next time a store sets its own price.');
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  };
  return (
    <div className="pricing-formula-editor">
      <div>
        <strong>{rule.label}</strong>
        <p className="admin-muted pricing-rule-help">{rule.help}</p>
      </div>
      <FormulaBox id={`rule-${rule._id}`} value={text} onChange={setText} locked={locked} preview={preview} names={names} starters={ruleStarters(rule._id, data)} original={rule.formula} data={data} />
      <PreviewRows title="Try it on every product" preview={preview} fromLabel={rule._id === 'adjust' ? 'base' : 'suggested'} data={data} storeId={storeId} setStoreId={setStoreId} />
      {state.error ? <p className="account-error">{state.error}</p> : null}
      <div className="pricing-actions">
        {!locked ? (
          <button type="button" className="button button-primary" disabled={state.busy || Boolean(preview.error) || text === rule.formula} onClick={save}>
            {state.busy ? 'Saving…' : 'Save Formula'}
          </button>
        ) : null}
        <button type="button" className="admin-link-button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

const peek = (text) => text.split('\n').filter((line) => line.trim() && !line.trim().startsWith('#')).join(' ');

function FormulaEditor({ category, data, request, onSaved, onClose }) {
  const isNew = !category._id;
  const locked = category.builtIn;
  const [form, setForm] = useState({ name: category.name || '', description: category.description || '', formula: category.formula || EXAMPLE, rounding: category.rounding || 'none' });
  const [storeId, setStoreId] = useState(data.storeId);
  const [state, setState] = useState({ busy: false, error: '' });
  const [adding, setAdding] = useState([]);
  const members = data.products.filter((product) => product.pricingCategoryId === (category._id || '__none__'));
  const others = data.products.filter((product) => product.pricingCategoryId !== category._id);

  const preview = useFormulaPreview(request, { formula: form.formula, rounding: form.rounding, productIds: members.map((product) => product._id), storeId });

  const save = async () => {
    setState({ busy: true, error: '' });
    try {
      if (isNew) await request('/pricing/categories', { method: 'POST', body: form });
      else await request(`/pricing/categories/${category._id}`, { method: 'PATCH', body: form });
      setState({ busy: false, error: '' });
      onSaved(isNew ? 'Pricing category added.' : 'Saved. Any price it changes waits for approval under Prices.');
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete the ${category.name} pricing category?`)) return;
    try {
      await request(`/pricing/categories/${category._id}`, { method: 'DELETE' });
      onSaved('Pricing category deleted.');
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  };

  const assign = async (productIds, categoryId) => {
    try {
      await request('/pricing/assign', { method: 'POST', body: { productIds, categoryId } });
      setAdding([]);
      onSaved('Products moved. Any price that changes waits for approval under Prices.', true);
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  };

  return (
    <div className="pricing-formula-editor">
      <div className="pricing-formula-fields">
        <label>
          Name
          <input value={form.name} disabled={locked} maxLength={40} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Ice cream by cost" />
        </label>
        <label>
          Rounding, after the price at each store
          <select value={form.rounding} disabled={locked} onChange={(event) => setForm({ ...form, rounding: event.target.value })}>
            {data.rounding.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        <label className="pricing-formula-wide">
          What it's for
          <input value={form.description} disabled={locked} maxLength={160} onChange={(event) => setForm({ ...form, description: event.target.value })} />
        </label>
      </div>
      <FormulaBox id={`formula-${category._id || 'new'}`} value={form.formula} onChange={(formula) => setForm((now) => ({ ...now, formula }))} locked={locked} preview={preview} names={NAMES} starters={STARTERS} original={category.formula} data={data} />
      <PreviewRows title={members.length ? `Try it on its ${members.length} product${members.length === 1 ? '' : 's'}` : 'Try it on every product'} preview={preview} fromLabel="typed" data={data} storeId={storeId} setStoreId={setStoreId} />
      {!isNew ? (
        <div className="pricing-members">
          <strong>Products priced this way ({members.length})</strong>
          <span className="admin-muted">{members.map((product) => product.name).join(', ') || 'None yet.'}</span>
          {data.can.formulas ? (
            <div className="pricing-assign">
              <select multiple value={adding} onChange={(event) => setAdding([...event.target.selectedOptions].map((option) => option.value))} aria-label="Products to add" size={6}>
                {others.map((product) => (
                  <option key={product._id} value={product._id}>
                    {product.name}
                  </option>
                ))}
              </select>
              <button type="button" className="button button-secondary" disabled={!adding.length} onClick={() => assign(adding, category._id)}>
                Price {adding.length || ''} Selected This Way
              </button>
              {!locked && members.length ? (
                <button type="button" className="admin-link-button" onClick={() => assign(members.map((product) => product._id), 'by-hand')}>
                  Move all back to Set by hand
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {state.error ? <p className="account-error">{state.error}</p> : null}
      <div className="pricing-actions">
        {!locked && data.can.formulas ? (
          <button type="button" className="button button-primary" disabled={state.busy || Boolean(preview.error)} onClick={save}>
            {state.busy ? 'Saving…' : isNew ? 'Add Pricing Category' : 'Save Formula'}
          </button>
        ) : null}
        {!locked && !isNew && data.can.formulas ? (
          <button type="button" className="button button-secondary" onClick={remove}>
            Delete
          </button>
        ) : null}
        <button type="button" className="admin-link-button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

function FormulasView({ data, request, reload }) {
  const [open, setOpen] = useState(null);
  const [message, setMessage] = useState('');
  const [rule, setRule] = useState('');
  const done = (text) => {
    setMessage(text);
    setRule('');
    reload();
  };
  const count = (id) => data.products.filter((product) => product.pricingCategoryId === id).length;
  return (
    <div className="pricing-formulas">
      {message ? <p className="admin-note">{message}</p> : null}
      <div className="admin-card">
        <div className="pricing-toolbar">
          <h2>Pricing categories</h2>
          {data.can.formulas && !open ? (
            <button type="button" className="button button-primary" onClick={() => setOpen({})}>
              Add Pricing Category
            </button>
          ) : null}
        </div>
        <p className="admin-muted">Each product is priced by one category. Its formula works out a price for every size; the company rules below run next.</p>
        {open && !open._id ? (
          <FormulaEditor
            category={open}
            data={data}
            request={request}
            onClose={() => setOpen(null)}
            onSaved={(text) => {
              setMessage(text);
              setOpen(null);
              reload();
            }}
          />
        ) : null}
        <div className="admin-rows">
          {data.categories.map((category) =>
            open?._id === category._id ? (
              <FormulaEditor
                key={category._id}
                category={category}
                data={data}
                request={request}
                onClose={() => setOpen(null)}
                onSaved={(text, keepOpen) => {
                  setMessage(text);
                  if (!keepOpen) setOpen(null);
                  reload();
                }}
              />
            ) : (
              <article key={category._id} className="admin-row admin-row-static">
                <span className="admin-row-main">
                  <strong>{category.name}</strong>
                  <span>{category.description}</span>
                  <code className="pricing-formula-peek">{peek(category.formula)}</code>
                  <UnknownPlaces names={category.unknownPlaces} />
                </span>
                <span className="admin-row-side">
                  <span>
                    {count(category._id)} product{count(category._id) === 1 ? '' : 's'}
                  </span>
                  <button type="button" className="admin-link-button" onClick={() => setOpen(category)}>
                    {category.builtIn ? 'See products' : data.can.formulas ? 'Edit' : 'See formula'}
                  </button>
                </span>
              </article>
            )
          )}
        </div>
      </div>
      <div className="admin-card">
        <h2>Company rules</h2>
        <p className="admin-muted">These run for every product at every store, after its own formula.</p>
        <div className="admin-rows">
          {data.rules.map((entry) =>
            rule === entry._id ? (
              <RuleEditor key={entry._id} rule={entry} data={data} request={request} onSaved={done} onClose={() => setRule('')} />
            ) : (
              <article key={entry._id} className="admin-row admin-row-static">
                <span className="admin-row-main">
                  <strong>{entry.label}</strong>
                  <span>{entry.help}</span>
                  <code className="pricing-formula-peek">{peek(entry.formula)}</code>
                  <UnknownPlaces names={entry.unknownPlaces} />
                </span>
                <span className="admin-row-side">
                  <button type="button" className="admin-link-button" onClick={() => setRule(entry._id)}>
                    {(entry._id === 'adjust' ? data.can.formulas : data.can.territories) ? 'Edit' : 'See formula'}
                  </button>
                </span>
              </article>
            )
          )}
        </div>
      </div>
    </div>
  );
}

function TerritoryForm({ territory, data, request, onSaved, onCancel }) {
  const [form, setForm] = useState({ name: territory.name || '', level: territory.level || 'Territory', parentId: territory.parentId || '', storeIds: territory.storeIds || [] });
  // Groups it can sit inside: any other group except ones inside this one.
  const insideOf = (id, target) => {
    for (let at = data.territories.find((entry) => entry._id === id), guard = 0; at && guard < 20; at = data.territories.find((entry) => entry._id === at.parentId), guard += 1) {
      if (at._id === target) return true;
    }
    return false;
  };
  const parents = data.territories.filter((entry) => !territory._id || (entry._id !== territory._id && !insideOf(entry._id, territory._id)));
  const [error, setError] = useState('');
  const elsewhere = (storeId) => data.territories.find((entry) => entry._id !== territory._id && (entry.storeIds || []).includes(storeId));
  const save = async () => {
    setError('');
    try {
      if (territory._id) await request(`/pricing/territories/${territory._id}`, { method: 'PATCH', body: form });
      else await request('/pricing/territories', { method: 'POST', body: form });
      onSaved(territory._id ? 'Saved. Any price it changes waits for approval under Prices.' : 'Territory added.');
    } catch (saveError) {
      setError(saveError.message);
    }
  };
  return (
    <div className="pricing-territory-form">
      <div className="pricing-formula-fields">
        <label>
          Name
          <input value={form.name} maxLength={60} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Western Montana" />
        </label>
        <label>
          Kind of group
          <input value={form.level} maxLength={30} list="place-levels" onChange={(event) => setForm({ ...form, level: event.target.value })} placeholder="Territory" />
          <datalist id="place-levels">
            <option value="Territory" />
            <option value="Region" />
            <option value="District" />
            <option value="Franchise" />
          </datalist>
        </label>
        <label>
          Inside
          <select value={form.parentId} onChange={(event) => setForm({ ...form, parentId: event.target.value })}>
            <option value="">All of Steel Barrel</option>
            {parents.map((entry) => (
              <option key={entry._id} value={entry._id}>{entry.name}{entry.level ? ` (${entry.level})` : ''}</option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="pricing-stores-pick">
        <legend>Stores in it</legend>
        {data.allStores.map((entry) => (
          <label key={entry._id} className="permission-item">
            <input
              type="checkbox"
              checked={form.storeIds.includes(entry._id)}
              onChange={() => setForm({ ...form, storeIds: form.storeIds.includes(entry._id) ? form.storeIds.filter((id) => id !== entry._id) : [...form.storeIds, entry._id] })}
            />
            <span>
              {entry.name}
              {elsewhere(entry._id) ? <span className="admin-muted"> · in {elsewhere(entry._id).name}</span> : null}
            </span>
          </label>
        ))}
      </fieldset>
      {error ? <p className="account-error">{error}</p> : null}
      <div className="pricing-actions">
        <button type="button" className="button button-primary" onClick={save}>
          {territory._id ? 'Save Territory' : 'Add Territory'}
        </button>
        <button type="button" className="admin-link-button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function TerritoriesView({ data, request, reload }) {
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const run = async (fn, text) => {
    setError('');
    try {
      await fn();
      setMessage(text);
      reload();
    } catch (runError) {
      setError(runError.message);
    }
  };
  const saved = (text) => {
    setEditing(null);
    setMessage(text);
    reload();
  };
  return (
    <div className="admin-card">
      <div className="pricing-toolbar">
        <h2>Territories &amp; groups</h2>
        {data.can.territories && !editing ? (
          <button type="button" className="button button-primary" onClick={() => setEditing({})}>
            Add Territory
          </button>
        ) : null}
      </div>
      <p className="admin-muted">A territory groups stores, usually run by one owner. Groups can sit inside other groups (a region of territories); sales roll up through them, and people given a role at a group work at every store inside it. To price by territory, use its name in a formula under Formulas.</p>
      {message ? <p className="admin-note">{message}</p> : null}
      {error ? <p className="account-error">{error}</p> : null}
      {editing && !editing._id ? <TerritoryForm territory={editing} data={data} request={request} onSaved={saved} onCancel={() => setEditing(null)} /> : null}
      <div className="admin-rows">
        {data.territories.map((territory) =>
          editing?._id === territory._id ? (
            <TerritoryForm key={territory._id} territory={territory} data={data} request={request} onSaved={saved} onCancel={() => setEditing(null)} />
          ) : (
            <article key={territory._id} className="admin-row admin-row-static">
              <span className="admin-row-main">
                <strong>
                  {territory.name}
                  {territory.level && territory.level !== 'Territory' ? <span className="admin-muted"> · {territory.level}</span> : null}
                </strong>
                {territory.parentId ? <span className="admin-muted">Inside {data.territories.find((entry) => entry._id === territory.parentId)?.name || 'another group'}</span> : null}
                <span className="admin-muted">{(territory.storeIds || []).map((id) => data.allStores.find((entry) => entry._id === id)?.name).filter(Boolean).join(', ') || 'No stores yet'}</span>
              </span>
              <span className="admin-row-side">
                {data.can.territories ? (
                  <button type="button" className="admin-link-button" onClick={() => setEditing(territory)}>
                    Edit
                  </button>
                ) : null}
                {data.can.territories ? (
                  <button type="button" className="admin-link-button" onClick={() => window.confirm(`Delete ${territory.name}? Its local prices are removed too.`) && run(() => request(`/pricing/territories/${territory._id}`, { method: 'DELETE' }), 'Territory deleted.')}>
                    Delete
                  </button>
                ) : null}
              </span>
            </article>
          )
        )}
        {!data.territories.length ? <p className="admin-muted">No territories yet.</p> : null}
      </div>
    </div>
  );
}

function WaitingView({ data, request, reload }) {
  const [error, setError] = useState('');
  const placeName = (place) => {
    const [kind, id] = place.split(':');
    return kind === 'store' ? data.allStores.find((entry) => entry._id === id)?.name || 'A store' : `Every store in ${data.territories.find((entry) => entry._id === id)?.name || 'a territory'}`;
  };
  const decide = async (entry, yes) => {
    setError('');
    try {
      await request(`/pricing/local/${encodeURIComponent(entry._id)}/decide`, { method: 'POST', body: { approve: yes } });
      reload();
    } catch (decideError) {
      setError(decideError.message);
    }
  };
  const storeName = (id) => data.allStores.find((entry) => entry._id === id)?.name || '';
  return (
    <div className="admin-grid-two">
      <div className="admin-card">
        <h2>Local prices outside the allowed range</h2>
        {error ? <p className="account-error">{error}</p> : null}
        <div className="admin-rows">
          {data.pending.map((entry) => (
            <article key={entry._id} className="admin-row admin-row-static">
              <span className="admin-row-main">
                <strong>
                  {entry.product} {entry.size} · {currency(entry.price)}
                </strong>
                <span>{placeName(entry.place)}</span>
                <span className="admin-muted">
                  Asked by {entry.setBy} {shortDate(entry.setAt)}
                  {entry.note ? ` · “${entry.note}”` : ''}
                </span>
              </span>
              {data.can.approve ? (
                <span className="admin-row-side">
                  <button type="button" className="admin-link-button" onClick={() => decide(entry, true)}>
                    Approve
                  </button>
                  <button type="button" className="admin-link-button" onClick={() => decide(entry, false)}>
                    Decline
                  </button>
                </span>
              ) : null}
            </article>
          ))}
          {!data.pending.length ? <p className="admin-muted">Nothing waiting.</p> : null}
        </div>
      </div>
      <div className="admin-card">
        <h2>Price history</h2>
        <div className="admin-rows">
          {data.history.map((entry) => (
            <article key={entry._id} className="admin-row admin-row-static">
              <span className="admin-row-main">
                <strong>
                  {entry.product} {entry.size !== 'Each' ? entry.size : ''}: {entry.from == null ? 'new' : currency(entry.from)} → {currency(entry.to)}
                </strong>
                <span className="admin-muted">
                  {storeName(entry.storeId)} · {entry.by} · {shortDate(entry.at)}
                  {entry.reason ? ` · ${entry.reason}` : ''}
                </span>
              </span>
            </article>
          ))}
          {!data.history.length ? <p className="admin-muted">No price changes yet.</p> : null}
        </div>
      </div>
    </div>
  );
}

function PricingPanel({ request }) {
  const [data, setData] = useState(null);
  const [view, setView] = useState('prices');
  const [storeId, setStoreId] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const payload = await request(`/pricing${storeId ? `?storeId=${encodeURIComponent(storeId)}` : ''}`);
      setData(payload);
      if (!storeId && payload.storeId) setStoreId(payload.storeId);
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request, storeId]);

  useEffect(() => {
    load();
  }, [load]);

  const waitingCount = useMemo(() => (data ? data.stores.reduce((sum, entry) => sum + entry.waiting, 0) + data.pending.length : 0), [data]);

  if (!data) return error ? <p className="account-error">{error}</p> : <p className="admin-muted">Loading prices…</p>;
  return (
    <div className="pricing-panel">
      <div className="admin-segmented" role="tablist" aria-label="Pricing">
        {VIEWS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? 'is-active' : ''} onClick={() => setView(id)}>
            {label}
            {id === 'waiting' && data.pending.length ? ` (${data.pending.length})` : ''}
            {id === 'prices' && waitingCount - data.pending.length ? ` (${waitingCount - data.pending.length} waiting)` : ''}
          </button>
        ))}
      </div>
      {error ? <p className="account-error">{error}</p> : null}
      {view === 'prices' ? <PricesView data={data} request={request} reload={load} storeId={storeId || data.storeId} setStoreId={setStoreId} /> : null}
      {view === 'formulas' ? <FormulasView data={data} request={request} reload={load} /> : null}
      {view === 'territories' ? <TerritoriesView key={JSON.stringify(data.stores)} data={data} request={request} reload={load} /> : null}
      {view === 'waiting' ? <WaitingView data={data} request={request} reload={load} /> : null}
    </div>
  );
}

export default PricingPanel;
