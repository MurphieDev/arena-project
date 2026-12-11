// src/lib/api.ts — calls our server functions as the signed-in user (the server checks the login token)
import { auth } from './firebase';

export async function callFn<T = any>(name: string, body?: unknown, method: 'POST' | 'GET' = 'POST'): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first');
  const token = await user.getIdToken();
  const res = await fetch(`/.netlify/functions/${name}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
  });
  let data: any = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new Error(data.error || `Something went wrong (${res.status})`);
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
