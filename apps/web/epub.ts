import { characterEntities } from 'character-entities';
import { EPUB, type ChapterLink, type Section } from 'foliate-js/epub.js';
import { openArchive } from '../../packages/learning-core/epub-archive.ts';
import { bookLimits, type EpubLocation } from '../../packages/contracts/index.ts';

const tags = new Set(
  'p div section blockquote pre code b strong i em u s del small span sub sup br hr ol ul li dl dt dd h1 h2 h3 h4 h5 h6 figure figcaption table caption thead tbody tfoot tr td th ruby rt rp abbr q cite bdi bdo'.split(
    ' ',
  ),
);
const skip = new Set(
  'head script style iframe embed object audio video source link meta template noscript'.split(' '),
);
const block = new Set(
  'p div section pre li dt dd br hr h1 h2 h3 h4 h5 h6 td th tr figcaption'.split(' '),
);
const normalize = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 240);

// Build fresh, passive DOM. No publisher HTML, CSS, attributes or network URLs
// are inserted into the application. The same nodes give search and quotes their offsets.
function chapterBody(xml: string, section: Section) {
  const parser = new DOMParser();
  let doc = parser.parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) {
    // Some EPUB 2 exports use named XHTML entities without a DTD.
    const repaired = xml.replace(/&([A-Za-z][A-Za-z0-9]+);/g, (entity, name) => {
      if (!Object.hasOwn(characterEntities, name)) return entity;
      return Array.from(characterEntities[name], (c) => '&#' + c.codePointAt(0) + ';').join('');
    });
    doc = parser.parseFromString(repaired, 'application/xml');
  }
  const source = doc.querySelector('body') ?? doc.querySelector('svg');
  if (!source || doc.querySelector('parsererror')) throw Error('Cannot read this EPUB section.');
  const root = document.createElement('div');
  const copy = (src: Element, parent: HTMLElement, depth: number) => {
    if (depth > 150) throw Error('EPUB markup is too deeply nested.');
    for (const node of src.childNodes) {
      if (node.nodeType === 3 || node.nodeType === 4) {
        parent.append(node.textContent || '');
        continue;
      }
      if (!(node instanceof Element)) continue;
      const tag = node.localName.toLowerCase();
      if (skip.has(tag) || node.hasAttribute('hidden')) continue;
      const el = document.createElement(
        tags.has(tag) ? tag : tag === 'img' || tag === 'image' ? 'img' : 'span',
      );
      if (node.id) el.dataset.anchor = node.id;
      const dir = node.getAttribute('dir');
      if (dir === 'rtl' || dir === 'ltr' || dir === 'auto') el.dir = dir;
      if (el instanceof HTMLImageElement) {
        el.alt = node.getAttribute('alt') || '';
        const url =
          node.getAttribute('src') || node.getAttribute('href') || node.getAttribute('xlink:href');
        if (url) el.dataset.asset = String(section.resolveHref(url));
      } else {
        if (tag === 'a' && node.hasAttribute('href')) {
          const href = String(section.resolveHref(node.getAttribute('href')!));
          if (!/^(?:\w+:|\/\/)/.test(href)) {
            el.dataset.target = href;
            el.tabIndex = 0;
            el.setAttribute('role', 'link');
          }
        }
        copy(node, el, depth + 1);
      }
      parent.append(el);
      if (block.has(tag)) parent.append('\n');
    }
  };
  copy(source, root, 0);
  return root;
}
export async function openEpub(file: Blob) {
  const archive = await openArchive(file).catch(() => {
    throw Error('Choose a valid DRM-free EPUB with a supported archive size.');
  });
  try {
    const encryption = await archive.text('META-INF/encryption.xml');
    if (encryption) {
      const methods = new DOMParser()
        .parseFromString(encryption, 'application/xml')
        .getElementsByTagNameNS('*', 'EncryptionMethod');
      if (
        !methods.length ||
        Array.from(methods).some(
          (m) =>
            !['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'].includes(
              m.getAttribute('Algorithm') || '',
            ),
        )
      )
        throw Error('This book is encrypted. Choose a DRM-free EPUB.');
    }
    const book = await new EPUB({ loadText: archive.text, getSize: archive.size })
      .init()
      .catch(() => {
        throw Error('Could not read the EPUB package. Choose a valid, DRM-free EPUB.');
      });
    if (book.rendition.layout === 'pre-paginated')
      throw Error('Choose a reflowable EPUB. Fixed-layout books are not supported yet.');
    const sections = book.sections;
    if (!sections.length || sections.some((s) => !archive.size(s.id)))
      throw Error('The EPUB has missing chapters.');
    const labels = new Map<string, string>();
    function collect(items: ChapterLink[]) {
      for (const item of items) {
        const key = item.href?.split('#')[0];
        if (key && item.label && !labels.has(key)) labels.set(key, normalize(item.label));
        if (item.subitems) collect(item.subitems);
      }
    }
    collect(book.toc || []);
    const names = sections.map((s, i) => labels.get(s.id) || 'Section ' + (i + 1));
    async function chapter(index: number) {
      const section = sections[index];
      const xml = await archive.text(section.id);
      if (!xml) throw Error('Missing EPUB chapter.');
      const body = chapterBody(xml, section);
      const heading = body.querySelector('h1,h2,h3')?.textContent;
      if (!labels.has(section.id) && heading?.trim()) names[index] = normalize(heading);
      return body;
    }
    async function image(path: string) {
      const type = path.match(/\.(png|jpe?g|webp|gif|avif)$/i)?.[1]?.toLowerCase();
      if (!type) return;
      const bytes = await archive.bytes(path, 24 * 1024 * 1024);
      if (bytes)
        return URL.createObjectURL(
          new Blob([bytes], { type: 'image/' + (type === 'jpg' ? 'jpeg' : type) }),
        );
    }
    // Keep passage numbers stable across screen sizes. Avoid splitting words
    // when possible, and overlap adjacent passages for phrase searches.
    async function passages(progress: (n: number) => void, stopped: () => boolean) {
      const result: { text: string; location: EpubLocation }[] = [];
      let chars = 0;
      for (let section = 0; section < sections.length; section++) {
        if (stopped()) break;
        progress(section);
        const text = (await chapter(section)).textContent;
        chars += text.length;
        if (chars > 40000000)
          throw Error('This book exceeds the 40 million character search limit.');
        for (let offset = 0; offset < text.length;) {
          if (result.length >= bookLimits.pages)
            throw Error('This EPUB exceeds the 10,000 passage search limit.');
          let end = Math.min(text.length, offset + bookLimits.excerpt);
          if (end < text.length) {
            const boundary = text.lastIndexOf(' ', end);
            if (boundary > end - 200) end = boundary;
          }
          const chunk = text.slice(offset, end);
          const first = chunk.search(/\S/u);
          if (first >= 0)
            result.push({
              text: chunk,
              location: { section, offset: offset + first, title: names[section] },
            });
          if (end >= text.length) break;
          offset = end - 120;
        }
      }
      return result;
    }
    return { chapter, sections, names, image, passages, close: archive.close };
  } catch (e) {
    await archive.close();
    throw e;
  }
}
export type EpubBook = Awaited<ReturnType<typeof openEpub>>;
