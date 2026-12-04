import { Activity, AlertCircle, CloudOff } from 'lucide-react';
import { errorText } from '@/api/apiClient';
import { Button } from '@/components/ui/Button';
import './Feedback.css';

export function Skeleton({ className = '' }) {
  return <div className={'skeleton ' + className} aria-hidden="true" />;
}

export function PageSkeleton() {
  return (
    <div className="page stack" role="status" aria-label="Loading">
      <Skeleton className="skeleton-line" />
      <Skeleton className="skeleton-hero" />
      <div className="skeleton-grid">
        <Skeleton />
        <Skeleton />
        <Skeleton />
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  detail,
  icon: Icon = Activity,
  action,
  to,
  onAction,
  secondaryAction,
  secondaryTo,
  onSecondary,
}) {
  return (
    <div className="empty-state">
      <div className="empty-art">
        <Icon size={26} strokeWidth={2} />
      </div>
      <h3>{title}</h3>
      {detail && <p>{detail}</p>}
      {(action || secondaryAction) && (
        <div className="inline wrap" style={{ justifyContent: 'center', marginTop: 4 }}>
          {action && (
            <Button to={to} onClick={onAction}>
              {action}
            </Button>
          )}
          {secondaryAction && (
            <Button variant="secondary" to={secondaryTo} onClick={onSecondary}>
              {secondaryAction}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function ErrorState({ error, retry }) {
  return (
    <EmptyState
      icon={navigator.onLine ? AlertCircle : CloudOff}
      title={navigator.onLine ? 'That didn’t load' : 'You’re offline'}
      detail={error ? errorText(error) : 'Check your connection and try again.'}
      action={retry ? 'Try again' : 'Back home'}
      to={retry ? undefined : '/'}
      onAction={retry}
    />
  );
}
