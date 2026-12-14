import React, { useMemo, useState } from 'react';
import DeliveryCalendar from './DeliveryCalendar';

// Pick a day on a calendar, then one of that day's times. Used for both pickup and
// delivery. Each slot is { id, day: "YYYY-MM-DD", time, value }; `value` is what the
// form stores (a pickup time, or a delivery window label).
function TimeSlotPicker({ name, slots, value, onChange, dateLabel, timeLabel }) {
  const days = useMemo(() => [...new Set(slots.map((slot) => slot.day))], [slots]);
  const [pickedDay, setPickedDay] = useState('');
  const selectedSlotDay = slots.find((slot) => slot.value === value)?.day;
  const activeDay = selectedSlotDay || (days.includes(pickedDay) ? pickedDay : '') || days[0] || '';

  const chooseDay = (day) => {
    setPickedDay(day);
    if (selectedSlotDay && selectedSlotDay !== day) onChange('');
  };

  if (!days.length) return null;

  return (
    <div className="delivery-picker">
      <span className="delivery-picker-label">{dateLabel}</span>
      <DeliveryCalendar availableDays={days} selectedDay={activeDay} onSelect={chooseDay} />
      <p className="delivery-window-message">
        {new Date(`${activeDay}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
      </p>

      <span className="delivery-picker-label">{timeLabel}</span>
      <div className="delivery-time-list" role="radiogroup" aria-label={timeLabel}>
        {slots
          .filter((slot) => slot.day === activeDay)
          .map((slot) => (
            <label key={slot.id} className={`delivery-time-option${value === slot.value ? ' delivery-time-option-selected' : ''}`}>
              <input
                type="radio"
                name={name}
                value={slot.value}
                checked={value === slot.value}
                onChange={() => onChange(slot.value)}
                required
              />
              <span>{slot.time}</span>
            </label>
          ))}
      </div>
    </div>
  );
}

export default TimeSlotPicker;
