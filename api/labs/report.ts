// POST /api/labs/report {id} with an x-device header: report a community lab once per device; enough reports hide it.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { communityReportHttpHandler } from '../_lib/community.mjs';

export const config = { maxDuration: 15 };

export default function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  return communityReportHttpHandler(req, res);
}
