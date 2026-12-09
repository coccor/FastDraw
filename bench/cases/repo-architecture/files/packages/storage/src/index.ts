import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';

/** Cloudflare R2 through its S3 API: every original and every thumbnail lives in the snapshot-media bucket. */
const r2 = new S3Client({ region: 'auto', endpoint: process.env.R2_ENDPOINT });
const Bucket = 'snapshot-media';

export const putObject = (Key: string, Body: any) => r2.send(new PutObjectCommand({ Bucket, Key, Body }));
export const getObject = async (Key: string) => (await r2.send(new GetObjectCommand({ Bucket, Key }))).Body;
