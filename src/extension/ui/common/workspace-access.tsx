import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import type {FormEvent, ReactNode} from 'react';
import {
  accountOrigin,
  createPersonalWorkspace,
  getWorkspaceSnapshot,
  hasProductAccess,
  refreshWorkspace,
  selectWorkspace,
  sendAccountCode,
  signInToWorkspace,
  signOutOfWorkspace,
  subscribeWorkspace,
} from '../../backend/platform/cloud/workspace.ts';
import type {ProductFeature} from '../../backend/platform/cloud/workspace.ts';

export const useWorkspaceAccess = () => useSyncExternalStore(subscribeWorkspace, getWorkspaceSnapshot);

export function WorkspaceAccount() {
  const workspaceState = useWorkspaceAccess();
  const [email, setEmail] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (!accountOrigin) return null;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update your NoteStream account.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('code') || '');
    void run(async () => {
      if (codeSent) {
        await signInToWorkspace(email, code);
        setCodeSent(false);
      } else {
        await sendAccountCode(email);
        setCodeSent(true);
      }
    });
  }

  return (
    <div className="reading-controls">
      {workspaceState.status === 'loading' && <p role="status">Checking workspace access…</p>}
      {workspaceState.status === 'local' && (
        <form onSubmit={submit}>
          {codeSent ? (
            <label className="ns-field">
              Code sent to {email}
              <input
                className="ns-input"
                name="code"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                required
              />
            </label>
          ) : (
            <label className="ns-field">
              Email address
              <input
                className="ns-input"
                type="email"
                autoComplete="email"
                value={email}
                onChange={event => setEmail(event.target.value)}
                required
              />
            </label>
          )}
          <button className="ns-button primary" type="submit" disabled={busy}>
            {codeSent ? 'Verify and sign in' : 'Send sign-in code'}
          </button>
          {codeSent && (
            <button className="ns-button ns-button--quiet" type="button" onClick={() => setCodeSent(false)}>
              Change email
            </button>
          )}
        </form>
      )}
      {workspaceState.account && (
        <>
          <p>{workspaceState.account.email}</p>
          {workspaceState.managed ? (
            <p>{workspaceState.workspace?.name || 'Use the account invited to this company workspace.'}</p>
          ) : workspaceState.account.workspaces.length ? (
            <label className="ns-field">
              Active workspace{' '}
              <select
                className="ns-input"
                value={workspaceState.workspace?.id || ''}
                disabled={busy}
                onChange={event => void run(() => selectWorkspace(event.target.value))}
              >
                <option value="" disabled>
                  Choose a workspace
                </option>
                {workspaceState.account.workspaces.map(workspace => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.name} · {workspace.plan}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <button
              className="ns-button primary"
              type="button"
              disabled={busy}
              onClick={() => void run(createPersonalWorkspace)}
            >
              Create personal workspace
            </button>
          )}
        </>
      )}
      {workspaceState.status === 'unavailable' && (
        <>
          <p>Workspace access could not be verified.</p>
          <button
            className="ns-button ns-button--secondary"
            type="button"
            disabled={busy}
            onClick={() => void run(refreshWorkspace)}
          >
            Check again
          </button>
        </>
      )}
      {(workspaceState.status === 'signed-in' || workspaceState.status === 'unavailable') && (
        <button
          className="ns-button ns-button--quiet"
          type="button"
          disabled={busy}
          onClick={() => void run(signOutOfWorkspace)}
        >
          Sign out
        </button>
      )}
      <p>
        <a href={accountOrigin} target="_blank" rel="noopener noreferrer">
          Manage account and subscription ↗
        </a>
      </p>
      {message && <p role="alert">{message}</p>}
    </div>
  );
}

// A visible header shortcut to the same form that lives in settings. Shown only while signed out.
export function SignInButton() {
  const {status} = useWorkspaceAccess();
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  if (!accountOrigin) return null;
  return (
    <>
      {status === 'local' && (
        <button type="button" className="export-button sign-in-button" onClick={() => setOpen(true)}>
          Sign in
        </button>
      )}
      {/* Stays open after signing in, so the user can pick or create a workspace. */}
      {open && (
        <dialog
          ref={dialog}
          className="ns-dialog sign-in-dialog"
          aria-labelledby="sign-in-title"
          onClose={() => setOpen(false)}
        >
          <h2 id="sign-in-title">{status === 'signed-in' ? 'Your NoteStream account' : 'Sign in to NoteStream'}</h2>
          <WorkspaceAccount />
          <div className="ns-dialog__actions">
            <button type="button" className="ns-button ns-button--quiet" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}

export function WorkspaceGate({
  feature,
  title,
  children,
}: {
  feature: ProductFeature;
  title: string;
  children: ReactNode;
}) {
  const state = useWorkspaceAccess();
  if (hasProductAccess(feature)) return children;
  return (
    <main className="workspace">
      <section className="empty">
        <h1>{title}</h1>
        <p role="status">
          {state.status === 'loading'
            ? 'Checking workspace access…'
            : state.status === 'unavailable'
              ? 'Connect to NoteStream to verify workspace access.'
              : state.status === 'local' && state.managed
                ? 'Sign in to your company workspace.'
                : 'This feature is unavailable in the active workspace.'}
        </p>
        {state.status !== 'loading' && <WorkspaceAccount />}
      </section>
    </main>
  );
}
