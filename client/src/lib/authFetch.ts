import { auth } from './firebase';

/**
 * Returns HTTP headers with the currently signed-in user's Firebase ID token.
 */
export async function getAuthHeaders(extra: HeadersInit = {}): Promise<Headers> {
  const headers = new Headers(extra);
  const currentUser = auth.currentUser;
  if (currentUser && !headers.has('Authorization')) {
    const token = await currentUser.getIdToken();
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

/**
 * Wrapper around fetch that automatically attaches the Firebase Bearer token when signed in.
 */
export async function authorizedFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = await getAuthHeaders(init.headers);
  return fetch(input, { ...init, headers });
}
