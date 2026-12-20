import { useAppData } from '../lib/AppData';

// Chooses whose name goes on changes (sent as X-User-Id). Not a login.
export default function ActingAsPicker() {
  const { users, actorId, setActorId } = useAppData();
  return (
    <label className="acting-as">
      Acting as
      <select value={actorId ?? ''} onChange={(e) => setActorId(e.target.value)}>
        <option value="">Choose a person…</option>
        {users.map((u) => (
          <option key={u._id} value={u._id}>
            {u.name}
          </option>
        ))}
      </select>
    </label>
  );
}
