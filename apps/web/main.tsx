import React from 'react';
import { createRoot } from 'react-dom/client';
import { providers } from '../../packages/contracts/index.ts';
const root = createRoot(document.getElementById('root')!);
export async function api(path: string, body?: unknown, method = body ? 'POST' : 'GET') {
  const res = await fetch('/api/v1/' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw Error((await res.json().catch(() => null))?.error || 'Open a fresh link from DFS Learn.');
  return res.json();
}
async function start() {
  const ticket = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  if (ticket) await api('login', { ticket });
  const [provider] = providers.parse(await api('providers'));
  root.render(
    <main>
      <h1>DFS Learn</h1>
      <p>{provider.id} provider ready</p>
    </main>,
  );
}
start().catch((e) => root.render(<p role="alert">{e.message}</p>));
