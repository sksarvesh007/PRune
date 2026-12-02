import type { ReactElement } from 'react';

export function PruneLogo({ size = 24 }: { size?: number }): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect x="6" y="6" width="116" height="116" rx="26" fill="#0F172A" stroke="#334155" strokeWidth="3" />
      <line x1="38" y1="32" x2="38" y2="94" stroke="#A78BFA" strokeWidth="10" strokeLinecap="round" />
      <line x1="86" y1="40" x2="38" y2="76" stroke="#34D399" strokeWidth="10" strokeLinecap="round" />
      <line x1="62" y1="30" x2="96" y2="66" stroke="#F8FAFC" strokeWidth="6" strokeLinecap="round" opacity="0.92" />
      <circle cx="38" cy="32" r="10.5" fill="#A78BFA" />
      <circle cx="38" cy="32" r="4.5" fill="#0F172A" />
      <circle cx="38" cy="94" r="10.5" fill="#A78BFA" />
      <circle cx="38" cy="94" r="4.5" fill="#0F172A" />
      <circle cx="86" cy="40" r="10.5" fill="#34D399" />
      <circle cx="86" cy="40" r="4.5" fill="#0F172A" />
    </svg>
  );
}
