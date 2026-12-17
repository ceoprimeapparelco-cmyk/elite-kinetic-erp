import type { IncomingMessage, ServerResponse } from 'node:http';
import { createErpApp } from '../server.ts';

const app = createErpApp();

export default function handler(
  req: IncomingMessage & { url?: string },
  res: ServerResponse
) {
  if (req.url && req.url.includes('__vercel_path=')) {
    const parsed = new URL(req.url, 'http://localhost');
    const subpath = parsed.searchParams.get('__vercel_path') || '';
    parsed.searchParams.delete('__vercel_path');
    const qs = parsed.searchParams.toString();
    req.url = `/api/${subpath}${qs ? `?${qs}` : ''}`;
  }
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
