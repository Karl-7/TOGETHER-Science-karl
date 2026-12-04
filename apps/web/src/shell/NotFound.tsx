import { ButtonLink, EmptyState } from '../design';

export function NotFound() {
  return (
    <main className="shell-page">
      <EmptyState title="Page not found" action={<ButtonLink to="/" variant="primary">Go home</ButtonLink>} />
    </main>
  );
}
