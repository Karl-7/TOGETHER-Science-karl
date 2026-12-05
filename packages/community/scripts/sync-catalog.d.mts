export interface Catalog {
  featured: string[];
  starter: string[];
}
export function readCatalog(): Catalog;
export function syncCatalog(): boolean;
