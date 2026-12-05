// GET /api/labs: community labs (list, one by id, or store health). POST: publish a lab. PUT and DELETE ?id=X with
// the x-owner-token header returned on publish: edit or delete it.
// The handler lives in packages/community/src/http.ts; api/_build.mjs bundles it into api/_lib/community.mjs.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { communityHttpHandler } from './_lib/community.mjs';

export const config = { maxDuration: 15 };

export default function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  return communityHttpHandler(req, res);
}
