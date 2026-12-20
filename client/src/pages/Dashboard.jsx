import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { formatDuration, timeAgo } from '../lib/format';
import { StatusBadge, SeverityBadge } from '../components/Badges';
import ErrorBanner from '../components/ErrorBanner';
import { navigate } from '../lib/router';

const FILTERS = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: '', label: 'All' },
];

export default function Dashboard() {
  const [status, setStatus] = useState('open');
  const [incidents, setIncidents] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0); // bump to retry after an error

  useEffect(() => {
    let cancelled = false; // ignore a slow response if the filter changed meanwhile
    setIncidents(null);
    setError(null);
    Promise.all([api.metrics(), api.listIncidents({ status })])
      .then(([m, list]) => {
        if (cancelled) return;
        setMetrics(m);
        setIncidents(list);
      })
      .catch((err) => !cancelled && setError(err));
    return () => {
      cancelled = true;
    };
  }, [status, attempt]);

  if (error) {
    return (
      <div className="stack">
        <ErrorBanner error={error} />
        <div><button onClick={() => setAttempt((n) => n + 1)}>Try again</button></div>
      </div>
    );
  }

  return (
    <div className="stack">
      <h1 className="sr-only">Incident dashboard</h1>
      <section className="metrics">
        <Metric label="Open incidents" value={metrics?.open.total} hint="any age" />
        <Metric label="MTTA" value={metrics && formatDuration(metrics.mttaMs)} hint={metrics && `${metrics.acknowledged} acknowledged · last 30d`} />
        <Metric label="MTTR" value={metrics && formatDuration(metrics.mttrMs)} hint={metrics && `${metrics.resolved} resolved · last 30d`} />
        <Metric
          label="Open by severity"
          value={metrics && Object.entries(metrics.open.bySeverity).map(([sev, n]) => (
            <span key={sev} className={`sev-count sev-${sev}`}>{sev} {n}</span>
          ))}
        />
      </section>

      <section className="card">
        <div className="toolbar">
          <div className="tabs" role="group" aria-label="Status filter">
            {FILTERS.map((f) => (
              <button key={f.value} aria-pressed={status === f.value} className={status === f.value ? 'active' : ''} onClick={() => setStatus(f.value)}>
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {incidents === null ? (
          <p className="muted">Loading…</p>
        ) : incidents.length === 0 ? (
          <p className="muted empty">No incidents match. <a href="#/new">Report one</a>.</p>
        ) : (
          <table className="incidents">
            <thead>
              <tr><th>Sev</th><th>Title</th><th>Service</th><th>Status</th><th>Assignee</th><th>Created</th></tr>
            </thead>
            <tbody>
              {incidents.map((i) => (
                <tr key={i._id} onClick={() => navigate(`/incidents/${i._id}`)}>
                  <td><SeverityBadge severity={i.severity} /></td>
                  <td><a href={`#/incidents/${i._id}`}>{i.title}</a></td>
                  <td>{i.service?.name}</td>
                  <td><StatusBadge status={i.status} /></td>
                  <td>{i.assignee?.name ?? <span className="muted">Unassigned</span>}</td>
                  <td className="muted">{timeAgo(i.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Metric({ label, value, hint }) {
  return (
    <div className="metric card">
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value ?? '…'}</div>
      {hint && <div className="metric-hint">{hint}</div>}
    </div>
  );
}
