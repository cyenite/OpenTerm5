import { useId } from 'react';

interface BrandMarkProps {
  size?: number;
}

// The OpenTerm mark, drawn inline so the letter takes the text colour of the theme. The shapes
// are those of `src/assets/brand/openterm-mark.svg`.
export function BrandMark({ size = 44 }: BrandMarkProps) {
  const id = useId();
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="14" y1="14" x2="106" y2="106">
          <stop offset="0" stopColor="#4DA8FF" />
          <stop offset="1" stopColor="#0A84FF" />
        </linearGradient>
      </defs>
      <path d="M 103.6 53.9 A 44 44 0 1 1 72.1 17.7" fill="none" stroke={`url(#${id})`} strokeWidth="15" strokeLinecap="round" />
      <circle cx="87.1" cy="25.3" r="8.4" fill="#30D158" />
      <g fill="none" stroke="currentColor" strokeWidth="10.8" strokeLinecap="round">
        <path d="M 42.4 42.4 H 77.6" />
        <path d="M 60.0 42.4 V 79.4" />
      </g>
    </svg>
  );
}
