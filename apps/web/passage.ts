import { useEffect, useState } from 'react';
import type { Question, Revision } from '../../packages/contracts/index.ts';
type Anchor = NonNullable<Question['parentAnchor']>;
export function usePassage(revision?: Revision, origin?: Anchor | null) {
  // The reader swaps the article for the tree without changing answer revisions.
  const [el, ref] = useState<HTMLElement | null>(null);
  const [selection, setSelection] = useState<Anchor>();
  useEffect(() => {
    setSelection(undefined);
    if (!el || !revision) return;
    function changed() {
      const sel = window.getSelection();
      if (
        !sel?.rangeCount ||
        !el ||
        !revision ||
        !sel.toString().trim() ||
        !el.contains(sel.anchorNode) ||
        !el.contains(sel.focusNode)
      ) {
        setSelection(undefined);
        return;
      }
      const range = sel.getRangeAt(0);
      const before = document.createRange();
      before.selectNodeContents(el);
      before.setEnd(range.startContainer, range.startOffset);
      const startOffset = before.toString().length;
      const text = range.toString().slice(0, 2000);
      setSelection({
        answerRevisionId: revision.id,
        selectedText: text,
        startOffset,
        endOffset: startOffset + text.length,
      });
    }
    document.addEventListener('selectionchange', changed);
    return () => document.removeEventListener('selectionchange', changed);
  }, [el, revision?.id]);
  useEffect(() => {
    if (!el || !origin || !revision || revision.id !== origin.answerRevisionId || !CSS.highlights)
      return;
    const { selectedText, startOffset, endOffset } = origin;
    if (
      startOffset === null ||
      endOffset === null ||
      el.textContent.slice(startOffset, endOffset) !== selectedText
    )
      return;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = new Range();
    let offset = 0;
    while (walker.nextNode()) {
      const node = walker.currentNode,
        next = offset + node.textContent!.length;
      if (offset <= startOffset && startOffset < next) range.setStart(node, startOffset - offset);
      if (offset < endOffset && endOffset <= next) {
        range.setEnd(node, endOffset - offset);
        break;
      }
      offset = next;
    }
    CSS.highlights.set('passage', new Highlight(range));
    range.startContainer.parentElement?.scrollIntoView({ block: 'nearest' });
    return () => {
      CSS.highlights.delete('passage');
    };
  }, [el, revision?.id, origin]);
  return { ref, selection };
}
