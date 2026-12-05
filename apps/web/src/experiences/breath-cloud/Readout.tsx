import { BANDS, OUTDOOR_PPM, type Band } from './model';

const LO = 400;
const HI = 2600;
const pos = (ppm: number) => `${(Math.min(1, Math.max(0, (ppm - LO) / (HI - LO))) * 100).toFixed(1)}%`;

/** The CO2 monitor readout: the room's level in ppm, its air-quality band, and where it sits on the scale. */
export function Readout({ ppm, band }: { ppm: number; band: Band }) {
  let from = LO;
  return (
    <section className="air-panel" aria-label="CO₂ monitor">
      <div className="air-panel__row">
        <span className="air-panel__label">CO₂</span>
        <span className="air-panel__band" style={{ color: band.color }}>
          {band.label}
        </span>
      </div>
      <div className="air-panel__value">
        {ppm.toLocaleString('en-US')}
        <small>ppm</small>
      </div>
      <div className="air-scale" aria-hidden="true">
        {BANDS.map((b) => {
          const to = Math.min(HI, b.below);
          const seg = (
            <span key={b.id} style={{ left: pos(from), width: `calc(${pos(to)} - ${pos(from)})`, background: b.color }} />
          );
          from = to;
          return seg;
        })}
        <i style={{ left: pos(ppm) }} />
      </div>
      <div className="air-scale__ticks" aria-hidden="true">
        <span style={{ left: pos(OUTDOOR_PPM) }}>{OUTDOOR_PPM}</span>
        <span style={{ left: pos(1200) }}>1200</span>
        <span style={{ left: pos(2000) }}>2000</span>
      </div>
    </section>
  );
}
