import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { currency, shortDate } from './adminApi';

// Back office: Pricing. Prices are worked out from the company down:
// a pricing category's formula, then the territory's and store's adjustments,
// then any local price. Customers pay the approved price.

const VIEWS = [
  ['prices', 'Prices'],
  ['formulas', 'Formulas'],
  ['territories', 'Territories & stores'],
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
  ['categoryCount', 'How many products that average comes from']
];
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
const valueText = (key, value) =>
  value === null || value === undefined ? '—' : Array.isArray(value) ? (value.length ? value.join(', ') : 'none') : typeof value === 'number' && ['cost', 'price', 'categorycost'].includes(key) ? currency(value) : String(value);
const EXAMPLE = `# A price for each size, worked out from what it costs.
if tags has "Sorbet" then endIn(cost * 3, 0.95)
else if size = "Pint" then max(endIn(cost * 3.5, 0.95), 7.95)
else if ounces >= 64 then endIn(cost * 3, 0.95)
else endIn(cost * 3.2, 0.95)`;

const pctText = (value) => (Number(value) ? `${Number(value) > 0 ? '+' : ''}${Number(value)}%` : '0%');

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
    </span>
  );
}

function LocalPriceEditor({ row, store, territory, request, onDone, onCancel }) {
  const [place, setPlace] = useState(row.local?.place || `store:${row.storeId}`);
  const [price, setPrice] = useState(row.local ? String(row.local.price) : String(row.charged));
  const [note, setNote] = useState(row.local?.note || '');
  const [state, setState] = useState({ busy: false, error: '', message: '' });
  const outside = Number(price) < row.bandLow || Number(price) > row.bandHigh;

  const save = async (remove = false) => {
    setState({ busy: true, error: '', message: '' });
    try {
      const result = await request('/pricing/local', { method: 'PUT', body: { place, productId: row.productId, lineId: row.lineId, price: remove ? '' : price, note } });
      onDone(result.status === 'pending' ? 'Outside the band, so it waits for approval. Customers keep paying the approved price until then.' : remove ? 'Local price removed.' : 'Saved. Customers pay it now.');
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
        Band: {currency(row.bandLow)} – {currency(row.bandHigh)} (±{row.band}% of the suggested {currency(row.suggested)}).
        {outside ? ' Outside it, the price needs approval.' : ' Inside it, the price applies at once.'}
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
          {territory ? `${territory.name} ${pctText(territory.adjustmentPct)}` : 'No territory'} · store {pctText(store?.adjustmentPct)} · band ±{territory?.bandPct ?? data.company.bandPct}%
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
                {row.local?.status === 'pending' ? <span className="pricing-error">Local price {currency(row.local.price)} waits for approval (outside the band)</span> : null}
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

function FormulaEditor({ category, data, request, onSaved, onClose }) {
  const isNew = !category._id;
  const locked = category.builtIn;
  const [form, setForm] = useState({ name: category.name || '', description: category.description || '', formula: category.formula || EXAMPLE, rounding: category.rounding || 'none' });
  const [preview, setPreview] = useState({ error: '', rows: [] });
  const [state, setState] = useState({ busy: false, error: '' });
  const [adding, setAdding] = useState([]);
  const [openRow, setOpenRow] = useState(-1);
  const timer = useRef(null);
  const textRef = useRef(null);

  // Puts text where the cursor is (or over what's selected) and keeps typing there.
  const insert = (text) => {
    if (locked) return;
    const el = textRef.current;
    const value = form.formula;
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    const next = value.slice(0, start) + text + value.slice(end);
    setForm({ ...form, formula: next });
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + text.length, start + text.length);
    });
  };
  const startFrom = (formulaText) => {
    if (!formulaText || locked) return;
    if (form.formula.trim() && form.formula !== EXAMPLE && form.formula !== category.formula && !window.confirm('Replace the formula you have with this one?')) return;
    setForm({ ...form, formula: formulaText });
  };
  // Selects the line an error is on.
  const goToLine = (line) => {
    const el = textRef.current;
    if (!el || !line) return;
    const lines = form.formula.split('\n');
    const start = lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0);
    el.focus();
    el.setSelectionRange(start, start + (lines[line - 1] || '').length);
  };
  const problemRows = preview.rows.filter((row) => row.error).length;
  const belowCost = preview.rows.filter((row) => row.warning).length;
  const members = data.products.filter((product) => product.pricingCategoryId === (category._id || '__none__'));
  const others = data.products.filter((product) => product.pricingCategoryId !== category._id);

  useEffect(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        const productIds = members.length ? members.map((product) => product._id) : [];
        setPreview(await request('/pricing/preview', { method: 'POST', body: { formula: form.formula, rounding: form.rounding, productIds } }));
      } catch (error) {
        setPreview({ error: error.message, rows: [] });
      }
    }, 400);
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.formula, form.rounding, members.length, request]);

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
          Rounding after adjustments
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
      <div className="pricing-formula-body">
        <div className="pricing-formula-text">
          <div className="pricing-formula-top">
            <label htmlFor={`formula-${category._id || 'new'}`}>Formula</label>
            {!locked ? (
              <select value="" onChange={(event) => startFrom(event.target.value)} aria-label="Start from a ready-made formula">
                <option value="">Start from…</option>
                {STARTERS.map(([label, text]) => (
                  <option key={label} value={text}>{label}</option>
                ))}
              </select>
            ) : null}
          </div>
          <textarea id={`formula-${category._id || 'new'}`} ref={textRef} value={form.formula} disabled={locked} spellCheck={false} rows={Math.max(6, form.formula.split('\n').length + 1)} onChange={(event) => setForm({ ...form, formula: event.target.value })} />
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
            <span className="admin-muted">Looks right. Click a name or helper on the right to add it where the cursor is.</span>
          )}
        </div>
        <div className="pricing-help">
          <strong>You can use</strong>
          <dl>
            {NAMES.map(([name, help]) => (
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
      <div className="pricing-preview">
        <strong>{members.length ? `Try it on its ${members.length} product${members.length === 1 ? '' : 's'}` : 'Try it (on every product)'}</strong>
        {preview.rows.length ? (
          <span className="admin-muted pricing-preview-summary">
            {preview.rows.length} size{preview.rows.length === 1 ? '' : 's'} priced
            {problemRows ? <span className="pricing-error"> · {problemRows} can’t be worked out</span> : null}
            {belowCost ? <span className="pricing-error"> · {belowCost} below cost</span> : null}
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
                <span className="admin-muted">typed {currency(row.typed)}</span>
                {row.error ? <span className="pricing-error">{row.error}</span> : <strong>{currency(row.price)}</strong>}
                {row.warning ? <span className="pricing-error">{row.warning}</span> : <span className="admin-muted">{row.branches}</span>}
              </button>
              {openRow === index && row.values ? (
                <dl className="pricing-preview-values">
                  {Object.entries(row.values).map(([key, value]) => (
                    <div key={key}>
                      <dt>
                        <button type="button" className="pricing-chip" onClick={() => insert(VALUE_LABEL[key] || key)} disabled={locked} title={`Add ${VALUE_LABEL[key] || key}`}>
                          {VALUE_LABEL[key] || key}
                        </button>
                      </dt>
                      <dd>{valueText(key, value)}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </React.Fragment>
          ))}
        </div>
      </div>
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
  const count = (id) => data.products.filter((product) => product.pricingCategoryId === id).length;
  return (
    <div className="admin-card">
      <div className="pricing-toolbar">
        <h2>Pricing categories</h2>
        {data.can.formulas && !open ? (
          <button type="button" className="button button-primary" onClick={() => setOpen({})}>
            Add Pricing Category
          </button>
        ) : null}
      </div>
      <p className="admin-muted">Each product is priced by one category. Its formula works out a price for every size; territory and store adjustments go on top.</p>
      {message ? <p className="admin-note">{message}</p> : null}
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
                <code className="pricing-formula-peek">{category.formula.split('\n').filter((line) => !line.trim().startsWith('#'))[0]}</code>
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
  );
}

function TerritoryForm({ territory, data, request, onSaved, onCancel }) {
  const [form, setForm] = useState({ name: territory.name || '', level: territory.level || 'Territory', parentId: territory.parentId || '', adjustmentPct: territory.adjustmentPct ?? 0, bandPct: territory.bandPct ?? '', storeIds: territory.storeIds || [] });
  // Groups it can sit inside: any other group except ones inside this one.
  const insideOf = (id, target) => {
    for (let at = data.territories.find((entry) => entry._id === id), guard = 0; at && guard < 20; at = data.territories.find((entry) => entry._id === at.parentId), guard += 1) {
      if (at._id === target) return true;
    }
    return false;
  };
  const parents = data.territories.filter((entry) => !territory._id || (entry._id !== territory._id && !insideOf(entry._id, territory._id)));
  const [error, setError] = useState('');
  const full = data.can.territories;
  const elsewhere = (storeId) => data.territories.find((entry) => entry._id !== territory._id && (entry.storeIds || []).includes(storeId));
  const save = async () => {
    setError('');
    try {
      if (territory._id) await request(`/pricing/territories/${territory._id}`, { method: 'PATCH', body: form });
      else await request('/pricing/territories', { method: 'POST', body: form });
      onSaved(territory._id ? 'Saved. Price changes it causes wait for approval under Prices.' : 'Territory added.');
    } catch (saveError) {
      setError(saveError.message);
    }
  };
  return (
    <div className="pricing-territory-form">
      <div className="pricing-formula-fields">
        <label>
          Name
          <input value={form.name} disabled={!full} maxLength={60} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Western Montana" />
        </label>
        <label>
          Kind of group
          <input value={form.level} disabled={!full} maxLength={30} list="place-levels" onChange={(event) => setForm({ ...form, level: event.target.value })} placeholder="Territory" />
          <datalist id="place-levels">
            <option value="Territory" />
            <option value="Region" />
            <option value="District" />
            <option value="Franchise" />
          </datalist>
        </label>
        <label>
          Inside
          <select value={form.parentId} disabled={!full} onChange={(event) => setForm({ ...form, parentId: event.target.value })}>
            <option value="">All of Steel Barrel</option>
            {parents.map((entry) => (
              <option key={entry._id} value={entry._id}>{entry.name}{entry.level ? ` (${entry.level})` : ''}</option>
            ))}
          </select>
        </label>
        <label>
          Cost-of-living adjustment (%)
          <input type="number" step="0.5" value={form.adjustmentPct} onChange={(event) => setForm({ ...form, adjustmentPct: event.target.value })} />
        </label>
        <label>
          Band (± %)
          <input type="number" step="0.5" min="0" max="50" value={form.bandPct} disabled={!full} placeholder={`Company: ${data.company.bandPct}`} onChange={(event) => setForm({ ...form, bandPct: event.target.value })} />
        </label>
      </div>
      <fieldset className="pricing-stores-pick" disabled={!full}>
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
  const [band, setBand] = useState(String(data.company.bandPct));
  const [adjust, setAdjust] = useState(() => Object.fromEntries(data.stores.map((entry) => [entry._id, String(entry.adjustmentPct)])));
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
    <div className="pricing-territories">
      <div className="admin-card">
        <div className="pricing-toolbar">
          <h2>Territories &amp; groups</h2>
          {data.can.territories && !editing ? (
            <button type="button" className="button button-primary" onClick={() => setEditing({})}>
              Add Territory
            </button>
          ) : null}
        </div>
        <p className="admin-muted">A territory groups stores, usually run by one owner. Its adjustment goes on every price in its stores; its band is how far its owners can move a price on their own. Groups can sit inside other groups (a region of territories); sales roll up through them, and people given a role at a group work at every store inside it.</p>
        {message ? <p className="admin-note">{message}</p> : null}
        {error ? <p className="account-error">{error}</p> : null}
        {data.can.territories ? (
          <div className="pricing-company-band">
            <label>
              Company band (± %), for territories without their own
              <input type="number" min="0" max="50" step="0.5" value={band} onChange={(event) => setBand(event.target.value)} />
            </label>
            <button type="button" className="button button-secondary" onClick={() => run(() => request('/pricing/company', { method: 'PUT', body: { bandPct: band } }), 'Company band saved.')}>
              Save Band
            </button>
          </div>
        ) : null}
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
                  <span>
                    Adjustment {pctText(territory.adjustmentPct)} · band ±{territory.bandPct ?? data.company.bandPct}%{territory.bandPct == null ? ' (company)' : ''}
                  </span>
                  <span className="admin-muted">{(territory.storeIds || []).map((id) => data.allStores.find((entry) => entry._id === id)?.name).filter(Boolean).join(', ') || 'No stores yet'}</span>
                </span>
                <span className="admin-row-side">
                  {data.can.territories || data.can.formulas ? (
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
          {!data.territories.length ? <p className="admin-muted">No territories yet. Every store is priced at the company price until it has one or its own adjustment.</p> : null}
        </div>
      </div>
      <div className="admin-card">
        <h2>Store adjustments</h2>
        <p className="admin-muted">On top of the store's territory, e.g. +3% for a downtown store.</p>
        <div className="admin-rows">
          {data.stores.map((entry) => (
            <article key={entry._id} className="admin-row admin-row-static pricing-store-row">
              <span className="admin-row-main">
                <strong>{entry.name}</strong>
                <span className="admin-muted">{data.territories.find((territory) => territory._id === entry.territoryId)?.name || 'No territory'}</span>
              </span>
              <span className="pricing-store-adjust">
                <input type="number" step="0.5" value={adjust[entry._id] ?? '0'} disabled={!data.can.local} onChange={(event) => setAdjust({ ...adjust, [entry._id]: event.target.value })} aria-label={`Adjustment for ${entry.name} (%)`} />
                <span>%</span>
                {data.can.local ? (
                  <button type="button" className="button button-secondary" onClick={() => run(() => request(`/pricing/stores/${entry._id}/adjustment`, { method: 'PUT', body: { adjustmentPct: adjust[entry._id] } }), `${entry.name}'s adjustment saved. Price changes wait for approval under Prices.`)}>
                    Save
                  </button>
                ) : null}
              </span>
            </article>
          ))}
        </div>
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
        <h2>Local prices outside the band</h2>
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
