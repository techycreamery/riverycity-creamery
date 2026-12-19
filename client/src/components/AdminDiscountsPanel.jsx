import React, { useCallback, useEffect, useState } from 'react';
import { takeHomeFlavorNames } from './flavorCatalog';
import { useTakeHomeSizeNames } from '../lib/takeHomeSizes';

const TARGETS = [
  { id: 'delivery', label: 'Delivery fee' },
  { id: 'order', label: 'Cart total' },
  { id: 'category', label: 'A type of item' },
  { id: 'item', label: 'One item' }
];

const emptyBenefit = () => ({ target: 'order', type: 'percent', value: '', category: '', productId: '', flavor: '', size: '' });
const emptyForm = () => ({
  code: '',
  description: '',
  active: true,
  startsAt: '',
  endsAt: '',
  maxUses: '',
  minSubtotal: '',
  allowedEmails: '',
  benefits: [emptyBenefit()]
});

// The party signup deal, ready to save.
const partySignupTemplate = () => ({
  ...emptyForm(),
  code: 'PARTYLIST',
  description: 'Ice cream party signups: free delivery for life and 10% off every order',
  benefits: [
    { ...emptyBenefit(), target: 'delivery', type: 'percent', value: '100' },
    { ...emptyBenefit(), target: 'order', type: 'percent', value: '10' }
  ]
});

