import { ButtonLink } from '../design';
import { useT } from '../i18n';
import { shellMessages } from './messages';

export function NotFound() {
  const t = useT(shellMessages);
  return (
    <main className="shell-page notfound">
      <p className="notfound__code tnum" aria-hidden="true">404</p>
      <h1 className="notfound__title">{t('notFound.title')}</h1>
      <ButtonLink to="/" variant="primary" size="lg">{t('notFound.home')}</ButtonLink>
    </main>
  );
}
