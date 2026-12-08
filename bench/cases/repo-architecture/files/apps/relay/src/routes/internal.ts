import { eq } from 'drizzle-orm';
import { db, photos } from '@snapshot/db';

/** darkroom reports finished work here; relay is the only writer of the photos table. */
export async function internal(app: any) {
  app.post('/photos/:id/ready', async (req: any) => {
    await db.update(photos).set({ thumbKey: req.body.thumbKey, status: 'ready' }).where(eq(photos.id, req.params.id));
    return { ok: true };
  });
}
