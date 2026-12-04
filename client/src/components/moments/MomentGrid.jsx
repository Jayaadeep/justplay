import { Link } from 'react-router-dom';
import { Play, Video } from 'lucide-react';
import { EmptyState } from '@/components/ui';
import './MomentGrid.css';

export const compact = (number = 0) =>
  new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(number);

export function MomentTile({ moment, feed = false, maintainQuery = '' }) {
  const title = moment.caption || 'Watch cricket Moment';
  const href = feed ? '/moments?clip=' + moment._id + maintainQuery : '/moment/' + moment._id;
  return (
    <Link className="moment-tile" to={href} aria-label={title}>
      {moment.thumbnailUrl && <img src={moment.thumbnailUrl} loading="lazy" alt="" />}
      <span className="moment-tile-count">
        <Play size={13} fill="currentColor" />
        {compact(moment.viewsCount)}
      </span>
    </Link>
  );
}

export function MomentGrid({ items, emptyTitle = 'No Moments yet', action, to, onAction }) {
  if (!items?.length)
    return (
      <EmptyState icon={Video} title={emptyTitle} action={action} to={to} onAction={onAction} />
    );
  return (
    <div className="moment-grid">
      {items.map((moment) => (
        <MomentTile key={moment._id} moment={moment} />
      ))}
    </div>
  );
}
