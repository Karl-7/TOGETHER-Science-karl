// GET /api/health: liveness. Whether the lab assistant is available is GET /api/create-lab.
import type { VercelRequest, VercelResponse } from '@vercel/node';

export default function handler(_req: VercelRequest, res: VercelResponse): void {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ ok: true });
}
