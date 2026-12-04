// Shared design system. Import from 'design' (e.g. `import { Button } from '../design'`).
// Tokens are CSS custom properties defined in tokens.css (loaded once by main.tsx).
export { Button, ButtonLink, IconButton } from './Button';
export type { ButtonProps, ButtonLinkProps, IconButtonProps, ButtonVariant, ButtonSize } from './Button';
export { Segmented } from './Segmented';
export type { SegmentedOption, SegmentedProps } from './Segmented';
export { Card, Tag, Kbd, EmptyState } from './Primitives';
export type { CardProps, TagProps, TagTone, EmptyStateProps } from './Primitives';
export { Dialog, Tooltip } from './Overlays';
export type { DialogProps, TooltipProps } from './Overlays';
export { SourceIndicator, EvidenceTag, EvidenceSwatch, EVIDENCE_STYLE, evidenceColor } from './evidence';
export type { SourceIndicatorProps } from './evidence';
export { cx } from './cx';
