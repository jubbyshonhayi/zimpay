//App.jsx
import { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Navbar from './components/Navbar';
import ProtectedRoute from './components/ProtectedRoute';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const SendMoney = lazy(() => import('./pages/SendMoney'));
const Deposit = lazy(() => import('./pages/Deposit'));
const Withdraw = lazy(() => import('./pages/Withdraw'));
const Transactions = lazy(() => import('./pages/Transactions'));
const LinkedAccounts = lazy(() => import('./pages/LinkedAccounts'));
const QRCodePage = lazy(() => import('./pages/QRCode'));
const ScanQRCode = lazy(() => import('./pages/ScanQRCode'));
const SetPin = lazy(() => import('./pages/SetPin'));
const ChangePin = lazy(() => import('./pages/ChangePin'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const BecomeMerchant = lazy(() => import('./pages/BecomeMerchant'));
const MerchantDashboard = lazy(() => import('./pages/MerchantDashboard'));
const MerchantScanToPay = lazy(() => import('./pages/MerchantScanToPay'));
const MerchantTransactions = lazy(() => import('./pages/MerchantTransactions'));
const MerchantMoneyAction = lazy(() => import('./pages/MerchantMoneyAction'));
const MerchantSettings = lazy(() => import('./pages/MerchantSettings'));
const PayMerchant = lazy(() => import('./pages/PayMerchant'));
const Settings = lazy(() => import('./pages/Settings'));
const NotFound = lazy(() => import('./pages/NotFound'));

function App() {
  const { pathname } = useLocation();
  const contentWidth = pathname === '/login' || pathname === '/register'
    ? 'auth'
    : pathname === '/transactions' || pathname === '/merchant/transactions'
      ? 'history'
      : pathname === '/settings' || pathname === '/merchant/settings' || pathname === '/linked-accounts'
        ? 'settings'
        : pathname === '/dashboard' || pathname === '/merchant-dashboard'
          ? 'dashboard'
          : 'form';

  return (
    <div className="app-shell">
      <Navbar />
      <main className={`content-area content-area--${contentWidth}`}>
        <Suspense fallback={<div className="loader" role="status">Loading page…</div>}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
            <Route path="/send" element={<ProtectedRoute><SendMoney /></ProtectedRoute>} />
            <Route path="/pay-merchant" element={<ProtectedRoute><PayMerchant /></ProtectedRoute>} />
            <Route path="/merchant/scan" element={<ProtectedRoute><MerchantScanToPay /></ProtectedRoute>} />
            <Route path="/merchant/transactions" element={<ProtectedRoute><MerchantTransactions /></ProtectedRoute>} />
            <Route path="/merchant/settings" element={<ProtectedRoute><MerchantSettings /></ProtectedRoute>} />
            <Route path="/merchant/:action" element={<ProtectedRoute><MerchantMoneyAction /></ProtectedRoute>} />
            <Route path="/deposit" element={<ProtectedRoute><Deposit /></ProtectedRoute>} />
            <Route path="/withdraw" element={<ProtectedRoute><Withdraw /></ProtectedRoute>} />
            <Route path="/transactions" element={<ProtectedRoute><Transactions /></ProtectedRoute>} />
            <Route path="/qr" element={<ProtectedRoute><QRCodePage /></ProtectedRoute>} />
            <Route path="/scan" element={<ProtectedRoute><ScanQRCode /></ProtectedRoute>} />
            <Route path="/linked-accounts" element={<ProtectedRoute><LinkedAccounts /></ProtectedRoute>} />
            <Route path="/become-merchant" element={<ProtectedRoute><BecomeMerchant /></ProtectedRoute>} />
            <Route path="/merchant-dashboard" element={<ProtectedRoute><MerchantDashboard /></ProtectedRoute>} />
            <Route path="/set-pin" element={<ProtectedRoute><SetPin /></ProtectedRoute>} />
            <Route path="/change-pin" element={<ProtectedRoute><ChangePin /></ProtectedRoute>} />
            <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="*" element={<ProtectedRoute><NotFound /></ProtectedRoute>} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}

export default App;

