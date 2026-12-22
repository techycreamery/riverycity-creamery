import React, { useCallback, useEffect, useMemo, useState } from 'react';
import PaneDivider from './PaneDivider';
import TeamThread from './TeamThread';
import { Avatar } from './StaffPhoto';
import NewOrderForm from './NewOrderForm';
import MessageHistory from './MessageHistory';
import ListControls from './ListControls';
import TagEditor, { TagChips } from './TagEditor';
import OrderRefunds from './OrderRefunds';
import AddressMap from './AddressMap';
import { emailShortcut } from '../../lib/manualEmail';
import { orderSorts, visibleOrders } from './listOptions';
import { currency, customerName, itemLine, shortDate, whenLabel } from './adminApi';

export const ORDER_FILTERS = [
  { id: 'open', label: 'Open' },
  { id: 'Pending', label: 'New' },
  { id: 'Awaiting Payment', label: 'Awaiting Payment' },
  { id: 'Paid', label: 'Paid' },
  { id: 'In Progress', label: 'Making It' },
  { id: 'Ready', label: 'Ready' },
  { id: 'Out for Delivery', label: 'Out for Delivery' },
  { id: 'Completed', label: 'Completed' },
  { id: 'Cancelled', label: 'Cancelled' },
  { id: 'all', label: 'All' }
];

const filters = [
  { key: 'status', label: 'Order status', initial: 'open', options: ORDER_FILTERS.map(({ id, label }) => [id, label]) },
  { key: 'method', label: 'Fulfillment', options: [['', 'All methods'], ['pickup', 'Pickup'], ['delivery', 'Delivery']] },
  { key: 'payment', label: 'Payment', options: [['', 'All payments'], ['paid', 'Paid'], ['due', 'Balance due']] },
  { key: 'source', label: 'Order source', options: [['', 'All sources'], ['web', 'Website'], ['phone', 'Phone'], ['in-person', 'In person']] },
  { key: 'from', label: 'Placed from' },
  { key: 'through', label: 'Placed through' }
];

const NEXT_STEP = {
  Pending: 'Awaiting Payment',
  'Awaiting Payment': 'Paid',
  Paid: 'In Progress',
  'In Progress': 'Ready'
};

function nextStatus(order) {
  const status = order.status || 'Pending';
  if (status === 'Ready') return order.fulfillmentMethod === 'delivery' ? 'Out for Delivery' : 'Completed';
  if (status === 'Out for Delivery') return 'Completed';
  if (status === 'Pending' && order.paymentStatus === 'paid') return 'In Progress';
  return NEXT_STEP[status] || '';
}

const statusClass = (status) => `admin-pill admin-pill-${String(status || 'Pending').toLowerCase().replace(/\s+/g, '-')}`;

