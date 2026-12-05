// POST /api/labs/star {id, on} with an x-device header: star or unstar a community lab once per device.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { communityStarHttpHandler } from '../_lib/community.mjs';

export const config = { maxDuration: 15 };

export default function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  return communityStarHttpHandler(req, res);
}
