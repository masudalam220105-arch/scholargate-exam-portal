import type { IncomingMessage, ServerResponse } from 'node:http';
import { getExpressApp } from '../server.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const app = await getExpressApp({
      attachStaticFallback: false,
      attachViteDev: false,
    });
    app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (err) {
    console.error(
      'Serverless handler initialization error:',
      err instanceof Error ? err.message : 'Unknown error',
    );
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Server configuration error.' }));
    }
  }
}
