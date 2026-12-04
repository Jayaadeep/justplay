import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import './Chip.css';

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
