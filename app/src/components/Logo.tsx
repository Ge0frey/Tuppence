// The Tuppence logo: static SVGs copied from logo-brand/final into public/brand (filled
// paths, no font). "notice" is the primary lockup (landing); "lockup" is the stamp and
// name (top bars). The alt text gives the surrounding link its name.
const LOGOS = {
  notice: { src: "/brand/logo-primary.svg", width: 665, height: 312 },
  lockup: { src: "/brand/logo-secondary.svg", width: 768, height: 151 },
} as const;

export function Logo({ variant, className }: { variant: keyof typeof LOGOS; className?: string }) {
  const l = LOGOS[variant];
  return <img className={className} src={l.src} width={l.width} height={l.height} alt="Tuppence" decoding="async" />;
}
