// Which Atech board the teacher has (Settings, top right): it picks the firmware image the installer writes.
// Kept on this computer, like the theme.
import { create } from 'zustand';

/** The boards the app has an image for (each one's project.yaml `board`), the default first. */
export const BOARDS = ['14port', '10port'] as const;
export type BoardId = (typeof BOARDS)[number];

const KEY = 'together.board';

/** A stored value as a board: anything unknown (nothing stored, a board no longer shipped) is the default. */
export const asBoard = (stored: string | null | undefined): BoardId =>
  (BOARDS as readonly string[]).includes(stored ?? '') ? (stored as BoardId) : BOARDS[0];

/** "10port" -> "10": the number the teacher counts on the board. */
export const portCount = (b: BoardId) => b.replace(/\D/g, '');

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export const useBoardChoice = create<{ board: BoardId; setBoard: (b: BoardId) => void }>()((set) => ({
  board: asBoard(read()),
  setBoard: (board) => {
    try {
      localStorage.setItem(KEY, board);
    } catch {
      /* private mode: the pick lasts this visit */
    }
    set({ board });
  },
}));
