import { ArrowUp, ChevronRight, Clock3, Folder, FolderOpen, House, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from './api.ts';

type Recent = { id: string; canonicalPath: string }[];
type Listing = { path: string; folders: string[]; canSelect: boolean };

export function WorkspaceField({
  value,
  onChange,
  recent,
}: {
  value: string;
  onChange: (path: string) => void;
  recent: Recent;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="folder">
      <button className="chooseFolder" type="button" onClick={() => setOpen(true)}>
        <FolderOpen /> Choose folder
      </button>
      <input
        list="folders"
        aria-label="Workspace path"
        name="folder"
        placeholder="Optional project path"
        value={value}
        title={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button type="button" title="Clear folder" onClick={() => onChange('')}>
          <X />
        </button>
      )}
      {open &&
        createPortal(
          <FolderPicker recent={recent} onClose={() => setOpen(false)} onChoose={onChange} />,
          document.body,
        )}
    </div>
  );
}

function FolderPicker({
  recent,
  onClose,
  onChoose,
}: {
  recent: Recent;
  onClose: () => void;
  onChoose: (path: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [segments, setSegments] = useState<string[]>([]);
  const [listing, setListing] = useState<Listing>();
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  useEffect(() => {
    dialog.current!.showModal();
  }, []);
  useEffect(() => {
    let active = true;
    api('workspaces/browse', { segments })
      .then((result) => active && setListing(result))
      .catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [segments]);

  function navigate(next: string[]) {
    search.current?.focus();
    setListing(undefined);
    setError('');
    setFilter('');
    setSegments(next);
  }
  function choose(path: string) {
    onChoose(path);
    dialog.current!.close();
  }
  const matches = (name: string) => name.toLowerCase().includes(filter.toLowerCase());
  const folders = listing?.folders.filter(matches);
  const shortcuts = recent.filter((project) => matches(project.canonicalPath)).slice(0, 4);
  return (
    <dialog ref={dialog} className="picker" aria-label="Choose project folder" onClose={onClose}>
      <h2>Choose project folder</h2>
      <div className="pickerPath">
        <button
          type="button"
          title="Home folder"
          disabled={!segments.length}
          onClick={() => navigate([])}
        >
          <House />
        </button>
        <button
          type="button"
          title="Up one folder"
          disabled={!segments.length}
          onClick={() => navigate(segments.slice(0, -1))}
        >
          <ArrowUp />
        </button>
        <span aria-live="polite">{listing?.path || ['~', ...segments].join('/')}</span>
      </div>
      <input
        ref={search}
        type="search"
        aria-label="Filter folders"
        placeholder="Filter folders"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <div className="pickerList" key={JSON.stringify(segments)}>
        {!segments.length && shortcuts.length > 0 && (
          <>
            <strong>Recent projects</strong>
            {shortcuts.map(({ id, canonicalPath }) => (
              <button type="button" key={id} onClick={() => choose(canonicalPath)}>
                <Clock3 /> <span>{canonicalPath}</span>
              </button>
            ))}
            <strong>Home folders</strong>
          </>
        )}
        {error ? (
          <p role="alert">{error}</p>
        ) : !folders ? (
          <p>Loading folders…</p>
        ) : folders.length ? (
          folders.map((name) => (
            <button type="button" key={name} onClick={() => navigate([...segments, name])}>
              <Folder /> <span>{name}</span> <ChevronRight />
            </button>
          ))
        ) : (
          <p>{filter ? 'No matching folders.' : 'No subfolders to show.'}</p>
        )}
      </div>
      <small>
        For hidden folders or projects outside Home, paste the full path in the workspace field.
      </small>
      <div className="pickerActions">
        <button type="button" onClick={() => dialog.current!.close()}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={!listing?.canSelect}
          onClick={() => choose(listing!.path)}
        >
          Use this folder
        </button>
      </div>
    </dialog>
  );
}
