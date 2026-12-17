interface SynkoMarkProps {
  size?: number;
  monochrome?: boolean;
}

/**
 * Synko Interlock brand mark — two 180°-symmetric stepped halves forming a geometric S.
 * Upper half uses Synko Cobalt (#3B82F6); lower half inherits `currentColor` so it adapts
 * cleanly to both dark (`#EDEDEF`) and light (`#111214`) surfaces.
 */
export function SynkoMark({ size = 18, monochrome = false }: SynkoMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 256 256"
      width={size}
      height={size}
      role="img"
      aria-label="Synko"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <path
        fill={monochrome ? 'currentColor' : '#3B82F6'}
        d="M 214 28 L 80 28 L 40 68 L 40 118 L 82 160 L 120 122 L 80 122 L 80 66 L 176 66 Z"
      />
      <path
        fill="currentColor"
        d="M 42 228 L 176 228 L 216 188 L 216 138 L 174 96 L 136 134 L 176 134 L 176 190 L 80 190 Z"
      />
    </svg>
  );
}
