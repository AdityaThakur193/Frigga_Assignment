import { useEffect, useState } from 'react';

// Tiny hash router: #/ (dashboard), #/new, #/incidents/:id. Enough for three screens.
function parse(hash) {
  const path = hash.replace(/^#/, '') || '/';
  if (path === '/new') return { name: 'new' };
  const match = path.match(/^\/incidents\/([a-f\d]{24})$/i);
  if (match) return { name: 'detail', id: match[1] };
  return { name: 'dashboard' };
}

export function useRoute() {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parse(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export const navigate = (path) => {
  window.location.hash = path;
};
