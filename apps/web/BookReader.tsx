import { PDFViewer, type Viewer, type ViewerConfig } from '@embedpdf/viewer-react';
import { useState, useEffect, useEffectEvent, type ReactNode } from 'react';
import { ArrowUp, BookOpen, Search, GitFork, Maximize2, Minimize2, X } from 'lucide-react';
import {
  bookQuote,
  type BookQuote,
  type Question,
  type Session,
} from '../../packages/contracts/index.ts';
import { EpubReader } from './EpubReader.tsx';
import type { EpubBook } from './epub.ts';
import type { EpubLocation } from '../../packages/contracts/index.ts';
import { BookSearch } from './BookSearch.tsx';
import { Tree } from './Tree.tsx';
import './book.css';

const selectionMenu: ViewerConfig = {
  commands: [
    {
      id: 'dfs:ask',
      label: 'Ask AI',
      icon: 'comment',
      enabled: ({ get }) => get('selection').canCopy(),
      run: async ({ viewer, appState }) => {
        const selection = viewer.get('selection');
        const snapshot = selection.getSnapshot();
        try {
          if (!snapshot.range) return;
          const { start, end } = snapshot.range;
          const first = viewer.documents.getPageIndex(start.page);
          const last = viewer.documents.getPageIndex(end.page) - (end.index === 0 ? 1 : 0);
          if (first < 0 || last < first || last - first >= 12) throw Error();
          const pages = snapshot.pages.map(({ page, segments }) => ({
            index: viewer.documents.getPageIndex(page),
            quads: segments.map((segment) => segment.quad),
          }));
          // The range can extend beyond the pages whose text geometry has loaded.
          if (
            pages.length !== last - first + 1 ||
            pages.some((p, i) => p.index !== first + i || !p.quads.length)
          ) {
            appState.failed(
              'Some pages have no selectable text yet. Wait for them to load or select a smaller passage.',
            );
            return;
          }
          if (pages.reduce((n, p) => n + p.quads.length, 0) > 160) throw Error();
          const text = await selection.readTextInRange(snapshot.range);
          const quote = bookQuote.parse({ text, pages });
          selection.clear();
          appState.ask(quote);
        } catch {
          appState.failed();
        }
      },
    },
  ],
  layout: (layout) =>
    layout.add(
      { command: 'dfs:ask', variants: ['icon+label'], emphasis: 'primary' },
      { to: 'selection', before: 'selection:copy' },
    ),
};

function pageLabel(quote: BookQuote) {
  if ('section' in quote) return quote.title;
  const first = quote.pages[0].index + 1;
  return quote.pages.length === 1
    ? 'Page ' + first
    : 'Pages ' + first + '–' + (quote.pages.at(-1)!.index + 1);
}

function reveal(viewer: Viewer | undefined, quote: BookQuote) {
  if ('section' in quote) return;
  const { index, quads } = quote.pages[0];
  viewer?.tryGet('stage')?.reveal(index, {
    rect: { ...quads[0].upperLeft, width: 1, height: 1 },
    align: { y: 0.3 },
    behavior: 'instant',
  });
}

// Recreate highlights in the viewer only. The stored book never changes.
function useHighlights(
  viewer: Viewer | undefined,
  session: Session,
  open: (id: string) => void,
  failed: (message: string) => void,
) {
  const [annotations, setAnnotations] = useState<ReturnType<typeof getAnnotations>>();
  function getAnnotations(v: Viewer) {
    return v.get('annotation');
  }
  useEffect(
    () => viewer?.watch(() => getAnnotations(viewer), setAnnotations, { immediate: true }),
    [viewer],
  );
  const [marks] = useState(() => new Map<string, { remove: (() => void)[]; refs: Set<string> }>());
  const onClick = useEffectEvent(open);
  useEffect(() => {
    if (!annotations) return;
    return annotations.onSelectionChanged(({ refs }) => {
      if (refs.length !== 1) return;
      const key = JSON.stringify(refs[0]);
      for (const [id, mark] of marks)
        if (mark.refs.has(key)) {
          annotations.selection.clear();
          onClick(id);
          break;
        }
    });
  }, [annotations, marks]);
  useEffect(() => {
    if (!annotations) return;
    const nodes = session.nodes.filter((n) => !n.deletedAt && n.bookQuote);
    for (const [id, mark] of marks)
      if (!nodes.some((n) => n.id === id)) {
        marks.delete(id);
        mark.remove.forEach((fn) => fn());
      }
    for (const node of nodes) {
      if (marks.has(node.id)) continue;
      const mark = { remove: [] as (() => void)[], refs: new Set<string>() };
      marks.set(node.id, mark);
      if (!node.bookQuote || !('pages' in node.bookQuote)) continue;
      for (const { index, quads } of node.bookQuote.pages) {
        annotations
          .create(index, {
            subtype: 'highlight',
            quadPoints: quads,
            color: '#ffdc56',
            opacity: 0.5,
          })
          .then(({ annotation }) => {
            const remove = () => {
              void annotations.delete(annotation.ref).catch(() => {});
            };
            if (marks.get(node.id) !== mark) remove();
            else {
              mark.remove.push(remove);
              mark.refs.add(JSON.stringify(annotation.ref));
            }
          })
          .catch(() => failed('The passage is saved, but this PDF could not show its highlight.'));
      }
    }
  }, [annotations, marks, session.nodes, failed]);
}

