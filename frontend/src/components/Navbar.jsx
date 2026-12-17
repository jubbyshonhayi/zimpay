import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

function Navbar() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const isMerchantContext = pathname === '/merchant-dashboard' || pathname.startsWith('/merchant/');
  const isMerchantPaymentRoute = pathname.startsWith('/merchant/') && pathname !== '/merchant/settings';
  const personalSettingsRoutes = ['/settings', '/linked-accounts', '/change-pin', '/set-pin', '/become-merchant'];
  const personalWalletRoutes = ['/dashboard', '/send', '/pay-merchant', '/qr', '/scan', '/deposit', '/withdraw'];
  const isPersonalWalletRoute = !isMerchantContext && personalWalletRoutes.includes(pathname);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuToggleRef = useRef(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen || typeof document === 'undefined') return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuToggleRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen]);

  const closeMenu = () => {
    setMenuOpen(false);
    menuToggleRef.current?.focus();
  };

  return (
    <header className="topbar">
      <div className="brand-group">
        <Link className="brand" to={user ? '/dashboard' : '/login'} aria-label="Zim Pay home">
          Zim Pay
        </Link>
        {user && (
          <span className={`nav-context${isMerchantContext ? ' nav-context-business' : ''}`}>
            {isMerchantContext ? 'Business' : 'Personal'}
          </span>
        )}
      </div>

      <button
        className="nav-menu-toggle secondary-button"
        ref={menuToggleRef}
        type="button"
        aria-controls="primary-navigation"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
      >
        {menuOpen ? 'Close menu' : 'Menu'}
      </button>

      <nav
        id="primary-navigation"
        className={`nav-links${menuOpen ? ' is-open' : ''}`}
        aria-label="Main navigation"
      >
        {user ? (
          <>
            {isMerchantContext ? (
              <>
                <NavLink to="/merchant-dashboard" end onClick={closeMenu} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
                  Business
                </NavLink>
                <Link
                  to="/merchant/transactions"
                  onClick={closeMenu}
                  aria-current={isMerchantPaymentRoute ? 'page' : undefined}
                  className={`nav-link${isMerchantPaymentRoute ? ' active' : ''}`}
                >
                  Payments
                </Link>
                <NavLink to="/merchant/settings" onClick={closeMenu} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
                  Business settings
                </NavLink>
                <Link
                  to="/dashboard"
                  onClick={closeMenu}
                  aria-current={isPersonalWalletRoute ? 'page' : undefined}
                  className={`nav-link${isPersonalWalletRoute ? ' active' : ''}`}
                >
                  Personal
                </Link>
              </>
            ) : (
              <>
                <Link
                  to="/dashboard"
                  onClick={closeMenu}
                  aria-current={isPersonalWalletRoute ? 'page' : undefined}
                  className={`nav-link${isPersonalWalletRoute ? ' active' : ''}`}
                >
                  Dashboard
                </Link>
                <NavLink to="/transactions" onClick={closeMenu} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
                  Transactions
                </NavLink>
                <Link
                  to="/settings"
                  onClick={closeMenu}
                  aria-current={personalSettingsRoutes.includes(pathname) ? 'page' : undefined}
                  className={`nav-link${personalSettingsRoutes.includes(pathname) ? ' active' : ''}`}
                >
                  Settings
                </Link>
                {user.is_merchant && <NavLink to="/merchant-dashboard" onClick={closeMenu} className="nav-link">Business</NavLink>}
              </>
            )}
          </>
        ) : (
          <>
            <NavLink to="/login" end onClick={closeMenu} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
              Login
            </NavLink>
            <NavLink to="/register" end onClick={closeMenu} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
              Register
            </NavLink>
          </>
        )}
      </nav>

      <div className="nav-actions">
        {user ? (
          <>
            <div
              className="nav-user"
              aria-label={`Signed in as ${user.display_name || user.full_name || user.username || user.phone_number || 'User'}`}
            >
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
