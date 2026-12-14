import { useRoute } from './lib/router';
import Library from './pages/Library';
import NewBook from './pages/NewBook';
import Reader from './reader/Reader';

export default function App() {
  const route = useRoute();
  if (route.name === 'new') return <NewBook />;
  if (route.name === 'book') return <Reader key={route.id} bookId={route.id} />;
  return <Library />;
}
