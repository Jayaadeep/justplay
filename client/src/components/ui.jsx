import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Activity,
  AlertCircle,
  Check,
  ChevronLeft,
  CircleDashed,
  CloudOff,
  Radio,
  X,
} from 'lucide-react';
import { errorText } from '../api';
import { haptic } from '../hooks';
import { useUI } from '../store';

export function Bat({ size = 24, ...props }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="m14 8 4.5-4.5a1.4 1.4 0 0 1 2 2L16 10M5 21l-2-2 8.5-11L17 13.5 6 22l-1-1Zm1-4 2 2" />
    </svg>
  );
}

export function Ball({ size = 24, ...props }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      aria-hidden="true"
      {...props}
    >
      <circle cx="12" cy="12" r="8.5" />
      <path d="M6 6c2 6 6 10 12 12M8 4.5c2 6 5.5 9.5 11.5 11.5" />
    </svg>
  );
}

export function Brand({ markOnly = false, className = '' }) {
  return (
    <span className={'brand ' + className} aria-label="Just Play">
      <span className="brand-mark" aria-hidden="true">
        <svg width="36" height="36" viewBox="0 0 36 36" focusable="false">
          <path
            fill="var(--brand-face)"
            fillRule="evenodd"
            d="M6.1 8.4c0-2.7 2.9-4.4 5.3-3.1l13.5 7.8C21.7 19.2 15 23.1 6.1 23.4V8.4Z
             M9.1 19.3h1.45v2.1H9.1Z
             M13.1 18.55l1.4-.42.65 2.03-1.4.42Z
             M17.05 16.95l1.28-.69 1.02 1.88-1.28.69Z
             M20.35 14.25l1.11-.94 1.4 1.63-1.11.94Z"
          />
          <path
            fill="var(--brand-edge)"
            d="m26.7 14.15 3.9 2.25c2.05 1.18 2.05 3.42 0 4.6L11.4 32.1c-2.4 1.3-5.3-.4-5.3-3v-3.7c9.4-.3 17.1-4.6 20.6-11.25Z"
          />
        </svg>
      </span>
      {!markOnly && <span className="brand-word">Just Play</span>}
    </span>
  );
}

export function Button({
  children,
  variant = 'primary',
  to,
  busy = false,
  disabled = false,
  className = '',
  onClick,
  type = 'button',
  ...props
}) {
  const attributes = {
    className: 'button button-' + variant + ' ' + className,
    onClick: (event) => {
      if (disabled || busy) {
        event.preventDefault();
        return;
      }
      haptic();
      onClick?.(event);
    },
    'aria-busy': busy || undefined,
    ...props,
  };
  if (to)
    return (
      <Link to={to} aria-disabled={disabled || busy} {...attributes}>
        {children}
      </Link>
    );
  return (
    <button type={type} disabled={disabled || busy} {...attributes}>
      {busy && <CircleDashed className="spin" size={19} />}
      {children}
    </button>
  );
}

export function IconButton({ label, children, className = '', ...props }) {
  return (
    <Button
      variant="icon"
      aria-label={label}
      title={label}
      className={'icon-button ' + className}
      {...props}
    >
      {children}
    </Button>
  );
}

export function Field({ label, error, end, textarea, className = '', id, ...props }) {
  const autoId = useId();
  const fieldId = id || autoId;
  const controlProps = {
    ...props,
    id: fieldId,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? fieldId + '-error' : props['aria-describedby'],
    placeholder: props.placeholder || ' ',
  };
  return (
    <div className={'field ' + (error ? 'field-error ' : '') + className}>
      <div className={'field-box ' + (end ? 'field-with-end' : '')}>
        {textarea ? <textarea {...controlProps} /> : <input {...controlProps} />}
        <label htmlFor={fieldId}>{label}</label>
        {end && <span className="field-end">{end}</span>}
      </div>
      {error && (
        <div className="field-message" id={fieldId + '-error'}>
          {error}
        </div>
      )}
    </div>
  );
}

export function SelectField({ label, children, ...props }) {
  return (
    <label className="select-field">
      <span>{label}</span>
      <select {...props}>{children}</select>
    </label>
  );
}

export function Toggle({ label, description, checked, onChange }) {
  return (
    <label className="toggle-row">
      <span>
        <strong>{label}</strong>
        {description && <small>{description}</small>}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => {
          haptic();
          onChange(event.target.checked);
        }}
      />
      <span className="toggle-track" aria-hidden="true" />
    </label>
  );
}

export function Chip({ children, selected = false, onClick, to, className = '', ...props }) {
  const classes = 'chip ' + (selected ? 'chip-selected ' : '') + className;
  if (to)
    return (
      <Link className={classes} to={to} {...props}>
        {children}
      </Link>
    );
  if (onClick)
    return (
      <Button
        variant="chip"
        className={classes}
        aria-pressed={selected}
        onClick={onClick}
        {...props}
      >
        {children}
      </Button>
    );
  return (
    <span className={classes} {...props}>
      {children}
    </span>
  );
}

