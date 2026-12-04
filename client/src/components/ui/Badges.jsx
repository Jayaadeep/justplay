import { Radio } from 'lucide-react';
import './Badges.css';

export function LiveBadge({ label = 'LIVE', icon = false }) {
  return (
    <span className="live-badge">
      {icon ? <Radio size={14} /> : <i />}
      {label}
    </span>
  );
}
