import PgBoss from 'pg-boss';
import sharp from 'sharp';
import { getObject, putObject } from '@snapshot/storage';

const RELAY = process.env.RELAY_URL ?? 'http://localhost:4000';
const boss = new PgBoss(process.env.DATABASE_URL!);   // only for the queue: darkroom never touches the tables
await boss.start();

await boss.work('develop', { batchSize: 4 }, async jobs => {
  for (const { data: { photoId, key } } of jobs) {
    const original = await getObject(key);
    const thumb = await sharp(await (original as any).transformToByteArray()).resize(400).jpeg().toBuffer();
    const thumbKey = key.replace('originals/', 'thumbs/');
    await putObject(thumbKey, thumb);
    await fetch(`${RELAY}/internal/photos/${photoId}/ready`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-worker-key': process.env.WORKER_KEY! },
      body: JSON.stringify({ thumbKey }),
    });
  }
});
