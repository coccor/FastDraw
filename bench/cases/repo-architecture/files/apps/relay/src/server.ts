import Fastify from 'fastify';
import { verifySession, verifyWorker } from './auth.ts';
import { albums } from './routes/albums.ts';
import { uploads } from './routes/uploads.ts';
import { internal } from './routes/internal.ts';

const app = Fastify({ logger: true });
app.register(async api => { api.addHook('onRequest', verifySession); api.register(albums); api.register(uploads); }, { prefix: '/api' });
app.register(async inner => { inner.addHook('onRequest', verifyWorker); inner.register(internal); }, { prefix: '/internal' });
app.listen({ port: 4000 });
