// src/lib/api.ts — calls our server functions as the signed-in user (the server checks the login token)
import { auth } from './firebase';

export async function callFn<T = any>(name: string, body?: unknown, method: 'POST' | 'GET' = 'POST'): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first');
  const token = await user.getIdToken();
  let res: Response;
  try {
    res = await fetch(`/.netlify/functions/${name}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
    });
  } catch { throw new Error('No internet connection. Please try again.'); }
  let data: any = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    if (data.error) throw new Error(data.error);
    if (res.status === 404) throw new Error(`The server feature "${name}" is not installed yet. Please tell the site owner.`);
    if (res.status === 401) throw new Error('Please sign in again.');
    throw new Error(`Something went wrong (${res.status})`);
  }
  return data as T;
}

// Football data goes through OUR server (key hidden, results shared and cached).
// Returns a normal Response, so existing code that calls `.json()` keeps working unchanged.
export async function footballFetch(path: string): Promise<Response> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first');
  const token = await user.getIdToken();
  return fetch(`/.netlify/functions/football?path=${encodeURIComponent(path)}`, { headers: { Authorization: `Bearer ${token}` } });
}
