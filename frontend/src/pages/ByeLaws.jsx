import { Navigate } from 'react-router-dom';

// The Bye-Laws are read on the History & Bye-Laws page itself. This keeps any old link working.
export default function ByeLaws() {
  return <Navigate to="/about#bye-laws" replace />;
}
