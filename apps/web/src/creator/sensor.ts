// Which sensor a starter experience is driven by, from the kit modules it needs: each module's channels come from its
// registry/modules file, and the input kind is the first whose board channels are among them.
import { INPUT_KINDS, type InputKind } from '@together/labspec';
import { KIT_CHANNELS } from '../props/kitRead';

const modules = import.meta.glob<{ default: { id: string; channels?: { id: string }[] } }>('../../../../registry/modules/*.json', { eager: true });
const CHANNELS = new Map(Object.values(modules).map((m) => [m.default.id, (m.default.channels ?? []).map((c) => c.id)]));
const BOARD = KIT_CHANNELS as Partial<Record<string, string[]>>;

export function sensorFromNeeds(needs: readonly string[]): InputKind | undefined {
  const have = new Set(needs.flatMap((id) => CHANNELS.get(id) ?? []));
  return INPUT_KINDS.find((k) => (BOARD[k] ?? []).some((c) => have.has(c)));
}
