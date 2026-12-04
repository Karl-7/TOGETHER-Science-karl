import { Printer } from 'lucide-react';
import { ButtonLink, type ButtonSize, type ButtonVariant } from '../design';
import { useLocale } from '../i18n';

export interface PrintButtonProps {
  experimentId: string;
  /** Which sheet to open: the setup card (default), the student worksheet or the teacher notes. */
  sheet?: 'setup' | 'student' | 'teacher';
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Visible label; defaults to "Print" / "Skriv ut". */
  children?: string;
}

/** Opens the printable materials generated from an experiment package. */
export function PrintButton({ experimentId, sheet = 'setup', variant = 'secondary', size = 'sm', children }: PrintButtonProps) {
  const { locale } = useLocale();
  const query = sheet === 'setup' ? '' : `?sheet=${sheet}`;
  return (
    <ButtonLink to={`/setup/${encodeURIComponent(experimentId)}${query}`} variant={variant} size={size} icon={<Printer />}>
      {children ?? (locale === 'sv' ? 'Skriv ut' : 'Print')}
    </ButtonLink>
  );
}
