import React, { useEffect, useState } from 'react';
import { currency, shortDate } from './adminApi';

const METHODS = [
  ['card', 'Back to their card (Stripe)'],
  ['cash', 'Cash'],
  ['check', 'Check'],
  ['venmo', 'Venmo'],
  ['store-credit', 'Store credit'],
  ['other', 'Other']
];
const methodLabel = (id) => (METHODS.find(([key]) => key === id)?.[1] || id).replace(' (Stripe)', '');

// Refunds already given, a form to refund (managers and owners), and paying with
// the customer's store credit while money is still due.
function OrderRefunds({ request, order, onChanged, onError, onNote }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ amount: '', method: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [credit, setCredit] = useState(0);

  useEffect(() => {
    setOpen(false);
    setForm({ amount: '', method: order.canRefundToCard ? 'card' : 'cash', reason: '' });
  }, [order._id, order.canRefundToCard]);

  useEffect(() => {
    let live = true;
    setCredit(0);
    if (order.amountDue > 0 && order.status !== 'Cancelled') {
      request(`/orders/${order._id}/store-credit`)
        .then((payload) => live && setCredit(payload.balance || 0))
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [request, order._id, order.amountDue, order.status]);

  const act = async (fn) => {
    setBusy(true);
    onError('');
    try {
      await fn();
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const submit = (event) => {
    event.preventDefault();
    const amount = form.amount || String(order.refundable);
    const how = methodLabel(form.method);
    if (!window.confirm(`Refund ${currency(Number(amount))} for order #${order.reference} (${how})?${form.method === 'card' ? ' The money goes back to their card through Stripe.' : ''}`)) return;
    act(async () => {
      const payload = await request(`/orders/${order._id}/refund`, { method: 'POST', body: { ...form, amount } });
      onChanged(payload.order);
      setOpen(false);
      onNote(`Refunded ${currency(Number(amount))} (${how}).`);
    });
  };

  const useCredit = () =>
    act(async () => {
      const amount = Math.min(credit, order.amountDue);
      const payload = await request(`/orders/${order._id}/store-credit`, { method: 'POST', body: { amount } });
      onChanged(payload.order);
      onNote(`Used ${currency(amount)} of store credit.`);
    });

  const refundsList = order.refunds || [];

  return (
    <>
      {order.storeCreditUsed > 0 ? <p className="admin-muted">{currency(order.storeCreditUsed)} paid with store credit.</p> : null}
      {credit > 0 && order.amountDue > 0 ? (
        <div className="admin-actions">
          <button type="button" className="admin-button" onClick={useCredit} disabled={busy}>
            Use store credit ({currency(Math.min(credit, order.amountDue))} of {currency(credit)})
          </button>
        </div>
      ) : null}

      {refundsList.length ? (
        <ul className="admin-refund-list">
          {refundsList.map((refund, index) => (
            <li key={index}>
              <strong>Refunded {currency(refund.amountCents / 100)}</strong> · {methodLabel(refund.method)} · {refund.reason}
              <span className="admin-muted"> · {shortDate(refund.at)} · {refund.by}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {order.refundable > 0 ? (
        open ? (
          <form className="admin-form-card admin-refund-form" onSubmit={submit}>
            <div className="admin-field-row">
              <label>
                Amount
                <input
                  inputMode="decimal"
                  value={form.amount}
                  placeholder={String(order.refundable.toFixed(2))}
                  onChange={(event) => setForm({ ...form, amount: event.target.value })}
                />
              </label>
              <label>
                Refund to
                <select value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value })}>
                  {METHODS.filter(([id]) => id !== 'card' || order.canRefundToCard).map(([id, label]) => (
                    <option key={id} value={id}>{label}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Reason
              <input value={form.reason} maxLength={200} placeholder="For example: Melted on delivery" onChange={(event) => setForm({ ...form, reason: event.target.value })} required />
            </label>
            <p className="admin-muted">
              Up to {currency(order.refundable)} can be refunded. Leave the amount blank to refund all of it.
              {form.method === 'store-credit' ? ' The customer can spend store credit on a later order.' : ''}
              {['cash', 'check', 'venmo', 'other'].includes(form.method) ? ' This records that you paid them back; it does not move any money.' : ''}
            </p>
            <div className="admin-actions">
              <button type="submit" className="admin-button admin-button-danger" disabled={busy}>
                Refund
              </button>
              <button type="button" className="admin-button" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="admin-actions">
            <button type="button" className="admin-button" onClick={() => setOpen(true)}>
              Refund…
            </button>
          </div>
        )
      ) : null}
    </>
  );
}

export default OrderRefunds;
