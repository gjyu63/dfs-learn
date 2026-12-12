import { ZipWriter, Uint8ArrayWriter, TextReader } from '@zip.js/zip.js';
export async function epub(chapters: string[], extra: Record<string, string> = {}) {
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  const add = (name: string, text: string, level = 6) =>
    zip.add(name, new TextReader(text), { level });
  await add('mimetype', 'application/epub+zip', 0);
  await add(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  const titles = ['Departures', 'Timetable', 'Appendix'];
  await add(
    'OPS/book.opf',
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">dfs-synthetic</dc:identifier><dc:title>Transit</dc:title><dc:language>en</dc:language></metadata><manifest><item id="toc" href="toc.xhtml" properties="nav" media-type="application/xhtml+xml"/>' +
      chapters
        .map(
          (_, i) =>
            '<item id="sec' + i + '" href="' + i + '.xhtml" media-type="application/xhtml+xml"/>',
        )
        .join('') +
      '</manifest><spine>' +
      chapters.map((_, i) => '<itemref idref="sec' + i + '"/>').join('') +
      '</spine></package>',
  );
  await add(
    'OPS/toc.xhtml',
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>' +
      chapters
        .map(
          (_, i) =>
            '<li><a href="' + i + '.xhtml">' + (titles[i] || 'Section ' + (i + 1)) + '</a></li>',
        )
        .join('') +
      '</ol></nav></body></html>',
  );
  for (const [i, body] of chapters.entries())
    await add(
      'OPS/' + i + '.xhtml',
      '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Transit</title></head><body>' +
        body +
        '</body></html>',
    );
  for (const [name, text] of Object.entries(extra)) await add(name, text);
  return Buffer.from(await zip.close());
}
