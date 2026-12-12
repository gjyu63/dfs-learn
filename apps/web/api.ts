export async function api(path: string, body?: unknown, method = body ? 'POST' : 'GET') {
  const upload =
    path === 'books' &&
    body &&
    typeof body === 'object' &&
    'file' in body &&
    body.file instanceof File &&
    'settings' in body
      ? { file: body.file, settings: body.settings }
      : undefined;
  const epub = upload && /\.epub$/i.test(upload.file.name);
  if (epub) {
    const { openEpub } = await import('./epub.ts');
    const book = await openEpub(upload.file);
    await book.close();
  }
  const res = await fetch('/api/v1/' + path, {
    method,
    headers: upload
      ? {
          'Content-Type': epub ? 'application/epub+zip' : 'application/pdf',
          'X-Book-Settings': encodeURIComponent(JSON.stringify(upload.settings)),
        }
      : { 'Idempotency-Key': crypto.randomUUID(), 'Content-Type': 'application/json' },
    body: upload ? upload.file : JSON.stringify(body),
  });
  if (!res.ok)
    throw Error((await res.json().catch(() => null))?.error || 'Open a fresh link from DFS Learn.');
  return res.json();
}
