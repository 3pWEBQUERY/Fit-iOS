import { APP_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

/** Bildmarke: offener Ring mit Verlauf (angelehnt an den Kalorien-Ring der App). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7", className)} aria-hidden="true">
      <defs>
        <linearGradient id="logo-gradient" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="oklch(0.6 0.24 285)" />
          <stop offset="60%" stopColor="oklch(0.62 0.26 355)" />
          <stop offset="100%" stopColor="oklch(0.74 0.19 45)" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="oklch(0.16 0.02 285)" />
      <circle
        cx="16"
        cy="16"
        r="8.5"
        fill="none"
        stroke="url(#logo-gradient)"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray="40 14"
        transform="rotate(-90 16 16)"
      />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
      <LogoMark />
      <span className="text-lg">{APP_NAME}</span>
    </span>
  );
}
