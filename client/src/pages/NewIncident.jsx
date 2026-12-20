import { useState } from 'react';
import { api } from '../lib/api';
import { useAppData } from '../lib/AppData';
import { navigate } from '../lib/router';
import ErrorBanner from '../components/ErrorBanner';

const EMPTY = { title: '', description: '', severity: 'SEV3', serviceId: '' };

export default function NewIncident() {
  const { services, actor } = useAppData();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  // Quick checks for instant feedback; the server validates again and has the final word.
  const problems = [];
  if (form.title.trim().length < 3) problems.push('Title needs at least 3 characters');
  if (!form.serviceId) problems.push('Pick the affected service');

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const incident = await api.createIncident(form);
      navigate(`/incidents/${incident._id}`);
    } catch (err) {
      setError(err);
      setSaving(false);
    }
  }

  return (
    <form className="card form" onSubmit={submit} noValidate>
      <h1>Report an incident</h1>
      <ErrorBanner error={error} />

      <label>
        Title
        <input value={form.title} onChange={set('title')} maxLength={120} placeholder="e.g. Checkout returns 502s" autoFocus />
      </label>

      <div className="row">
        <label>
          Severity
          <select value={form.severity} onChange={set('severity')}>
            <option value="SEV1">SEV1 · critical, customer-facing outage</option>
            <option value="SEV2">SEV2 · major degradation</option>
            <option value="SEV3">SEV3 · minor, workaround exists</option>
            <option value="SEV4">SEV4 · cosmetic / low impact</option>
          </select>
        </label>
        <label>
          Service
          <select value={form.serviceId} onChange={set('serviceId')}>
            <option value="">Choose…</option>
            {services.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
        </label>
      </div>

      <label>
        <span>Description <span className="muted">(optional)</span></span>
        <textarea rows={5} value={form.description} onChange={set('description')} maxLength={5000} placeholder="What is happening, since when, who is affected?" />
      </label>

      {!actor && <p className="warning">Choose who you are acting as (top right) before reporting.</p>}
      {actor && problems.length > 0 && <p className="muted">To report: {problems.join(' · ').toLowerCase()}</p>}

      <div className="actions">
        <button type="submit" className="primary" disabled={saving || !actor || problems.length > 0}>
          {saving ? 'Reporting…' : 'Report incident'}
        </button>
        <a href="#/" className="button">Cancel</a>
      </div>
    </form>
  );
}
