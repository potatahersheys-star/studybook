import { useEffect, useState } from 'react';

export type Route = { name: 'library' } | { name: 'new' } | { name: 'book'; id: string };

function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'new') return { name: 'new' };
  if (parts[0] === 'book' && parts[1]) return { name: 'book', id: decodeURIComponent(parts[1]) };
  return { name: 'library' };
}

export function navigate(path: string) {
  location.hash = path;
}

export function useRoute() {
  const [route, setRoute] = useState(() => parse(location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(location.hash));
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}
