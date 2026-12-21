import React, { useEffect, useState } from 'react';
import { currency, readAdminPlace, readAdminSession } from './adminApi';

// Reports → Sales, when looking at more than one store: the stores (or the
// territories inside this place) side by side for the same period. A row's
// "Look at" switches the whole back office to that store or group.
function Change({ value }) {
  if (value === null || value === undefined) return <span className="admin-muted">–</span>;
  const up = value >= 0;
  return <span className={up ? 'compare-up' : 'compare-down'}>{up ? '▲' : '▼'} {Math.abs(value).toLocaleString(undefined, { maximumFractionDigits: 0 })}%</span>;
}

function StoreComparison({ request, range, onLook }) {
  const [data, setData] = useState(null);
  const [view, setView] = useState('stores');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    request(`/reports/stores?${new URLSearchParams({ from: range[0], to: range[1] })}`)
      .then((payload) => {
        if (!live) return;
        setData(payload);
        setError('');
      })
      .catch((loadError) => live && setError(loadError.message));
    return () => {
      live = false;
    };
  }, [request, range]);

  const download = async () => {
    const session = readAdminSession();
    const place = readAdminPlace();
    const response = await fetch(`/api/admin/reports/stores.csv?${new URLSearchParams({ from: range[0], to: range[1] })}`, { headers: { ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}), ...(place ? { 'X-Place': place } : {}) } });
    if (!response.ok) {
      setError('Could not make the spreadsheet.');
      return;
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = `store-comparison-${range[0]}-to-${range[1]}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (error) return <div className="admin-card"><p className="account-error">{error}</p></div>;
  if (!data || data.byStore.length < 2) return null;
  const groups = data.byGroup.length > 1;
  const rows = groups && view === 'groups' ? data.byGroup : data.byStore;
  // "By territory" when every group here is a territory; "By group" when they're mixed.
  const levels = [...new Set(data.byGroup.filter((row) => row.kind === 'group').map((row) => row.level || 'Group'))];
  const groupWord = levels.length === 1 ? levels[0] : 'Group';
  const maxSales = Math.max(1, ...rows.map((row) => row.sales));

  return (
    <div className="admin-card store-compare">
      <div className="admin-panel-head">
        <h3>Compare stores</h3>
        <span className="store-compare-actions">
          {groups ? (
            <span className="admin-segmented" role="group" aria-label="Rows">
              <button type="button" className={view === 'groups' ? 'is-active' : ''} onClick={() => setView('groups')}>By {groupWord.toLowerCase()}</button>
              <button type="button" className={view === 'stores' ? 'is-active' : ''} onClick={() => setView('stores')}>By store</button>
            </span>
          ) : null}
          <button type="button" className="admin-button" onClick={download}>Download</button>
        </span>
      </div>
      <div className="store-compare-scroll">
        <table className="store-compare-table">
          <thead>
            <tr>
              <th scope="col">{view === 'groups' && groups ? groupWord : 'Store'}</th>
              <th scope="col">Sales</th>
              <th scope="col">vs before</th>
              <th scope="col">Orders</th>
              <th scope="col">Avg order</th>
              <th scope="col">Delivery</th>
              <th scope="col">Open now</th>
              <th scope="col">Low stock now</th>
              <th scope="col">Ordered from suppliers</th>
              <th scope="col"><span className="sr-only">Look at</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row">
                  {row.label}
                  {row.kind === 'group' ? <span className="admin-muted"> · {row.storeCount} store{row.storeCount === 1 ? '' : 's'}</span> : null}
                </th>
                <td>
                  <span className="store-compare-sales">
                    <span className="store-compare-bar" style={{ width: `${(row.sales / maxSales) * 100}%` }} aria-hidden="true" />
                    <span>{currency(row.sales)}</span>
                  </span>
                </td>
                <td><Change value={row.change} /></td>
                <td>{row.orders.toLocaleString()}</td>
                <td>{currency(row.averageOrder)}</td>
                <td>{row.orders ? `${row.deliveryShare}%` : '–'}</td>
                <td>{row.openOrders}</td>
                <td>{row.lowItems ? <span className={row.outItems ? 'compare-down' : ''}>{row.lowItems} low{row.outItems ? ` · ${row.outItems} out` : ''}</span> : <span className="admin-muted">None</span>}</td>
                <td>{row.supplierSpend ? currency(row.supplierSpend) : <span className="admin-muted">–</span>}</td>
                <td>
                  <button type="button" className="admin-link-button" onClick={() => onLook(row.key)}>Look at</button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">All</th>
              <td>{currency(data.total.sales)}</td>
              <td><Change value={data.total.change} /></td>
              <td>{data.total.orders.toLocaleString()}</td>
              <td>{currency(data.total.averageOrder)}</td>
              <td>{data.total.orders ? `${data.total.deliveryShare}%` : '–'}</td>
              <td>{data.total.openOrders}</td>
              <td>{data.total.lowItems ? `${data.total.lowItems} low` : '–'}</td>
              <td>{data.total.supplierSpend ? currency(data.total.supplierSpend) : '–'}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="admin-muted">Sales are order totals less refunds; cancelled orders aren&rsquo;t counted. &ldquo;vs before&rdquo; compares with the same number of days just before. Open orders and low stock are as of now.</p>
    </div>
  );
}

export default StoreComparison;