function OrdersPanel({ request, onCompose, onAddTask, focusOrderId, onRefreshOverview, filter = 'open', onFilterChange, onCounts, team = [], groups = [], me = '', canRefund = false }) {
  const [orders, setOrders] = useState([]);
  const [statuses, setStatuses] = useState([]);
  // Showing more than one store: each order says which.
  const [multiStore, setMultiStore] = useState(false);
  const [view, setView] = useState({});
  const [selectedId, setSelectedId] = useState(focusOrderId || '');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  // The order being changed (same form as a new order, filled in from it).
  const [editingOrder, setEditingOrder] = useState(null);
  const [sentMessages, setSentMessages] = useState(null);

  const load = useCallback(async () => {
    try {
      const payload = await request('/orders');
      setOrders(payload.orders || []);
      setStatuses(payload.statuses || []);
      setMultiStore(Boolean(payload.multiStore));
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (focusOrderId) {
      setView({});
      setSelectedId(focusOrderId);
      onFilterChange && onFilterChange('all');
    }
  }, [focusOrderId]);

  useEffect(() => {
    if (!onCounts) return;
    const counts = { all: orders.length, open: orders.filter((order) => !['Completed', 'Cancelled'].includes(order.status || 'Pending')).length };
    orders.forEach((order) => {
      const status = order.status || 'Pending';
      counts[status] = (counts[status] || 0) + 1;
    });
    onCounts(counts);
  }, [orders, onCounts]);

  const label = (value) => statuses.find((entry) => entry.value === value)?.label || value;

  const visible = useMemo(() => visibleOrders(orders, { ...view, status: filter }), [orders, filter, view]);

  const changeView = ({ status = 'open', ...options }) => {
    if (status !== filter) onFilterChange?.(status);
    setView(options);
  };

  const selected = orders.find((order) => order._id === selectedId) || null;

  useEffect(() => {
    setNotes(selected?.adminNotes || '');
    setNote('');
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMessages = useCallback(async () => {
    if (!selectedId) return;
    try {
      const payload = await request(`/orders/${selectedId}/messages`);
      setSentMessages(payload.messages);
    } catch {
      setSentMessages([]);
    }
  }, [request, selectedId]);

  useEffect(() => {
    setSentMessages(null);
    loadMessages();
  }, [loadMessages]);

  const replace = (order) => {
    setOrders((current) => current.map((entry) => (entry._id === order._id ? order : entry)));
    onRefreshOverview && onRefreshOverview();
  };

  const run = async (fn) => {
    setError('');
    setNote('');
    try {
      await fn();
    } catch (runError) {
      setError(runError.message);
    }
  };

  const setStatus = (status) =>
    run(async () => {
      const payload = await request(`/orders/${selected._id}`, { method: 'PATCH', body: { status } });
      replace(payload.order);
    });

  const saveTags = async (tags) => {
    setError('');
    try {
      const payload = await request(`/orders/${selected._id}`, { method: 'PATCH', body: { tags } });
      replace(payload.order);
    } catch (tagError) {
      setError(tagError.message);
    }
  };

  const tagFilter = useMemo(() => {
    const seen = new Map();
    orders.forEach((order) => (order.tags || []).forEach((tag) => seen.set(tag.toLowerCase(), tag)));
    const options = [...seen.values()].sort((a, b) => a.localeCompare(b));
    return { key: 'tag', label: 'Tag', options: [['', 'Any tag'], ...options.map((tag) => [tag, tag])] };
  }, [orders]);

  const saveNotes = () =>
    run(async () => {
      const payload = await request(`/orders/${selected._id}`, { method: 'PATCH', body: { adminNotes: notes } });
      replace(payload.order);
      setNote('Notes saved.');
    });

  const to = (order) => ({ name: customerName(order), email: order.customer?.email || '', phone: order.customer?.phone || '' });

  const paymentLink = () =>
    run(async () => {
      const payload = await request(`/orders/${selected._id}/payment-link`, { method: 'POST' });
      replace(payload.order);
      onCompose({ title: 'Send payment link', to: to(payload.order), subject: payload.message.subject, body: payload.message.body, link: payload.link, orderId: selected._id, kind: 'payment-link', onSent: () => { load(); loadMessages(); } });
    });

  const scheduleLink = () =>
    run(async () => {
      const payload = await request(`/orders/${selected._id}/schedule-link`, { method: 'POST' });
      replace(payload.order);
      onCompose({ title: 'Send scheduling link', to: to(payload.order), subject: payload.message.subject, body: payload.message.body, link: payload.link, orderId: selected._id, kind: 'schedule-link', onSent: () => { load(); loadMessages(); } });
    });

  const sendConfirmation = (channel) =>
    run(async () => {
      const payload = await request(`/orders/${selected._id}/confirmation`, { method: 'POST', body: { channel } });
      if (payload.sent) {
        setNote(`Order confirmation ${channel === 'Text' ? 'text' : 'email'}: ${payload.status}.`);
        loadMessages();
      } else {
        onCompose({ ...payload.draft, title: `Send order confirmation (${channel === 'Text' ? 'text' : 'email'})`, onSent: loadMessages });
      }
    });

  // The staff member behind a history entry (by id when saved, else by name).
  const personFor = (entry) => team.find((person) => (entry.byId && person._id === entry.byId) || (entry.by && person.name === entry.by)) || null;

  // Shortcuts for the order's team discussion: type !payment, !message, etc.
  const orderCommands = selected
    ? [
        {
          id: 'message',
          aliases: ['msg', 'email', 'text', 'tell'],
          hint: 'Write to the customer. Words after it start the message.',
          run: async (rest, word) => ({
            draft: {
              title: 'Message customer',
              to: to(selected),
              channel: word === 'text' ? 'Text' : word === 'email' ? 'Email' : undefined,
              subject: `Your Steel Barrel Creamery order #${selected.reference}`,
              body: `Hi ${selected.customer?.firstName || 'there'}, ${rest}`.trim(),
              orderId: selected._id,
              onSent: () => {
                load();
                loadMessages();
              }
            }
          })
        },
        ...(selected.paymentStatus !== 'paid' && selected.status !== 'Cancelled'
          ? [
              {
                id: 'payment',
                aliases: ['pay', 'invoice', 'charge', 'getpayment'],
                hint: `Send a payment link for ${currency(selected.amountDue)}.`,
                run: async () => {
                  const payload = await request(`/orders/${selected._id}/payment-link`, { method: 'POST' });
                  replace(payload.order);
                  return {
                    draft: { title: 'Send payment link', to: to(payload.order), subject: payload.message.subject, body: payload.message.body, link: payload.link, orderId: selected._id, kind: 'payment-link', onSent: () => { load(); loadMessages(); } }
                  };
                }
              }
            ]
          : []),
        {
          id: 'schedule',
          aliases: ['reschedule', 'time', 'pickup', 'delivery'],
          hint: 'Send a link to choose or change the pickup or delivery time.',
          run: async () => {
            const payload = await request(`/orders/${selected._id}/schedule-link`, { method: 'POST' });
            replace(payload.order);
            return {
              draft: { title: 'Send scheduling link', to: to(payload.order), subject: payload.message.subject, body: payload.message.body, link: payload.link, orderId: selected._id, kind: 'schedule-link', onSent: () => { load(); loadMessages(); } }
            };
          }
        },
        {
          id: 'confirm',
          aliases: ['confirmation', 'receipt'],
          hint: 'Send the order confirmation. Add "text" to send it by text.',
          run: async (rest) => {
            const channel = /\btext\b/i.test(rest) || !selected.customer?.email ? 'Text' : 'Email';
            const payload = await request(`/orders/${selected._id}/confirmation`, { method: 'POST', body: { channel } });
            if (payload.sent) {
              loadMessages();
              return { note: `Order confirmation ${channel === 'Text' ? 'text' : 'email'}: ${payload.status}.` };
            }
            return { draft: { ...payload.draft, title: 'Send order confirmation', onSent: loadMessages } };
          }
        },
        {
          id: 'status',
          aliases: ['move', 'mark'],
          hint: 'Change the status, e.g. !status ready',
          run: async (rest) => {
            const wanted = rest.toLowerCase().replace(/[^a-z ]/g, '').trim();
            const labels = { pending: 'Pending', new: 'Pending', 'awaiting payment': 'Awaiting Payment', awaiting: 'Awaiting Payment', paid: 'Paid', 'making it': 'In Progress', making: 'In Progress', 'in progress': 'In Progress', ready: 'Ready', 'out for delivery': 'Out for Delivery', delivery: 'Out for Delivery', completed: 'Completed', complete: 'Completed', done: 'Completed', cancelled: 'Cancelled', canceled: 'Cancelled', cancel: 'Cancelled' };
            const status = labels[wanted];
            if (!status) throw new Error('Say which status, e.g. !status ready, !status paid or !status completed.');
            const payload = await request(`/orders/${selected._id}`, { method: 'PATCH', body: { status } });
            replace(payload.order);
            return { post: `Moved the order to ${payload.order.statusLabel || status}.` };
          }
        }
      ]
    : [];

  const checkPayment = () =>
    run(async () => {
      const payload = await request(`/orders/${selected._id}/check-payment`, { method: 'POST' });
      replace(payload.order);
      setNote(payload.note);
    });

  const markPaid = () =>
    run(async () => {
      const method = window.prompt('How was it paid? (for example: cash, card in shop, Venmo)', 'Card in shop');
      if (!method) return;
      const payload = await request(`/orders/${selected._id}/mark-paid`, { method: 'POST', body: { method } });
      replace(payload.order);
    });

  return (
    <div className={`admin-split admin-records${(!selected || !visible.includes(selected)) && !error ? ' is-single' : ''}`}>
      <div className="admin-card admin-split-list">
        <div className="admin-panel-head">
          <h2>{ORDER_FILTERS.find((entry) => entry.id === filter)?.label || 'Orders'} orders</h2>
          <span className="admin-actions">
            <button type="button" className="admin-button admin-button-primary" onClick={() => setCreating(true)}>
              + New order
            </button>
            <button type="button" className="admin-link-button" onClick={load}>
              Refresh
            </button>
          </span>
        </div>
        {creating ? (
          <NewOrderForm
            request={request}
            onClose={() => setCreating(false)}
            onCreated={async (order) => {
              setCreating(false);
              await load();
              if (!visibleOrders([order], { ...view, status: filter }).length) changeView({ status: 'all' });
              setSelectedId(order._id);
              setNote(`Order #${order.reference} saved.`);
              onRefreshOverview && onRefreshOverview();
            }}
          />
        ) : null}
        {editingOrder ? (
          <NewOrderForm
            request={request}
            editOrder={editingOrder}
            canRefund={canRefund}
            onClose={() => setEditingOrder(null)}
            onCreated={async (order) => {
              setEditingOrder(null);
              await load();
              setSelectedId(order._id);
              setNote(`Order #${order.reference} changed.`);
              onRefreshOverview && onRefreshOverview();
            }}
          />
        ) : null}
        <ListControls name="orders" placeholder="Search orders or customers"
          sorts={orderSorts} filters={[...filters, tagFilter]} value={{ ...view, status: filter }} onChange={changeView}
          count={visible.length} total={orders.length} loading={loading} />
        {!loading && !visible.length ? <p className="admin-muted">{orders.length ? 'No matching orders.' : 'No orders yet.'}</p> : null}
        <div className="admin-rows">
          {visible.map((order) => (
            <button key={order._id} type="button" className={`admin-row${order._id === selectedId ? ' is-selected' : ''}`} onClick={() => setSelectedId(order._id)}>
              <span className="admin-row-main">
                <strong>
                  #{order.reference} · {customerName(order)}
                </strong>
                <span>
                  {whenLabel(order)}
                  {order.source === 'phone' ? ' · Phone' : order.source === 'in-person' ? ' · In person' : ''}
                </span>
                {multiStore && order.storeLabel ? <span className="admin-store-tag">{order.storeLabel}</span> : null}
                {(view.from || view.through || view.sort === 'oldest') && <span>Placed {shortDate(order.createdAt)}</span>}
                <TagChips tags={order.tags} />
              </span>
              <span className="admin-row-side">
                <span className={statusClass(order.status)}>{order.statusLabel}</span>
                {order.refundStatus ? <span className="admin-pill admin-pill-cancelled">{order.refundStatus === 'refunded' ? 'Refunded' : 'Part refunded'}</span> : null}
                {['highest', 'lowest'].includes(view.sort) && order.amountDue > 0 && order.status !== 'Cancelled' && <span>{currency(order.total)} total</span>}
                <span>{order.amountDue > 0 && order.status !== 'Cancelled' ? `${currency(order.amountDue)} due` : currency(order.total)}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="admin-card admin-split-detail">
        <PaneDivider name="orders" />
        {!selected || !visible.includes(selected) ? null : (
          <>
            <div className="admin-panel-head">
              <div>
                <h2>
                  Order #{selected.reference}
                </h2>
                <p className="admin-muted">
                  Placed {shortDate(selected.createdAt)}
                  {selected.source === 'phone' ? ` · Phone order${selected.takenBy ? ` taken by ${selected.takenBy}` : ''}` : ''}
                  {selected.source === 'in-person' ? ` · In person${selected.takenBy ? `, taken by ${selected.takenBy}` : ''}` : ''}
                </p>
              </div>
              <span className={statusClass(selected.status)}>{selected.statusLabel}</span>
            </div>

            <section className="admin-detail-section">
              <h3>Status</h3>
              <div className="admin-actions">
                <select value={selected.status || 'Pending'} onChange={(event) => setStatus(event.target.value)} aria-label="Order status">
                  {statuses.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}
                    </option>
                  ))}
                </select>
                {nextStatus(selected) ? (
                  <button type="button" className="admin-button admin-button-primary" onClick={() => setStatus(nextStatus(selected))}>
                    Move to {label(nextStatus(selected))}
                  </button>
                ) : null}
              </div>
            </section>

            <section className="admin-detail-section">
              <h3>Customer</h3>
              <p>
                <strong>{customerName(selected)}</strong>
                <br />
                {selected.customer?.email ? <a href={emailShortcut(selected.customer.email)}>{selected.customer.email}</a> : 'No email'}
                {' · '}
                {selected.customer?.phone ? <a href={`tel:${selected.customer.phone}`}>{selected.customer.phone}</a> : 'No phone'}
              </p>
              <p>
                {whenLabel(selected)}
                {selected.fulfillmentMethod === 'delivery' && selected.customer?.address ? (
                  <>
                    <br />
                    {selected.customer.address} {selected.deliveryZip}
                  </>
                ) : null}
              </p>
              {selected.fulfillmentMethod === 'delivery' && selected.customer?.address ? (
                <AddressMap key={`${selected._id}|${selected.customer.address}|${selected.deliveryZip}`} load={() => request(`/maps/orders/${selected._id}`)} />
              ) : null}
              {selected.notes ? <p className="admin-muted">Customer note: {selected.notes}</p> : null}
              <div className="admin-actions">
                <button type="button" className="admin-button" onClick={() => onCompose({ title: 'Message customer', to: to(selected), subject: `Your Steel Barrel Creamery order #${selected.reference}`, body: `Hi ${selected.customer?.firstName || 'there'}, `, orderId: selected._id, onSent: () => { load(); loadMessages(); } })}>
                  Message customer
                </button>
                <button type="button" className="admin-button" onClick={scheduleLink}>
                  Send scheduling link
                </button>
                <button type="button" className="admin-button" onClick={() => onAddTask({ orderId: selected._id, orderRef: selected.reference, title: `Order #${selected.reference}: ` })}>
                  Add task
                </button>
              </div>
            </section>

            <section className="admin-detail-section">
              <div className="admin-panel-head">
                <h3>Items</h3>
                {selected.status !== 'Cancelled' ? (
                  <button type="button" className="admin-button" onClick={() => setEditingOrder(selected)}>
                    Change order
                  </button>
                ) : null}
              </div>
              <ul className="admin-plain-list">
                {(selected.items || []).map((item, index) => (
                  <li key={index}>
                    <span>{itemLine(item)}</span>
                    <span>{currency(Number(item.price || 0) * Number(item.quantity || 0))}</span>
                  </li>
                ))}
                {selected.deliveryFee ? (
                  <li>
                    <span>Delivery</span>
                    <span>{currency(selected.deliveryFee)}</span>
                  </li>
                ) : null}
                {(selected.discounts || []).map((discount) => (
                  <li key={discount.label}>
                    <span>{discount.label}</span>
                    <span>-{currency(discount.amount)}</span>
                  </li>
                ))}
                <li className="admin-total">
                  <span>Total</span>
                  <span>{currency(selected.total)}</span>
                </li>
              </ul>
            </section>

            <section className="admin-detail-section">
              <h3>Payment</h3>
              <p>
                {selected.paymentStatus === 'paid' || (selected.amountDue === 0 && selected.amountPaid > 0)
                  ? `Paid ${currency(selected.amountPaid || selected.total)}${selected.paidAt ? ` on ${shortDate(selected.paidAt)}` : ''}${selected.paymentWallet ? ` with ${selected.paymentWallet}` : ''}`
                  : `${currency(selected.amountDue)} due${selected.paymentToken ? ' · payment link created' : ''}`}
                {selected.refundedAmount > 0 ? ` · ${currency(selected.refundedAmount)} refunded` : ''}
              </p>
              {selected.paymentStatus !== 'paid' && selected.amountDue > 0 && selected.status !== 'Cancelled' ? (
                <div className="admin-actions">
                  <button type="button" className="admin-button admin-button-primary" onClick={paymentLink}>
                    {selected.paymentToken ? 'Send payment link again' : 'Send payment link'}
                  </button>
                  {selected.paymentToken ? (
                    <button type="button" className="admin-button" onClick={checkPayment}>
                      Check payment
                    </button>
                  ) : null}
                  <button type="button" className="admin-button" onClick={markPaid}>
                    Mark paid in person
                  </button>
                </div>
              ) : null}
              <OrderRefunds request={request} order={selected} onChanged={replace} onError={setError} onNote={setNote} />
            </section>

            <section className="admin-detail-section">
              <h3>Messages to the customer</h3>
              <div className="admin-actions">
                {selected.customer?.email ? (
                  <button type="button" className="admin-button" onClick={() => sendConfirmation('Email')}>
                    Email order confirmation
                  </button>
                ) : null}
                {selected.customer?.phone ? (
                  <button type="button" className="admin-button" onClick={() => sendConfirmation('Text')}>
                    Text order confirmation
                  </button>
                ) : null}
              </div>
              <MessageHistory request={request} onCompose={onCompose} entries={sentMessages} onChanged={loadMessages} empty="Nothing sent about this order yet." />
            </section>

            <section className="admin-detail-section">
              <h3>Team discussion</h3>
              <TeamThread
                request={request}
                thread={`order:${selected._id}`}
                team={team}
                groups={groups}
                me={me}
                compact
                placeholder="Talk about this order. Type @ to tag someone, or ! for shortcuts like !payment or !task."
                taskContext={{ orderId: selected._id, orderRef: selected.reference, customerEmail: selected.customer?.email || '', label: customerName(selected) }}
                commands={orderCommands}
                onCompose={onCompose}
              />
            </section>

            <section className="admin-detail-section">
              <h3>Tags</h3>
              <TagEditor key={selected._id} request={request} tags={selected.tags || []} onSave={saveTags} />
            </section>

            <section className="admin-detail-section">
              <h3>Staff notes</h3>
              {(() => {
                const last = [...(selected.statusHistory || [])].reverse().find((entry) => entry.type === 'note');
                if (!last || !selected.adminNotes) return null;
                const person = personFor(last);
                return (
                  <p className="order-note-by">
                    <Avatar name={last.by} photoUrl={person?.photoUrl} size={24} />
                    <span>
                      Last saved by {last.by} · {shortDate(last.at)}
                    </span>
                  </p>
                );
              })()}
              <textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} aria-label="Staff notes" placeholder="Only staff see these." />
              <div className="admin-actions">
                <button type="button" className="admin-button" onClick={saveNotes} disabled={notes === (selected.adminNotes || '')}>
                  Save notes
                </button>
              </div>
            </section>

            <section className="admin-detail-section">
              <h3>History</h3>
              <ul className="admin-history">
                <li>
                  <span>{shortDate(selected.createdAt)}</span> Order placed
                </li>
                {(selected.statusHistory || []).map((entry, index) => {
                  const person = personFor(entry);
                  return (
                    <li key={index}>
                      <span>{shortDate(entry.at)}</span> {entry.text}
                      {entry.by ? (
                        <em className="order-history-by">
                          {' · '}
                          {person ? <Avatar name={entry.by} photoUrl={person.photoUrl} size={18} /> : null}
                          {entry.by}
                        </em>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>

            {note ? <p className="admin-success">{note}</p> : null}
          </>
        )}
        {error ? <p className="account-error">{error}</p> : null}
      </div>
    </div>
  );
}

export default OrdersPanel;
