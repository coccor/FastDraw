import { db, albums as table } from '@snapshot/db';
import { eq } from 'drizzle-orm';

export async function albums(app: any) {
  app.get('/albums', async (req: any) => db.select().from(table).where(eq(table.ownerId, req.user.sub)));
  app.post('/albums', async (req: any) => db.insert(table).values({ ownerId: req.user.sub, title: req.body.title }).returning());
}
