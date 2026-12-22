import React, { useCallback, useEffect, useState } from 'react';
import PaneDivider from './PaneDivider';
import { takeHomeFlavorNames } from '../flavorCatalog';
import { useTakeHomeSizeNames } from '../../lib/takeHomeSizes';

// Marketing → Rewards: build rewards plans. Several can run at once; each customer
// has a separate balance in each plan.

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EARN_HELP = {
  spend: 'per $1 of the order (before delivery and tips)',
  order: 'per completed order',
  item: 'per matching item bought',
  'first-order': 'once, on their first completed order',
  rating: 'per product they rate after pickup',
  referral: 'when a friend uses their code and that order is completed'
};
const newId = () => Math.random().toString(36).slice(2, 10);
// What a referral pays: × what the friend's order earns, or a set number; and what the friend gets off.
const REFERRAL = { basis: 'times', firstOrderOnly: true, friendType: '', friendValue: '10' };
const blankEarn = (type = 'spend') => ({ id: newId(), type, amount: type === 'spend' ? '1' : '10', minSubtotal: '', category: '', productId: '', size: '', maxPerOrder: '', ...(type === 'referral' ? { ...REFERRAL, amount: '3' } : {}) });
const blankLevel = () => ({ id: newId(), cost: '100', label: '', auto: true, reward: { kind: 'credit', amount: '5', expiresDays: '60', benefit: { target: 'order', type: 'percent', value: '10', category: '', productId: '', flavor: '', size: '' } } });
const blankPlan = () => ({
  name: '',
  description: '',
  active: true,
  startsAt: '',
  endsAt: '',
  unit: 'points',
  audience: 'everyone',
  tags: '',
  earn: [blankEarn('spend')],
  multipliers: [],
  levels: [blankLevel()],
  expireAfterDays: ''
});

// Ready-made starting points.
const TEMPLATES = [
  {
    id: 'points',
    label: 'Points per dollar',
    plan: () => ({ ...blankPlan(), name: 'Steel Barrel Rewards', description: 'Earn points on every order and turn them into store credit.', earn: [blankEarn('spend'), { ...blankEarn('rating'), amount: '5', maxPerOrder: '3' }], levels: [{ ...blankLevel(), cost: '100', reward: { ...blankLevel().reward, kind: 'credit', amount: '5' } }] })
  },
  {
    id: 'punch',
    label: 'Pint punch card',
    plan: () => ({
      ...blankPlan(),
      name: 'Pint Club',
      unit: 'stamps',
      description: 'Buy 9 pints, the 10th is on us.',
      earn: [{ ...blankEarn('item'), amount: '1', productId: 'take-home', size: 'Pint' }],
      levels: [{ ...blankLevel(), cost: '9', reward: { kind: 'code', amount: '', expiresDays: '90', benefit: { target: 'item', type: 'percent', value: '100', productId: 'take-home', size: 'Pint', flavor: '', category: '' } } }]
    })
  },
  {
    id: 'referral',
    label: 'Refer a friend',
    plan: () => ({ ...blankPlan(), name: 'Refer a Friend', description: 'Earn points on every order, and 3× the points on a friend’s first order when they use your code.', earn: [blankEarn('spend'), { ...blankEarn('referral'), friendType: 'percent', friendValue: '10' }] })
  },
  {
    id: 'raters',
    label: 'Rate and earn',
    plan: () => ({ ...blankPlan(), name: 'Flavor Critics', description: 'Rate what you tried and earn toward a free treat.', earn: [{ ...blankEarn('rating'), amount: '10', maxPerOrder: '5' }], levels: [{ ...blankLevel(), cost: '50', auto: false, reward: { kind: 'code', amount: '', expiresDays: '60', benefit: { target: 'order', type: 'amount', value: '5', category: '', productId: '', flavor: '', size: '' } } }] })
  }
];

