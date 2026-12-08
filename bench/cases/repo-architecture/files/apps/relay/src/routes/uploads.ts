import PgBoss from 'pg-boss';
import { db, photos } from '@snapshot/db';
import { putObject } from '@snapshot/storage';

// pg-boss keeps its queues in the same Postgres database, in the pgboss schema: no Redis anywhere.
const boss = new PgBoss(process.env.DATABASE_URL!);
await boss.start();

export async function uploads(app: any) {
  app.post('/albums/:albumId/photos', async (req: any) => {
    const key = `originals/${crypto.randomUUID()}.jpg`;
    await putObject(key, req.body);                                   // the original goes to R2
    const [photo] = await db.insert(photos).values({ albumId: req.params.albumId, key, status: 'processing' }).returning();
    await boss.send('develop', { photoId: photo.id, key });            // darkroom picks it up
    return photo;
  });
}
