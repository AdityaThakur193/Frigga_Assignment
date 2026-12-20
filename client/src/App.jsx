import { useRoute } from './lib/router';
import { useAppData } from './lib/AppData';
import ActingAsPicker from './components/ActingAsPicker';
import ErrorBanner from './components/ErrorBanner';
import Dashboard from './pages/Dashboard';
import NewIncident from './pages/NewIncident';
import IncidentDetail from './pages/IncidentDetail';

export default function App() {
  const route = useRoute();
  const { error, retry } = useAppData();

  return (
    <>
      <header className="topbar">
        <a href="#/" className="brand">Incident Desk</a>
        <nav>
          <a href="#/" className={route.name === 'dashboard' ? 'active' : ''}>Dashboard</a>
          <a href="#/new" className={route.name === 'new' ? 'active' : ''}>Report incident</a>
        </nav>
        <ActingAsPicker />
      </header>
      <main>
        {error ? (
          // Without users/services no screen works, so show one error and a retry instead.
          <div className="stack">
            <ErrorBanner error={error} />
            <div><button onClick={retry}>Try again</button></div>
          </div>
        ) : (
          <>
            {route.name === 'dashboard' && <Dashboard />}
            {route.name === 'new' && <NewIncident />}
            {route.name === 'detail' && <IncidentDetail key={route.id} id={route.id} />}
          </>
        )}
      </main>
    </>
  );
}
