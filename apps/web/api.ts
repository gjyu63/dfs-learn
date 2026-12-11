export async function api(path: string, body?: unknown, method = body ? 'POST' : 'GET') {
  const res = await fetch('/api/v1/' + path, {
    method,
    headers: { 'Idempotency-Key': crypto.randomUUID(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw Error((await res.json().catch(() => null))?.error || 'Open a fresh link from DFS Learn.');
  return res.json();
}
