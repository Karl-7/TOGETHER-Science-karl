import { KitIcon } from '../design/kitIcons';
import { useT } from '../i18n';
import { kitModule, useKitName } from '../course/ExperimentRow';
import { courseMessages } from '../course/messages';

/** How the main module is moved, so its pictogram can hint at the action. */
export function motionFor(id: string): 'apart' | 'tilt' | 'turn' | 'press' | 'bob' {
  const m = kitModule(id);
  return m === 'distance_sensor' ? 'apart' : m === 'icm40608' ? 'tilt' : m === 'rotary_encoder' ? 'turn' : m === 'button' ? 'press' : 'bob';
}

/** The kit modules an experiment uses, each named; the first one's pictogram moves the way you should. */
export function ActionPictogram({ needs }: { needs: string[] }) {
  const t = useT(courseMessages);
  const name = useKitName();
  return (
    <ul className="uses" aria-label={t('uses')}>
      {needs.map((n, i) => (
        <li key={n} className={i === 0 ? `uses__item uses__item--main pic--${motionFor(n)}` : 'uses__item'}>
          <span className="uses__icon"><KitIcon id={kitModule(n) ?? n} size={18} decorative /></span>
          {name(n)}
        </li>
      ))}
    </ul>
  );
}
