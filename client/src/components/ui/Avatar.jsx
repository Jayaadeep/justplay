import { useState } from 'react';
import './Avatar.css';

export function Avatar({ person, size = 40, ring = false, className = '' }) {
  const [brokenUrl, setBrokenUrl] = useState('');
  const name = person?.name || person?.guestName || person?.username || 'Player';
  const image = person?.avatarUrl;
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
  return (
    <span
      className={'avatar ' + (ring ? 'avatar-ring ' : '') + className}
      style={{ '--avatar-size': size + 'px' }}
      aria-hidden="true"
    >
      {image && image !== brokenUrl ? (
        <img src={image} alt="" loading="lazy" onError={() => setBrokenUrl(image)} />
      ) : (
        initials
      )}
    </span>
  );
}
