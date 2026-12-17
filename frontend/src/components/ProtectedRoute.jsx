import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <section className="page-card">
        <div className="loader" role="status">Verifying your session…</div>
      </section>
    ); 
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.pin_set === false && location.pathname !== '/set-pin') {
    return <Navigate to="/set-pin" replace />;
  }

  return children;
}

export default ProtectedRoute;
