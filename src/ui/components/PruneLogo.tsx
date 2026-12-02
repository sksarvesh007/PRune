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
      <rect x="6" y="6" width="116" height="116" rx="28" fill="#0B1120" stroke="#1E293B" strokeWidth="2" />

      {/* Curved merge branch */}
      <path
        d="M42 34 H64 C76 34 84 42 84 54 V92"
        stroke="#8B5CF6"
        strokeWidth="12"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Clean diagonal prune cut across the branch */}
      <line x1="68" y1="74" x2="98" y2="48" stroke="#0B1120" strokeWidth="13" strokeLinecap="butt" />
      <line x1="70" y1="72" x2="96" y2="49" stroke="#A78BFA" strokeWidth="6" strokeLinecap="round" />

      {/* Right merge node */}
      <circle cx="84" cy="92" r="14" fill="#8B5CF6" />
      <circle cx="84" cy="92" r="6.5" fill="#0B1120" />

      {/* Main emerald trunk */}
      <line x1="42" y1="34" x2="42" y2="92" stroke="#10B981" strokeWidth="12" strokeLinecap="round" />
      <circle cx="42" cy="34" r="14" fill="#10B981" />
      <circle cx="42" cy="34" r="6.5" fill="#0B1120" />
      <circle cx="42" cy="92" r="14" fill="#10B981" />
      <circle cx="42" cy="92" r="6.5" fill="#0B1120" />
    </svg>
  );
}
