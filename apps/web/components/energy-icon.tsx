import type { SVGProps } from "react";

const drawings = {
  moon: <path d="M20.7 14.4A9 9 0 0 1 9.6 3.3a9 9 0 1 0 11.1 11.1Z" />,
  system: <><rect x="2" y="4" width="20" height="14" rx="2" /><path d="M12 18v3m-4 0h8" /></>,
  bill: <path d="M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21zM9 8h6m-6 5h4" />,
  ask: <path d="M20 13a5 5 0 0 1-5 5H9l-5 3v-8a8 8 0 1 1 16 0ZM9 11h6m-6 3h3" />,
  person: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 7 0 0 1 16 0" /></>,
  explore: <><circle cx="12" cy="12" r="10" /><path d="m16 8-2 6-6 2 2-6z" /></>,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
    </>
  ),
  battery: (
    <>
      <rect x="3" y="7" width="16" height="10" rx="2" />
      <path d="M22 10v4M7 10v4m4-4v4" />
    </>
  ),
  grid: (
    <>
      <path d="M4 21h16M6 21l4-16h4l4 16M7 15h10m-9-5h8M10 5l2-3 2 3" />
    </>
  ),
  home: (
    <>
      <path d="M3 11l9-8 9 8M5 10v10h14V10m-9 10v-6h4v6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  plan: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M8 3v4m8-4v4M4 10h16M8 14h4m2 3h2" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 6h7m4 0h5M4 12h3m4 0h9M4 18h10m4 0h2" />
      <circle cx="13" cy="6" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="16" cy="18" r="2" />
    </>
  ),
  history: (
    <>
      <path d="M3 12a9 9 0 1 1 3 7M3 5v7h7m2-5v5l3 2" />
    </>
  ),
  arrow: (
    <>
      <path d="M4 12h15m-6-6 6 6-6 6" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  bell: (
    <>
      <path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zm5 3a2 2 0 0 0 4 0" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v3m0 12v3M3 12h3m12 0h3M6 6l2 2m8 8 2 2m0-12-2 2m-8 8-2 2" />
    </>
  ),
} as const;

export type EnergyIconName = keyof typeof drawings;

export function EnergyIcon({
  name,
  ...props
}: SVGProps<SVGSVGElement> & { name: EnergyIconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {drawings[name]}
    </svg>
  );
}

export function PulseMark() {
  return (
    <svg
      viewBox="0 0 32 32"
      width="29"
      height="29"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3 21h6.5l5-13 4 16L22 14h7"
        stroke="currentColor"
        strokeWidth="2.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="3" cy="21" r="2.4" fill="currentColor" />
      <circle cx="29" cy="14" r="2.4" fill="currentColor" />
    </svg>
  );
}
