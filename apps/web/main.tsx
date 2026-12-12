import { ModelFields, effortLabel } from './ModelFields.tsx';
import { WorkspaceField } from './WorkspaceField.tsx';
import { Sources } from './Sources.tsx';
import { usePassage } from './passage.ts';
import React, { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import {
  pdfLimitBytes,
  pdfLimitMB,
  providers,
  suggestionsFor,
  run,
  session,
  type EpubLocation,
  type ModelChoice,
  type Session,
  type Question,
} from '../../packages/contracts/index.ts';
import { api } from './api.ts';
import { Tree, Status } from './Tree.tsx';
import {
  BookOpen,
  MessageSquare,
  FileUp,
  ArrowRight,
  ArrowUpRight,
  CornerDownRight,
  ArrowUp,
  ArrowUpLeft,
  Box,
  Check,
  ChevronRight,
  FolderOpen,
  LockKeyhole,
  Plus,
  Trash2,
  Undo2,
  Settings2,
} from 'lucide-react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import math from 'remark-math';
import katex from 'rehype-katex';
import highlight from 'rehype-highlight';
import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github-dark.css';
import './style.css';
const BookReader = React.lazy(() => import('./BookReader.tsx'));
const root = createRoot(document.getElementById('root')!);
type Summary = { id: string; title: string };
type Provider = { id: string; available: boolean; detail?: string; models: ModelChoice[] };
const providerNames: Record<string, string> = {
  codex: 'Codex',
  claude: 'Claude',
  agency: 'Agency CP',
  mock: 'Mock provider',
};
const providerName = (id: string) => providerNames[id] ?? id;
function App({
  initialProviders,
  initial,
  pending,
  list,
}: {
  initialProviders: Provider[];
  initial?: Session;
  pending?: { workspace?: string; question?: string };
  list: Summary[];
}) {
  const [reading, setReading] = useState(false);
  const [file, setFile] = useState<File>();
  function chooseBook(value?: File) {
    if (!value) return;
    warn('');
    if (value.size > pdfLimitBytes || !/\.(pdf|epub)$/i.test(value.name)) {
      setFile(undefined);
      warn(`Choose a PDF or EPUB up to ${pdfLimitMB} MB.`);
    } else setFile(value);
  }
  const [folderPath, setFolderPath] = useState(pending?.workspace);
  const [s, show] = useState(initial),
    [sessions, setSessions] = useState(list);
  const [options, setOptions] = useState(initialProviders);
  const [composer, resetComposer] = useState(0);
  const [selected, setSelected] = useState(initialProviders[0].id);
  const provider = options.find((p) => p.id === (s?.providerId ?? selected)) ?? {
    id: s?.providerId ?? selected,
    available: false,
    detail: 'The saved provider is unavailable in this server mode.',
    models: [],
  };
  const [checking, setChecking] = useState(false);
  async function checkProviders() {
    setChecking(true);
    try {
      setOptions(providers.parse(await api('providers/check', {})));
    } catch (error) {
      warn((error as Error).message);
    } finally {
      setChecking(false);
    }
  }
  const [busy, lock] = useState(false),
    [error, warn] = useState('');
  const [question, ask] = useState(pending?.question || ''),
    [follow, draft] = useState('');
  const [attached, attach] = useState<Question['parentAnchor']>();
  const [chosen, choose] = useState<string>();
  const [returned, returnFrom] = useState<string>();
  const [workspaces, recent] = useState<{ id: string; canonicalPath: string }[]>([]);
  useEffect(() => {
    let active = true;
    api('workspaces')
      .then((items) => active && recent(items))
      .catch((e) => active && warn(e.message));
    return () => {
      active = false;
    };
  }, [s?.workspaceId]);
  const workspace = workspaces.find((w) => w.id === s?.workspaceId)?.canonicalPath;
  const [settings, configure] = useState(false);
  async function change(path: string, body?: unknown, method?: string) {
    if (busy) return;
    lock(true);
    warn('');
    try {
      if (body && typeof body === 'object' && 'folder' in body) {
        const { folder, ...data } = body;
        const raw = String(folder || '');
        // A settings edit in an older tab must not restore a previous workspace.
        let workspaceId: string | null | undefined = method === 'PATCH' ? undefined : null;
        if (raw !== (workspace || '')) {
          if (raw) {
            const check = await api('workspaces', { path: raw, approved: false });
            if (
              !confirm(
                'Approve this trusted folder for read-only learning with ' +
                  providerName(provider.id) +
                  '?\n\n' +
                  check.canonicalPath +
                  '\n\nSource excerpts may be sent to the model service. Read access is not limited to this folder. Use only reviewed repositories and local configurations.',
              )
            )
              return;
            workspaceId = (await api('workspaces', { path: check.canonicalPath, approved: true }))
              .id;
          } else {
            if (!confirm('Disconnect this workspace for future questions?')) return;
            workspaceId = null;
          }
        }
        body = { ...data, workspaceId };
      }
      const result = await api(path, body, method);
      const next = result.runId
        ? session.parse(await api('sessions/' + result.sessionId))
        : result.id
          ? session.parse(result)
          : undefined;
      if (next?.activeNodeId !== s?.activeNodeId) {
        returnFrom(s?.activeNodeId);
        choose(n && n.parentId === next?.activeNodeId ? n.suggestionRevisionId : undefined);
      }
      const target = next?.runs.find((r) => r.id === result.runId)?.suggestionTarget;
      if (result.runId) choose(target);
      show(next);
      setReading(false);
      setFile(undefined);
      if (!next) setSelected(options[0].id);
      setFolderPath(undefined);
      if (!target) {
        draft('');
        attach(null);
      }
      ask('');
      configure(false);
      if (next) localStorage.setItem('session', next.id);
      else localStorage.removeItem('session');
      setSessions(await api('sessions'));
      return true;
    } catch (e) {
      warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const live = s?.nodes.filter((x) => !x.deletedAt) || [];
  const n = live.find((x) => x.id === s?.activeNodeId);
  const latest = s?.runs.findLast((x) => x.nodeId === n?.id);
  const generating = latest?.state === 'running' || latest?.state === 'queued';
  const retryAnswer = latest && latest.kind !== 'suggest' && latest.state !== 'completed';
  const [progress, update] = useState('');
  useEffect(() => {
    update('');
    if (!generating || !latest || busy) return;
    const stream = new EventSource('/api/v1/runs/' + latest.id + '/events');
    let disposed = false;
    stream.onmessage = async (e) => {
      const value = JSON.parse(e.data);
      const current = run.parse(value.run);
      update(current.message);
      if (current.state !== 'running' && current.state !== 'queued') {
        stream.close();
        try {
          const next = session.parse(await api('sessions/' + latest.sessionId));
          if (!disposed) show(next);
        } catch (e) {
          if (!disposed) warn((e as Error).message);
        }
      }
    };
    return () => {
      disposed = true;
      stream.close();
    };
  }, [busy, latest?.id, generating]);
  const history = s?.revisions.filter((a) => a.nodeId === n?.id) || [];
  const answer = history.find((a) => a.id === chosen) || history.at(-1);
  const questions = s && answer ? suggestionsFor(s, answer) : undefined;
  const anchors = live.filter((x) => x.parentId === n?.id && x.parentAnchor);
  const origin = anchors.find((x) => x.id === returned)?.parentAnchor;
  const { ref, selection } = usePassage(answer, origin);
  const path: Question[] = [];
  for (let item = n; item; item = live.find((x) => x.id === item?.parentId)) path.unshift(item);
  const select = (nodeId: string) => change('sessions/' + s!.id + '/select', { nodeId });
  const branch = 'nodes/' + n?.id;
  function mark(understanding: Question['understanding'], back = false) {
    const ids = new Set([n!.id]);
    for (const x of live) if (ids.has(x.parentId!)) ids.add(x.id);
    if (
      understanding === 'resolved' &&
      live.some((x) => x !== n && ids.has(x.id) && x.understanding === 'unresolved') &&
      !confirm('There are unresolved questions below this one. Resolve anyway?')
    )
      return;
    change(branch + '/understanding', { understanding, back }, 'PATCH');
  }
  const activity = s?.runs.find((r) => r.id === answer?.runId)?.bookActivity;
  const renderStudy = (
    study: (jump?: (page: number, location?: EpubLocation) => void) => React.ReactNode,
  ) =>
    s?.book ? (
      <React.Suspense fallback={<p className="bookLoading">Opening reader…</p>}>
        <BookReader
          key={s.id}
          session={s}
          branch={path[1]}
          busy={busy}
          provider={providerName(s.providerId)}
          select={select}
          available={provider.available}
          undo={(id) => change('deletions/' + id + '/restore', {})}
          searchBook={(question) =>
            change('nodes/' + s.rootNodeId + '/children', { question, bookSearch: true })
          }
          submit={(question, bookQuote) =>
            change('nodes/' + s.rootNodeId + '/children', { question, bookQuote })
          }
        >
          {(jump) => (n?.parentId ? study(jump) : null)}
        </BookReader>
      </React.Suspense>
    ) : (
      study()
    );
  return (
    <>
      <datalist id="folders">
        {workspaces.map((w) => (
          <option key={w.id} value={w.canonicalPath} />
        ))}
      </datalist>
      <header>
        <div className="brand">DFS Learn</div>
        {!!sessions.length && (
          <label className="switch">
            <FolderOpen />
            <select
              disabled={busy}
              aria-label="Open session"
              value={s?.id || ''}
              onChange={(e) => change('sessions/' + e.target.value)}
            >
              <option value="" disabled>
                Open session
              </option>
              {sessions.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {s && (
          <button
            title="Session settings"
            onClick={() => {
              setFolderPath(undefined);
              configure(!settings);
            }}
          >
            <Settings2 />
          </button>
        )}
        <span className="provider">
          {s && (
            <>
              {providerName(s.providerId)} ·{' '}
              {provider.models.find((m) => m.id === s.modelId)?.label ||
                s.modelId ||
                'Default model'}
              {s.reasoningEffort && ' · ' + effortLabel(s.reasoningEffort) + ' effort'}
            </>
          )}
        </span>
        <button
          className="soft"
          disabled={busy}
          onClick={() => {
            show(undefined);
            setReading(false);
            setFile(undefined);
            resetComposer((value) => value + 1);
            setSelected(options[0].id);
            setFolderPath(undefined);
            configure(false);
            warn('');
            ask('');
          }}
        >
          <Plus />
          New session
        </button>
      </header>
      {error && (
        <div role="alert">
          {error}
          <button onClick={() => warn('')}>Dismiss</button>
        </div>
      )}
      {!provider.available && (
        <div role="alert">
          {providerName(provider.id)} · {provider.detail}
          <button disabled={checking} onClick={checkProviders}>
            {checking ? 'Checking…' : 'Check again'}
          </button>
        </div>
      )}
      {settings && s && (
        <form
          className="settings"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const modelId = data.get('model') || null;
            const reasoningEffort = data.get('reasoningEffort') || null;
            const changed =
              modelId !== s.modelId || reasoningEffort !== (s.reasoningEffort ?? null);
            change(
              'sessions/' + s.id,
              {
                title: data.get('title'),
                ...(!s.book ? { folder: data.get('folder') } : {}),
                ...(changed && s.providerId !== 'mock' ? { modelId, reasoningEffort } : {}),
                language: data.get('language') || null,
              },
              'PATCH',
            );
          }}
        >
          <label>
            Title
            <input required name="title" defaultValue={s.title} />
          </label>
          <span className="lockedProvider">
            <LockKeyhole size={14} />
            {providerName(s.providerId)} · Fixed for this session
          </span>
          {s.providerId !== 'mock' && (
            <ModelFields
              key={s.id}
              models={provider.models}
              modelId={s.modelId}
              reasoningEffort={s.reasoningEffort}
            />
          )}
          <label>
            Language
            <input name="language" defaultValue={s.language || ''} />
          </label>
          {!s.book && (
            <WorkspaceField
              value={folderPath ?? workspace ?? ''}
              onChange={setFolderPath}
              recent={workspaces}
            />
          )}
          <button className="primary">Save</button>
          <button
            type="button"
            className="danger"
            onClick={() =>
              confirm('Permanently delete this entire session and all its answers?') &&
              change('sessions/' + s.id, { confirm: true }, 'DELETE')
            }
          >
            Delete session
          </button>
        </form>
      )}
      {!s || !n ? (
        <main className="welcome">
          <div className="intro">
            <h1>What do you want to understand?</h1>
            <p>
              {reading
                ? 'Open a book on this computer and pick up where you left off.'
                : 'Start with a question. Follow each idea as deep as you like.'}
            </p>
            <div className="modeSwitch" role="group" aria-label="Learning mode">
              <button disabled={busy} aria-pressed={!reading} onClick={() => setReading(false)}>
                <MessageSquare /> Ask a question
              </button>
              <button disabled={busy} aria-pressed={reading} onClick={() => setReading(true)}>
                <BookOpen /> Read a book
              </button>
            </div>
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const prefs = {
                  providerId: provider.id,
                  modelId: data.get('model') || null,
                  reasoningEffort: data.get('reasoningEffort') || null,
                  language: data.get('language') || null,
                };
                if (reading && file)
                  change('books', { file, settings: { ...prefs, name: file.name } });
                else if (!reading)
                  change('sessions', { ...prefs, question, folder: data.get('folder') });
              }}
            >
              {reading ? (
                <label
                  className="bookDrop"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    chooseBook(e.dataTransfer.files[0]);
                  }}
                >
                  <FileUp size={28} />
                  <strong>{file?.name || 'Drop a PDF or EPUB here or browse'}</strong>
                  <small>
                    {file
                      ? (file.size / 1024 / 1024).toFixed(2) + ' MB · Choose another book'
                      : `Up to ${pdfLimitMB} MB · A local copy is saved with this session`}
                  </small>
                  <input
                    aria-label="PDF or EPUB book"
                    type="file"
                    accept=".pdf,.epub,application/pdf,application/epub+zip"
                    onChange={(e) => chooseBook(e.target.files?.[0])}
                  />
                </label>
              ) : (
                <>
                  <textarea
                    aria-label="Root question"
                    autoFocus
                    maxLength={5000}
                    placeholder="Ask a question…"
                    value={question}
                    onChange={(e) => ask(e.target.value)}
                  />
                  <WorkspaceField
                    value={folderPath ?? ''}
                    onChange={setFolderPath}
                    recent={workspaces}
                  />
                </>
              )}
              {options.length > 1 && (
                <div className="providerRow">
                  <div className="providerSwitch">
                    <small>
                      <LockKeyhole size={12} /> Provider · fixed at start
                    </small>
                    <div className="providerPicker" role="radiogroup" aria-label="Model provider">
                      {options.map((item) => (
                        <label key={item.id}>
                          <input
                            type="radio"
                            name="provider"
                            value={item.id}
                            checked={selected === item.id}
                            disabled={busy}
                            onChange={() => setSelected(item.id)}
                          />
                          <span>{providerName(item.id)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <ModelFields key={composer + selected} models={provider.models} />
                </div>
              )}
              <div className="row">
                <details>
                  <summary>
                    <Settings2 />
                    Preferences
                  </summary>
                  <input name="language" aria-label="Language" placeholder="Answer language" />
                </details>
                <button
                  className="primary"
                  disabled={busy || (reading ? !file : !question.trim() || !provider.available)}
                >
                  {reading ? 'Open book' : 'Start learning'} <ArrowRight />
                </button>
              </div>
            </form>
            {!reading && (
              <div className="ideas">
                {[
                  'How does depth-first search work?',
                  'Why do we need an index in a database?',
                  'What is a Fourier transform?',
                ].map((q) => (
                  <button key={q} onClick={() => ask(q)}>
                    <ArrowUpLeft />
                    {q}
                  </button>
                ))}
              </div>
            )}
            <small>
              {reading
                ? 'Reading is local. Opening a book uses no AI quota.'
                : provider.id === 'mock'
                  ? 'Mock mode uses a sample explanation for every question.'
                  : 'Starting a session uses your ' +
                    providerName(provider.id) +
                    ' account and may incur costs.'}
            </small>
          </div>
        </main>
      ) : (
        renderStudy((jump) => (
          <div className="workspace" role={s.book ? undefined : 'main'} inert={busy}>
            {!s.book && (
              <Tree
                key={s.id}
                s={s}
                select={select}
                undo={(id) => change('deletions/' + id + '/restore', {})}
              />
            )}
            <section>
              {workspace && (
                <div className="directory" title={workspace}>
                  <FolderOpen size={14} /> {workspace}
                </div>
              )}
              <nav>
                {path.map((x, i) => (
                  <React.Fragment key={x.id}>
                    {i > 0 && <ChevronRight />}
                    <button
                      title={s.book && !i ? s.title : x.question}
                      onClick={() => select(x.id)}
                    >
                      {i ? x.question : s.book ? 'Book' : 'Root'}
                    </button>
                  </React.Fragment>
                ))}
              </nav>
              <div className="reader" key={n.id}>
                <div className="article">
                  <div className="row">
                    <span className={'badge ' + n.understanding}>
                      <Status node={n} />
                      {n.understanding}
                    </span>
                    {n.parentId && (
                      <button
                        title="Delete branch"
                        onClick={() =>
                          confirm('Delete this question and its descendants? You can undo this.') &&
                          change(branch, {}, 'DELETE')
                        }
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                  <h1>{n.question}</h1>
                  {latest && (
                    <div className="run row">
                      <span role="status">
                        {generating ? progress || latest.message : latest.message}
                      </span>
                      {generating ? (
                        <button onClick={() => change('runs/' + latest.id + '/cancel', {})}>
                          Cancel
                        </button>
                      ) : (
                        <button
                          onClick={() =>
                            change(branch + '/runs', {
                              kind: retryAnswer ? latest.kind : 'regenerate',
                            })
                          }
                        >
                          {retryAnswer ? 'Retry' : 'Regenerate'}
                        </button>
                      )}
                    </div>
                  )}
                  {answer && (
                    <div className="revision row">
                      <select
                        aria-label="Answer revision"
                        value={answer.id}
                        onChange={(e) => choose(e.target.value)}
                      >
                        {history.map((a, i) => (
                          <option key={a.id} value={a.id}>
                            Revision {i + 1}
                            {i === history.length - 1 ? ' · latest' : ''}
                          </option>
                        ))}
                      </select>
                      <button
                        disabled={generating}
                        onClick={() => change(branch + '/runs', { kind: 'synthesize' })}
                      >
                        Synthesize
                      </button>
                    </div>
                  )}
                  {origin && (
                    <div className="quote">
                      “{origin.selectedText}”{' '}
                      {origin.answerRevisionId !== answer?.id && (
                        <button onClick={() => choose(origin.answerRevisionId)}>
                          View original answer
                        </button>
                      )}
                    </div>
                  )}
                  <article ref={ref}>
                    <Markdown
                      remarkPlugins={[gfm, math]}
                      rehypePlugins={[katex, highlight]}
                      skipHtml
                      components={{
                        img: () => null,
                        a: ({ href, children }) =>
                          jump &&
                          href &&
                          /^#page-[1-9]\d*$/.test(href) &&
                          activity?.pages.includes(Number(href.slice(6))) ? (
                            <button
                              className="bookCitation"
                              onClick={() =>
                                jump(Number(href.slice(6)), activity.locations?.[href.slice(6)])
                              }
                            >
                              {activity.locations?.[href.slice(6)]?.title || 'p. ' + href.slice(6)}
                            </button>
                          ) : !activity && href && /^https?:\/\//.test(href) ? (
                            <a href={href} target="_blank" rel="noopener noreferrer">
                              {children}
                            </a>
                          ) : (
                            <>{children}</>
                          ),
                      }}
                    >
                      {answer?.markdown}
                    </Markdown>
                  </article>
                  {activity && jump && (
                    <details className="bookEvidence" key={'pages-' + answer?.id}>
                      <summary>
                        Book search · {activity.pages.length}{' '}
                        {s.book?.format === 'epub'
                          ? activity.pages.length === 1
                            ? 'passage'
                            : 'passages'
                          : activity.pages.length === 1
                            ? 'page'
                            : 'pages'}{' '}
                        consulted
                      </summary>
                      {!!activity.searches.length && (
                        <p>Searched for {activity.searches.map((q) => '“' + q + '”').join(', ')}</p>
                      )}
                      {activity.pages.map((page) => (
                        <button
                          key={page}
                          className="link"
                          onClick={() => jump(page, activity.locations?.[page])}
                        >
                          {activity.locations?.[page]
                            ? activity.locations[page].title + ' · Passage ' + page
                            : 'Page ' + page}
                        </button>
                      ))}
                    </details>
                  )}
                  {answer && (
                    <Sources
                      key={answer.id}
                      answer={answer}
                      ask={(text) => change(branch + '/children', { question: text })}
                    />
                  )}
                  {answer && (
                    <div className="suggestions" role="group" aria-label="Suggested questions">
                      {questions ? (
                        <>
                          <h3>Explore next</h3>
                          {questions.map((question) => {
                            const child = s.nodes.find(
                              (x) =>
                                x.suggestionRevisionId === answer.id && x.question === question,
                            );
                            return (
                              <button
                                key={question}
                                title={
                                  child?.deletedAt
                                    ? 'Restore this branch'
                                    : child
                                      ? 'Return to this branch'
                                      : 'Ask as a follow-up'
                                }
                                disabled={busy || generating}
                                onClick={() => {
                                  if (child?.deletionGroupId)
                                    return change(
                                      'deletions/' + child.deletionGroupId + '/restore',
                                      {},
                                    );
                                  if (child) return select(child.id);
                                  return change(branch + '/children', {
                                    question,
                                    suggestionRevisionId: answer.id,
                                  });
                                }}
                              >
                                {child?.deletedAt ? (
                                  <Undo2 />
                                ) : child ? (
                                  <CornerDownRight />
                                ) : (
                                  <ArrowUpRight />
                                )}
                                {question}
                                {child && <small>{child.deletedAt ? 'Restore' : 'Open'}</small>}
                              </button>
                            );
                          })}
                        </>
                      ) : (
                        <>
                          <button
                            disabled={busy || generating}
                            onClick={() =>
                              change(branch + '/runs', { kind: 'suggest', revisionId: answer.id })
                            }
                          >
                            {generating && latest?.suggestionTarget === answer.id
                              ? 'Finding questions…'
                              : 'Suggest three follow-ups'}
                          </button>
                          <small>
                            {s.providerId === 'mock'
                              ? 'Keeps this answer unchanged.'
                              : 'Runs ' +
                                providerName(s.providerId) +
                                ' once and keeps this answer unchanged.'}
                          </small>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div className="bottom">
                {attached && (
                  <button className="askAbout" onClick={() => attach(null)}>
                    Remove passage · {attached.selectedText.slice(0, 46)}
                  </button>
                )}
                {selection && (
                  <div className="row">
                    <button
                      className="askAbout"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        attach(selection);
                        getSelection()?.removeAllRanges();
                        document.querySelector<HTMLInputElement>('.follow input')?.focus();
                      }}
                    >
                      Attach passage
                    </button>
                    <button
                      className="askAbout"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() =>
                        change(branch + '/children', {
                          question:
                            'Explain this passage in more depth: “' + selection.selectedText + '”',
                          anchor: selection,
                        })
                      }
                    >
                      Ask about this
                    </button>
                  </div>
                )}
                <div className="actions">
                  {n.parentId && (
                    <button className="link" onClick={() => select(n.parentId!)}>
                      <ArrowUpLeft />
                      Parent
                    </button>
                  )}
                  {n.understanding === 'unresolved' ? (
                    <>
                      <button onClick={() => mark('blackbox', !!n.parentId)}>
                        <Box />
                        Blackbox{n.parentId ? ' & return' : ''}
                      </button>
                      <button className="success" onClick={() => mark('resolved', !!n.parentId)}>
                        <Check />
                        Resolve{n.parentId ? ' & return' : ''}
                      </button>
                    </>
                  ) : (
                    <button onClick={() => mark('unresolved')}>
                      <Undo2 />
                      Reopen
                    </button>
                  )}
                </div>
                <form
                  className="follow"
                  onSubmit={(e) => {
                    e.preventDefault();
                    change(branch + '/children', {
                      question: follow,
                      anchor: attached || undefined,
                    });
                  }}
                >
                  <input
                    aria-label="Follow-up question"
                    maxLength={5000}
                    placeholder="Ask a follow-up question…"
                    value={follow}
                    onChange={(e) => draft(e.target.value)}
                  />
                  <button className="primary" disabled={busy || !follow.trim()}>
                    <ArrowUp />
                    Add child
                  </button>
                </form>
              </div>
            </section>
          </div>
        ))
      )}
    </>
  );
}
async function start() {
  const ticket = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  const config = ticket ? (await api('login', { ticket })).config : undefined;
  const pending = config?.workspace || config?.question ? config : undefined;
  const initialProviders = providers.parse(await api('providers'));
  const list: Summary[] = await api('sessions');
  const last = list.find((x) => x.id === localStorage.getItem('session')) || list[0];
  if (last) localStorage.setItem('session', last.id);
  root.render(
    <App
      initialProviders={initialProviders}
      list={list}
      pending={pending}
      initial={!pending && last ? session.parse(await api('sessions/' + last.id)) : undefined}
    />,
  );
}
start().catch((e) => root.render(<p role="alert">{e.message}</p>));
// Opening a fresh launch link in the same tab only changes the fragment.
window.addEventListener('hashchange', () => {
  if (/^#[0-9a-f]{64}$/.test(location.hash)) location.reload();
});
