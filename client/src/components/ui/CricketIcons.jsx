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
