import { T } from './theme';

/** Aimable mark: a bold "A" chevron with a gold crosshair dot in its hollow. Same drawing as public/favicon.svg. */
export function Logo({ size = 28, tile = false }: { size?: number; tile?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="logo">
      {tile && <rect width="64" height="64" rx="12" fill={T.bg} />}
      <path d="M32 7 L57 57 H44.5 L32 31 L19.5 57 H7 Z" fill={T.ivory} />
      <circle cx="32" cy="47" r="5" fill={T.gold} />
    </svg>
  );
}
