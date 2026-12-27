import { useId } from 'preact/hooks';

export interface BrandMarkProps {
  size?: number;
  className?: string;
}

export function BrandMark({ size = 24, className }: BrandMarkProps) {
  const gradientId = useId();

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      width={size}
      height={size}
      aria-hidden="true"
      class={className ? `jst-brand-mark ${className}` : 'jst-brand-mark'}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#4F46E5" />
          <stop offset="100%" stop-color="#2563EB" />
        </linearGradient>
      </defs>
      <rect
        x="4"
        y="4"
        width="120"
        height="120"
        rx="28"
        fill={`url(#${gradientId})`}
      />
      <rect
        x="5.5"
        y="5.5"
        width="117"
        height="117"
        rx="26.5"
        fill="none"
        stroke="#FFFFFF"
        stroke-opacity="0.18"
        stroke-width="2"
      />
      <rect
        x="15"
        y="33"
        width="98"
        height="62"
        rx="20"
        fill="none"
        stroke="#7DD3FC"
        stroke-opacity="0.45"
        stroke-width="5"
      />
      <rect
        x="20"
        y="38"
        width="88"
        height="52"
        rx="15"
        fill="#FFFFFF"
        fill-opacity="0.14"
        stroke="#FFFFFF"
        stroke-width="8"
      />
      <line
        x1="44"
        y1="49"
        x2="44"
        y2="79"
        stroke="#7DD3FC"
        stroke-width="9"
        stroke-linecap="round"
      />
      <line
        x1="61"
        y1="64"
        x2="88"
        y2="64"
        stroke="#FFFFFF"
        stroke-opacity="0.55"
        stroke-width="7"
        stroke-linecap="round"
      />
    </svg>
  );
}
