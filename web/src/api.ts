export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const hasBody = opts.body !== undefined;
  const res = await fetch(path, {
    method: opts.method || (hasBody ? 'POST' : 'GET'),
    headers: hasBody ? { 'content-type': 'application/json' } : undefined,
    body: hasBody ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  if (!res.ok) {
    let code = `http_${res.status}`;
    try { code = (await res.json()).error || code; } catch { /* not json */ }
    if (res.status === 401) window.dispatchEvent(new CustomEvent('orm:unauthorized'));
    throw new ApiError(res.status, code);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export interface User {
  id: string;
  username: string;
  isAdmin: boolean;
}
