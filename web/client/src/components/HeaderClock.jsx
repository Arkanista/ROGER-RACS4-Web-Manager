import React, { useState, useEffect } from 'react';
import { ClockIcon } from './Icons.jsx';

export default function HeaderClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const timeStr = `${hours}:${minutes}:${seconds}`;

  const daysShort = ['nie.', 'pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.'];
  const dayNameShort = daysShort[now.getDay()];
  const day = String(now.getDate()).padStart(2, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const year = now.getFullYear();
  const dateStr = `${dayNameShort}, ${day}.${month}.${year}`;

  const fullDateTitle = now.toLocaleDateString('pl-PL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  return (
    <div
      className="header-clock"
      title={`Aktualny czas systemowy: ${fullDateTitle} ${timeStr}`}
    >
      <div className="header-clock-icon">
        <ClockIcon size={16} color="#38bdf8" />
      </div>
      <div className="header-clock-details">
        <div className="header-clock-time">{timeStr}</div>
        <div className="header-clock-date">{dateStr}</div>
      </div>
    </div>
  );
}
