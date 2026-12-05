import { BANDS, DRY, WATERLOGGED, type Band } from './model';

const pos = (m: number) => `${(Math.min(1, Math.max(0, m)) * 100).toFixed(1)}%`;

/** The soil moisture meter: the pot's average moisture, its band, and where it sits on the scale. */
export function Readout({ pct, band }: { pct: number; band: Band }) {
  let from = 0;
  return (
    <section className="air-panel" aria-label="Soil moisture meter">
      <div className="air-panel__row">
        <span className="air-panel__label">Soil moisture</span>
        <span className="air-panel__band" style={{ color: band.color }}>
          {band.label}
        </span>
      </div>
      <div className="air-panel__value">
        {pct}
        <small>%</small>
      </div>
      <div className="air-scale" aria-hidden="true">
        {BANDS.map((b) => {
          const to = Math.min(1, b.below);
          const seg = <span key={b.id} style={{ left: pos(from), width: `calc(${pos(to)} - ${pos(from)})`, background: b.color }} />;
          from = to;
          return seg;
        })}
        <i style={{ left: pos(pct / 100) }} />
      </div>
      <div className="air-scale__ticks" aria-hidden="true">
        <span style={{ left: pos(DRY), transform: 'translateX(-50%)' }}>{Math.round(DRY * 100)}</span>
        <span style={{ left: pos(WATERLOGGED) }}>{Math.round(WATERLOGGED * 100)}</span>
      </div>
    </section>
  );
}