type Props = {
  session: Session;
  branch?: Question;
  children: (goPage: (page: number, location?: EpubLocation) => void) => ReactNode;
  searchBook: (question: string) => Promise<boolean | undefined>;
  busy: boolean;
  available: boolean;
  provider: string;
  select: (id: string) => Promise<boolean | undefined>;
  undo: (id: string) => void;
  submit: (question: string, quote: BookQuote) => Promise<boolean | undefined>;
};
export default function BookReader({
  session,
  branch,
  children,
  busy,
  provider,
  available,
  select,
  undo,
  submit,
  searchBook,
}: Props) {
  const epub = session.book?.format === 'epub';
  const [ebook, setEbook] = useState<EpubBook>();
  const [target, setTarget] = useState<EpubLocation>();
  const [viewer, ready] = useState<Viewer>();
  const [draft, setDraft] = useState<BookQuote | 'search'>();
  const [question, type] = useState('');
  const [expanded, expand] = useState(false);
  const [tree, showTree] = useState(false);
  const [notice, notify] = useState('');
  const search = draft === 'search' || (!draft && branch?.bookSearch);
  const quote = draft === 'search' ? undefined : draft || branch?.bookQuote;
  const [destination, setDestination] = useState<number>();
  const [positionReady, setPositionReady] = useState(false);
  function goPage(page: number, location?: EpubLocation) {
    expand(false);
    if (matchMedia('(max-width:810px)').matches) showBook(true);
    if (location) setTarget({ ...location });
    else setDestination(page);
  }
  useEffect(() => {
    if (!viewer || !positionReady || !destination) return;
    const frame = requestAnimationFrame(() => {
      viewer.get('stage').goToPage(destination - 1, { behavior: 'instant' });
      setDestination(undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [viewer, positionReady, destination]);
  const [peek, showBook] = useState(false);
  const panel = (!!quote || search || tree) && !peek;
  const full = expanded && panel;
  useHighlights(viewer, session, navigate, notify);
  const count = session.nodes.filter((n) => (n.bookQuote || n.bookSearch) && !n.deletedAt).length;
  function ask(passage: BookQuote | 'search') {
    showBook(false);
    notify('');
    type('');
    showTree(false);
    expand(false);
    setDraft(passage);
  }
  function jump(passage: BookQuote) {
    expand(false);
    if ('section' in passage) setTarget({ ...passage });
    else requestAnimationFrame(() => reveal(viewer, passage));
  }
  async function navigate(id: string) {
    if (busy) return;
    if (await select(id)) {
      showBook(false);
      setDraft(undefined);
      showTree(false);
      if (id === session.rootNodeId) {
        expand(false);
        if (branch?.bookQuote) jump(branch.bookQuote);
      }
    }
  }
  const [previous, setPrevious] = useState(branch);
  useEffect(() => {
    if (branch?.id !== previous?.id) {
      const passage = branch ? branch.bookQuote : previous?.bookQuote;
      if (!branch) {
        expand(false);
        showBook(false);
      }
      if (passage && (!expanded || !branch)) jump(passage);
      setPrevious(branch);
    }
  }, [branch, previous, expanded]);
  const [error, setError] = useState(false);
  const src = '/api/v1/books/' + session.id;
  const [initial] = useState(session.book?.position);
  useEffect(() => {
    if (!viewer) return;
    let restored = false;
    let timer: number | undefined;
    let pending: string | undefined;
    function flush() {
      clearTimeout(timer);
      if (!pending) return;
      const body = pending;
      pending = undefined;
      fetch(src + '/position', {
        method: 'PATCH',
        body,
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
      })
        .then((res) => setError(!res.ok))
        .catch(() => setError(true));
    }
    const stop = viewer.watch(
      () => {
        const stage = viewer.get('stage');
        if (!stage.getViewportSize().width || !stage.getPageCount()) return null;
        return JSON.stringify(stage.getViewpoint());
      },
      (position) => {
        if (!position) return;
        if (!restored) {
          restored = true;
          setPositionReady(true);
          if (initial)
            viewer
              .get('stage')
              .goToPage(initial.anchor.pageIndex, { viewpoint: initial, behavior: 'instant' });
          return;
        }
        pending = position;
        clearTimeout(timer);
        timer = window.setTimeout(flush, 300);
      },
      { immediate: true },
    );
    window.addEventListener('pagehide', flush);
    return () => {
      stop();
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [viewer, src, initial]);
  return (
    <main
      className={'bookReader' + (panel ? ' withPanel' : '') + (full ? ' expanded' : '')}
      inert={busy}
    >
      <div className="bookStage" inert={full}>
        <div className="bookStrip row">
          <span>
            <BookOpen size={16} /> Select text and choose <b>Ask AI</b>
          </span>
          {peek ? (
            <button onClick={() => showBook(false)}>Back to question</button>
          ) : (
            !panel && (
              <div className="row">
                <button onClick={() => ask('search')}>
                  <Search />
                  Ask the book
                </button>
                <button
                  onClick={() => {
                    showTree(true);
                    expand(false);
                  }}
                >
                  <GitFork />
                  Question tree · {count}
                </button>
              </div>
            )
          )}
        </div>
        {(error || notice) && (
          <div role="alert">
            {error ? 'Could not save reading position.' : notice}
            <button
              onClick={() => {
                notify('');
                setError(false);
              }}
            >
              Dismiss
            </button>
          </div>
        )}
        {epub ? (
          <EpubReader
            session={session}
            book={ebook}
            ready={setEbook}
            destination={target}
            open={navigate}
            ask={ask}
            failed={notify}
          />
        ) : (
          <PDFViewer
            src={src}
            {...selectionMenu}
            appState={{
              ask,
              failed: (message?: string) =>
                notify(
                  message || 'Select a shorter passage of up to 4,000 characters and 12 pages.',
                ),
            }}
            onReady={ready}
            readOnly
            features={{
              documents: false,
              attachments: false,
              comments: false,
              forms: false,
              signatures: false,
            }}
            style={{ flex: 1, minHeight: 0, width: '100%' }}
          />
        )}
      </div>
      {panel && (
        <div className="bookPanel">
          <div className="panelTools row">
            <button onClick={() => showTree(!tree)} disabled={tree && !quote && !search}>
              <GitFork />
              {tree && (quote || search) ? 'Back to question' : 'Question tree'}
            </button>
            <div>
              <button
                title={full ? 'Split view' : 'Expand exploration'}
                onClick={() => expand(!full)}
              >
                {full ? <Minimize2 /> : <Maximize2 />}
              </button>
              <button
                title="Return to book"
                onClick={() => {
                  if (draft || tree) {
                    showTree(false);
                    setDraft(undefined);
                    expand(false);
                  }
                  if (branch) void navigate(session.rootNodeId);
                }}
              >
                <X />
              </button>
            </div>
          </div>
          {tree ? (
            <Tree s={session} select={navigate} undo={undo} />
          ) : draft === 'search' ? (
            <BookSearch
              viewer={viewer}
              epub={epub}
              ebook={ebook}
              id={session.id}
              provider={provider}
              disabled={!available || busy}
              question={question}
              type={type}
              submit={async (q) => {
                if (await searchBook(q)) {
                  setDraft(undefined);
                  type('');
                }
              }}
            />
          ) : search ? (
            children(goPage)
          ) : (
            quote && (
              <>
                <div className="bookSource">
                  <button
                    className="link"
                    onClick={() => {
                      if (matchMedia('(max-width:810px)').matches) showBook(true);
                      jump(quote);
                    }}
                  >
                    <BookOpen />
                    {pageLabel(quote)} · Go to quote
                  </button>
                  <blockquote>{quote.text}</blockquote>
                </div>
                {draft ? (
                  <form
                    className="bookAsk"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (await submit(question.trim(), draft)) {
                        setDraft(undefined);
                        type('');
                      }
                    }}
                  >
                    <label>
                      Ask about this passage
                      <textarea
                        autoFocus
                        required
                        maxLength={5000}
                        value={question}
                        onChange={(e) => type(e.target.value)}
                        placeholder="What would you like to understand?"
                      />
                    </label>
                    <button
                      type="button"
                      className="explainQuote"
                      onClick={() =>
                        type('Explain this passage in plain language with an example.')
                      }
                    >
                      Explain this passage
                    </button>
                    <small>
                      {session.providerId === 'mock'
                        ? 'Mock mode uses a sample answer.'
                        : provider +
                          ' receives the book title, selected text, ' +
                          (epub ? 'chapter' : 'page numbers') +
                          ' and your question. This may use quota.'}
                    </small>
                    <div className="row">
                      <button
                        type="button"
                        onClick={() => {
                          setDraft(undefined);
                          expand(false);
                        }}
                      >
                        Cancel
                      </button>
                      <button className="primary" disabled={!available || !question.trim() || busy}>
                        Ask AI <ArrowUp />
                      </button>
                    </div>
                  </form>
                ) : (
                  children(goPage)
                )}
              </>
            )
          )}
        </div>
      )}
    </main>
  );
}
