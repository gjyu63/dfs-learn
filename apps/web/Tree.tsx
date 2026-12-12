import { useLayoutEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Box,
  CheckCircle2,
  CircleDashed,
  ChevronRight,
  ChevronDown,
  Minus,
  Plus,
  Maximize,
  CornerLeftUp,
  Undo2,
} from 'lucide-react';
import type { Question, Session } from '../../packages/contracts/index.ts';
export function Status({ node }: { node: Question }) {
  const Icon = { unresolved: CircleDashed, resolved: CheckCircle2, blackbox: Box }[
    node.understanding
  ];
  return <Icon size={17} className={node.understanding} aria-label={node.understanding} />;
}
export function Tree({
  s,
  select,
  undo,
}: {
  s: Session;
  select: (id: string) => void;
  undo: (id: string) => void;
}) {
  const [closed, collapse] = useState<string[]>([]);
  const [zoom, scale] = useState(1);
  const frame = useRef<HTMLDivElement>(null),
    board = useRef<HTMLDivElement>(null);
  const nodes = s.nodes.filter((n) => !n.deletedAt);
  const groups = s.nodes.filter((n) => n.deletionGroupId && nodes.some((p) => p.id === n.parentId));
  const rows: { n: Question; depth: number; parent: number; hasKids: boolean }[] = [];
  function visit(n: Question, depth = 0, parent = -1) {
    const children = nodes.filter((k) => k.parentId === n.id);
    const index = rows.push({ n, depth, parent, hasKids: !!children.length }) - 1;
    if (!closed.includes(n.id)) children.forEach((k) => visit(k, depth + 1, index));
  }
  visit(nodes[0]);
  // Rows are 44px tall on a 48px pitch; each level indents 28px.
  const w = 288 + Math.max(...rows.map((r) => r.depth)) * 28,
    h = rows.length * 48 + 28;
  useLayoutEffect(() => {
    let n = nodes.find((x) => x.id === s.activeNodeId);
    const parents: string[] = [];
    while (n?.parentId) {
      parents.push(n.parentId);
      n = nodes.find((x) => x.id === n!.parentId);
    }
    collapse((c) => c.filter((id) => !parents.includes(id)));
  }, [s.activeNodeId]);
  useLayoutEffect(() => {
    // Scroll the whole row, so its collapse control comes into view with the label.
    // A zoomed row wider than the pane keeps its label start in view instead.
    const node = board.current?.querySelector('[aria-current]');
    const row = node?.closest('.branch');
    const fits = row && row.getBoundingClientRect().width + 24 <= frame.current!.clientWidth;
    (fits ? row : node)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [s.activeNodeId, rows.length]);
  const drag = useRef<number[] | null>(null);
  return (
    <aside>
      <div className="treeHeader">
        <div className="row">
          <strong>Question tree</strong>
          <button onClick={() => select(s.rootNodeId)}>
            <CornerLeftUp />
            {s.book ? 'Book' : 'Root'}
          </button>
        </div>
        <div className="counts">
          {(['unresolved', 'resolved', 'blackbox'] as const).map((k) => (
            <span key={k}>
              <b>{nodes.filter((n) => (!s.book || n.parentId) && n.understanding === k).length}</b>{' '}
              {k}
            </span>
          ))}
        </div>
      </div>
      <div
        className="frame"
        ref={frame}
        onPointerDown={(e) => {
          if ((e.target as Element).closest('button') || e.pointerType === 'touch') return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = [
            e.clientX + e.currentTarget.scrollLeft,
            e.clientY + e.currentTarget.scrollTop,
          ];
        }}
        onPointerMove={(e) => {
          if (drag.current)
            e.currentTarget.scrollTo(drag.current[0] - e.clientX, drag.current[1] - e.clientY);
        }}
        onLostPointerCapture={() => (drag.current = null)}
      >
        <div style={{ width: w * zoom, minWidth: '100%', height: h * zoom, overflow: 'hidden' }}>
          <div
            ref={board}
            style={{
              // Fill the pane when the tree is narrower, so rows span its width.
              width: 100 / zoom + '%',
              height: h,
              transform: 'scale(' + zoom + ')',
              position: 'relative',
              transformOrigin: 'top left',
            }}
          >
            <svg width={w} height={h} aria-hidden>
              {rows.map(
                ({ n, parent, depth }, i) =>
                  parent >= 0 && (
                    <path
                      key={n.id}
                      d={`M${depth * 28 + 4} ${parent * 48 + 60} V${i * 48 + 31} q0 7 7 7`}
                      stroke="#c4c5c7"
                      strokeWidth="1.5"
                      fill="none"
                    />
                  ),
              )}
            </svg>
            {rows.map(({ n, depth, hasKids }, i) => (
              <div
                key={n.id}
                className={'branch ' + (n.id === s.activeNodeId ? 'selected' : '')}
                style={{
                  left: 12 + depth * 28,
                  top: 16 + i * 48,
                  // Span the visible pane, never wider, so the label and chevron stay in view.
                  width: `max(264px, calc(100cqw / ${zoom} - ${24 + depth * 28}px))`,
                }}
              >
                <button
                  className="node"
                  title={s.book && !n.parentId ? s.title : n.question}
                  aria-current={n.id === s.activeNodeId ? 'true' : undefined}
                  onClick={() => select(n.id)}
                >
                  {s.book && !n.parentId ? <BookOpen size={17} /> : <Status node={n} />}
                  <span>
                    {n.bookSearch && 'Book search · '}
                    {n.bookQuote &&
                      ('pages' in n.bookQuote
                        ? 'p. ' + (n.bookQuote.pages[0].index + 1)
                        : n.bookQuote.title) + ' · '}
                    {s.book && !n.parentId ? s.title : n.question}
                  </span>
                </button>
                {hasKids && (
                  <button
                    aria-label={closed.includes(n.id) ? 'Expand' : 'Collapse'}
                    onClick={() =>
                      collapse(
                        closed.includes(n.id)
                          ? closed.filter((x) => x !== n.id)
                          : [...closed, n.id],
                      )
                    }
                  >
                    {closed.includes(n.id) ? <ChevronRight /> : <ChevronDown />}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      <footer>
        {groups.map((n) => (
          <button key={n.id} title={n.question} onClick={() => undo(n.deletionGroupId!)}>
            <Undo2 />
            Undo deletion · {n.question.slice(0, 18)}
          </button>
        ))}
        <div className="row">
          <button title="Zoom out" onClick={() => scale(Math.max(0.15, zoom - 0.1))}>
            <Minus />
          </button>
          <small>{Math.round(zoom * 100)}%</small>
          <button title="Zoom in" onClick={() => scale(Math.min(2, zoom + 0.1))}>
            <Plus />
          </button>
          <button
            title="Fit tree"
            onClick={() =>
              scale(Math.min(1, frame.current!.clientWidth / w, frame.current!.clientHeight / h))
            }
          >
            <Maximize />
          </button>
        </div>
      </footer>
    </aside>
  );
}
