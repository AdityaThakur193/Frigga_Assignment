import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAppData } from '../lib/AppData';
import { actionLabel, formatDateTime, formatDuration } from '../lib/format';
import { StatusBadge, SeverityBadge } from '../components/Badges';
import ErrorBanner from '../components/ErrorBanner';
import Timeline from '../components/Timeline';

export default function IncidentDetail({ id }) {
  const { users, actor } = useAppData();
  const [incident, setIncident] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    return api.getIncident(id).then(setIncident).catch(setLoadError);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Runs any change; on 409 (someone else changed it first) we reload to show the latest state.
  async function run(change) {
    setBusy(true);
    setError(null);
    try {
      setIncident(await change());
      return true;
    } catch (err) {
      if (err.status === 409) {
        // Someone else changed the incident first: say so and show the latest state.
        err.message = `${err.message}. It was probably just changed by someone else; the latest version is shown.`;
        await load();
      }
      setError(err);
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <ErrorBanner error={loadError} />;
  if (!incident) return <p className="muted">Loading…</p>;

  const sinceCreated = (date) => (date ? formatDuration(new Date(date) - new Date(incident.createdAt)) : null);
  const canEdit = Boolean(actor) && !busy;

  return (
    <div className="detail">
      <div className="stack">
        <section className="card">
          <a href="#/" className="muted back">← All incidents</a>
          <h1>{incident.title}</h1>
          <div className="badges">
            <SeverityBadge severity={incident.severity} />
            <StatusBadge status={incident.status} />
            <span className="muted">{incident.service?.name}</span>
          </div>
          {incident.description && <p className="description">{incident.description}</p>}
          {incident.resolutionSummary && (
            <div className="resolution">
              <strong>Resolution</strong>
              <p>{incident.resolutionSummary}</p>
            </div>
          )}
        </section>

        <section className="card">
          <h2>Actions</h2>
          <ErrorBanner error={error} />
          {!actor && <p className="warning">Choose who you are acting as (top right) to make changes.</p>}
          <TransitionPanel key={incident.status} incident={incident} disabled={!canEdit} onSubmit={(body) => run(() => api.transition(incident._id, { ...body, version: incident.version }))} />
        </section>

        <section className="card">
          <h2>Timeline</h2>
          <NoteForm disabled={!canEdit} onSubmit={(message) => run(() => api.addNote(incident._id, message))} />
          <Timeline entries={incident.timeline} />
        </section>
      </div>

      <aside className="card facts">
        <label>
          Assignee
          <select
            value={incident.assignee?._id ?? ''}
            disabled={!canEdit}
            onChange={(e) => run(() => api.updateIncident(incident._id, { assigneeId: e.target.value || null }))}
          >
            <option value="">Unassigned</option>
            {users.map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}
          </select>
        </label>
        <label>
          Severity
          <select value={incident.severity} disabled={!canEdit} onChange={(e) => run(() => api.updateIncident(incident._id, { severity: e.target.value }))}>
            {['SEV1', 'SEV2', 'SEV3', 'SEV4'].map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <dl>
          <dt>Reported by</dt><dd>{incident.reporter?.name}</dd>
          <dt>Created</dt><dd>{formatDateTime(incident.createdAt)}</dd>
          <dt>Acknowledged</dt><dd>{formatDateTime(incident.acknowledgedAt)} {sinceCreated(incident.acknowledgedAt) && <small>(+{sinceCreated(incident.acknowledgedAt)})</small>}</dd>
          <dt>Mitigated</dt><dd>{formatDateTime(incident.mitigatedAt)} {sinceCreated(incident.mitigatedAt) && <small>(+{sinceCreated(incident.mitigatedAt)})</small>}</dd>
          <dt>Resolved</dt><dd>{formatDateTime(incident.resolvedAt)} {sinceCreated(incident.resolvedAt) && <small>(+{sinceCreated(incident.resolvedAt)})</small>}</dd>
        </dl>
      </aside>
    </div>
  );
}

// Shows one button per move the server allows. Resolve and reopen ask for text first.
function TransitionPanel({ incident, disabled, onSubmit }) {
  const [pending, setPending] = useState(null); // the target status being confirmed
  const [text, setText] = useState('');

  const from = incident.status;
  const needsSummary = pending === 'resolved';
  const needsNote = from === 'resolved';
  const required = needsSummary || needsNote;

  async function confirm(e) {
    e.preventDefault();
    const body = { to: pending, ...(needsSummary ? { resolutionSummary: text } : text.trim() ? { note: text } : {}) };
    if (await onSubmit(body)) {
      setPending(null);
      setText('');
    }
  }

  if (incident.allowedTransitions.length === 0) return <p className="muted">No actions available.</p>;

  return (
    <div>
      <div className="actions">
        {incident.allowedTransitions.map((to) => (
          <button
            key={to}
            className={pending === to ? 'primary' : to === 'resolved' ? 'success' : ''}
            disabled={disabled}
            onClick={() => {
              setPending(pending === to ? null : to);
              setText('');
            }}
          >
            {actionLabel(from, to)}
          </button>
        ))}
      </div>

      {pending && (
        <form className="confirm" onSubmit={confirm}>
          <label>
            {needsSummary ? 'Resolution summary (required): what was wrong and what fixed it?' : needsNote ? 'Why are you reopening it? (required)' : 'Note (optional)'}
            <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} autoFocus />
          </label>
          <div className="actions">
            <button type="submit" className="primary" disabled={disabled || (required && !text.trim())}>
              Confirm: {actionLabel(from, pending)}
            </button>
            <button type="button" onClick={() => setPending(null)}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}

function NoteForm({ disabled, onSubmit }) {
  const [message, setMessage] = useState('');
  async function submit(e) {
    e.preventDefault();
    if (await onSubmit(message)) setMessage('');
  }
  return (
    <form className="note-form" onSubmit={submit}>
      <input aria-label="Note" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Add a note to the timeline…" maxLength={2000} />
      <button type="submit" disabled={disabled || !message.trim()}>Add note</button>
    </form>
  );
}
