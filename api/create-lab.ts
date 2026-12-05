// GET /api/create-lab: whether the lab assistant is available. POST: draft a new lab, or edit one, as a LabSpec.
// The handler lives in packages/labgen/src/http.ts; api/_build.mjs bundles it into api/_lib/labgen.mjs.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createLabHttpHandler } from './_lib/labgen.mjs';

// A draft streams for up to a couple of minutes, plus one repair round (vercel.json sets the same limit).
export const config = { maxDuration: 180 };

export default function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  return createLabHttpHandler(req, res);
}
