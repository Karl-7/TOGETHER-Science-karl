// Published Atech list prices, as recorded in docs/partner/kit-bom.md. USD only: no SEK price is
// published, so SEK is always unknown. Board, kit-content and shipping prices are unknown too.
// Never estimate a missing price and never add an unknown into a total.

export const PRICE_SOURCE = 'atech.dev/llms.txt, checked 5 December 2026';

/** Module id -> published unit price in USD. Absent means unknown. */
export const USD_LIST_PRICE: Record<string, number> = {
  distance_sensor: 19,
  icm40608: 19,
  aht20: 19,
  scd40_air_quality: 49,
  soil_sensor: 19,
  rotary_encoder: 19,
  button: 12,
  neopixel: 12,
  microphone: 25,
};
