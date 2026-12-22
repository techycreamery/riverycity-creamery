import React, { useCallback, useEffect, useMemo, useState } from 'react';
import SuppliesView from './SuppliesView';

// Inventory > Stock: what's at or under its Low at level (or out) right now, and
// every change: sold, made, used to make, counted, edited, back from a cancel.
// Counts change by themselves; Low at and Fill to are set on each ingredient,
// recipe and product (or a product's size). Supplies (containers, lids, napkins)
// have their own list here: SuppliesView.
const REASON_FILTERS = [
  ['', 'All changes'],
  ['sale', 'Sold'],
  ['made', 'Made'],
  ['used', 'Used to make'],
  ['count', 'Counted'],
  ['saved', 'Edited'],
  ['return', 'Back from a cancel']
];
const amount = (value) => (value == null ? '' : String(Math.round(value * 100) / 100));
const when = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

function StockPanel({ request, onOpenOrder, canEdit = false, canStock = canEdit }) {
  const [view, setView] = useState('changes');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await request('/stock?limit=500'));
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);
  useEffect(() => {
    load();
  }, [load]);

  const moves = useMemo(() => {
    const words = search.trim().toLowerCase();
    return (data?.moves || []).filter((entry) => (!reason || entry.reason === reason) && (!words || entry.name.toLowerCase().includes(words)));
  }, [data, reason, search]);

  const viewSwitch = (
    <div className="admin-segmented" role="group" aria-label="Stock view">
      {[['changes', 'Low and history'], ['supplies', 'Supplies']].map(([id, label]) => (
        <button key={id} type="button" className={view === id ? 'is-active' : ''} aria-pressed={view === id} onClick={() => { setView(id); if (id === 'changes') load(); }}>
          {label}
        </button>
      ))}
    </div>
  );

  if (view === 'supplies') {
    return (
      <section className="admin-panel stock-panel">
        {viewSwitch}
        <SuppliesView request={request} canEdit={canEdit} canStock={canStock} />
      </section>
    );
  }

  if (!data) return <section className="admin-panel">{error ? <p className="account-error">{error}</p> : <p className="admin-muted">Loading stock…</p>}</section>;

  return (
    <section className="admin-panel stock-panel">
      {viewSwitch}
      <div className="admin-panel-header">
        <div>
          <h2>Stock</h2>
          <p className="admin-muted">
            Counts change by themselves: sales take off what&rsquo;s sold when an order is ready, and &ldquo;Made&rdquo; in the Schedule adds what was made and takes off what went into it. Set &ldquo;Low at&rdquo; on an ingredient, recipe or product size to get a task when it runs low.
          </p>
        </div>
        <button type="button" className="admin-button" onClick={load}>
          Refresh
        </button>
      </div>
      {error ? <p className="account-error">{error}</p> : null}

      <h3>Low now {data.low.length ? `(${data.low.length})` : ''}</h3>
      {!data.low.length ? <p className="admin-muted">Nothing is low. Only things that are counted and have a Low at level (or run out) show here.</p> : null}
      <ul className="stock-low-list">
        {data.low.map((entry) => (
          <li key={`${entry.itemId}:${entry.lineId}`} className={entry.onHand === 0 ? 'is-out' : ''}>
            <strong>{entry.name}</strong>
            <span className="stock-change is-down">
              {entry.onHand === 0 ? 'Out' : `${amount(entry.onHand)} ${entry.unit}`}
            </span>
            <small>
              {entry.made ? 'Make more' : 'Order more'}
              {entry.toFill != null ? `: ${amount(entry.toFill)} ${entry.unit} to fill back to ${amount(entry.fillTo)}` : ''}
              {entry.reorderAt != null ? ` · Low at ${amount(entry.reorderAt)}` : ''}
              {entry.supplier ? ` · ${entry.supplier}` : ''}
            </small>
          </li>
        ))}
      </ul>

      <div className="stock-history-head">
        <h3>History</h3>
        <div className="admin-field-row">
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search items" aria-label="Search stock history" />
          <select value={reason} onChange={(event) => setReason(event.target.value)} aria-label="Which changes">
            {REASON_FILTERS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {!moves.length ? <p className="admin-muted">No stock changes yet.</p> : null}
      <ul className="stock-moves">
        {moves.map((entry) => (
          <li key={entry._id}>
            <strong>{entry.name}</strong>
            <span className={`stock-change${entry.change < 0 ? ' is-down' : entry.change > 0 ? ' is-up' : ''}`}>
              {entry.change == null ? `${amount(entry.onHand)}` : `${entry.change > 0 ? '+' : ''}${amount(entry.change)}`} {entry.unit}
            </span>
            <small>
              {entry.reasonLabel}
              {entry.orderRef ? (
                <>
                  {' '}
                  <button type="button" className="admin-link-button" onClick={() => onOpenOrder?.(entry.orderId)}>
                    #{entry.orderRef}
                  </button>
                </>
              ) : null}
              {entry.note && entry.reason === 'used' ? ` · ${entry.note}` : ''} · {amount(entry.onHand)} {entry.unit} after · {entry.by} · {when(entry.at)}
            </small>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default StockPanel;
