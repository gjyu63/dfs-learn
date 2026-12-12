import type { EpubBook } from './epub.ts';
import type { Viewer } from '@embedpdf/viewer-react';
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { bookLimits as limits } from '../../packages/contracts/index.ts';
import { api } from './api.ts';

export function BookSearch({
  viewer,
  epub,
  ebook,
  id,
  provider,
  disabled,
  submit,
  question,
  type,
}: {
  viewer?: Viewer;
  epub: boolean;
  ebook?: EpubBook;
  id: string;
  provider: string;
  disabled: boolean;
  submit: (question: string) => Promise<void>;
  question: string;
  type: (q: string) => void;
}) {
  const [count, setCount] = useState(0);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('Opening book…');
  useEffect(
    () => viewer?.watch(() => viewer.get('stage').getPageCount(), setCount, { immediate: true }),
    [viewer],
  );
  useEffect(() => {
    if (epub ? !ebook : !viewer || !count) return;
    let stopped = false;
    const path = 'books/' + id + '/index';
    const prepare = async (v?: Viewer) => {
      if (ebook) {
        let state = await api(path);
        if (!state.total || state.indexed !== state.total) {
          const parts = await ebook.passages(
            (i) =>
              setStatus(
                'Preparing search locally · ' + i + ' of ' + ebook.sections.length + ' sections',
              ),
            () => stopped,
          );
          if (stopped) return;
          if (!parts.length) throw Error('No searchable text found in this EPUB.');
          if (state.total && state.total !== parts.length)
            throw Error('The EPUB index is out of date.');
          while (state.indexed < parts.length && !stopped) {
            setStatus(
              'Saving search locally · ' + state.indexed + ' of ' + parts.length + ' passages',
            );
            const batch = parts.slice(state.indexed, state.indexed + 32);
            state = await api(path, {
              start: state.indexed,
              total: parts.length,
              pages: batch.map((p) => p.text),
              locations: batch.map((p) => p.location),
            });
          }
        }
        if (stopped) return;
        if (!state.readable) throw Error('No searchable text found in this EPUB.');
        setStatus(
          'Search ready · ' +
            state.readable +
            ' searchable ' +
            (state.readable === 1 ? 'passage' : 'passages'),
        );
        setReady(true);
        return;
      }
      if (!v) return;
      const selection = v.get('selection');
      if (!selection.canCopy()) throw Error('This PDF does not allow text extraction.');
      if (count > limits.pages) throw Error('Book search supports up to 10,000 pages.');

      let state = await api(path);
      if (stopped) return;
      const refs = v.documents.listPages();
      if (refs.length !== count || (state.total && state.total !== count))
        throw Error('Page count changed. Reopen the reader to try again.');
      while (state.indexed < count) {
        setStatus('Preparing search locally · ' + state.indexed + ' of ' + count + ' pages');
        const pages: string[] = [];
        let chars = 0;
        for (const { ref: page } of refs.slice(state.indexed, state.indexed + 16)) {
          if (stopped) return;
          const text = await selection.readTextInRange({
            start: { page, index: 0 },
            end: { page, index: 2147483647 },
          });
          if (text.length > limits.pageChars)
            throw Error('A page exceeds the 64,000 character search limit.');
          pages.push(text);
          chars += text.length;
          if (chars >= 200000) break;
        }
        if (stopped) return;
        state = await api(path, { start: state.indexed, total: count, pages });
      }
      if (stopped) return;
      if (!state.readable)
        throw Error('No selectable text found. Try a PDF with a text layer or run OCR first.');
      setStatus(state.readable + ' of ' + count + ' pages have searchable text.');
      setReady(true);
    };
    prepare(viewer).catch((e) => {
      if (!stopped)
        setStatus(
          e instanceof TypeError
            ? 'Preparation was interrupted. Reopen Ask the book to resume.'
            : e.message || 'Unable to prepare this book. Reopen Ask the book to retry.',
        );
    });
    return () => {
      stopped = true;
    };
  }, [viewer, count, id, epub, ebook]);
  return (
    <form
      className="bookAsk"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !disabled && question.trim()) void submit(question.trim());
      }}
    >
      <label>
        Ask the book
        <textarea
          autoFocus
          required
          maxLength={5000}
          value={question}
          onChange={(e) => type(e.target.value)}
          placeholder="What would you like to find or compare across chapters?"
        />
      </label>
      <small role="status">{status}</small>
      <small>
        Searchable text stays in a local index.{' '}
        {provider === 'Mock provider'
          ? 'Mock mode uses a sample answer.'
          : provider +
            ' receives your question, the title, branch history and matching excerpts. Each answer can use up to ' +
            limits.searches +
            ' searches and ' +
            limits.reads +
            (epub ? ' passage reads.' : ' page reads.') +
            ' This may use quota.'}
      </small>
      <button className="primary" disabled={!ready || disabled || !question.trim()}>
        <Search />
        Search book
      </button>
    </form>
  );
}
