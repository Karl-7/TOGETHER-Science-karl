import { ButtonLink, EmptyState } from '../design';
import { useT } from '../i18n';
import { shellMessages } from './messages';

export function NotFound() {
  const t = useT(shellMessages);
  return (
    <main className="shell-page">
      <EmptyState title={t('notFound.title')} action={<ButtonLink to="/" variant="primary">{t('notFound.home')}</ButtonLink>} />
    </main>
  );
}
