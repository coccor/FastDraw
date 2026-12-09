import { verifyToken } from '@clerk/backend';

/** /api: rejects any request without a valid Clerk session token. */
export async function verifySession(req: any, reply: any) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  try { req.user = await verifyToken(token, { secretKey: process.env.CLERK_SECRET_KEY! }); }
  catch { reply.code(401).send({ error: 'signed out' }); }
}

/** /internal: only darkroom, with the shared worker key. */
export async function verifyWorker(req: any, reply: any) {
  if (req.headers['x-worker-key'] !== process.env.WORKER_KEY) reply.code(403).send({ error: 'workers only' });
}
