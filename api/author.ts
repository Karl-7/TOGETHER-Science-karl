// POST /api/author: draft an ExperimentManifest from a teacher's intent, checked by the compiler.
// The handler lives in packages/authoring/src/http.ts; api/_build.mjs bundles it into api/_lib/handlers.mjs.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authorHttpHandler } from './_lib/handlers.mjs';

// Drafting can take about a minute, plus one repair attempt (vercel.json sets the same limit).
export const config = { maxDuration: 180 };

export default function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  return authorHttpHandler(req, res);
}
