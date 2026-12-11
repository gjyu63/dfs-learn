import { useLayoutEffect, useRef, useState } from 'react';
import {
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
  const w = 300 + Math.max(...rows.map((r) => r.depth)) * 26,
    h = rows.length * 68 + 32;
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
    board.current
      ?.querySelector('[aria-current]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [s.activeNodeId, rows.length]);
  const drag = useRef<number[] | null>(null);
  return (
    <aside>
      <div className="treeHeader">
        <div className="row">
          <strong>Question tree</strong>
          <button onClick={() => select(s.rootNodeId)}>
            <CornerLeftUp />
            Root
          </button>
        </div>
        <div className="counts">
          {(['unresolved', 'resolved', 'blackbox'] as const).map((k) => (
            <span key={k}>
              <i className={k} />
              {nodes.filter((n) => n.understanding === k).length} {k}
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
        <div style={{ width: w * zoom, height: h * zoom, overflow: 'hidden' }}>
          <div
            ref={board}
            style={{
              width: w,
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
                      d={`M${depth * 26 + 16} ${parent * 68 + 46} V${i * 68 + 35} q0 11 11 11 h10`}
                      stroke="#bdbbcc"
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
                style={{ left: 18 + depth * 26, top: 20 + i * 68 }}
              >
                <button
                  className="node"
                  title={n.question}
                  aria-current={n.id === s.activeNodeId ? 'true' : undefined}
                  onClick={() => select(n.id)}
                >
                  <Status node={n} />
                  <span>{n.question}</span>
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
