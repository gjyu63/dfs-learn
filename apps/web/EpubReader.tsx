import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ArrowUp, Type } from 'lucide-react';
import {
  epubQuote,
  type EpubLocation,
  type EpubPosition,
  type EpubQuote,
  type Session,
} from '../../packages/contracts/index.ts';
import { openEpub, type EpubBook } from './epub.ts';
import './epub.css';

function offsetOf(body: HTMLElement, node: Node, index: number) {
  const before = document.createRange();
  before.selectNodeContents(body);
  before.setEnd(node, index);
  return before.toString().length;
}
function rangeAt(body: HTMLElement, start: number, end = start) {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const range = new Range();
  let offset = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const next = offset + node.length;
    if (offset <= start && start < next) range.setStart(node, start - offset);
    if (offset <= end && end <= next && range.startContainer !== document) {
      range.setEnd(node, end - offset);
      return range;
    }
    offset = next;
  }
}
type Destination = { section: number; offset: number; anchor?: string };
const initial: EpubPosition = { section: 0, offset: 0, size: 19, spacing: 1.7, theme: 'paper' };

export function EpubReader({
  session,
  book,
  ready,
  destination,
  open,
  ask,
  failed,
}: {
  session: Session;
  book?: EpubBook;
  ready: (book: EpubBook) => void;
  destination?: EpubLocation;
  open: (id: string) => void;
  ask: (q: EpubQuote) => void;
  failed: (message: string) => void;
}) {
  const src = '/api/v1/books/' + session.id;
  const [prefs, setPrefs] = useState(session.book?.epubPosition || initial);
  const [nav, setNav] = useState<Destination>(prefs);
  const [current, setCurrent] = useState<{ section: number; body: HTMLElement }>();
  const [error, setError] = useState('');
  const [selection, select] = useState<EpubQuote>();
  const [settings, showSettings] = useState(false);
  const scroll = useRef<HTMLDivElement>(null),
    host = useRef<HTMLDivElement>(null);
  const offset = useRef(nav.offset);
  const marks = useRef(new Map<string, Range>());
  const save = useRef<() => void>(() => {});
  useEffect(() => {
    let stopped = false,
      loaded: EpubBook | undefined;
    const controller = new AbortController();
    (async () => {
      const res = await fetch(src, { signal: controller.signal });
      if (!res.ok) throw Error('Could not load this EPUB.');
      loaded = await openEpub(await res.blob());
      if (stopped) await loaded.close();
      else ready(loaded);
    })().catch((e) => {
      if (!stopped) setError(e.message);
    });
    return () => {
      stopped = true;
      controller.abort();
      void loaded?.close();
    };
  }, [src, ready]);
  useEffect(() => {
    if (destination) setNav({ ...destination });
  }, [destination]);
  useEffect(() => {
    if (!book) return;
    let stopped = false;
    const urls: string[] = [];
    select(undefined);
    setError('');
    setCurrent(undefined);
    book
      .chapter(nav.section)
      .then(async (body) => {
        if (stopped) return;
        setCurrent({ section: nav.section, body });
        const images = body.querySelectorAll('img[data-asset]');
        const assets = new Map<string, string>();
        for (const img of images) {
          if (stopped) return;
          const path = (img as HTMLElement).dataset.asset!;
          const url = assets.get(path) || (await book.image(path).catch(() => undefined));
          if (!url) continue;
          if (stopped) {
            URL.revokeObjectURL(url);
            return;
          }
          assets.set(path, url);
          urls.push(url);
          (img as HTMLImageElement).src = url;
        }
      })
      .catch((e) => {
        if (!stopped) setError(e.message || 'Could not open this section.');
      });
    return () => {
      stopped = true;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [book, nav.section]);

  useEffect(() => {
    if (!current) return;
    let timer: number | undefined,
      pending = false;
    function flush() {
      clearTimeout(timer);
      if (!pending) return;
      pending = false;
      const position: EpubPosition = {
        ...prefs,
        section: current!.section,
        offset: offset.current,
      };
      fetch(src + '/position', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify(position),
      })
        .then((r) => {
          if (!r.ok) throw Error();
        })
        .catch(() => failed('Could not save reading position.'));
    }
    save.current = () => {
      pending = true;
      clearTimeout(timer);
      timer = window.setTimeout(flush, 300);
    };
    save.current();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
      save.current = () => {};
    };
  }, [src, current, prefs, failed]);

  useLayoutEffect(() => {
    if (!current || !host.current) return;
    const { body } = current;
    host.current.replaceChildren(body);
    return () => body.remove();
  }, [current]);
  useLayoutEffect(() => {
    if (!current || nav.section !== current.section) return;
    const { body } = current;
    const target =
      nav.anchor &&
      Array.from(body.querySelectorAll<HTMLElement>('[data-anchor]')).find(
        (el) => el.dataset.anchor === nav.anchor,
      );
    offset.current = target ? offsetOf(body, target, 0) : nav.offset;
    save.current();
  }, [nav, current]);
  useLayoutEffect(() => {
    if (!current || !scroll.current) return;
    const viewport = scroll.current;
    function restore() {
      if (!offset.current) {
        viewport.scrollTop = 0;
        return;
      }
      // A caret between blocks can be in collapsed whitespace with no layout box.
      const text = current!.body.textContent;
      let start = offset.current;
      while (start < text.length && /\s/u.test(text[start])) start++;
      const rect = rangeAt(current!.body, start, start + 1)?.getClientRects()[0];
      if (rect) viewport.scrollTop += rect.top - viewport.getBoundingClientRect().top - 18;
    }
    restore();
    const observer = new ResizeObserver(restore);
    observer.observe(current.body);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [nav, current, prefs]);
  useEffect(() => {
    if (!current || !book) return;
    const { section, body } = current;
    const changed = () => {
      const sel = window.getSelection();
      if (
        !sel?.rangeCount ||
        sel.isCollapsed ||
        !body.contains(sel.anchorNode) ||
        !body.contains(sel.focusNode)
      ) {
        select(undefined);
        return;
      }
      const range = sel.getRangeAt(0);
      const start = offsetOf(body, range.startContainer, range.startOffset);
      const raw = range.toString();
      const text = raw.trim();
      if (!text) {
        select(undefined);
        return;
      }
      const offset = start + raw.length - raw.trimStart().length;
      select({ section, offset, end: offset + text.length, title: book.names[section], text });
    };
    document.addEventListener('selectionchange', changed);
    return () => document.removeEventListener('selectionchange', changed);
  }, [current, book]);
  useEffect(() => {
    if (!current) return;
    const { body, section } = current;
    for (const node of session.nodes) {
      const q = node.bookQuote;
      if (node.deletedAt || !q || !('section' in q) || q.section !== section) continue;
      const range = rangeAt(body, q.offset, q.end);
      if (range?.toString() === q.text) marks.current.set(node.id, range);
    }
    CSS.highlights?.set('epub-quote', new Highlight(...marks.current.values()));
    return () => {
      marks.current.clear();
      CSS.highlights?.delete('epub-quote');
    };
  }, [current, session.nodes]);
  function moved() {
    const el = scroll.current;
    if (!el || !current) return;
    const rect = current.body.getBoundingClientRect();
    const top = el.getBoundingClientRect().top;
    const pos = document.caretPositionFromPoint?.(rect.left + 5, top + 19);
    const fallback = pos ? null : document.caretRangeFromPoint?.(rect.left + 5, top + 19);
    if (!el.scrollTop) offset.current = 0;
    else if (pos && current.body.contains(pos.offsetNode))
      offset.current = offsetOf(current.body, pos.offsetNode, pos.offset);
    else if (fallback && current.body.contains(fallback.startContainer))
      offset.current = offsetOf(current.body, fallback.startContainer, fallback.startOffset);
    save.current();
  }
  function follow(el: HTMLElement) {
    const href = el.closest<HTMLElement>('[data-target]')?.dataset.target;
    if (!href || !book) return;
    const [path, anchor] = href.split('#');
    const section = book.sections.findIndex((s) => s.id === path);
    if (section >= 0) setNav({ section, offset: 0, anchor });
  }
  const index = nav.section;
  return (
    <div className="epub" data-theme={prefs.theme}>
      {book && (
        <div className="epubTools">
          <button
            aria-label="Previous section"
            disabled={index <= 0}
            onClick={() => setNav({ section: index - 1, offset: 0 })}
          >
            <ChevronLeft />
          </button>
          <select
            aria-label="Table of contents"
            value={index}
            onChange={(e) => setNav({ section: Number(e.target.value), offset: 0 })}
          >
            {book.names.map((name, i) => (
              <option key={i} value={i}>
                {name}
              </option>
            ))}
          </select>
          <small>
            {index + 1} / {book.names.length}
          </small>
          <button
            aria-label="Next section"
            disabled={index >= book.names.length - 1}
            onClick={() => setNav({ section: index + 1, offset: 0 })}
          >
            <ChevronRight />
          </button>
          <button
            aria-label="Reading appearance"
            aria-expanded={settings}
            onClick={() => showSettings(!settings)}
          >
            <Type />
          </button>
        </div>
      )}
      {settings && (
        <div className="epubSettings">
          <label>
            Text size{' '}
            <input
              type="range"
              min={14}
              max={32}
              value={prefs.size}
              onChange={(e) => setPrefs({ ...prefs, size: Number(e.target.value) })}
            />
          </label>
          <label>
            Line spacing{' '}
            <select
              value={prefs.spacing}
              onChange={(e) => setPrefs({ ...prefs, spacing: Number(e.target.value) })}
            >
              <option value={1.4}>Compact</option>
              <option value={1.7}>Regular</option>
              <option value={2}>Relaxed</option>
            </select>
          </label>
          <label>
            Theme{' '}
            <select
              value={prefs.theme}
              onChange={(e) =>
                setPrefs({ ...prefs, theme: e.target.value as EpubPosition['theme'] })
              }
            >
              <option value="paper">Paper</option>
              <option value="sepia">Sepia</option>
              <option value="night">Night</option>
            </select>
          </label>
        </div>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        !current && <p className="bookLoading">Opening EPUB…</p>
      )}
      <div className="epubScroll" ref={scroll} onScroll={moved} tabIndex={0} aria-label="EPUB text">
        <div
          className="epubText"
          ref={host}
          style={{ fontSize: prefs.size, lineHeight: prefs.spacing }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') follow(e.target as HTMLElement);
          }}
          onClick={(e) => {
            if (!window.getSelection()?.isCollapsed) return;
            for (const [id, r] of marks.current)
              if (
                Array.from(r.getClientRects()).some(
                  (b) =>
                    e.clientX >= b.left &&
                    e.clientX <= b.right &&
                    e.clientY >= b.top &&
                    e.clientY <= b.bottom,
                )
              ) {
                open(id);
                return;
              }
            follow(e.target as HTMLElement);
          }}
        />
        {book && current && index < book.sections.length - 1 && (
          <button className="epubNext" onClick={() => setNav({ section: index + 1, offset: 0 })}>
            Next · {book.names[index + 1]} <ChevronRight />
          </button>
        )}
      </div>
      {selection && (
        <button
          className="primary epubAsk"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const parsed = epubQuote.safeParse(selection);
            if (!parsed.success) {
              failed('Select up to 4,000 characters within one section.');
              return;
            }
            window.getSelection()?.removeAllRanges();
            select(undefined);
            ask(parsed.data);
          }}
        >
          Ask AI <ArrowUp />
        </button>
      )}
    </div>
  );
}
