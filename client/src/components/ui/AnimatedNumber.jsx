import './AnimatedNumber.css';

export function AnimatedNumber({ value, className = '' }) {
  return (
    <span className={'animated-number ' + className}>
      <span className="sr-only">{value}</span>
      <span key={value} className="jp-num-enter" aria-hidden="true">
        {value}
      </span>
    </span>
  );
}
