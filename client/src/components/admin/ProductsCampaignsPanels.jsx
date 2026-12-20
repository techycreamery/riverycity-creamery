import React, { useCallback, useEffect, useState } from 'react';
import { currency } from './adminApi';
import RatingRequestsCard from './RatingRequestsCard';

const blankProduct = { name: '', category: '', price: '', status: 'Active', description: '' };
const blankCampaign = { name: '', channel: 'Email', audience: '', scheduledFor: '', content: '', status: 'Draft' };

function useList(request, path, key) {
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setItems((await request(path))[key] || []);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request, path, key]);
  useEffect(() => {
    load();
  }, [load]);
  return { items, setItems, error, setError };
}

export function ProductsPanel({ request, canEdit }) {
  const { items, setItems, error, setError } = useList(request, '/products', 'products');
  const [form, setForm] = useState(blankProduct);
  const field = (name) => ({ value: form[name], onChange: (event) => setForm({ ...form, [name]: event.target.value }) });

  const save = async (event) => {
    event.preventDefault();
    try {
      const payload = await request('/products', { method: 'POST', body: { ...form, price: Number(form.price) } });
      setItems((current) => [payload.product || payload, ...current]);
      setForm(blankProduct);
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  return (
    <div className="admin-grid-two">
      {canEdit ? (
        <form className="admin-card admin-form-card" onSubmit={save}>
          <h2>Add product</h2>
          <label>Name<input {...field('name')} required /></label>
          <label>Category<input {...field('category')} required /></label>
          <label>Price<input type="number" min="0" step="0.01" {...field('price')} required /></label>
          <label>Status<input {...field('status')} /></label>
          <label>Description<textarea rows="4" {...field('description')} /></label>
          <button type="submit" className="button button-primary">Save Product</button>
          {error ? <p className="account-error">{error}</p> : null}
        </form>
      ) : null}
      <div className="admin-card">
        <h2>Products</h2>
        <p className="admin-muted">The website menu and prices are set in the site's code; this list is for extra items.</p>
        <div className="admin-list">
          {items.map((product) => (
            <article className="admin-list-item" key={product._id}>
              <strong>{product.name}</strong>
              <span>{product.category}</span>
              <span>{currency(product.price)} • {product.status}</span>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CampaignsPanel({ request }) {
  const { items, setItems, error, setError } = useList(request, '/campaigns', 'campaigns');
  const [form, setForm] = useState(blankCampaign);
  const field = (name) => ({ value: form[name], onChange: (event) => setForm({ ...form, [name]: event.target.value }) });

  const save = async (event) => {
    event.preventDefault();
    try {
      const payload = await request('/campaigns', { method: 'POST', body: form });
      setItems((current) => [payload.campaign || payload, ...current]);
      setForm(blankCampaign);
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  return (
    <div className="campaigns-stack">
    <RatingRequestsCard request={request} />
    <div className="admin-grid-two">
      <form className="admin-card admin-form-card" onSubmit={save}>
        <h2>Plan a campaign</h2>
        <label>Name<input {...field('name')} required /></label>
        <label>Audience<input {...field('audience')} required /></label>
        <label>Channel<input {...field('channel')} /></label>
        <label>Scheduled for<input {...field('scheduledFor')} placeholder="Dec 18, 10:00 AM" /></label>
        <label>Status<input {...field('status')} /></label>
        <label>Content<textarea rows="6" {...field('content')} required /></label>
        <button type="submit" className="button button-primary">Save Campaign</button>
        {error ? <p className="account-error">{error}</p> : null}
      </form>
      <div className="admin-card">
        <h2>Campaigns</h2>
        <div className="admin-list">
          {items.map((campaign) => (
            <article className="admin-list-item" key={campaign._id}>
              <strong>{campaign.name}</strong>
              <span>{campaign.audience}</span>
              <span>{campaign.channel} • {campaign.status}</span>
            </article>
          ))}
        </div>
      </div>
    </div>
    </div>
  );
}
