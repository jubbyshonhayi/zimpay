const iconContent = {
  bank: (
    <>
      <path d="M3 9h18M5 9v9m4-9v9m6-9v9m4-9v9M3 21h18M2 9l10-6 10 6" />
    </>
  ),
  chevron: <path d="m9 18 6-6-6-6" />,
  lock: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3" />
    </>
  ),
  deposit: <path d="M12 3v12m0 0 5-5m-5 5-5-5M4 20h16" />,
  qr: (
    <>
      <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3z" />
      <path d="M14 14h3v3h-3zm5 0h2m-7 5v2m5-4v4h2" />
    </>
  ),
  send: <path d="M5 19 19 5m0 0h-7m7 0v7" />,
  withdraw: <path d="M12 15V3m0 0 5 5m-5-5-5 5M4 20h16" />,
  scan: (
    <>
      <path d="M4 8V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3m-8 0H5a1 1 0 0 1-1-1v-3" />
      <path d="M4 12h16" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
};

function Icon({ name, size = 20, className }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
    >
      {iconContent[name]}
    </svg>
  );
}

export default Icon;
