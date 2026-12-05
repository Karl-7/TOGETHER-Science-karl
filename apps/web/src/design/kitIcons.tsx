// Pictograms for the kit's snap-in modules. Simple, chunky shapes that read at a glance.
import type { ReactNode } from 'react';

export type KitModuleId =
  | 'distance_sensor'
  | 'icm40608'
  | 'microphone'
  | 'aht20'
  | 'scd40'
  | 'soil_sensor'
  | 'rotary_encoder'
  | 'button'
  | 'neopixel';

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const ICONS: Record<KitModuleId, ReactNode> = {
  distance_sensor: (
    <>
      <rect x="4" y="14" width="14" height="20" rx="4" {...S} />
      <circle cx="11" cy="24" r="3.2" fill="currentColor" stroke="none" />
      <path d="M25 17c3 4.5 3 9.5 0 14M31 12c5 7.5 5 16.5 0 24M37 8c7 10.500 7 21.500 0 32" {...S} />
    </>
  ),
  icm40608: (
    <>
      <g transform="rotate(-18 24 26)">
        <rect x="9" y="17" width="30" height="18" rx="5" {...S} />
        <circle cx="24" cy="26" r="3" fill="currentColor" stroke="none" />
      </g>
      <path d="M9 10a18 18 0 0 1 12-5M39 10a18 18 0 0 0-12-5" {...S} />
      <path d="M21 3l-3 2.500 3.500 2" {...S} />
    </>
  ),
  microphone: (
    <>
      <rect x="17" y="5" width="14" height="23" rx="7" {...S} />
      <path d="M10 22c0 8 6 14 14 14s14-6 14-14M24 36v7M17 43h14" {...S} />
    </>
  ),
  aht20: (
    <>
      <path d="M20 29V10a4 4 0 0 1 8 0v19a8 8 0 1 1-8 0Z" {...S} />
      <circle cx="24" cy="35" r="3.600" fill="currentColor" stroke="none" />
      <path d="M24 33V18" {...S} />
      <path d="M34 14h6M34 21h4M34 28h6" {...S} />
    </>
  ),
  scd40: (
    <>
      <circle cx="15" cy="30" r="8" {...S} />
      <circle cx="29" cy="22" r="10" {...S} />
      <circle cx="35" cy="34" r="6" {...S} />
      <path d="M10 8h8M14 8v6M26 8h8v6h-8z" {...S} />
    </>
  ),
  soil_sensor: (
    <>
      <path d="M6 38h36" {...S} />
      <path d="M14 38c0-3 2-5 4-5M30 38c0-3 2-5 4-5" {...S} />
      <path d="M24 5l-6 12h12z" fill="currentColor" stroke="none" />
      <path d="M24 17v18" {...S} />
      <path d="M36 10c3 4 3 7 0 9-3-2-3-5 0-9Z" {...S} />
    </>
  ),
  rotary_encoder: (
    <>
      <circle cx="24" cy="24" r="14" {...S} />
      <path d="M24 24l7-8" {...S} />
      <path d="M6 24a18 18 0 0 1 4-11M42 24a18 18 0 0 1-4 11" {...S} />
      <path d="M8 8l2 5 5-2M40 40l-2-5-5 2" {...S} />
    </>
  ),
  button: (
    <>
      <rect x="6" y="28" width="36" height="12" rx="5" {...S} />
      <path d="M12 28v-4a12 12 0 0 1 24 0v4" {...S} />
      <path d="M24 4v4M10 8l3 3M38 8l-3 3" {...S} />
    </>
  ),
  neopixel: (
    <>
      <circle cx="24" cy="22" r="9" fill="currentColor" stroke="none" opacity="0.28" />
      <circle cx="24" cy="22" r="9" {...S} />
      <path d="M24 5v4M8 12l3 3M40 12l-3 3M5 24h4M39 24h4" {...S} />
      <path d="M19 36h10M20 41h8" {...S} />
    </>
  ),
};

/** Plain-words names for the pictograms (used as accessible names). */
export const KIT_LABEL: Record<KitModuleId, string> = {
  distance_sensor: 'Distance sensor',
  icm40608: 'Tilt sensor',
  microphone: 'Microphone',
  aht20: 'Thermometer',
  scd40: 'CO2 sensor',
  soil_sensor: 'Soil sensor',
  rotary_encoder: 'Knob',
  button: 'Button',
  neopixel: 'Light',
};

export function isKitModule(id: string): id is KitModuleId {
  return id in ICONS;
}

export interface KitIconProps {
  id: string;
  size?: number;
  /** Hide from assistive tech when a visible label sits beside it. */
  decorative?: boolean;
  className?: string;
}

export function KitIcon({ id, size = 40, decorative, className }: KitIconProps) {
  const known = isKitModule(id);
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : known ? KIT_LABEL[id] : id}
      focusable="false"
    >
      {known ? ICONS[id] : <circle cx="24" cy="24" r="12" {...S} />}
    </svg>
  );
}
