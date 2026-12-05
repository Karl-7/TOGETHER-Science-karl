// POST /api/labs/star {id, on} with an x-device header: star or unstar a community lab once per device. The id may
// also be featured:<lab id> or starter:<experience id>. GET: shared counts for those, and which this device starred.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { communityStarHttpHandler } from '../_lib/community.mjs';

export const config = { maxDuration: 15 };

export default function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  return communityStarHttpHandler(req, res);
}
