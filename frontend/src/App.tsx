import { useState, useEffect, useRef } from 'react';
import { AuthProvider, useAuth, checkIsUserLocked } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { Navbar } from './components/Navbar';
import { DashboardView } from './views/DashboardView';
import { CashflowView } from './views/CashflowView';
import { BudgetTransactionsView } from './views/BudgetTransactionsView';
import { CalendarView } from './views/CalendarView';
import { AccountsView } from './views/AccountsView';
import { CreditCardsView } from './views/CreditCardsView';
import { LoansEmiView } from './views/LoansEmiView';
import { SettingsView } from './views/SettingsView';
import { AccountAccessView } from './views/AccountAccessView';
import { LoginView } from './views/LoginView';
import { AdminView } from './views/AdminView';
import { TransactionModal } from './components/TransactionModal';
import { ProfileModal } from './components/ProfileModal';
import { TempPasswordResetModal } from './components/TempPasswordResetModal';
import { CurrencyOnboardingModal } from './components/CurrencyOnboardingModal';
import { InactivityTracker } from './components/InactivityTracker';
import { ToastNotification, showToast } from './components/ToastNotification';
import { AiChatWidget } from './components/AiChatWidget';
import { GlobalDueTicker } from './components/GlobalDueTicker';
import { AccountLockedScreen } from './components/AccountLockedScreen';
import { AppTourModal } from './components/AppTourModal';
import { AlertTriangle, Lock, Wallet } from 'lucide-react';
import api from './services/api';
import { bankAccountService } from './services/bankAccountService';
import { cardService } from './services/cardService';
import { currencyService } from './services/currencyService';
import { loanService } from './services/loanService';
import { budgetService } from './services/budgetService';
import { yearService } from './services/yearService';
import { initLanguageService } from './services/languageService';
import { biometricLockService } from './services/biometricLockService';
import { mobileNotificationService } from './services/mobileNotificationService';

