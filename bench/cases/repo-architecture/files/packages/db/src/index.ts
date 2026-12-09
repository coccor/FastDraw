import { drizzle } from 'drizzle-orm/node-postgres';
import { pgTable, text, uuid } from 'drizzle-orm/pg-core';

/** The one Postgres database. Only relay imports this package. */
export const db = drizzle(process.env.DATABASE_URL!);

export const albums = pgTable('albums', { id: uuid('id').primaryKey().defaultRandom(), ownerId: text('owner_id').notNull(), title: text('title').notNull() });
export const photos = pgTable('photos', {
  id: uuid('id').primaryKey().defaultRandom(), albumId: uuid('album_id').notNull(), key: text('key').notNull(),
  thumbKey: text('thumb_key'), status: text('status').notNull(),
});