function dateInput(value) {
  if (!value) return '';
  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function describeBenefit(benefit, options) {
  const off = benefit.type === 'percent' ? `${benefit.value}% off` : `$${Number(benefit.value).toFixed(2)} off`;
  if (benefit.target === 'delivery') return benefit.type === 'percent' && Number(benefit.value) >= 100 ? 'Free delivery' : `${off} delivery`;
  if (benefit.target === 'order') return `${off} the cart`;
  const each = benefit.type === 'amount' ? ' each' : '';
  if (benefit.target === 'category') {
    const label = options.categories.find((category) => category.id === benefit.category)?.label || benefit.category;
    return `${off}${each} ${label.toLowerCase()}`;
  }
  const product = options.products.find((item) => item.id === benefit.productId)?.label || benefit.productId;
  return `${off}${each} ${[benefit.flavor, benefit.size, product].filter(Boolean).join(' ')}`;
}

function codeStatus(code) {
  const now = new Date();
  if (!code.active) return 'Off';
  if (code.startsAt && now < new Date(code.startsAt)) return 'Scheduled';
  if (code.endsAt && now > new Date(code.endsAt)) return 'Expired';
  if (code.maxUses && code.timesUsed >= code.maxUses) return 'Used up';
  return 'Active';
}

// Discounts tab: create, edit and switch off discount codes.
function AdminDiscountsPanel({ authHeaders }) {
  const sizeNames = useTakeHomeSizeNames();
  const authorization = authHeaders.Authorization || '';
  const [codes, setCodes] = useState([]);
  const [options, setOptions] = useState({ categories: [], products: [] });
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/discounts', { headers: { Authorization: authorization } });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to load discount codes.');
      setCodes(payload.codes || []);
      setOptions(payload.options || { categories: [], products: [] });
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [authorization]);

  useEffect(() => {
    load();
  }, [load]);

  const send = async (method, path, body) => {
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: authorization },
      body: JSON.stringify(body)
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Unable to save the code.');
    return payload;
  };

  const setField = (name, value) => setForm((current) => ({ ...current, [name]: value }));
  const setBenefit = (index, name, value) =>
    setForm((current) => ({
      ...current,
      benefits: current.benefits.map((benefit, i) => (i === index ? { ...benefit, [name]: value } : benefit))
    }));

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const body = {
        ...form,
        // Dates run from the start of the first day to the end of the last, shop time.
        startsAt: form.startsAt ? new Date(`${form.startsAt}T00:00:00`).toISOString() : '',
        endsAt: form.endsAt ? new Date(`${form.endsAt}T23:59:59`).toISOString() : '',
        benefits: form.benefits.map((benefit) => ({ ...benefit, value: Number(benefit.value) }))
      };
      const saved = editing
        ? await send('PATCH', `/api/admin/discounts/${encodeURIComponent(editing)}`, body)
        : await send('POST', '/api/admin/discounts', body);
      setNotice(`${saved.code} ${editing ? 'updated' : 'created'}.`);
      setForm(emptyForm());
      setEditing('');
      await load();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  };

  const edit = (code) => {
    setEditing(code.code);
    setNotice('');
    setError('');
    setForm({
      code: code.code,
      description: code.description || '',
      active: code.active !== false,
      startsAt: dateInput(code.startsAt),
      endsAt: dateInput(code.endsAt),
      maxUses: code.maxUses ?? '',
      minSubtotal: code.minSubtotal ?? '',
      allowedEmails: [...(code.allowedEmails || []), ...(code.allowedPhones || [])].join('\n'),
      benefits: code.benefits.map((benefit) => ({ ...emptyBenefit(), ...benefit, value: String(benefit.value) }))
    });
  };

  const toggle = async (code) => {
    setError('');
    try {
      await send('PATCH', `/api/admin/discounts/${encodeURIComponent(code.code)}`, { active: !code.active });
      await load();
    } catch (toggleError) {
      setError(toggleError.message);
    }
  };

  return (
    <div className="admin-grid-two admin-discounts-layout">
      <form className="admin-card admin-form-card admin-discount-form" onSubmit={submit}>
        <h2>{editing ? `Edit ${editing}` : 'New Discount Code'}</h2>
        {!editing ? (
          <button type="button" className="admin-link-button" onClick={() => setForm(partySignupTemplate())}>
            Fill in the party signup deal (free delivery + 10% off)
          </button>
        ) : null}
        <label>
          Code
          <input
            value={form.code}
            onChange={(event) => setField('code', event.target.value.toUpperCase())}
            disabled={Boolean(editing)}
            placeholder="PARTYLIST"
            required
          />
        </label>
        <label>
          Description (staff only)
          <input value={form.description} onChange={(event) => setField('description', event.target.value)} />
        </label>

        <fieldset className="admin-discount-benefits">
          <legend>Discounts</legend>
          {form.benefits.map((benefit, index) => (
            <div className="admin-discount-benefit" key={index}>
              <label>
                Applies to
                <select value={benefit.target} onChange={(event) => setBenefit(index, 'target', event.target.value)}>
                  {TARGETS.map((target) => <option key={target.id} value={target.id}>{target.label}</option>)}
                </select>
              </label>
              {benefit.target === 'category' ? (
                <label>
                  Type of item
                  <select value={benefit.category} onChange={(event) => setBenefit(index, 'category', event.target.value)} required>
                    <option value="">Choose...</option>
                    {options.categories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}
                  </select>
                </label>
              ) : null}
              {benefit.target === 'item' ? (
                <>
                  <label>
                    Item
                    <select value={benefit.productId} onChange={(event) => setBenefit(index, 'productId', event.target.value)} required>
                      <option value="">Choose...</option>
                      {options.products.map((product) => <option key={product.id} value={product.id}>{product.label}</option>)}
                    </select>
                  </label>
                  {benefit.productId === 'take-home' ? (
                    <div className="admin-discount-pair">
                      <label>
                        Flavor
                        <select value={benefit.flavor} onChange={(event) => setBenefit(index, 'flavor', event.target.value)}>
                          <option value="">Any flavor</option>
                          {takeHomeFlavorNames.map((name) => <option key={name} value={name}>{name}</option>)}
                        </select>
                      </label>
                      <label>
                        Size
                        <select value={benefit.size} onChange={(event) => setBenefit(index, 'size', event.target.value)}>
                          <option value="">Any size</option>
                          {sizeNames.map((size) => <option key={size} value={size}>{size}</option>)}
                        </select>
                      </label>
                    </div>
                  ) : null}
                </>
              ) : null}
              <div className="admin-discount-pair">
                <label>
                  Kind
                  <select value={benefit.type} onChange={(event) => setBenefit(index, 'type', event.target.value)}>
                    <option value="percent">Percent off</option>
                    <option value="amount">{benefit.target === 'category' || benefit.target === 'item' ? 'Dollars off each' : 'Dollars off'}</option>
                  </select>
                </label>
                <label>
                  {benefit.type === 'percent' ? 'Percent' : 'Dollars'}
                  <input
                    type="number"
                    min="0.01"
                    max={benefit.type === 'percent' ? 100 : undefined}
                    step="0.01"
                    value={benefit.value}
                    onChange={(event) => setBenefit(index, 'value', event.target.value)}
                    required
                  />
                </label>
              </div>
              {form.benefits.length > 1 ? (
                <button
                  type="button"
                  className="admin-link-button"
                  onClick={() => setForm((current) => ({ ...current, benefits: current.benefits.filter((_, i) => i !== index) }))}
                >
                  Remove this discount
                </button>
              ) : null}
            </div>
          ))}
          <button
            type="button"
            className="button"
            onClick={() => setForm((current) => ({ ...current, benefits: [...current.benefits, emptyBenefit()] }))}
          >
            Add another discount to this code
          </button>
        </fieldset>

        <fieldset className="admin-discount-benefits">
          <legend>Limits (optional)</legend>
          <div className="admin-discount-pair">
            <label>Starts<input type="date" value={form.startsAt} onChange={(event) => setField('startsAt', event.target.value)} /></label>
            <label>Ends<input type="date" value={form.endsAt} onChange={(event) => setField('endsAt', event.target.value)} /></label>
          </div>
          <div className="admin-discount-pair">
            <label>Max total uses<input type="number" min="1" step="1" value={form.maxUses} onChange={(event) => setField('maxUses', event.target.value)} placeholder="Unlimited" /></label>
            <label>Minimum order ($)<input type="number" min="0" step="0.01" value={form.minSubtotal} onChange={(event) => setField('minSubtotal', event.target.value)} placeholder="None" /></label>
          </div>
          <label>
            Only these customers can use it: emails or phone numbers, one per line (leave empty for anyone)
            <textarea rows="3" value={form.allowedEmails} onChange={(event) => setField('allowedEmails', event.target.value)} />
          </label>
        </fieldset>

        <label className="communication-choice">
          <input type="checkbox" checked={form.active} onChange={(event) => setField('active', event.target.checked)} />
          <span>Code is on</span>
        </label>

        <div className="admin-discount-actions">
          <button type="submit" className="button button-primary" disabled={busy}>{editing ? 'Save Changes' : 'Create Code'}</button>
          {editing ? (
            <button type="button" className="button" onClick={() => { setEditing(''); setForm(emptyForm()); }}>Cancel</button>
          ) : null}
        </div>
        {notice ? <p className="order-message order-message-success">{notice}</p> : null}
        {error ? <p className="order-message order-message-error" role="alert">{error}</p> : null}
      </form>

      <div className="admin-card">
        <h2>Discount Codes</h2>
        {!codes.length ? <p className="empty-state">No codes yet.</p> : null}
        <div className="admin-list">
          {codes.map((code) => (
            <article className="admin-list-item admin-discount-item" key={code.code}>
              <div className="admin-discount-head">
                <strong>{code.code}</strong>
                <span className={`admin-discount-status admin-discount-status-${codeStatus(code).toLowerCase().replace(' ', '-')}`}>{codeStatus(code)}</span>
              </div>
              {code.description ? <span>{code.description}</span> : null}
              <span>{code.benefits.map((benefit) => describeBenefit(benefit, options)).join(' + ')}</span>
              <span>
                Used {code.timesUsed || 0}{code.maxUses ? ` of ${code.maxUses}` : ''} times
                {(() => {
                  const people = (code.allowedEmails?.length || 0) + (code.allowedPhones?.length || 0);
                  return people ? ` • ${people} customer${people === 1 ? '' : 's'} only` : '';
                })()}
                {code.endsAt ? ` • ends ${new Date(code.endsAt).toLocaleDateString()}` : ''}
              </span>
              <div className="admin-discount-actions">
                <button type="button" className="admin-link-button" onClick={() => edit(code)}>Edit</button>
                <button type="button" className="admin-link-button" onClick={() => toggle(code)}>{code.active ? 'Turn off' : 'Turn on'}</button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

export default AdminDiscountsPanel;