// Plan from the server → form fields (strings for inputs).
function toForm(plan) {
  const s = (value) => (value === undefined || value === null || value === 0 ? '' : String(value));
  return {
    ...blankPlan(),
    ...plan,
    tags: (plan.tags || []).join(', '),
    expireAfterDays: s(plan.expireAfterDays),
    earn: (plan.earn || []).map((rule) => ({ ...blankEarn(rule.type), ...rule, amount: String(rule.amount), minSubtotal: s(rule.minSubtotal), maxPerOrder: s(rule.maxPerOrder), category: rule.category || '', productId: rule.productId || '', size: rule.size || '', ...(rule.type === 'referral' ? { friendType: rule.friend?.type || '', friendValue: s(rule.friend?.value) || '10' } : {}) })),
    multipliers: (plan.multipliers || []).map((entry) => ({ ...entry, factor: String(entry.factor) })),
    levels: (plan.levels || []).map((level) => ({
      id: level.id,
      cost: String(level.cost),
      label: level.label || '',
      auto: level.auto !== false,
      reward: {
        kind: level.reward.kind,
        amount: s(level.reward.amount),
        expiresDays: s(level.reward.expiresDays),
        benefit: { ...blankLevel().reward.benefit, ...(level.reward.benefit || {}), value: String(level.reward.benefit?.value ?? '') }
      }
    }))
  };
}

// Form → what the server expects.
function toBody(form) {
  return {
    ...form,
    tags: String(form.tags || '').split(',').map((tag) => tag.trim()).filter(Boolean),
    expireAfterDays: Number(form.expireAfterDays) || 0,
    earn: form.earn.map((rule) => ({
      id: rule.id,
      type: rule.type,
      amount: Number(rule.amount),
      minSubtotal: Number(rule.minSubtotal) || 0,
      maxPerOrder: Number(rule.maxPerOrder) || 0,
      ...(rule.type === 'referral' ? { basis: rule.basis, firstOrderOnly: rule.firstOrderOnly, friend: rule.friendType ? { type: rule.friendType, value: Number(rule.friendValue) } : null } : {}),
      ...(rule.type === 'item' ? (rule.category ? { category: rule.category } : { productId: rule.productId, size: rule.size }) : {})
    })),
    multipliers: form.multipliers.map((entry) => ({ id: entry.id, days: entry.days, factor: Number(entry.factor) })),
    levels: form.levels.map((level) => ({
      id: level.id,
      cost: Number(level.cost),
      label: level.label,
      auto: level.auto,
      reward: level.reward.kind === 'credit'
        ? { kind: 'credit', amount: Number(level.reward.amount) }
        : { kind: 'code', expiresDays: Number(level.reward.expiresDays) || 0, benefit: cleanBenefit(level.reward.benefit) }
    }))
  };
}
function cleanBenefit(benefit) {
  const clean = { target: benefit.target, type: benefit.type, value: Number(benefit.value) };
  if (benefit.target === 'category') clean.category = benefit.category;
  if (benefit.target === 'item') {
    clean.productId = benefit.productId;
    if (benefit.flavor) clean.flavor = benefit.flavor;
    if (benefit.size) clean.size = benefit.size;
  }
  return clean;
}

function planStatus(plan) {
  const today = new Date().toISOString().slice(0, 10);
  if (!plan.active) return { label: 'Off', pill: 'admin-pill-cancelled' };
  if (plan.startsAt && today < plan.startsAt) return { label: `Starts ${plan.startsAt}`, pill: 'admin-pill-pending' };
  if (plan.endsAt && today > plan.endsAt) return { label: 'Ended', pill: 'admin-pill-cancelled' };
  return { label: 'Running', pill: 'admin-pill-completed' };
}

