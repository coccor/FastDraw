import { auth } from '@clerk/nextjs/server';

const RELAY = process.env.RELAY_URL ?? 'http://localhost:4000';

/** Every call from lens goes to relay's /api routes with the Clerk session token. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await (await auth()).getToken();
  const res = await fetch(`${RELAY}/api${path}`, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json() as Promise<T>;
}

export const listAlbums = () => api<{ id: string; title: string }[]>('/albums');
export const uploadPhoto = (albumId: string, file: File) => api(`/albums/${albumId}/photos`, { method: 'POST', body: file });
