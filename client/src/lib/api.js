// Thin wrapper over fetch. Every failure becomes an ApiError carrying the server's
// { error: { code, message, details } } envelope, so screens handle errors one way.

const ACTOR_KEY = 'incident-desk.actorId';

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const getActorId = () => localStorage.getItem(ACTOR_KEY);
export const saveActorId = (id) => (id ? localStorage.setItem(ACTOR_KEY, id) : localStorage.removeItem(ACTOR_KEY));

async function request(method, path, body) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const actorId = getActorId();
  if (method !== 'GET' && actorId) headers['X-User-Id'] = actorId;

  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Is it running?');
  }

  const data = await res.json().catch(() => null);
  if (res.status === 502 || res.status === 504) {
    // The Vite dev proxy answers 502 when the Express server is down or still starting.
    throw new ApiError(res.status, 'NETWORK_ERROR', 'Cannot reach the API server. Is it running? Reload once it has started.');
  }
  if (!res.ok) {
    const err = data?.error ?? {};
    throw new ApiError(res.status, err.code ?? 'HTTP_ERROR', err.message ?? `Request failed (${res.status})`, err.details);
  }
  return data;
}

export const api = {
  users: () => request('GET', '/users'),
  services: () => request('GET', '/services'),
  metrics: () => request('GET', '/metrics'),
  listIncidents: (filters = {}) => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
    return request('GET', `/incidents${qs ? `?${qs}` : ''}`);
  },
  getIncident: (id) => request('GET', `/incidents/${id}`),
  createIncident: (body) => request('POST', '/incidents', body),
  updateIncident: (id, body) => request('PATCH', `/incidents/${id}`, body),
  transition: (id, body) => request('POST', `/incidents/${id}/transitions`, body),
  addNote: (id, message) => request('POST', `/incidents/${id}/notes`, { message }),
};