function RewardsPanel({ request }) {
  const [plans, setPlans] = useState([]);
  const [stats, setStats] = useState({});
  const [options, setOptions] = useState({ earnTypes: [], categories: [], products: [] });
  const [form, setForm] = useState(null);
  const [editingId, setEditingId] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const sizeNames = useTakeHomeSizeNames();

  const load = useCallback(async () => {
    try {
      const payload = await request('/rewards');
      setPlans(payload.plans || []);
      setStats(payload.stats || {});
      setOptions(payload.options || { earnTypes: [], categories: [], products: [] });
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);
  useEffect(() => {
    load();
  }, [load]);

  const open = (plan) => {
    setError('');
    setNote('');
    setEditingId(plan?._id || '');
    setForm(plan ? toForm(plan) : blankPlan());
  };
  const close = () => {
    setForm(null);
    setEditingId('');
    setError('');
  };
  const set = (name, value) => setForm((current) => ({ ...current, [name]: value }));
  const setIn = (list, index, changes) => setForm((current) => ({ ...current, [list]: current[list].map((entry, i) => (i === index ? { ...entry, ...changes } : entry)) }));
  const remove = (list, index) => setForm((current) => ({ ...current, [list]: current[list].filter((_, i) => i !== index) }));
  const setReward = (index, changes) => setForm((current) => ({ ...current, levels: current.levels.map((level, i) => (i === index ? { ...level, reward: { ...level.reward, ...changes } } : level)) }));
  const setBenefit = (index, changes) => setForm((current) => ({ ...current, levels: current.levels.map((level, i) => (i === index ? { ...level, reward: { ...level.reward, benefit: { ...level.reward.benefit, ...changes } } } : level)) }));

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const body = toBody(form);
      const payload = editingId ? await request(`/rewards/${editingId}`, { method: 'PUT', body }) : await request('/rewards', { method: 'POST', body });
      setNote(`Saved ${payload.plan.name}.`);
      setEditingId(payload.plan._id);
      setForm(toForm(payload.plan));
      load();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  const removePlan = async () => {
    if (!window.confirm(`Remove ${form.name}? Plans that already have points are switched off instead, so customers' history stays.`)) return;
    try {
      const result = await request(`/rewards/${editingId}`, { method: 'DELETE' });
      setNote(result.archived ? `${form.name} is switched off (customers already have points in it).` : `${form.name} removed.`);
      close();
      load();
    } catch (removeError) {
      setError(removeError.message);
    }
  };

  const unit = form?.unit || 'points';

  return (
    <div className={`admin-split${form || error ? '' : ' is-single'}`}>
      <div className="admin-card admin-split-list">
        <div className="admin-panel-head">
          <h2>Rewards</h2>
          <button type="button" className="admin-button admin-button-primary" onClick={() => open(null)}>
            + New plan
          </button>
        </div>
        <p className="admin-muted">Several plans can run at once. Points are added when an order is completed and taken back if it's cancelled.</p>
        {!plans.length ? (
          <div className="rewards-templates">
            <p className="admin-muted">Start from one of these, or build your own:</p>
            {TEMPLATES.map((template) => (
              <button key={template.id} type="button" className="admin-button" onClick={() => { setEditingId(''); setForm(template.plan()); }}>
                {template.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="admin-rows">
          {plans.map((plan) => {
            const status = planStatus(plan);
            const numbers = stats[plan._id] || {};
            return (
              <button key={plan._id} type="button" className={`admin-row${plan._id === editingId ? ' is-selected' : ''}${plan.active ? '' : ' is-muted'}`} onClick={() => open(plan)}>
                <span className="admin-row-main">
                  <strong>{plan.name}</strong>
                  <span>{plan.levels.map((level) => `${level.cost} ${plan.unit} → ${level.title}`).join(' · ')}</span>
                  <span>{numbers.members || 0} customer{numbers.members === 1 ? '' : 's'} · {numbers.rewards || 0} reward{numbers.rewards === 1 ? '' : 's'} given</span>
                </span>
                <span className="admin-row-side">
                  <span className={`admin-pill ${status.pill}`}>{status.label}</span>
                </span>
              </button>
            );
          })}
        </div>
        {plans.length ? (
          <div className="rewards-templates">
            <span className="admin-muted">Start another from:</span>
            {TEMPLATES.map((template) => (
              <button key={template.id} type="button" className="admin-link-button" onClick={() => { setEditingId(''); setForm(template.plan()); }}>
                {template.label}
              </button>
            ))}
          </div>
        ) : null}
        {note && !form ? <p className="admin-success">{note}</p> : null}
      </div>

      <div className="admin-card admin-split-detail">
        <PaneDivider name="rewards" />
        {!form ? null : (
          <form className="admin-form-card rewards-form" onSubmit={save}>
            <div className="admin-panel-head">
              <h2>{editingId ? form.name || 'Plan' : 'New rewards plan'}</h2>
              <button type="button" className="admin-link-button" onClick={close}>
                Close
              </button>
            </div>

            <fieldset>
              <legend>Plan</legend>
              <label>
                Name
                <input value={form.name} onChange={(event) => set('name', event.target.value)} placeholder="Steel Barrel Rewards" required />
              </label>
              <label>
                What customers see
                <textarea rows={2} value={form.description} onChange={(event) => set('description', event.target.value)} placeholder="Earn points on every order and turn them into store credit." />
              </label>
              <div className="admin-field-row">
                <label>
                  Call them
                  <select value={form.unit} onChange={(event) => set('unit', event.target.value)}>
                    <option value="points">Points</option>
                    <option value="stamps">Stamps</option>
                    <option value="scoops">Scoops</option>
                  </select>
                </label>
                <label>
                  Starts
                  <input type="date" value={form.startsAt} onChange={(event) => set('startsAt', event.target.value)} />
                </label>
                <label>
                  Ends
                  <input type="date" value={form.endsAt} onChange={(event) => set('endsAt', event.target.value)} />
                </label>
              </div>
              <div className="admin-field-row">
                <label>
                  Who's in it
                  <select value={form.audience} onChange={(event) => set('audience', event.target.value)}>
                    <option value="everyone">Everyone who orders</option>
                    <option value="tagged">Customers with a tag</option>
                  </select>
                </label>
                {form.audience === 'tagged' ? (
                  <label>
                    Tags (any of them)
                    <input value={form.tags} onChange={(event) => set('tags', event.target.value)} placeholder="VIP, Staff family" />
                  </label>
                ) : null}
                <label>
                  {unit[0].toUpperCase() + unit.slice(1)} expire after
                  <span className="rewards-suffix">
                    <input type="number" min="0" value={form.expireAfterDays} onChange={(event) => set('expireAfterDays', event.target.value)} placeholder="Never" />
                    days without earning
                  </span>
                </label>
              </div>
              <label className="admin-inline-check">
                <input type="checkbox" checked={form.active} onChange={(event) => set('active', event.target.checked)} /> Plan is on
              </label>
            </fieldset>

            <fieldset>
              <legend>Ways to earn</legend>
              {form.earn.map((rule, index) => (
                <div className="rewards-line" key={rule.id}>
                  <label className="rewards-amount">
                    {rule.type === 'referral' && rule.basis === 'times' ? 'Times' : unit}
                    <input type="number" min="0" step="any" value={rule.amount} onChange={(event) => setIn('earn', index, { amount: event.target.value })} required />
                  </label>
                  <label className="rewards-grow">
                    For
                    <select value={rule.type} onChange={(event) => setIn('earn', index, { type: event.target.value, ...(event.target.value === 'referral' ? { ...REFERRAL, amount: '3' } : {}) })}>
                      {options.earnTypes.filter((type) => type.id !== 'referral' || rule.type === 'referral' || !form.earn.some((entry) => entry.type === 'referral')).map((type) => (
                        <option key={type.id} value={type.id}>{type.label.replace(/^Points /, '').replace(/^Bonus /, 'A bonus ')}</option>
                      ))}
                    </select>
                    <span className="admin-muted">{EARN_HELP[rule.type]}</span>
                  </label>
                  {['spend', 'order', 'referral'].includes(rule.type) ? (
                    <label className="rewards-amount">
                      Min. order $
                      <input type="number" min="0" step="any" value={rule.minSubtotal} onChange={(event) => setIn('earn', index, { minSubtotal: event.target.value })} placeholder="Any" />
                    </label>
                  ) : null}
                  {rule.type === 'referral' ? (
                    <>
                      <label>
                        They earn
                        <select value={rule.basis} onChange={(event) => setIn('earn', index, { basis: event.target.value, amount: event.target.value === 'times' ? '3' : '50' })}>
                          <option value="times">Times the {unit} the friend’s order earns</option>
                          <option value="flat">A set number of {unit}</option>
                        </select>
                      </label>
                      <label>
                        The friend gets
                        <select value={rule.friendType} onChange={(event) => setIn('earn', index, { friendType: event.target.value })}>
                          <option value="">Nothing extra</option>
                          <option value="percent">Percent off their order</option>
                          <option value="amount">Dollars off their order</option>
                        </select>
                      </label>
                      {rule.friendType ? (
                        <label className="rewards-amount">
                          {rule.friendType === 'percent' ? '% off' : '$ off'}
                          <input type="number" min="0.01" step="any" max={rule.friendType === 'percent' ? 100 : undefined} value={rule.friendValue} onChange={(event) => setIn('earn', index, { friendValue: event.target.value })} required />
                        </label>
                      ) : null}
                      <label className="admin-inline-check">
                        <input type="checkbox" checked={rule.firstOrderOnly} onChange={(event) => setIn('earn', index, { firstOrderOnly: event.target.checked })} /> Only on the friend’s first order
                      </label>
                    </>
                  ) : null}
                  {rule.type === 'rating' ? (
                    <label className="rewards-amount">
                      Max per order
                      <input type="number" min="0" value={rule.maxPerOrder} onChange={(event) => setIn('earn', index, { maxPerOrder: event.target.value })} placeholder="No limit" />
                    </label>
                  ) : null}
                  {rule.type === 'item' ? (
                    <>
                      <label>
                        Items
                        <select
                          value={rule.category ? `category:${rule.category}` : rule.productId ? `product:${rule.productId}` : ''}
                          onChange={(event) => {
                            const [kind, id] = event.target.value.split(':');
                            setIn('earn', index, kind === 'category' ? { category: id, productId: '', size: '' } : { productId: id || '', category: '' });
                          }}
                          required
                        >
                          <option value="">Choose…</option>
                          <optgroup label="One item">
                            {options.products.map((product) => <option key={product.id} value={`product:${product.id}`}>{product.label}</option>)}
                          </optgroup>
                          <optgroup label="A type of item">
                            {options.categories.map((category) => <option key={category.id} value={`category:${category.id}`}>{category.label}</option>)}
                          </optgroup>
                        </select>
                      </label>
                      {rule.productId === 'take-home' ? (
                        <label>
                          Size
                          <select value={rule.size} onChange={(event) => setIn('earn', index, { size: event.target.value })}>
                            <option value="">Any size</option>
                            {sizeNames.map((size) => <option key={size} value={size}>{size}</option>)}
                          </select>
                        </label>
                      ) : null}
                    </>
                  ) : null}
                  {form.earn.length > 1 ? (
                    <button type="button" className="admin-link-button" onClick={() => remove('earn', index)}>Remove</button>
                  ) : null}
                </div>
              ))}
              <button type="button" className="admin-link-button" onClick={() => set('earn', [...form.earn, blankEarn('order')])}>
                + Add a way to earn
              </button>

              <h4 className="rewards-subhead">Bonus days</h4>
              {form.multipliers.map((entry, index) => (
                <div className="rewards-line" key={entry.id}>
                  <label className="rewards-amount">
                    Times
                    <input type="number" min="1.1" max="10" step="0.1" value={entry.factor} onChange={(event) => setIn('multipliers', index, { factor: event.target.value })} />
                  </label>
                  <div className="rewards-days" role="group" aria-label="Days">
                    {DAY_NAMES.map((day, dayIndex) => (
                      <label key={day} className={`rewards-day${entry.days.includes(dayIndex) ? ' is-on' : ''}`}>
                        <input
                          type="checkbox"
                          checked={entry.days.includes(dayIndex)}
                          onChange={(event) => setIn('multipliers', index, { days: event.target.checked ? [...entry.days, dayIndex].sort() : entry.days.filter((d) => d !== dayIndex) })}
                        />
                        {day}
                      </label>
                    ))}
                  </div>
                  <button type="button" className="admin-link-button" onClick={() => remove('multipliers', index)}>Remove</button>
                </div>
              ))}
              <button type="button" className="admin-link-button" onClick={() => set('multipliers', [...form.multipliers, { id: newId(), days: [2], factor: '2' }])}>
                + Add a bonus day (e.g. double {unit} on Tuesdays)
              </button>
            </fieldset>

            <fieldset>
              <legend>Rewards</legend>
              {form.levels.map((level, index) => (
                <div className="rewards-level" key={level.id}>
                  <div className="rewards-line">
                    <label className="rewards-amount">
                      At {unit}
                      <input type="number" min="1" value={level.cost} onChange={(event) => setIn('levels', index, { cost: event.target.value })} required />
                    </label>
                    <label>
                      They get
                      <select value={level.reward.kind} onChange={(event) => setReward(index, { kind: event.target.value })}>
                        <option value="credit">Store credit</option>
                        <option value="code">A discount or free item (one-use code)</option>
                      </select>
                    </label>
                    {level.reward.kind === 'credit' ? (
                      <label className="rewards-amount">
                        Amount $
                        <input type="number" min="0.01" step="0.01" value={level.reward.amount} onChange={(event) => setReward(index, { amount: event.target.value })} required />
                      </label>
                    ) : (
                      <label className="rewards-amount">
                        Code lasts
                        <span className="rewards-suffix">
                          <input type="number" min="0" value={level.reward.expiresDays} onChange={(event) => setReward(index, { expiresDays: event.target.value })} placeholder="Forever" />
                          days
                        </span>
                      </label>
                    )}
                    {form.levels.length > 1 ? (
                      <button type="button" className="admin-link-button" onClick={() => remove('levels', index)}>Remove</button>
                    ) : null}
                  </div>
                  {level.reward.kind === 'code' ? (
                    <div className="rewards-line">
                      <label>
                        Off
                        <select
                          value={level.reward.benefit.target === 'item' && level.reward.benefit.type === 'percent' && Number(level.reward.benefit.value) >= 100 ? 'free' : level.reward.benefit.target}
                          onChange={(event) => setBenefit(index, event.target.value === 'free' ? { target: 'item', type: 'percent', value: '100', productId: level.reward.benefit.productId || 'take-home' } : { target: event.target.value, value: level.reward.benefit.target === 'item' && Number(level.reward.benefit.value) >= 100 ? '10' : level.reward.benefit.value })}
                        >
                          <option value="free">A free item</option>
                          <option value="order">The whole order</option>
                          <option value="category">A type of item</option>
                          <option value="item">One item</option>
                          <option value="delivery">Delivery</option>
                        </select>
                      </label>
                      {level.reward.benefit.target === 'category' ? (
                        <label>
                          Type
                          <select value={level.reward.benefit.category} onChange={(event) => setBenefit(index, { category: event.target.value })} required>
                            <option value="">Choose…</option>
                            {options.categories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}
                          </select>
                        </label>
                      ) : null}
                      {level.reward.benefit.target === 'item' ? (
                        <>
                          <label>
                            Item
                            <select value={level.reward.benefit.productId} onChange={(event) => setBenefit(index, { productId: event.target.value })} required>
                              <option value="">Choose…</option>
                              {options.products.map((product) => <option key={product.id} value={product.id}>{product.label}</option>)}
                            </select>
                          </label>
                          {level.reward.benefit.productId === 'take-home' ? (
                            <>
                              <label>
                                Size
                                <select value={level.reward.benefit.size} onChange={(event) => setBenefit(index, { size: event.target.value })}>
                                  <option value="">Any size</option>
                                  {sizeNames.map((size) => <option key={size} value={size}>{size}</option>)}
                                </select>
                              </label>
                              <label>
                                Flavor
                                <select value={level.reward.benefit.flavor} onChange={(event) => setBenefit(index, { flavor: event.target.value })}>
                                  <option value="">Any flavor</option>
                                  {takeHomeFlavorNames.map((name) => <option key={name} value={name}>{name}</option>)}
                                </select>
                              </label>
                            </>
                          ) : null}
                        </>
                      ) : null}
                      {!(level.reward.benefit.target === 'item' && level.reward.benefit.type === 'percent' && Number(level.reward.benefit.value) >= 100) ? (
                        <>
                          <label>
                            How much
                            <select value={level.reward.benefit.type} onChange={(event) => setBenefit(index, { type: event.target.value })}>
                              <option value="percent">Percent off</option>
                              <option value="amount">Dollars off</option>
                            </select>
                          </label>
                          <label className="rewards-amount">
                            {level.reward.benefit.type === 'percent' ? '%' : '$'}
                            <input type="number" min="0.01" step="any" max={level.reward.benefit.type === 'percent' ? 100 : undefined} value={level.reward.benefit.value} onChange={(event) => setBenefit(index, { value: event.target.value })} required />
                          </label>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="rewards-line">
                    <label className="admin-inline-check">
                      <input type="checkbox" checked={level.auto} onChange={(event) => setIn('levels', index, { auto: event.target.checked })} />
                      Give it automatically when they reach it
                    </label>
                    <span className="admin-muted">{level.auto ? 'Their points are used and the reward appears on their account.' : 'They choose when to use it from their account.'}</span>
                  </div>
                  <label>
                    Name shown to customers (optional)
                    <input value={level.label} onChange={(event) => setIn('levels', index, { label: event.target.value })} placeholder="Free pint" />
                  </label>
                </div>
              ))}
              <button type="button" className="admin-link-button" onClick={() => set('levels', [...form.levels, { ...blankLevel(), cost: String((Number(form.levels.at(-1)?.cost) || 100) * 2) }])}>
                + Add a reward level
              </button>
            </fieldset>

            <div className="admin-actions">
              <button type="submit" className="admin-button admin-button-primary" disabled={saving}>
                {saving ? 'Saving…' : editingId ? 'Save plan' : 'Create plan'}
              </button>
              {editingId ? (
                <button type="button" className="admin-link-button" onClick={removePlan}>
                  Remove plan
                </button>
              ) : null}
            </div>
            {note ? <p className="admin-success">{note}</p> : null}
          </form>
        )}
        {error ? <p className="account-error">{error}</p> : null}
      </div>
    </div>
  );
}

export default RewardsPanel;