function AppContent() {
  const { user, loading, maintenanceInfo, isAdmin, refreshUserData, logout } = useAuth();
  const { effectiveTheme } = useTheme();
  const isLightBoot = effectiveTheme === 'light';
  const [activeTab, setActiveTab] = useState<string>('Dashboard');
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [transactionDefaults, setTransactionDefaults] = useState<{ category?: string; subcategory?: string; type?: 'income' | 'expense' | 'savings' }>({});
  const [isProfileOpen, setIsProfileOpen] = useState<boolean>(false);
  const [isTourForceOpen, setIsTourForceOpen] = useState<boolean>(false);
  const [refreshKey, setRefreshKey] = useState<number>(0);

  useEffect(() => {
    initLanguageService();
  }, []);
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>('');
  const [requestSent, setRequestSent] = useState<boolean>(false);
  const [pendingRequests, setPendingRequests] = useState<string[]>([]);
  const [requestingUpgrade, setRequestingUpgrade] = useState<boolean>(false);
  const [selectedLoanIdForView, setSelectedLoanIdForView] = useState<string | null>(null);
  const [biometricUnlocked, setBiometricUnlocked] = useState<boolean>(false);

  const needsBiometricUnlock = Boolean(
    user &&
    biometricLockService.isNativeAndroid() &&
    biometricLockService.isEnabled(user.email) &&
    !biometricUnlocked
  );

  useEffect(() => {
    if (!needsBiometricUnlock) return;
    void biometricLockService.authenticate().then(ok => {
      if (ok) setBiometricUnlocked(true);
    });
  }, [needsBiometricUnlock]);

  // Backend readiness gate: prevents 502/503/504 errors after deployment by showing a circular 0-100% loading screen
  const [backendReady, setBackendReady] = useState<boolean>(false);
  const [bootComplete, setBootComplete] = useState<boolean>(false);
  const [targetProgress, setTargetProgress] = useState<number>(12);
  const [bootProgress, setBootProgress] = useState<number>(0);
  const [bootMessage] = useState<string>('Loading...');

  // Smoothly step bootProgress 1% at a time toward targetProgress (never jumping abruptly)
  useEffect(() => {
    if (bootProgress >= targetProgress) {
      if (bootProgress >= 100 && backendReady && !loading) {
        const doneTimer = setTimeout(() => setBootComplete(true), 180);
        return () => clearTimeout(doneTimer);
      }
      return;
    }
    const stepTimer = setInterval(() => {
      setBootProgress((prev) => {
        if (prev >= targetProgress) return prev;
        return prev + 1;
      });
    }, 20);
    return () => clearInterval(stepTimer);
  }, [bootProgress, targetProgress, backendReady, loading]);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const checkBackendReady = async () => {
      if (cancelled) return;
      try {
        await api.get('/system/maintenance', { _skipRetry: true, timeout: 6000 });
        if (!cancelled) {
          setBackendReady(true);
          setTargetProgress((prev) => Math.max(prev, 90));
        }
      } catch (err: any) {
        if (cancelled) return;
        const status = err?.response?.status;
        const isStillBooting =
          status === 502 ||
          status === 503 ||
          status === 504 ||
          !err?.response;

        if (!isStillBooting) {
          setBackendReady(true);
          setTargetProgress((prev) => Math.max(prev, 90));
          return;
        }

        // Backend is still starting up — advance target smoothly and keep polling
        setTargetProgress((prev) => Math.min(82, prev + Math.max(3, Math.round((82 - prev) * 0.25))));
        retryTimer = setTimeout(checkBackendReady, 2000);
      }
    };

    checkBackendReady();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, []);

  useEffect(() => {
    if (!backendReady || loading) return;
    setTargetProgress(100);
  }, [backendReady, loading]);

  // Guarantee that on initial app load, refresh, or login, the date/year selection defaults to current year & month
  useEffect(() => {
    yearService.resetToCurrentYear();
  }, []);

  // Keep-alive state: retains mounted tabs so tab navigation is instantaneous (<10ms)
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set([activeTab]));

  useEffect(() => {
    setVisitedTabs((prev) => {
      const canonical = (activeTab === 'Budget' || activeTab === 'Budget & Transactions') ? 'Transactions' : activeTab;
      if (prev.has(canonical)) return prev;
      const next = new Set(prev);
      next.add(canonical);
      return next;
    });
  }, [activeTab]);



  // Fetch pending user access requests
  useEffect(() => {
    if (!user) return;
    api.get('/access-requests/my')
      .then(res => {
        if (res.data?.success && Array.isArray(res.data.data)) {
          const pendings = res.data.data
            .filter((r: any) => r.status === 'PENDING')
            .map((r: any) => r.requestType?.toUpperCase() || '');
          setPendingRequests(pendings);
        }
      })
      .catch(() => {});
  }, [user, refreshKey]);

  // If user is Super Admin, default to Admin portal or allow easy switching
  useEffect(() => {
    if (user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN') {
      // Keep active tab as chosen or Dashboard
    }
  }, [user?.role]);

  // User active heartbeat (every 20s) so Admin portal sees live Online status in real time
  useEffect(() => {
    if (!user) return;
    const sendHeartbeat = () => {
      api.post('/user/heartbeat').catch(() => {});
    };
    sendHeartbeat();
    const interval = setInterval(sendHeartbeat, 20000);
    return () => clearInterval(interval);
  }, [user]);

  // Synchronize cloud data (Cards, Loans, Accounts, Budgets) from MySQL backend across devices
  const syncInitiatedRef = useRef(false);
  useEffect(() => {
    if (!user || user.role === 'SUPER_ADMIN') return;
    if (syncInitiatedRef.current) return;
    syncInitiatedRef.current = true;
    const syncAllUserData = async () => {
      try {
        await Promise.allSettled([
          currencyService.syncWithBackend(),
          cardService.fetchCardsFromServer(user.email),
          loanService.fetchLoansFromServer(user.email),
          bankAccountService.fetchAccountsFromServer(user.email),
          bankAccountService.fetchCashBalanceFromServer(user.email),
          budgetService.fetchBudgetFromServer(new Date().getFullYear(), user.email),
          api.get('/transactions').catch(() => null),
          api.get('/categories').catch(() => null),
          api.get('/subcategories').catch(() => null)
        ]);
        // Cloud sync completed
        window.dispatchEvent(new CustomEvent('fintrack-cloud-sync-completed'));
      } catch (e) {
        console.debug('Cloud sync notice:', e);
      }
    };
    syncAllUserData();
  }, [user?.email]);

  // Redirect member away from Access tab if selected
  useEffect(() => {
    if ((user?.isMember || user?.parentUserId) && (activeTab === 'Access' || activeTab === 'Settings')) {
      setActiveTab('Dashboard');
    }
  }, [user, activeTab]);

  useEffect(() => {
    if (!user?.email) return;
    const timer = setTimeout(() => {
      const cards = cardService.getCards(user.email);
      const loans = loanService.getLoans(user.email);
      void mobileNotificationService.checkAndNotifyUpcomingDues(cards, loans);
    }, 2500);
    return () => clearTimeout(timer);
  }, [user?.email]);

  const handleTransactionSuccess = () => {
    setRefreshKey(prev => prev + 1);
    void mobileNotificationService.notifyTransactionAdded({
      type: transactionDefaults.type,
      category: transactionDefaults.category
    });
  };

  const isViewOnly = Boolean(user?.isReadOnly || (user?.isMember && user?.memberPermission === 'VIEW_ONLY'));

  const openTransactionModal = (category?: string, subcategory?: string, type?: 'income' | 'expense' | 'savings') => {
    if (isViewOnly) {
      showToast({ title: 'View Only', message: 'You have view-only access. Adding transactions is disabled.', type: 'warning' });
      return;
    }
    setTransactionDefaults({ category: typeof category === 'string' ? category : undefined, subcategory, type });
    setIsModalOpen(true);
  };

  const handleProfileSuccess = () => {
    setRefreshKey(prev => prev + 1);
  };

  const handleRequestDashboardAccess = async () => {
    try {
      await api.post('/access-requests', {
        requestType: 'DASHBOARD_ACCESS',
        details: 'User requesting unlock of Dashboard View'
      });
      setRequestSent(true);
      setPendingRequests(prev => [...prev, 'DASHBOARD_ACCESS']);
    } catch {}
  };

  const handleRequestProUpgrade = async () => {
    setRequestingUpgrade(true);
    try {
      await api.post('/access-requests', {
        requestType: 'PLAN_UPGRADE_PRO',
        details: 'User requesting upgrade to PRO plan for Loans & EMI tracker'
      });
      setPendingRequests(prev => [...prev, 'PLAN_UPGRADE_PRO']);
    } catch {
      alert('Could not submit upgrade request. Please try again.');
    } finally {
      setRequestingUpgrade(false);
    }
  };

  const hasPendingDashboardRequest = requestSent || pendingRequests.some(r => r.includes('DASHBOARD'));
  const hasPendingUpgrade = pendingRequests.some(r => r.includes('PRO') || r.includes('PLAN') || r.includes('LOAN') || r.includes('ENTERPRISE'));

  if (!bootComplete || !backendReady || loading) {
    const radius = 44;
    const circumference = 2 * Math.PI * radius;
    const strokeDashoffset = circumference - (Math.min(100, Math.max(0, bootProgress)) / 100) * circumference;

    return (
      <div
        style={{
          minHeight: '100vh',
          width: '100vw',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: isLightBoot
            ? 'radial-gradient(circle at 50% 35%, #EEF2FF 0%, #F8FAFC 70%)'
            : 'radial-gradient(circle at 50% 35%, #151B2E 0%, #0B0E14 70%)',
          color: isLightBoot ? '#0F172A' : '#FFF',
          gap: 20,
          padding: 24,
          boxSizing: 'border-box'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: 'linear-gradient(135deg, #6366F1 0%, #4338CA 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#FFF',
              boxShadow: '0 8px 24px rgba(99, 102, 241, 0.4)'
            }}
          >
            <Wallet size={24} />
          </div>
          <div>
            <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: '-0.5px', color: isLightBoot ? '#0F172A' : '#F8FAFC' }}>FinTrack</div>
            <div style={{ fontSize: 10, fontWeight: 700, color: isLightBoot ? '#4F46E5' : '#818CF8', letterSpacing: '1px', textTransform: 'uppercase' }}>PERSONAL FINANCE</div>
          </div>
        </div>

        {/* Circular Rotating Progress Ring (arc fills exact loaded %, remaining % stays as rotating gap) */}
        <style>{`@keyframes fintrackBootSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
        <div style={{ position: 'relative', width: 112, height: 112, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg
            width="112"
            height="112"
            viewBox="0 0 112 112"
            style={{ animation: 'fintrackBootSpin 1.2s linear infinite', transformOrigin: 'center center' }}
          >
            <circle
              cx="56"
              cy="56"
              r={radius}
              fill="none"
              stroke="rgba(99, 102, 241, 0.16)"
              strokeWidth="7"
            />
            <circle
              cx="56"
              cy="56"
              r={radius}
              fill="none"
              stroke="url(#fintrackBootGrad)"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              style={{ transition: 'stroke-dashoffset 0.25s ease' }}
            />
            <defs>
              <linearGradient id="fintrackBootGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#818CF8" />
                <stop offset="100%" stopColor="#6366F1" />
              </linearGradient>
            </defs>
          </svg>
          <div
            style={{
              position: 'absolute',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <span style={{ fontSize: 20, fontWeight: 800, color: isLightBoot ? '#0F172A' : '#F8FAFC', letterSpacing: '-0.5px' }}>
              {Math.round(bootProgress)}%
            </span>
          </div>
        </div>

        <div style={{ fontSize: 13, fontWeight: 500, color: isLightBoot ? '#475569' : '#94A3B8', textAlign: 'center', maxWidth: 320 }}>
          {bootMessage}
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginView onLoginSuccess={() => setActiveTab(isAdmin ? 'Admin' : 'Dashboard')} />;
  }

  // Admin users strictly manage & control all application systems (no normal user views)
  if (isAdmin) {
    return (
      <div className="app-container">
        {maintenanceInfo?.active && (
          <div
            style={{
              background: 'linear-gradient(90deg, #F59E0B 0%, #D97706 100%)',
              color: '#000',
              padding: '10px 24px',
              fontSize: 13,
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              boxShadow: '0 4px 12px rgba(245, 158, 11, 0.3)',
              zIndex: 999
            }}
          >
            <AlertTriangle size={18} style={{ color: '#000' }} />
            <span>
              [ADMIN ACTIVE] Scheduled System Maintenance Underway: {maintenanceInfo.message}
              {maintenanceInfo.endTime && ` • Expected Completion: ${maintenanceInfo.endTime}`}
            </span>
          </div>
        )}
        <AdminView />
        <TempPasswordResetModal />
        <InactivityTracker />
        <ToastNotification />
      {needsBiometricUnlock && (
        <div style={{
          position: 'fixed',
          inset: 0,
          zIndex: 99999,
          background: 'rgba(6, 10, 20, 0.96)',
          backdropFilter: 'blur(12px)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          textAlign: 'center',
          color: '#FFF'
        }}>
          <div style={{ width: 64, height: 64, borderRadius: 18, background: 'rgba(99, 102, 241, 0.2)', border: '1px solid rgba(99, 102, 241, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
            <Lock size={30} color="#818CF8" />
          </div>
          <h2 style={{ margin: '0 0 8px', fontSize: 22, fontWeight: 800 }}>FinTrack Locked</h2>
          <p style={{ margin: '0 0 22px', fontSize: 13.5, color: '#94A3B8', maxWidth: 320 }}>
            Verify with your Fingerprint, Face Unlock, or Device PIN to access your financial dashboard.
          </p>
          <button
            type="button"
            onClick={() => {
              void biometricLockService.authenticate().then(ok => {
                if (ok) setBiometricUnlocked(true);
              });
            }}
            style={{
              padding: '12px 24px',
              borderRadius: 12,
              border: 'none',
              background: 'linear-gradient(135deg, #6366F1 0%, #3B82F6 100%)',
              color: '#FFF',
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            Unlock with Fingerprint / Face
          </button>
        </div>
      )}
      </div>
    );
  }

  // Check if current user is locked (TEMP lock with future expiry, FULL or PERMANENT lock)
  const lockInfo = checkIsUserLocked(user);
  if (lockInfo.isLocked) {
    return (
      <AccountLockedScreen
        user={user}
        lockInfo={lockInfo}
        onRefresh={refreshUserData}
        onLogout={logout}
      />
    );
  }

  return (
    <div className="app-container">
      {/* Top Persistent Maintenance Announcement Banner if Active */}
      {maintenanceInfo?.active && (
        <div
          style={{
            background: 'linear-gradient(90deg, #F59E0B 0%, #D97706 100%)',
            color: '#000',
            padding: '10px 24px',
            fontSize: 13,
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            boxShadow: '0 4px 12px rgba(245, 158, 11, 0.3)',
            zIndex: 999
          }}
        >
          <AlertTriangle size={18} style={{ color: '#000' }} />
          <span>
            Scheduled System Maintenance Underway: {maintenanceInfo.message}
            {maintenanceInfo.endTime && ` • Expected Completion: ${maintenanceInfo.endTime}`}
          </span>
        </div>
      )}

      <Navbar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onOpenProfile={() => setIsProfileOpen(true)}
        onStartTour={() => setIsTourForceOpen(true)}
        onGlobalSearch={(query) => {
          setGlobalSearchQuery(query);
          setActiveTab('Transactions');
        }}
      />

      {/* Persistent Global Upcoming Dues Ticker Bar right below Navbar across all pages */}
      <GlobalDueTicker
        userEmail={user?.email}
        onNavigateToTab={(tab, detailId) => {
          setActiveTab(tab);
          if (tab === 'Loans & EMI' && detailId) setSelectedLoanIdForView(detailId);
          if (tab === 'Credit Cards' && detailId) {
            setTimeout(() => {
              window.dispatchEvent(new CustomEvent('fintrack-focus-credit-card', { detail: { cardId: detailId } }));
            }, 120);
          }
        }}
      />

      {/* Keep-alive tab containers for instant zero-latency view switching */}
      {visitedTabs.has('Dashboard') && (
        <div style={{ display: activeTab === 'Dashboard' ? 'block' : 'none' }}>
          {user.canAccessDashboard === false ? (
            <div
              style={{
                maxWidth: 600,
                margin: '80px auto',
                padding: 40,
                background: 'var(--bg-card)',
                border: '1px solid var(--border-color)',
                borderRadius: 20,
                textAlign: 'center',
                boxShadow: '0 12px 30px rgba(0,0,0,0.3)'
              }}
            >
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: '50%',
                  background: 'rgba(239, 68, 68, 0.15)',
                  color: '#EF4444',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 16px'
                }}
              >
                <Lock size={28} />
              </div>
              <h2 style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 10px' }}>
                Dashboard Access Restricted
              </h2>
              <p style={{ fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 24 }}>
                Access to the financial dashboard is currently restricted for your account by the administrator. You can submit an access request to unlock this view.
              </p>

              {hasPendingDashboardRequest ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10B981', padding: '12px 20px', borderRadius: 8, fontSize: 13, fontWeight: 700 }}>
                    ✓ Access Request Pending Administrator Approval
                  </div>
                  <button
                    type="button"
                    disabled
                    style={{
                      padding: '12px 24px',
                      borderRadius: 10,
                      border: '1px solid rgba(100, 116, 139, 0.3)',
                      background: 'rgba(100, 116, 139, 0.15)',
                      color: 'var(--text-secondary)',
                      fontWeight: 700,
                      fontSize: 14,
                      cursor: 'not-allowed'
                    }}
                  >
                    Pending Administrator Approval
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleRequestDashboardAccess}
                  style={{
                    background: 'linear-gradient(135deg, #3B82F6 0%, #2563EB 100%)',
                    color: '#FFF',
                    border: 'none',
                    borderRadius: 10,
                    padding: '12px 24px',
                    fontSize: 14,
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 4px 14px rgba(37, 99, 235, 0.4)'
                  }}
                >
                  Request Dashboard Access
                </button>
              )}
            </div>
          ) : (
            <DashboardView
              key={refreshKey}
              onOpenNewTransaction={() => openTransactionModal()}
              onNavigateToLoan={(loanId) => {
                setSelectedLoanIdForView(loanId);
                setActiveTab('Loans & EMI');
              }}
            />
          )}
        </div>
      )}

      {visitedTabs.has('Cashflow') && (
        <div style={{ display: activeTab === 'Cashflow' ? 'block' : 'none' }}>
          <CashflowView key={refreshKey} />
        </div>
      )}

      {(visitedTabs.has('Transactions') || visitedTabs.has('Budget & Transactions')) && (
        <div style={{ display: (activeTab === 'Transactions' || activeTab === 'Budget & Transactions' || activeTab === 'Budget') ? 'block' : 'none' }}>
          <BudgetTransactionsView
            globalSearchQuery={globalSearchQuery}
            onOpenNewTransaction={openTransactionModal}
          />
        </div>
      )}

      {visitedTabs.has('Calendar') && (
        <div style={{ display: activeTab === 'Calendar' ? 'block' : 'none' }}>
          <CalendarView
            key={refreshKey}
            onOpenNewTransaction={openTransactionModal}
            onNavigateToLoan={(loanId) => {
              setSelectedLoanIdForView(loanId);
              setActiveTab('Loans & EMI');
            }}
          />
        </div>
      )}

      {visitedTabs.has('Credit Cards') && (
        <div style={{ display: activeTab === 'Credit Cards' ? 'block' : 'none' }}>
          <CreditCardsView key={refreshKey} />
        </div>
      )}

      {visitedTabs.has('Accounts') && (
        <div style={{ display: activeTab === 'Accounts' ? 'block' : 'none' }}>
          <AccountsView key={refreshKey} />
        </div>
      )}

      {visitedTabs.has('Loans & EMI') && (
        <div style={{ display: activeTab === 'Loans & EMI' ? 'block' : 'none' }}>
          {user.subscriptionTier === 'FREE' ? (
            <div
              style={{
                maxWidth: 600,
                margin: '80px auto',
                padding: 40,
                background: 'var(--bg-card)',
                border: '1px solid var(--border-color)',
                borderRadius: 20,
                textAlign: 'center',
                boxShadow: '0 12px 30px rgba(0,0,0,0.3)'
              }}
            >
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: '50%',
                  background: 'rgba(124, 58, 237, 0.15)',
                  color: '#7C3AED',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 16px'
                }}
              >
                <Lock size={28} />
              </div>
              <h2 style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 10px' }}>
                Loans & EMI Tracker Requires PRO Plan
              </h2>
              <p style={{ fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 24 }}>
                Your account is currently on the <strong>FREE Basic Plan</strong>. Tracking loans, amortization schedules, and principal payoff progress is exclusively unlocked on <strong>PRO</strong> and <strong>ENTERPRISE</strong> packages.
              </p>

              {hasPendingUpgrade ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10B981', padding: '12px 20px', borderRadius: 8, fontSize: 13, fontWeight: 700 }}>
                    ✓ Upgrade request has been sent, approval is pending
                  </div>
                  <button
                    type="button"
                    disabled
                    style={{
                      padding: '12px 24px',
                      borderRadius: 10,
                      border: '1px solid rgba(100, 116, 139, 0.3)',
                      background: 'rgba(100, 116, 139, 0.15)',
                      color: 'var(--text-secondary)',
                      fontWeight: 700,
                      fontSize: 14,
                      cursor: 'not-allowed'
                    }}
                  >
                    Pending Administrator Approval
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleRequestProUpgrade}
                  disabled={requestingUpgrade}
                  style={{
                    background: 'linear-gradient(135deg, #7C3AED 0%, #6366F1 100%)',
                    color: '#FFF',
                    border: 'none',
                    borderRadius: 10,
                    padding: '12px 28px',
                    fontSize: 14,
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 4px 14px rgba(124, 58, 237, 0.4)'
                  }}
                >
                  {requestingUpgrade ? 'Submitting Upgrade Request...' : 'Request Upgrade to PRO Plan'}
                </button>
              )}
            </div>
          ) : (
            <LoansEmiView
              key={refreshKey}
              initialLoanId={selectedLoanIdForView}
              onClearInitialLoanId={() => setSelectedLoanIdForView(null)}
            />
          )}
        </div>
      )}

      {visitedTabs.has('Access') && !user?.isMember && !user?.parentUserId && (
        <div style={{ display: activeTab === 'Access' ? 'block' : 'none' }}>
          <AccountAccessView key={refreshKey} />
        </div>
      )}

      {visitedTabs.has('Settings') && !user?.isMember && !user?.parentUserId && (
        <div style={{ display: activeTab === 'Settings' ? 'block' : 'none' }}>
          <SettingsView key={refreshKey} />
        </div>
      )}

      {/* Mobile Bottom Previous / Next Page Navigation */}
      {(() => {
        if (typeof window !== 'undefined' && window.innerWidth > 768) return null;
        const navTabs = [
          'Dashboard',
          'Cashflow',
          'Transactions',
          'Calendar',
          'Accounts',
          'Loans & EMI',
          'Reports',
          ...(!user?.isMember && !user?.parentUserId ? ['Account Access', 'Settings'] : [])
        ];
        const normalizedActive = activeTab === 'Budget & Transactions' || activeTab === 'Budget' ? 'Transactions' : activeTab;
        const idx = navTabs.indexOf(normalizedActive);
        if (idx === -1) return null;
        const prevTab = idx > 0 ? navTabs[idx - 1] : null;
        const nextTab = idx < navTabs.length - 1 ? navTabs[idx + 1] : null;
        return (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px 24px',
              marginTop: 8,
              borderTop: '1px solid var(--border-color)'
            }}
          >
            {prevTab ? (
              <button
                type="button"
                onClick={() => {
                  setActiveTab(prevTab);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#3B82F6',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  padding: '4px 0',
                  textDecoration: 'underline'
                }}
              >
                ← Previous Page
              </button>
            ) : <span />}
            {nextTab ? (
              <button
                type="button"
                onClick={() => {
                  setActiveTab(nextTab);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#3B82F6',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  padding: '4px 0',
                  textDecoration: 'underline'
                }}
              >
                Next Page →
              </button>
            ) : <span />}
          </div>
        );
      })()}

      <TransactionModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={handleTransactionSuccess}
        initialCategory={transactionDefaults.category}
        initialSubcategory={transactionDefaults.subcategory}
        initialType={transactionDefaults.type}
      />

      <ProfileModal
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
        onSuccess={handleProfileSuccess}
      />

      <TempPasswordResetModal />
      <CurrencyOnboardingModal />
      <AppTourModal
        user={user}
        onTabChange={setActiveTab}
        forceOpen={isTourForceOpen}
        onCloseForceOpen={() => setIsTourForceOpen(false)}
      />
      <InactivityTracker />
      <ToastNotification />
      {needsBiometricUnlock && (
        <div style={{
          position: 'fixed',
          inset: 0,
          zIndex: 99999,
          background: 'rgba(6, 10, 20, 0.96)',
          backdropFilter: 'blur(12px)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          textAlign: 'center',
          color: '#FFF'
        }}>
          <div style={{ width: 64, height: 64, borderRadius: 18, background: 'rgba(99, 102, 241, 0.2)', border: '1px solid rgba(99, 102, 241, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
            <Lock size={30} color="#818CF8" />
          </div>
          <h2 style={{ margin: '0 0 8px', fontSize: 22, fontWeight: 800 }}>FinTrack Locked</h2>
          <p style={{ margin: '0 0 22px', fontSize: 13.5, color: '#94A3B8', maxWidth: 320 }}>
            Verify with your Fingerprint, Face Unlock, or Device PIN to access your financial dashboard.
          </p>
          <button
            type="button"
            onClick={() => {
              void biometricLockService.authenticate().then(ok => {
                if (ok) setBiometricUnlocked(true);
              });
            }}
            style={{
              padding: '12px 24px',
              borderRadius: 12,
              border: 'none',
              background: 'linear-gradient(135deg, #6366F1 0%, #3B82F6 100%)',
              color: '#FFF',
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            Unlock with Fingerprint / Face
          </button>
        </div>
      )}
      <AiChatWidget />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ThemeProvider>
  );
}
