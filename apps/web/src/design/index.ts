// Shared design system. Import from 'design' (e.g. `import { Button } from '../design'`).
// Tokens are CSS custom properties defined in tokens.css (loaded once by main.tsx).
// Usage notes for every primitive: see the comment above each component.
export { Button, ButtonLink, IconButton } from './Button';
export type { ButtonProps, ButtonLinkProps, IconButtonProps, ButtonVariant, ButtonSize } from './Button';
export { Segmented } from './Segmented';
export type { SegmentedOption, SegmentedProps } from './Segmented';
export { Card, Tag, Kbd, EmptyState } from './Primitives';
export type { CardProps, TagProps, TagTone, EmptyStateProps } from './Primitives';
export { Dialog, Tooltip } from './Overlays';
export type { DialogProps, TooltipProps } from './Overlays';
export { Sheet } from './Sheet';
export type { SheetProps } from './Sheet';
export { Disclosure } from './Disclosure';
export type { DisclosureProps } from './Disclosure';
export { Field, Input, TextArea, Select } from './Field';
export type { FieldProps, FieldControlProps } from './Field';
export { Tabs, TabPanel, tabId, panelId } from './Tabs';
export type { TabsProps, TabPanelProps, TabItem } from './Tabs';
export { StatusLine, modeFromSource, statusMessages, useReportSource, useReportedSource } from './StatusLine';
export type { StatusLineProps, StatusMode } from './StatusLine';
export { Toolbar, ToolbarGroup, VisuallyHidden } from './Layout';
export type { ToolbarProps } from './Layout';
export { useCompact, useMedium, useMediaQuery, useReducedMotion, canHover, COMPACT_QUERY, MEDIUM_QUERY, REDUCED_MOTION_QUERY, HOVER_QUERY } from './media';
export { SourceIndicator, EvidenceTag, EvidenceSwatch, EVIDENCE_STYLE, evidenceColor } from './evidence';
export type { SourceIndicatorProps } from './evidence';
export { useReveal, revealStyle, useCountUp, withViewTransition, waitUntil, prefersReducedMotion } from './motion';
export type { RevealOptions, ViewTransitionDoc } from './motion';
export { cx } from './cx';
export { designMessages } from './messages';
