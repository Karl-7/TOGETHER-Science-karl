// Workspace switcher. Each workspace is a separate store in this browser, which the control says plainly.
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, Dialog, IconButton } from '../design';
import { useCurrentWorkspace, useWorkspaces } from './data/workspaces';

export function WorkspaceBar() {
  const { workspaces, switchTo, add } = useWorkspaces();
  const current = useCurrentWorkspace();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();

  function create() {
    const ws = add(name);
    if (!ws) return setError('Use a new, non-empty name.');
    setAdding(false);
    setName('');
    setError(undefined);
  }

  return (
    <div className="lib-ws">
      <label className="lib-ws__field">
        <span className="lib-ws__label">Workspace <span className="lib-ws__note">in this browser</span></span>
        <select value={current.id} onChange={(e) => switchTo(e.target.value)}>
          {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </label>
      <IconButton label="New workspace" icon={<Plus size={18} />} onClick={() => setAdding(true)} />
      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        size="sm"
        title="New workspace"
        description="A separate set of installed packages, kept in this browser."
        footer={
          <>
            <Button variant="quiet" onClick={() => setAdding(false)}>Cancel</Button>
            <Button variant="primary" type="submit" form="lib-ws-form">Create</Button>
          </>
        }
      >
        <form
          id="lib-ws-form"
          className="lib-field"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <label className="lib-field">
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus={adding} aria-invalid={Boolean(error)} aria-describedby={error ? 'lib-ws-err' : undefined} />
          </label>
          {error && <p id="lib-ws-err" className="lib-reject">{error}</p>}
        </form>
      </Dialog>
    </div>
  );
}
