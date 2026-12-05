import { KitIcon, KIT_LABEL, isKitModule } from '../design/kitIcons';

/** One big picture of the physical action: the kit pieces you hold, moving the way you should. */
export function ActionPictogram({ needs }: { needs: string[] }) {
  const main = needs[0] ?? '';
  const name = needs.map((n) => (isKitModule(n) ? KIT_LABEL[n] : n)).join(', ');
  const motion = main === 'distance_sensor' ? 'apart' : main === 'icm40608' ? 'tilt' : main === 'rotary_encoder' ? 'turn' : main === 'button' ? 'press' : 'bob';
  const picture = (
    <div className={`pic pic--${motion}`} role="img" aria-label={name}>
      <span className="pic__ring" aria-hidden="true" />
      {motion === 'apart' ? (
        <>
          <span className="pic__item pic__item--l"><KitIcon id={main} size={96} decorative /></span>
          <span className="pic__item pic__item--r"><KitIcon id={main} size={96} decorative /></span>
        </>
      ) : (
        <span className="pic__item pic__item--c"><KitIcon id={main} size={120} decorative /></span>
      )}
    </div>
  );
  if (needs.length <= 1) return picture;
  // Extra modules sit in a row under the picture, not on top of the ring.
  return (
    <div style={{ display: 'grid', justifyItems: 'center', gap: 12 }}>
      {picture}
      <span
        className="pic__extras"
        aria-hidden="true"
        style={{ position: 'static', display: 'flex', justifyContent: 'center', gap: 10 }}
      >
        {needs.slice(1).map((n) => (
          <span key={n} className="pic__mini"><KitIcon id={n} size={34} decorative /></span>
        ))}
      </span>
    </div>
  );
}
