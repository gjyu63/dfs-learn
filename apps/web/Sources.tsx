import { useState } from 'react';
import type { Revision } from '../../packages/contracts/index.ts';
import { api } from './api.ts';
export function Sources({ answer, ask }: { answer: Revision; ask: (text: string) => void }) {
  const [view, show] = useState<{
    index: number;
    status: string;
    lines: string[];
    startLine: number;
  }>();
  const [error, warn] = useState('');
  if (!answer.sources.length) return null;
  return (
    <div className="sources">
      <strong>Sources</strong>
      {answer.sources.map((src, i) => {
        const label = src.relativePath + ':' + src.startLine + '–' + src.endLine;
        if (src.status !== 'verified') return <p key={i}>Unverified · {label}</p>;
        return (
          <button
            key={i}
            onClick={async () => {
              warn('');
              show(undefined);
              try {
                show({ index: i, ...(await api('revisions/' + answer.id + '/sources/' + i)) });
              } catch (e) {
                warn((e as Error).message);
              }
            }}
          >
            {label}
          </button>
        );
      })}
      {error && <p role="alert">{error}</p>}
      {view && (
        <div>
          <div className="row">
            <small>
              {view.status === 'stale'
                ? 'Stale source · showing current file'
                : 'Verified location'}
            </small>
            <button onClick={() => show(undefined)}>Close</button>
          </div>
          <pre>
            {view.lines
              .map((line, i) => String(view.startLine + i).padStart(4) + '  ' + line)
              .join('\n')}
          </pre>
          <button
            onClick={() =>
              ask(
                'Explain this code from ' +
                  answer.sources[view.index].relativePath +
                  ' at line ' +
                  view.startLine +
                  ':\n' +
                  view.lines.join('\n').slice(0, 3500),
              )
            }
          >
            Ask about this code
          </button>
        </div>
      )}
    </div>
  );
}
