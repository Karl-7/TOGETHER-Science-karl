// Workspace switcher. Each workspace is a separate store in this browser; the bar says so plainly.
import { useState } from 'react';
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
    <div className="ws-bar">
      <label>
        Workspace
        <select value={current.id} onChange={(e) => switchTo(e.target.value)}>
          {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </label>
      {adding ? (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </label>
          <button type="submit">Add</button>
          <button type="button" onClick={() => setAdding(false)}>Cancel</button>
          {error && <span className="small reject">{error}</span>}
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)}>New workspace</button>
      )}
      <p className="small muted ws-note">
        Local demonstration: workspaces and the shared catalog are stored in this browser only.
      </p>
    </div>
  );
}