export function Tabs({ items, value, onChange, className = '' }) {
  const group = useId();
  return (
    <div role="tablist" className={'tabs ' + className}>
      {items.map((item) => {
        const [key, label] = Array.isArray(item) ? item : [item, item];
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={key === value}
            onClick={() => {
              haptic();
              onChange(key);
            }}
          >
            {label}
            {key === value && (
              <motion.span
                layoutId={group}
                className="tab-underline"
                transition={{ type: 'spring', stiffness: 440, damping: 38 }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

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

export function LiveBadge({ label = 'LIVE', icon = false }) {
  return (
    <span className="live-badge">
      {icon ? <Radio size={14} /> : <i />}
      {label}
    </span>
  );
}

export function AnimatedNumber({ value, className = '' }) {
  const reduced = useReducedMotion();
  return (
    <span className={'animated-number ' + className}>
      <span className="sr-only">{value}</span>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={value}
          aria-hidden="true"
          initial={reduced ? { opacity: 0 } : { y: '38%', opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={reduced ? { opacity: 0 } : { y: '-38%', opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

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

export function Empty({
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

export const EmptyState = Empty;

export function ErrorState({ error, retry }) {
  return (
    <Empty
      icon={navigator.onLine ? AlertCircle : CloudOff}
      title={navigator.onLine ? 'That didn’t load' : 'You’re offline'}
      detail={error ? errorText(error) : 'Check your connection and try again.'}
      action={retry ? 'Try again' : 'Back home'}
      to={retry ? undefined : '/'}
      onAction={retry}
    />
  );
}

export function PageHeading({ title, detail, back, aside }) {
  return (
    <header className="page-heading">
      {back && (
        <IconButton
          label="Go back"
          to={typeof back === 'string' ? back : undefined}
          onClick={typeof back === 'function' ? back : undefined}
        >
          <ChevronLeft />
        </IconButton>
      )}
      <div>
        <h1>{title}</h1>
        {detail && <p>{detail}</p>}
      </div>
      {aside && <div className="page-heading-aside">{aside}</div>}
    </header>
  );
}

export function SectionHeading({ title, icon: Icon, to, label = 'See all', action, tone }) {
  return (
    <header className={'section-heading ' + (tone || '')}>
      <h2>
        {Icon && <Icon size={20} />} {title}
      </h2>
      {to && (
        <Button variant="ghost" to={to}>
          {label}
        </Button>
      )}
      {action}
    </header>
  );
}

export function Sheet({ title, children, onClose, className = '', footer }) {
  const ref = useRef(null);
  const close = useRef(onClose);
  const reduced = useReducedMotion();
  const labelId = useId();
  close.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={labelId}
      className="sheet-dialog"
      onCancel={(event) => {
        event.preventDefault();
        close.current();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close.current();
      }}
    >
      <motion.div
        className={'sheet ' + className}
        initial={reduced ? { opacity: 0 } : { y: 100, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 400, damping: 34 }}
        onClick={(event) => event.stopPropagation()}
      >
        <motion.div
          className="sheet-handle-zone"
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={0.32}
          onDragEnd={(_event, info) => {
            if (info.offset.y > 50 || info.velocity.y > 430) close.current();
          }}
        >
          <span className="sheet-handle" />
        </motion.div>
        <header className="sheet-header">
          <h2 id={labelId}>{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X size={20} />
          </IconButton>
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-footer">{footer}</div>}
      </motion.div>
    </dialog>
  );
}

export function ToastRegion() {
  const toast = useUI((state) => state.toast);
  const dismiss = useUI((state) => state.hideToast);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => dismiss(toast.id), toast.timeout ?? 3000);
    return () => clearTimeout(timer);
  }, [dismiss, toast]);
  return (
    <div className="toast-region" role="status">
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ y: -16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -12, opacity: 0 }}
            className={'toast ' + (toast.kind === 'error' ? 'toast-error' : '')}
          >
            {toast.kind === 'error' ? <AlertCircle size={20} /> : <Check size={20} />}
            <span>{toast.message}</span>
            {toast.action && (
              <Button
                variant="ghost"
                onClick={() => {
                  dismiss(toast.id);
                  toast.action.run();
                }}
              >
                {toast.action.label}
              </Button>
            )}
            <IconButton label="Dismiss message" onClick={() => dismiss(toast.id)}>
              <X size={17} />
            </IconButton>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const confettiPieces = Array.from({ length: 14 }, (_, index) => ({
  id: 'confetti-' + index,
  angle: index * 25.7 + 'deg',
  distance: 44 + (index % 4) * 24 + 'px',
  delay: (index % 5) * 16 + 'ms',
}));

export function Confetti({ className = '' }) {
  return (
    <div className={'confetti ' + className} aria-hidden="true">
      {confettiPieces.map((piece) => (
        <i
          key={piece.id}
          style={{
            '--angle': piece.angle,
            '--distance': piece.distance,
            '--delay': piece.delay,
          }}
        />
      ))}
    </div>
  );
}
