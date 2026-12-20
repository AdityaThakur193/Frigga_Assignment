import { createContext, useContext, useEffect, useState } from 'react';
import { api, getActorId, saveActorId } from './api';

// Users, services and "who am I acting as", loaded once and shared by every screen.
const AppDataContext = createContext(null);

export function AppDataProvider({ children }) {
  const [users, setUsers] = useState([]);
  const [services, setServices] = useState([]);
  const [actorId, setActorIdState] = useState(getActorId);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0); // bump to retry after an error

  useEffect(() => {
    setError(null);
    Promise.all([api.users(), api.services()])
      .then(([u, s]) => {
        setUsers(u);
        setServices(s);
        // Forget a saved actor that no longer exists (e.g. after re-seeding).
        if (getActorId() && !u.some((user) => user._id === getActorId())) {
          saveActorId(null);
          setActorIdState(null);
        }
      })
      .catch(setError);
  }, [attempt]);

  const retry = () => setAttempt((n) => n + 1);

  const setActorId = (id) => {
    saveActorId(id || null);
    setActorIdState(id || null);
  };

  const userName = (id) => users.find((u) => u._id === String(id))?.name ?? 'Unknown user';
  const actor = users.find((u) => u._id === actorId) ?? null;

  return (
    <AppDataContext.Provider value={{ users, services, actor, actorId, setActorId, userName, error, retry }}>
      {children}
    </AppDataContext.Provider>
  );
}

export const useAppData = () => useContext(AppDataContext);
