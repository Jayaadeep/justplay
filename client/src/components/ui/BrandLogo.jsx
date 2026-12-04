import './BrandLogo.css';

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
