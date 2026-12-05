// Opening the command palette from anywhere (the top bar's search button, a page's own control).
import { defineDictionary } from '../i18n';

export const PALETTE_EVENT = 'together:palette';

export function openPalette(): void {
  window.dispatchEvent(new Event(PALETTE_EVENT));
}

export const searchMessages = defineDictionary({ search: 'Search' }, { search: 'Sök' });
