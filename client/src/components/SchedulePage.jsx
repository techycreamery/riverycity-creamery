import React, { useEffect, useState } from 'react';
import Footer from './Footer';
import SiteHeader from './SiteHeader';
import TimeSlotPicker from './TimeSlotPicker';
import { OrderLines, readJson } from './PayPage';

function currentLabel(order) {
  if (order.fulfillmentMethod === 'delivery') return order.deliveryWindow || 'Not chosen yet';
  if (!order.pickupTime) return 'Not chosen yet';
  const [day, time] = order.pickupTime.split('T');
  const [hour, minute] = time.split(':').map(Number);
  const date = new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  return `${date}, ${((hour + 11) % 12) + 1}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}

// /schedule/:token — choose or change the pickup or delivery time for an order.
function SchedulePage({ token, openCart, cartCount = 0 }) {
  const [order, setOrder] = useState(null);
  const [slots, setSlots] = useState([]);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch(`/api/schedule/${encodeURIComponent(token)}`)
      .then(readJson)
      .then((payload) => {
        setOrder(payload.order);
        setSlots(payload.slots || []);
      })
      .catch((loadError) => setError(loadError.message));
  }, [token]);

  const kind = order?.fulfillmentMethod === 'delivery' ? 'delivery' : 'pickup';

  const save = async () => {
    setLoading(true);
    setError('');
    try {
      const payload = await readJson(
        await fetch(`/api/schedule/${encodeURIComponent(token)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value })
        })
      );
      setOrder(payload.order);
      setSaved(true);
      setValue('');
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <section className="account-hero">
        <div className="section">
          <SiteHeader openCart={openCart} cartCount={cartCount} />
          <div className="account-page-grid">
            <div className="account-page-copy">
              <span className="eyebrow">{kind === 'delivery' ? 'Delivery time' : 'Pickup time'}</span>
              <h1>{order ? `Choose your ${kind} time` : 'Your order'}</h1>
              <p>{order ? `Order #${order.reference}. Current ${kind} time: ${currentLabel(order)}.` : 'Loading your order...'}</p>
              {saved ? <p className="account-success">Saved. Your {kind} time is now {currentLabel(order)}.</p> : null}
            </div>
            <div className="account-card">
              {order ? (
                <>
                  {order.cancelled ? (
                    <p className="account-error">This order was cancelled. Please contact the creamery.</p>
                  ) : (
                    <>
                      <TimeSlotPicker
                        name="scheduleSlot"
                        slots={slots}
                        value={value}
                        onChange={setValue}
                        dateLabel={kind === 'delivery' ? 'Delivery date' : 'Pickup date'}
                        timeLabel={kind === 'delivery' ? 'Delivery time' : 'Pickup time'}
                      />
                      <button type="button" className="button button-primary" onClick={save} disabled={!value || loading}>
                        {loading ? 'Saving...' : `Save ${kind} time`}
                      </button>
                    </>
                  )}
                  <h2>Your order</h2>
                  <OrderLines order={order} />
                </>
              ) : null}
              {error ? <p className="account-error">{error}</p> : null}
            </div>
          </div>
        </div>
      </section>
      <Footer />
    </>
  );
}

export default SchedulePage;
