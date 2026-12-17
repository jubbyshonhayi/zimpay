import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

function Navbar() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const isMerchantContext = pathname === '/merchant-dashboard' || pathname.startsWith('/merchant/');

  return (
    <header className="topbar">
      <Link className="brand" to={user ? '/dashboard' : '/login'} aria-label="Zim Pay home">
        Zim Pay
      </Link>

      <nav className="nav-links" aria-label="Main navigation">
        {user ? (
          <>
            {isMerchantContext ? (
              <>
                <NavLink to="/merchant-dashboard" end className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
                  Business
                </NavLink>
                <NavLink to="/merchant/transactions" className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
                  Payments
                </NavLink>
                <NavLink to="/merchant/settings" className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
                  Business settings
                </NavLink>
                <NavLink to="/dashboard" className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
                  Personal
                </NavLink>
              </>
            ) : (
              <>
                <NavLink to="/dashboard" className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
                  Dashboard
                </NavLink>
                <NavLink to="/transactions" className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
                  Transactions
                </NavLink>
                <NavLink to="/settings" className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
                  Settings
                </NavLink>
                {user.is_merchant && <NavLink to="/merchant-dashboard" className="nav-link">Business</NavLink>}
              </>
            )}
          </>
        ) : (
          <>
            <NavLink to="/login" end className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
              Login
            </NavLink>
            <NavLink to="/register" end className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
              Register
            </NavLink>
          </>
        )}
      </nav>

      <div className="nav-actions">
        {user ? (
          <>
            <div className="nav-user">
              {user.display_name || user.full_name || user.username || user.phone_number || 'User'}
            </div>
            <button type="button" className="secondary-button nav-logout" onClick={logout}>
              Logout
            </button>
          </>
        ) : null}
      </div>
    </header>
  );
}

export default Navbar;
