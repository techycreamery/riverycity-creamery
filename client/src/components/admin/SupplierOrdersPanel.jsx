import React, { useCallback, useEffect, useState } from 'react';

// Inventory > Supplier orders. Bought-in things that run low are added to their
// supplier's draft by themselves; here people check the draft, send it (email or
// API) or mark it ordered (website, phone), then receive what comes in, which adds
// it to stock.
const money = (value) => (value == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value));
const amount = (value) => String(Math.round(Number(value) * 1000) / 1000);
const STATUS_LABEL = { draft: 'Draft', ordered: 'Ordered', received: 'Received', cancelled: 'Cancelled' };
const webLink = (value) => (/^https?:\/\//.test(value) ? value : `https://${value}`);
// "2026-12-21T13:00" (shop time) as "Mon 12/21, 1:00 PM".
const shopTime = (local) => {
  if (!local) return '';
  const [date, time] = local.split('T');
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${date}T00:00:00Z`).getUTCDay()];
  const [hour, minute] = time.split(':').map(Number);
  return `${day} ${date.slice(5).replace('-', '/')}, ${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
};
const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

function DraftEditor({ order, items, request, onSaved, canOrder }) {
  const [lines, setLines] = useState(order.lines);
  const [notes, setNotes] = useState(order.notes || '');
  const [deliveryDate, setDeliveryDate] = useState(order.deliveryDate || '');
  const [adding, setAdding] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setLines(order.lines);
    setNotes(order.notes || '');
    setDeliveryDate(order.deliveryDate || '');
  }, [order]);

  const dirty = JSON.stringify([lines.map((line) => [line.itemId, line.lineId, String(line.quantity), String(line.unitCost ?? '')]), notes, deliveryDate]) !== JSON.stringify([order.lines.map((line) => [line.itemId, line.lineId, String(line.quantity), String(line.unitCost ?? '')]), order.notes || '', order.deliveryDate || '']);
  const setLine = (index, changes) => setLines((current) => current.map((line, i) => (i === index ? { ...line, ...changes } : line)));
  const supplierFirst = [...items].sort((a, b) => (a.supplierId === order.supplierId ? 0 : 1) - (b.supplierId === order.supplierId ? 0 : 1) || a.name.localeCompare(b.name));
  const onOrder = new Set(lines.map((line) => `${line.itemId}|${line.lineId || ''}`));
  const total = lines.reduce((sum, line) => sum + (line.unitCost != null && line.unitCost !== '' ? Number(line.unitCost) * Number(line.quantity || 0) : 0), 0);
  const supplier = order.supplier || {};
  const method = supplier.orderMethod || 'email';

  const run = async (path, body) => {
    setBusy(true);
    setError('');
    try {
      const payload = await request(path, { method: path.endsWith(order._id) ? 'PATCH' : 'POST', body });
      onSaved(payload.order);
      return payload;
    } catch (runError) {
      setError(runError.message);
      return null;
    } finally {
      setBusy(false);
    }
  };
  const saveBody = () => ({ lines: lines.map((line) => ({ itemId: line.itemId, lineId: line.lineId, quantity: line.quantity, unitCost: line.unitCost ?? '', reason: line.reason })), notes, deliveryDate });
  const save = () => run(`/supplier-orders/${order._id}`, saveBody());
  const send = async (how) => {
    if (dirty && !(await save())) return;
    const label = how === 'email' ? `Email this order to ${supplier.orderEmail || supplier.email}?` : how === 'api' ? `Send this order to ${supplier.name}'s API?` : `Mark this order as placed ${how === 'website' ? 'on their website' : 'by phone'}?`;
    if (!window.confirm(label)) return;
    await run(`/supplier-orders/${order._id}/send`, { how });
  };
  const copy = async () => {
    if (dirty && !(await save())) return;
    const payload = await request(`/supplier-orders/${order._id}/text`);
    await navigator.clipboard?.writeText(payload.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const add = (key) => {
    const item = items.find((entry) => `${entry.itemId}|${entry.lineId}` === key);
    if (!item) return;
    setLines((current) => [...current, { itemId: item.itemId, lineId: item.lineId, name: item.name, unit: item.unit, quantity: '1', unitCost: item.unitCost, reason: 'Added', byHand: true }]);
    setAdding('');
  };

  return (
    <div className="supplier-order-body">
      <table className="supplier-order-lines">
        <thead>
          <tr>
            <th>Item</th>
            <th className="num">Amount</th>
            <th className="num">Each</th>
            <th className="num">Cost</th>
            <th aria-label="Remove" />
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => (
            <tr key={`${line.itemId}|${line.lineId}`}>
              <td>
                {line.name}
                {line.reason === 'Low stock' && !line.byHand ? <small className="supplier-order-why">Low stock</small> : null}
              </td>
              <td className="num">
                <input type="number" min="0" step="any" value={line.quantity} onChange={(event) => setLine(index, { quantity: event.target.value })} disabled={!canOrder} aria-label={`How much ${line.name}`} /> <small>{line.unit}</small>
              </td>
              <td className="num">
                <input type="number" min="0" step="any" value={line.unitCost ?? ''} onChange={(event) => setLine(index, { unitCost: event.target.value })} disabled={!canOrder} aria-label={`${line.name} price each`} placeholder="—" />
              </td>
              <td className="num">{line.unitCost != null && line.unitCost !== '' ? money(Number(line.unitCost) * Number(line.quantity || 0)) : '—'}</td>
              <td>
                {canOrder ? (
                  <button type="button" className="admin-link-button" onClick={() => setLines((current) => current.filter((_, i) => i !== index))} aria-label={`Remove ${line.name}`}>
                    ×
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {canOrder ? (
        <select value={adding} onChange={(event) => add(event.target.value)} aria-label="Add an item" className="supplier-order-add">
          <option value="">+ Add an item…</option>
          {supplierFirst.filter((item) => !onOrder.has(`${item.itemId}|${item.lineId}`)).map((item) => (
            <option key={`${item.itemId}|${item.lineId}`} value={`${item.itemId}|${item.lineId}`}>
              {item.name}
              {item.supplierId && item.supplierId !== order.supplierId ? ' (other supplier)' : ''}
            </option>
          ))}
        </select>
      ) : null}
      <p className="supplier-order-total">
        <strong>{money(total)}</strong>
        {supplier.minimumOrder && total < supplier.minimumOrder ? <span className="supplier-order-warn"> · under the {money(supplier.minimumOrder)} minimum</span> : null}
        {supplier.deliveryFee ? <span className="admin-muted"> · plus {money(supplier.deliveryFee)} delivery</span> : null}
      </p>
      <div className="admin-field-row">
        <label>
          Delivery
          <input type="date" value={deliveryDate} onChange={(event) => setDeliveryDate(event.target.value)} disabled={!canOrder} />
          {supplier.next ? <small className="admin-muted">Next: {supplier.next.label}, order by {supplier.next.cutoff.slice(5, 10).replace('-', '/')} {supplier.next.cutoff.slice(11)}</small> : null}
        </label>
        <label>
          Notes for the supplier
          <input value={notes} onChange={(event) => setNotes(event.target.value)} disabled={!canOrder} />
        </label>
      </div>
      {order.autoSendAt || (supplier.autoSend && order.hold) ? (
        <p className={`supplier-order-auto${order.hold ? ' is-held' : ''}`}>
          {order.hold ? 'Held: it won’t send by itself.' : `Sends by itself ${shopTime(order.autoSendAt)} (cutoff ${shopTime(order.cutoffAt)})${order.belowMinimum ? ', once it’s over the minimum' : ''}.`}{' '}
          {canOrder ? (
            <button type="button" className="admin-link-button" onClick={() => run(`/supplier-orders/${order._id}`, { hold: !order.hold })} disabled={busy}>
              {order.hold ? 'Let it send' : 'Hold it'}
            </button>
          ) : null}
        </p>
      ) : null}
      {supplier.accountNumber || supplier.loginUser || supplier.phone ? (
        <p className="admin-muted">
          {supplier.accountNumber ? `Account ${supplier.accountNumber}` : ''}
          {supplier.loginUser ? ` · Login ${supplier.loginUser}` : ''}
          {supplier.phone ? <> · <a href={`tel:${supplier.phone}`}>{supplier.phone}</a></> : null}
        </p>
      ) : null}
      {error ? <p className="account-error">{error}</p> : null}
      {canOrder ? (
        <div className="admin-actions supplier-order-actions">
          {dirty ? (
            <button type="button" className="admin-button" onClick={save} disabled={busy}>
              Save
            </button>
          ) : null}
          {method === 'email' ? (
            <button type="button" className="admin-button admin-button-primary" onClick={() => send('email')} disabled={busy || !lines.length}>
              Email order
            </button>
          ) : null}
          {method === 'api' ? (
            <button type="button" className="admin-button admin-button-primary" onClick={() => send('api')} disabled={busy || !lines.length}>
              Send to API
            </button>
          ) : null}
          {method === 'website' && supplier.orderUrl ? (
            <a className="admin-button" href={webLink(supplier.orderUrl)} target="_blank" rel="noreferrer">
              Open order page
            </a>
          ) : null}
          <button type="button" className="admin-link-button" onClick={copy} disabled={busy || !lines.length}>
            {copied ? 'Copied' : 'Copy order'}
          </button>
          <button type="button" className={method === 'website' || method === 'phone' ? 'admin-button admin-button-primary' : 'admin-link-button'} onClick={() => send(method === 'phone' ? 'phone' : 'website')} disabled={busy || !lines.length}>
            {method === 'phone' ? 'Ordered by phone' : method === 'website' ? 'Ordered on their website' : 'Ordered another way'}
          </button>
          <button type="button" className="admin-link-button" onClick={() => window.confirm('Cancel this order?') && run(`/supplier-orders/${order._id}/cancel`, {})} disabled={busy}>
            Cancel order
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Receiver({ order, request, onSaved, canReceive, canOrder }) {
  const remaining = (line) => Math.max(0, Number(line.quantity) - Number(line.received || 0));
  const [counts, setCounts] = useState(() => order.lines.map((line) => String(amount(remaining(line)))));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setCounts(order.lines.map((line) => String(amount(remaining(line))))), [order]);
  const run = async (path, body) => {
    setBusy(true);
    setError('');
    try {
      onSaved((await request(path, { method: 'POST', body })).order);
    } catch (runError) {
      setError(runError.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="supplier-order-body">
      <table className="supplier-order-lines">
        <thead>
          <tr>
            <th>Item</th>
            <th className="num">Ordered</th>
            <th className="num">Came in</th>
            {order.status === 'ordered' && canReceive ? <th className="num">Receiving now</th> : null}
          </tr>
        </thead>
        <tbody>
          {order.lines.map((line, index) => (
            <tr key={`${line.itemId}|${line.lineId}`}>
              <td>{line.name}</td>
              <td className="num">
                {amount(line.quantity)} <small>{line.unit}</small>
              </td>
              <td className="num">{amount(line.received || 0)}</td>
              {order.status === 'ordered' && canReceive ? (
                <td className="num">
                  <input type="number" min="0" step="any" value={counts[index]} onChange={(event) => setCounts((current) => current.map((value, i) => (i === index ? event.target.value : value)))} aria-label={`How much ${line.name} came in`} />
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="supplier-order-total">
        <strong>{money(order.total)}</strong>
        <span className="admin-muted">
          {' '}
          · {order.sentBy ? `${{ email: 'Emailed', api: 'Sent by API', website: 'Ordered on their website', phone: 'Ordered by phone' }[order.sentBy]}` : ''} {order.orderedBy ? `by ${order.orderedBy}` : ''} {when(order.orderedAt)}
          {order.receivedAt ? ` · received by ${order.receivedBy} ${when(order.receivedAt)}` : ''}
        </span>
      </p>
      {order.notes ? <p className="admin-muted">Notes: {order.notes}</p> : null}
      {error ? <p className="account-error">{error}</p> : null}
      {order.status === 'ordered' ? (
        <div className="admin-actions supplier-order-actions">
          {canReceive ? (
            <>
              <button type="button" className="admin-button admin-button-primary" onClick={() => run(`/supplier-orders/${order._id}/receive`, { lines: counts.map((quantity, index) => ({ index, quantity })) })} disabled={busy}>
                Add to stock
              </button>
              <button type="button" className="admin-link-button" onClick={() => window.confirm('Close it? Anything not received yet won’t come.') && run(`/supplier-orders/${order._id}/receive`, { lines: counts.map((quantity, index) => ({ index, quantity })), close: true })} disabled={busy}>
                Add and close (rest isn&rsquo;t coming)
              </button>
            </>
          ) : null}
          {canOrder ? (
            <button type="button" className="admin-link-button" onClick={() => window.confirm('Cancel this order?') && run(`/supplier-orders/${order._id}/cancel`, {})} disabled={busy}>
              Cancel order
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SupplierOrdersPanel({ request }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState({});
  const [newFor, setNewFor] = useState('');
  const [showPast, setShowPast] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await request('/supplier-orders'));
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);
  useEffect(() => {
    load();
  }, [load]);

  const replace = (order) => {
    setData((current) => ({ ...current, orders: current.orders.some((entry) => entry._id === order._id) ? current.orders.map((entry) => (entry._id === order._id ? order : entry)) : [order, ...current.orders] }));
    setOpen((current) => ({ ...current, [order._id]: true }));
  };
  const start = async (supplierId) => {
    setNewFor('');
    if (!supplierId) return;
    try {
      replace((await request('/supplier-orders', { method: 'POST', body: { supplierId } })).order);
    } catch (startError) {
      setError(startError.message);
    }
  };

  if (!data) return <section className="admin-panel">{error ? <p className="account-error">{error}</p> : <p className="admin-muted">Loading supplier orders…</p>}</section>;
  const current = data.orders.filter((order) => ['draft', 'ordered'].includes(order.status));
  const past = data.orders.filter((order) => !['draft', 'ordered'].includes(order.status));

  const card = (order) => {
    const isOpen = open[order._id] ?? order.status === 'draft';
    return (
      <li key={order._id} className={`supplier-order is-${order.status}`}>
        <button type="button" className="supplier-order-head" onClick={() => setOpen((state) => ({ ...state, [order._id]: !isOpen }))} aria-expanded={isOpen}>
          <strong>{order.supplierName}</strong>
          {(data.stockStores || []).length > 1 && order.storeName ? <span className="admin-store-tag">{order.storeName}</span> : null}
          <span className={`supplier-order-status is-${order.status}`}>{STATUS_LABEL[order.status]}</span>
          <span className="admin-muted">
            {order.lines.length} item{order.lines.length === 1 ? '' : 's'} · {money(order.total)}
            {order.deliveryDate ? ` · delivery ${order.deliveryDate.slice(5).replace('-', '/')}` : ''}
          </span>
          {order.belowMinimum ? <span className="supplier-order-warn">Under minimum</span> : null}
          {order.autoSendAt ? <span className="supplier-order-auto-tag">Sends {shopTime(order.autoSendAt)}</span> : order.hold ? <span className="supplier-order-auto-tag is-held">Held</span> : null}
          <span aria-hidden="true">{isOpen ? '▴' : '▾'}</span>
        </button>
        {isOpen ? (
          order.status === 'draft' ? (
            <DraftEditor order={order} items={data.items} request={request} onSaved={replace} canOrder={data.can.order} />
          ) : (
            <Receiver order={order} request={request} onSaved={replace} canReceive={data.can.receive} canOrder={data.can.order} />
          )
        ) : null}
      </li>
    );
  };

  return (
    <section className="admin-panel supplier-orders-panel">
      <div className="admin-panel-header">
        <div>
          <h2>Supplier orders</h2>
          <p className="admin-muted">Things you buy in are added to their supplier&rsquo;s draft by themselves when they run low (set Low at on them). Check it, send it, then add what comes in to stock.</p>
        </div>
        {data.can.order ? (
          <select value={newFor} onChange={(event) => start(event.target.value)} aria-label="Start an order">
            <option value="">+ New order…</option>
            {data.suppliers.map((supplier) => (
              <option key={supplier._id} value={supplier._id}>
                {supplier.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {error ? <p className="account-error">{error}</p> : null}
      {!current.length ? <p className="admin-muted">No open orders.{data.suppliers.length ? '' : ' Add suppliers under Recipes > Suppliers first.'}</p> : null}
      <ul className="supplier-order-list">{current.map(card)}</ul>
      {past.length ? (
        <>
          <button type="button" className="admin-link-button" onClick={() => setShowPast((value) => !value)}>
            {showPast ? 'Hide' : 'Show'} received and cancelled ({past.length})
          </button>
          {showPast ? <ul className="supplier-order-list">{past.map(card)}</ul> : null}
        </>
      ) : null}
    </section>
  );
}

export default SupplierOrdersPanel;
