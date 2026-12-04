import { Link } from 'react-router-dom';
import { CircleDashed } from 'lucide-react';
import { haptic } from '@/utils/haptics';
import './Button.css';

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
