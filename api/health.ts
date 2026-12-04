// GET /api/health: liveness plus whether assisted authoring is available (never exposes secrets).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { healthHttpHandler } from './_lib/handlers.mjs';

export default function handler(req: VercelRequest, res: VercelResponse): void {
  healthHttpHandler(req, res);
}
