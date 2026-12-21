import React, { useCallback, useEffect, useMemo, useState } from 'react';
import PaneDivider from './PaneDivider';

// Subscriptions: plans (billed by Stripe) and the customers on them.
const money = (value) => `$${Number(value || 0).toFixed(2)}`;
const shortDate = (value) => (value ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const every = (item) => `every ${item.intervalCount > 1 ? `${item.intervalCount} ${item.interval}s` : item.interval}`;
const fullName = (item) => `${item.firstName || ''} ${item.lastName || ''}`.trim() || item.email;
const PILL = { active: 'admin-pill-ready', pending: '', past_due: 'admin-pill-cancelled', paused: '', canceled: 'admin-pill-cancelled' };
const EMPTY_PLAN = { name: '', price: '', interval: 'month', intervalCount: 1, description: '', includes: '', fulfillment: 'pickup', createOrders: true };
const EMPTY_SUB = { planId: '', firstName: '', lastName: '', email: '', phone: '', address: '', fulfillment: 'pickup', notes: '' };

export default function SubscriptionsPanel({ request, onCompose, onOpenOrder }) {
  const [data, setData] = useState({ subscriptions: [], plans: [], statuses: [], stripeConnected: false, webhookConnected: false });
  const [view, setView] = useState('subscribers');
  const [filter, setFilter] = useState('current');
  const [selectedId, setSelectedId] = useState('');
  const [planForm, setPlanForm] = useState(null);
  const [subForm, setSubForm] = useState(null);
  const [matches, setMatches] = useState([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await request('/subscriptions'));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const plans = data.plans || [];
  const activePlans = plans.filter((plan) => plan.active);
  const visible = useMemo(() => {
    const list = data.subscriptions || [];
    if (filter === 'current') return list.filter((sub) => sub.status !== 'canceled');
    if (filter === 'all') return list;
    return list.filter((sub) => sub.status === filter);
  }, [data.subscriptions, filter]);
  const selected = (data.subscriptions || []).find((sub) => sub._id === selectedId);
  const counts = useMemo(() => {
    const result = {};
    (data.subscriptions || []).forEach((sub) => {
      result[sub.status] = (result[sub.status] || 0) + 1;
    });
    return result;
  }, [data.subscriptions]);
  const monthly = (data.subscriptions || [])
    .filter((sub) => sub.status === 'active')
    .reduce((sum, sub) => {
      const perMonth = { week: 52 / 12, month: 1, year: 1 / 12 }[sub.interval] || 1;
      return sum + (sub.priceCents / 100) * (perMonth / (sub.intervalCount || 1));
    }, 0);

  const run = async (fn, message) => {
    setError('');
    setNote('');
    setBusy(true);
    try {
      await fn();
      await load();
      if (message) setNote(message);
    } catch (runError) {
      setError(runError.message);
    } finally {
      setBusy(false);
    }
  };

  // ---- Plans ----
  const savePlan = (event) => {
    event.preventDefault();
    const { _id, ...body } = planForm;
    run(async () => {
      if (_id) await request(`/subscription-plans/${_id}`, { method: 'PATCH', body });
      else await request('/subscription-plans', { method: 'POST', body });
      setPlanForm(null);
    }, _id ? 'Plan saved. Existing subscribers keep their current price.' : 'Plan added.');
  };

  // ---- Subscribers ----
  useEffect(() => {
    const query = subForm ? `${subForm.firstName} ${subForm.lastName}`.trim() || subForm.email : '';
    if (!subForm || subForm.picked || query.length < 2) {
      setMatches([]);
      return undefined;
    }
    const timer = setTimeout(async () => {
      try {
        setMatches((await request(`/orders/customer-search?q=${encodeURIComponent(query)}`)).customers || []);
      } catch {
        setMatches([]);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [subForm, request]);

  const sendSignupLink = (sub, payload) => {
    onCompose({
      onSent: load,
      title: 'Send subscription signup link',
      to: { name: fullName(sub), email: sub.email, phone: sub.phone },
      subject: payload.message.subject,
      body: payload.message.body,
      link: payload.link,
      kind: 'subscription-link'
    });
  };

  const addSubscriber = (event) => {
    event.preventDefault();
    const { picked, ...body } = subForm;
    run(async () => {
      const payload = await request('/subscriptions', { method: 'POST', body });
      setSubForm(null);
      setSelectedId(payload.subscription._id);
      sendSignupLink(payload.subscription, payload);
    }, 'Subscriber added. Send them the signup link to enter their card.');
  };

  const act = (action, message, body) => run(() => request(`/subscriptions/${selected._id}/${action}`, { method: 'POST', body }), message);
  const linkFor = (kind, title) =>
    run(async () => {
      const payload = await request(`/subscriptions/${selected._id}/${kind}`, { method: 'POST' });
      onCompose({ onSent: load, title, to: { name: fullName(selected), email: selected.email, phone: selected.phone }, subject: payload.message.subject, body: payload.message.body, link: payload.link, kind: 'subscription-link' });
    });

  const filters = [
    { id: 'current', label: 'Current' },
    ...(data.statuses || []).map((status) => ({ id: status.value, label: status.label })),
    { id: 'all', label: 'All' }
  ];

  return (
    <div className="subs">
      {!data.stripeConnected ? (
        <p className="admin-warning">
          Stripe isn't connected, so plans save here but nobody can be charged yet. Add <code>STRIPE_SECRET_KEY</code> to the server settings, then click "Sync to Stripe" on each plan.
        </p>
      ) : !data.webhookConnected ? (
        <p className="admin-muted subs-banner">
          Stripe is connected. Renewals and failed payments update when you click "Refresh from Stripe". To have them update on their own, add a Stripe webhook and set <code>STRIPE_WEBHOOK_SECRET</code>.
        </p>
      ) : null}
      {error ? <p className="admin-error">{error}</p> : null}
      {note ? <p className="admin-success">{note}</p> : null}

      <div className="admin-panel-head">
        <div className="subs-switch" role="tablist">
          <button type="button" className={view === 'subscribers' ? 'is-active' : ''} onClick={() => setView('subscribers')}>
            Subscribers
          </button>
          <button type="button" className={view === 'plans' ? 'is-active' : ''} onClick={() => setView('plans')}>
            Plans
          </button>
        </div>
        <span className="admin-muted">
          {counts.active || 0} active · {money(monthly)} a month
          {counts.past_due ? ` · ${counts.past_due} payment failed` : ''}
        </span>
      </div>

      {view === 'plans' ? (
        <div className="admin-card">
          <div className="admin-panel-head">
            <h2>Plans</h2>
            <button type="button" className="admin-button admin-button-primary" onClick={() => setPlanForm(planForm ? null : { ...EMPTY_PLAN })}>
              {planForm && !planForm._id ? 'Cancel' : '+ New plan'}
            </button>
          </div>
          {planForm ? (
            <form className="admin-form-card subs-form" onSubmit={savePlan}>
              <div className="admin-field-row">
                <label>
                  Plan name
                  <input value={planForm.name} onChange={(event) => setPlanForm({ ...planForm, name: event.target.value })} placeholder="Pint of the Month" required />
                </label>
                <label>
                  Price
                  <input type="number" min="0.5" step="0.01" value={planForm.price} onChange={(event) => setPlanForm({ ...planForm, price: event.target.value })} required />
                </label>
              </div>
              <div className="admin-field-row">
                <label>
                  Bills every
                  <span className="subs-every">
                    <input type="number" min="1" max="12" value={planForm.intervalCount} onChange={(event) => setPlanForm({ ...planForm, intervalCount: event.target.value })} />
                    <select value={planForm.interval} onChange={(event) => setPlanForm({ ...planForm, interval: event.target.value })}>
                      <option value="week">week(s)</option>
                      <option value="month">month(s)</option>
                      <option value="year">year(s)</option>
                    </select>
                  </span>
                </label>
                <label>
                  Customers get it by
                  <select value={planForm.fulfillment} onChange={(event) => setPlanForm({ ...planForm, fulfillment: event.target.value })}>
                    <option value="pickup">Pickup</option>
                    <option value="delivery">Delivery</option>
                    <option value="either">Their choice</option>
                  </select>
                </label>
              </div>
              <label>
                What's included
                <input value={planForm.includes} onChange={(event) => setPlanForm({ ...planForm, includes: event.target.value })} placeholder="3 pints of the month's flavors" />
              </label>
              <label>
                Description (shown on the signup page)
                <textarea rows={2} value={planForm.description} onChange={(event) => setPlanForm({ ...planForm, description: event.target.value })} />
              </label>
              <label className="admin-inline-check">
                <input type="checkbox" checked={planForm.createOrders} onChange={(event) => setPlanForm({ ...planForm, createOrders: event.target.checked })} /> Make an order in Orders each time it's paid
              </label>
              {planForm._id ? (
                <label className="admin-inline-check">
                  <input type="checkbox" checked={planForm.active} onChange={(event) => setPlanForm({ ...planForm, active: event.target.checked })} /> Offered (untick to stop new signups; current subscribers keep it)
                </label>
              ) : null}
              <div className="admin-actions">
                <button type="submit" className="button button-primary" disabled={busy}>
                  {planForm._id ? 'Save plan' : 'Add plan'}
                </button>
                <button type="button" className="admin-button" onClick={() => setPlanForm(null)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : null}
          {plans.length ? (
            <table className="admin-table subs-table">
              <thead>
                <tr>
                  <th>Plan</th>
                  <th>Price</th>
                  <th>Subscribers</th>
                  <th>Stripe</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {plans.map((plan) => (
                  <tr key={plan._id} className={plan.active ? '' : 'is-muted'}>
                    <td>
                      <strong>{plan.name}</strong>
                      {plan.active ? '' : ' (not offered)'}
                      {plan.includes ? <span className="admin-muted"> · {plan.includes}</span> : null}
                    </td>
                    <td>
                      {money(plan.price)} {every(plan)}
                    </td>
                    <td>{plan.activeCount}</td>
                    <td className={String(plan.stripeSync || '').startsWith('Error') ? 'admin-error-text' : ''}>{plan.stripeSync || 'Not synced'}</td>
                    <td className="subs-row-actions">
                      <button type="button" className="admin-link-button" onClick={() => setPlanForm({ ...EMPTY_PLAN, ...plan, price: plan.price })}>
                        Edit
                      </button>
                      {data.stripeConnected && plan.stripeSync !== 'Synced' ? (
                        <button type="button" className="admin-link-button" onClick={() => run(() => request(`/subscription-plans/${plan._id}/sync`, { method: 'POST' }), 'Plan synced to Stripe.')}>
                          Sync to Stripe
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="admin-muted">No plans yet. Add one, such as "Pint of the Month", then add subscribers to it.</p>
          )}
        </div>
      ) : (
        <div className={`admin-split${!selected ? ' is-single' : ''}`}>
          <div className="admin-card admin-split-list">
            <div className="admin-panel-head">
              <h2>Subscribers</h2>
              <button type="button" className="admin-button admin-button-primary" onClick={() => setSubForm(subForm ? null : { ...EMPTY_SUB, planId: activePlans[0]?._id || '' })} disabled={!activePlans.length}>
                {subForm ? 'Cancel' : '+ Add subscriber'}
              </button>
            </div>
            {!activePlans.length ? <p className="admin-muted">Add a plan first (Plans above).</p> : null}
            <div className="subs-filters">
              {filters.map((item) => (
                <button key={item.id} type="button" className={filter === item.id ? 'is-active' : ''} onClick={() => setFilter(item.id)}>
                  {item.label}
                  {counts[item.id] ? ` ${counts[item.id]}` : ''}
                </button>
              ))}
            </div>
            {subForm ? (
              <form className="admin-form-card subs-form" onSubmit={addSubscriber}>
                <label>
                  Plan
                  <select value={subForm.planId} onChange={(event) => setSubForm({ ...subForm, planId: event.target.value })} required>
                    {activePlans.map((plan) => (
                      <option key={plan._id} value={plan._id}>
                        {plan.name}: {money(plan.price)} {every(plan)}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="admin-muted">Type a name or email; past customers show up to pick from.</p>
                <div className="admin-field-row">
                  <label>
                    First name
                    <input value={subForm.firstName} autoComplete="off" onChange={(event) => setSubForm({ ...subForm, firstName: event.target.value, picked: false })} required />
                  </label>
                  <label>
                    Last name
                    <input value={subForm.lastName} autoComplete="off" onChange={(event) => setSubForm({ ...subForm, lastName: event.target.value, picked: false })} />
                  </label>
                </div>
                <label>
                  Email (Stripe sends receipts here)
                  <input type="email" value={subForm.email} autoComplete="off" onChange={(event) => setSubForm({ ...subForm, email: event.target.value, picked: false })} required />
                </label>
                {matches.length ? (
                  <div className="new-order-matches">
                    {matches.map((match) => (
                      <button
                        key={match.key}
                        type="button"
                        onClick={() => {
                          setSubForm({ ...subForm, firstName: match.firstName, lastName: match.lastName, email: match.email, phone: match.phone, address: match.address || subForm.address, picked: true });
                          setMatches([]);
                        }}
                      >
                        <strong>{fullName(match)}</strong>
                        <span>{[match.phone, match.email].filter(Boolean).join(' · ')}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
                <label>
                  Phone
                  <input type="tel" value={subForm.phone} onChange={(event) => setSubForm({ ...subForm, phone: event.target.value })} />
                </label>
                {plans.find((plan) => plan._id === subForm.planId)?.fulfillment === 'either' ? (
                  <label>
                    Gets it by
                    <select value={subForm.fulfillment} onChange={(event) => setSubForm({ ...subForm, fulfillment: event.target.value })}>
                      <option value="pickup">Pickup</option>
                      <option value="delivery">Delivery</option>
                    </select>
                  </label>
                ) : null}
                {plans.find((plan) => plan._id === subForm.planId)?.fulfillment !== 'pickup' ? (
                  <label>
                    Delivery address
                    <input value={subForm.address} onChange={(event) => setSubForm({ ...subForm, address: event.target.value })} />
                  </label>
                ) : null}
                <button type="submit" className="button button-primary" disabled={busy}>
                  Add and send signup link
                </button>
              </form>
            ) : null}
            <div className="admin-rows">
              {visible.map((sub) => (
                <button key={sub._id} type="button" className={`admin-row${sub._id === selectedId ? ' is-selected' : ''}`} onClick={() => setSelectedId(sub._id)}>
                  <span className="admin-row-main">
                    <strong>{fullName(sub)}</strong>
                    <span>{sub.planName}</span>
                  </span>
                  <span className="admin-row-side">
                    <span className={`admin-pill ${PILL[sub.status] || ''}`}>{sub.cancelAtPeriodEnd && sub.status !== 'canceled' ? 'Ending' : sub.statusLabel}</span>
                    <span>{sub.currentPeriodEnd && sub.status !== 'canceled' ? `Renews ${shortDate(sub.currentPeriodEnd)}` : ''}</span>
                  </span>
                </button>
              ))}
              {!visible.length ? <p className="admin-muted">No subscribers here.</p> : null}
            </div>
          </div>
          <div className="admin-card admin-split-detail">
            <PaneDivider name="subscriptions" />
            {!selected ? null : (
              <>
                <div className="admin-panel-head">
                  <div>
                    <h2>{fullName(selected)}</h2>
                    <p className="admin-muted">
                      {selected.planName} · {money(selected.priceCents / 100)} {every(selected)} · {selected.fulfillment === 'delivery' ? 'Delivery' : 'Pickup'}
                    </p>
                  </div>
                  <span className={`admin-pill ${PILL[selected.status] || ''}`}>{selected.statusLabel}</span>
                </div>
                <dl className="subs-facts">
                  <dt>Contact</dt>
                  <dd>{[selected.email, selected.phone].filter(Boolean).join(' · ')}</dd>
                  {selected.address ? (
                    <>
                      <dt>Address</dt>
                      <dd>{selected.address}</dd>
                    </>
                  ) : null}
                  {selected.startedAt ? (
                    <>
                      <dt>Started</dt>
                      <dd>{shortDate(selected.startedAt)}</dd>
                    </>
                  ) : null}
                  {selected.currentPeriodEnd && selected.status !== 'canceled' ? (
                    <>
                      <dt>{selected.cancelAtPeriodEnd ? 'Ends' : 'Next charge'}</dt>
                      <dd>{shortDate(selected.currentPeriodEnd)}</dd>
                    </>
                  ) : null}
                  {selected.lastOrderId ? (
                    <>
                      <dt>Latest order</dt>
                      <dd>
                        <button type="button" className="admin-link-button" onClick={() => onOpenOrder(selected.lastOrderId)}>
                          Open in Orders
                        </button>
                      </dd>
                    </>
                  ) : null}
                </dl>
                {selected.status === 'pending' ? <p className="admin-muted">Waiting for them to enter their card through the signup link.</p> : null}
                {selected.status === 'past_due' ? <p className="admin-warning">Their last payment failed. Stripe retries automatically; send them the card update link.</p> : null}
                <div className="admin-actions">
                  {selected.status === 'pending' ? (
                    <button type="button" className="admin-button admin-button-primary" disabled={busy} onClick={() => run(async () => sendSignupLink(selected, await request(`/subscriptions/${selected._id}/signup-link`, { method: 'POST' })))}>
                      Send signup link
                    </button>
                  ) : null}
                  {selected.stripeCustomerId && selected.status !== 'canceled' ? (
                    <button type="button" className="admin-button" disabled={busy} onClick={() => linkFor('card-link', 'Send card update link')}>
                      Send card update link
                    </button>
                  ) : null}
                  {selected.stripeSubscriptionId ? (
                    <button type="button" className="admin-button" disabled={busy} onClick={() => act('refresh', 'Updated from Stripe.')}>
                      Refresh from Stripe
                    </button>
                  ) : null}
                  {['active', 'past_due'].includes(selected.status) ? (
                    <button type="button" className="admin-button" disabled={busy} onClick={() => act('pause', 'Paused. No charges until you resume it.')}>
                      Pause
                    </button>
                  ) : null}
                  {selected.status === 'paused' ? (
                    <button type="button" className="admin-button" disabled={busy} onClick={() => act('resume', 'Resumed.')}>
                      Resume
                    </button>
                  ) : null}
                  {selected.cancelAtPeriodEnd && selected.status !== 'canceled' ? (
                    <button type="button" className="admin-button" disabled={busy} onClick={() => act('undo-cancel', 'It will keep renewing.')}>
                      Keep renewing
                    </button>
                  ) : null}
                  {selected.status !== 'canceled' && !selected.cancelAtPeriodEnd ? (
                    <button
                      type="button"
                      className="admin-button admin-button-danger"
                      disabled={busy}
                      onClick={() => {
                        if (!selected.stripeSubscriptionId) {
                          if (window.confirm(`Cancel ${fullName(selected)}'s signup? The signup link will stop working.`)) act('cancel', 'Canceled.');
                          return;
                        }
                        if (window.confirm(`Cancel ${fullName(selected)}'s ${selected.planName}? It stays active until ${shortDate(selected.currentPeriodEnd) || 'the end of this period'}, then stops. No refund is made.`)) {
                          act('cancel', 'Set to cancel at the end of this period.');
                        }
                      }}
                    >
                      Cancel subscription
                    </button>
                  ) : null}
                  {selected.stripeSubscriptionId && selected.status !== 'canceled' ? (
                    <button
                      type="button"
                      className="admin-link-button"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`End ${fullName(selected)}'s ${selected.planName} right now? Stripe stops billing immediately. Any refund is done in the Stripe dashboard.`)) {
                          act('cancel', 'Canceled now.', { now: true });
                        }
                      }}
                    >
                      End now
                    </button>
                  ) : null}
                </div>
                <section className="admin-detail-section">
                  <h3>History</h3>
                  <ul className="subs-history">
                    {[...(selected.history || [])].reverse().map((entry, index) => (
                      <li key={`${entry.at}-${index}`}>
                        <span className="admin-muted">{new Date(entry.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span> {entry.text}
                        {entry.by ? <span className="admin-muted"> · {entry.by}</span> : null}
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
