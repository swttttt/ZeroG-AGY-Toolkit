/** ZeroG mark ("Drift Z"): a Z coming apart in zero gravity, its top stroke drifting away. Uses currentColor + accent. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <rect x="6" y="22.9" width="20" height="4.6" rx="1.1" fill="currentColor" />
      <path d="M17.41 13.05H24.41L15.19 20.85H8.19Z" fill="currentColor" />
      <rect x="6" y="6" width="20" height="4.6" rx="1.1" fill="var(--accent)" transform="translate(0.4 -0.2) rotate(-8 16 8.3)" />
    </svg>
  );
}
