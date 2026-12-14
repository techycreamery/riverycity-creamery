import React, { useMemo, useState } from 'react';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function monthKey(day) {
  return day.slice(0, 7); // "2026-12"
}

function monthLabel(key) {
  const [year, month] = key.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function shiftMonth(key, by) {
  const [year, month] = key.split('-').map(Number);
  const date = new Date(year, month - 1 + by, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

// A month calendar. Only days in `availableDays` ("YYYY-MM-DD") can be picked; the
// rest (past days, holidays, days past the booking limit) are shown greyed out.
function DeliveryCalendar({ availableDays, selectedDay, onSelect }) {
  const available = useMemo(() => new Set(availableDays), [availableDays]);
  const firstMonth = availableDays.length ? monthKey(availableDays[0]) : '';
  const lastMonth = availableDays.length ? monthKey(availableDays[availableDays.length - 1]) : '';
  const [shownMonth, setShownMonth] = useState(() => (selectedDay ? monthKey(selectedDay) : firstMonth));
  const month = shownMonth && shownMonth >= firstMonth && shownMonth <= lastMonth ? shownMonth : firstMonth;

  const cells = useMemo(() => {
    if (!month) return [];
    const [year, monthNumber] = month.split('-').map(Number);
    const leading = new Date(year, monthNumber - 1, 1).getDay();
    const daysInMonth = new Date(year, monthNumber, 0).getDate();
    const list = Array.from({ length: leading }, () => null);
    for (let day = 1; day <= daysInMonth; day += 1) {
      list.push(`${month}-${String(day).padStart(2, '0')}`);
    }
    return list;
  }, [month]);

  if (!month) return null;

  return (
    <div className="delivery-calendar">
      <div className="delivery-calendar-head">
        <button
          type="button"
          className="delivery-calendar-nav"
          onClick={() => setShownMonth(shiftMonth(month, -1))}
          disabled={month <= firstMonth}
          aria-label="Previous month"
        >
          ‹
        </button>
        <strong aria-live="polite">{monthLabel(month)}</strong>
        <button
          type="button"
          className="delivery-calendar-nav"
          onClick={() => setShownMonth(shiftMonth(month, 1))}
          disabled={month >= lastMonth}
          aria-label="Next month"
        >
          ›
        </button>
      </div>
      <div className="delivery-calendar-grid" role="grid" aria-label={`Delivery dates, ${monthLabel(month)}`}>
        {WEEKDAYS.map((weekday) => (
          <span key={weekday} className="delivery-calendar-weekday" role="columnheader">{weekday}</span>
        ))}
        {cells.map((day, index) => {
          if (!day) return <span key={`blank-${index}`} />;
          const open = available.has(day);
          const selected = day === selectedDay;
          return (
            <button
              key={day}
              type="button"
              role="gridcell"
              className={`delivery-calendar-day${open ? '' : ' delivery-calendar-day-closed'}${selected ? ' delivery-calendar-day-selected' : ''}`}
              disabled={!open}
              aria-selected={selected}
              aria-label={new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) + (open ? '' : ', no deliveries')}
              onClick={() => onSelect(day)}
            >
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default DeliveryCalendar;
