import { useAppData } from '../lib/AppData';
import { STATUS_LABELS, formatDateTime } from '../lib/format';

// Renders the append-only audit trail, newest first.
export default function Timeline({ entries }) {
  const { userName } = useAppData();

  function describe(e) {
    const who = e.actor?.name ?? 'Someone';
    switch (e.type) {
      case 'created':
        return <><b>{who}</b> reported the incident</>;
      case 'status_changed':
        return <><b>{who}</b> moved it from {STATUS_LABELS[e.from]} to <b>{STATUS_LABELS[e.to]}</b></>;
      case 'assigned':
        return e.to ? <><b>{who}</b> assigned it to <b>{userName(e.to)}</b></> : <><b>{who}</b> unassigned it</>;
      case 'updated':
        return <><b>{who}</b> changed {e.message} from {e.from} to <b>{e.to}</b></>;
      case 'note':
        return <><b>{who}</b> added a note</>;
      default:
        return <><b>{who}</b> {e.type}</>;
    }
  }

  const showMessage = (e) => e.message && ['status_changed', 'note'].includes(e.type);

  return (
    <ol className="timeline">
      {[...entries].reverse().map((e, i) => (
        <li key={i} className={`tl-${e.type}`}>
          <div className="tl-head">
            <span>{describe(e)}</span>
            <time dateTime={e.at}>{formatDateTime(e.at)}</time>
          </div>
          {showMessage(e) && <p className="tl-message">{e.message}</p>}
        </li>
      ))}
    </ol>
  );
}
