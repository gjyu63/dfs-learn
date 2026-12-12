import { BlobReader, Uint8ArrayReader, ZipReader, type FileEntry } from '@zip.js/zip.js';

// Never extract archive paths to disk. Limit both advertised sizes and actual output.
export async function openArchive(file: Blob | Uint8Array) {
  const reader = new ZipReader(
    file instanceof Blob ? new BlobReader(file) : new Uint8ArrayReader(file),
    { useWebWorkers: false, checkSignature: true },
  );
  const entries = new Map<string, FileEntry>();
  let expanded = 0;
  async function bytes(name: string, limit: number) {
    const entry = entries.get(name);
    if (!entry) return null;
    if (entry.uncompressedSize > limit) throw Error('EPUB resource is too large.');
    const data = new Uint8Array(entry.uncompressedSize);
    let offset = 0;
    await entry.getData(
      new WritableStream<Uint8Array>({
        write(chunk) {
          data.set(chunk, offset);
          offset += chunk.length;
        },
      }),
    );
    if (offset !== data.length) throw Error('Incomplete EPUB resource.');
    return data;
  }
  async function text(name: string, limit = 8 * 1024 * 1024) {
    const data = await bytes(name, limit);
    return data && new TextDecoder().decode(data);
  }
  try {
    let count = 0;
    for await (const entry of reader.getEntriesGenerator()) {
      if (
        ++count > 20000 ||
        entry.encrypted ||
        entries.has(entry.filename) ||
        (expanded += entry.uncompressedSize) > 1024 * 1024 * 1024
      )
        throw Error('Unsupported EPUB archive.');
      if (!entry.directory) entries.set(entry.filename, entry);
    }
    if (
      (await text('mimetype', 64))?.trim() !== 'application/epub+zip' ||
      !(await text('META-INF/container.xml', 262144))?.includes('rootfile')
    )
      throw Error('Invalid EPUB.');
    return {
      text,
      bytes,
      size: (name: string) => entries.get(name)?.uncompressedSize,
      close: () => reader.close(),
    };
  } catch (e) {
    await reader.close();
    throw e;
  }
}
