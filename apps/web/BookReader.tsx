import { PDFViewer, type Viewer } from '@embedpdf/viewer-react';
import { useState, useEffect } from 'react';
import type { Session } from '../../packages/contracts/index.ts';
import './book.css';

export default function BookReader({ session }: { session: Session }) {
  const [viewer, ready] = useState<Viewer>();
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
    <main className="bookReader">
      {error && <div role="alert">Could not save reading position.</div>}
      <PDFViewer
        src={src}
        onReady={ready}
        readOnly
        features={{
          documents: false,
          attachments: false,
          comments: false,
          forms: false,
          signatures: false,
        }}
        style={{ height: '100%', width: '100%' }}
      />
    </main>
  );
}
