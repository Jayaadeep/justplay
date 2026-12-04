import { haptic } from '@/utils/haptics';
import './Tabs.css';

export function Tabs({ items, value, onChange, className = '' }) {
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
            {key === value && <span className="tab-underline" />}
          </button>
        );
      })}
    </div>
  );
}
