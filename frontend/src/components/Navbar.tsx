import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Wallet,
  Search,
  Bell,
  LogOut,
  ChevronDown,
  Menu,
  X,
  LayoutDashboard,
  PiggyBank,
  CreditCard,
  Coins,
  Calendar,
  Landmark,
  Settings,
  Clock,
  ShieldCheck,
  Users,
  Compass
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import { currencyService } from '../services/currencyService';
import { cardService } from '../services/cardService';
import { calculateLoanEMIs, generateEmiSchedule } from '../services/loanService';
import { getUserStorageKey } from '../services/storageHelper';
import { showToast } from './ToastNotification';
import { playNotificationChime } from '../services/soundService';

interface NavbarProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  onOpenProfile?: () => void;
  onStartTour?: () => void;
  onGlobalSearch?: (query: string) => void;
}

interface NotificationItem {
  id: number | string;
  color: string;
  title: string;
  time: string;
  type?: 'due' | 'tx';
}

const TABS = [
  'Dashboard',
  'Budget & Transactions',
  'Calendar',
  'Credit Cards',
  'Accounts',
  'Loans & EMI',
  'Access',
  'Settings'
];

const TAB_ICONS: Record<string, React.FC<any>> = {
  'Dashboard': LayoutDashboard,
  'Budget & Transactions': PiggyBank,
  'Calendar': Calendar,
  'Credit Cards': CreditCard,
  'Accounts': Landmark,
  'Loans & EMI': Coins,
  'Access': Users,
  'Settings': Settings
};

export const Navbar: React.FC<NavbarProps> = ({ activeTab, onTabChange, onOpenProfile, onStartTour, onGlobalSearch }) => {
  const { user, logout, isAdmin, demoTimeRemaining } = useAuth();
  const isMember = Boolean(user?.isMember || user?.parentUserId);
  const visibleTabs = TABS.filter(t => !((t === 'Access' || t === 'Settings') && isMember));
  const [showNotifications, setShowNotifications] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifTab, setNotifTab] = useState<'all' | 'dues' | 'transactions'>('all');
  const readNotifStorageKey = `fintrack_read_notifications_${user?.email || 'guest'}`;
  const [readNotificationIds, setReadNotificationIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(`fintrack_read_notifications_${user?.email || 'guest'}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return new Set(parsed.map(String));
      }
    } catch {}
    return new Set();
  });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(readNotifStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setReadNotificationIds(new Set(parsed.map(String)));
          return;
        }
      }
    } catch {}
    setReadNotificationIds(new Set());
  }, [readNotifStorageKey]);

  const persistReadIds = (nextSet: Set<string>) => {
    try {
      localStorage.setItem(readNotifStorageKey, JSON.stringify(Array.from(nextSet)));
    } catch {}
  };

  const toggleNotificationRead = (id: string | number) => {
    const key = String(id);
    setReadNotificationIds(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      persistReadIds(next);
      return next;
    });
  };

  const markNotificationRead = (id: string | number) => {
    const key = String(id);
    setReadNotificationIds(prev => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      persistReadIds(next);
      return next;
    });
  };

  const markAllNotificationsRead = () => {
    setReadNotificationIds(prev => {
      const next = new Set(prev);
      notifications.forEach(n => next.add(String(n.id)));
      persistReadIds(next);
      return next;
    });
  };

  const markAllNotificationsUnread = () => {
    const empty = new Set<string>();
    setReadNotificationIds(empty);
    persistReadIds(empty);
  };

  const unreadCount = notifications.filter(n => !readNotificationIds.has(String(n.id))).length;
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);

  const notifRef = useRef<HTMLDivElement>(null);

  const [profilePhoto, setProfilePhoto] = useState<string>(() => user?.photo || '');

  useEffect(() => {
    if (user?.photo) {
      setProfilePhoto(user.photo);
    }
  }, [user?.photo]);

  useEffect(() => {
    const handleProfileUpdate = (e: any) => {
      const p = e.detail?.photo ?? user?.photo ?? '';
      setProfilePhoto(p);
    };
    window.addEventListener('fintrack-profile-updated', handleProfileUpdate);
    return () => window.removeEventListener('fintrack-profile-updated', handleProfileUpdate);
  }, [user?.photo]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    fetchUserData();
    const interval = setInterval(fetchUserData, 15000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (isMobileMenuOpen) {
      document.body.style.overflow = 'hidden';
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setIsMobileMenuOpen(false);
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        document.body.style.overflow = '';
        window.removeEventListener('keydown', handleKeyDown);
      };
    } else {
      document.body.style.overflow = '';
    }
  }, [isMobileMenuOpen]);

  const fetchUserData = async () => {
    try {
      // Fetch all transactions first to accurately calculate dues
      const res = await api.get('/transactions');
      const allTx: any[] = (res.data && res.data.success && Array.isArray(res.data.data)) ? res.data.data : [];

      const dueAlerts: NotificationItem[] = [];
      const now = new Date();
      const today = now.getDate();
      const currentMonth = now.getMonth();
      const currentYear = now.getFullYear();

      let ccDaysBefore = 3;
      let emiDaysBefore = 3;
      let ccAlertEnabled = true;
      let emiAlertEnabled = true;

      try {
        const storedNotifs = localStorage.getItem('fintrack_notif_settings_' + (user?.email || ''));
        if (storedNotifs) {
          const parsed = JSON.parse(storedNotifs);
          if (parsed.ccBillAlertSoftware === false) ccAlertEnabled = false;
          if (parsed.emiAlertSoftware === false) emiAlertEnabled = false;
          if (parsed.ccBillAlertDays !== undefined) ccDaysBefore = Number(parsed.ccBillAlertDays);
          if (parsed.emiAlertDays !== undefined) emiDaysBefore = Number(parsed.emiAlertDays);
        }
      } catch {}

      // Check Credit Cards: ONLY notify if due amount > 0!
      if (ccAlertEnabled) {
        try {
          const cards = cardService.getCards(user?.email);
          cards.forEach((card, idx) => {
            const diff = card.dueDay - today;
            if (diff >= 0 && diff <= ccDaysBefore) {
              // Calculate actual net due for this card
              const cardTx = allTx.filter((t: any) => {
                const mode = (t.paymentMode || '').toLowerCase();
                const cardMatch = (t.card || '').toLowerCase();
                const descMatch = (t.description || '').toLowerCase();
                const cName = card.name.toLowerCase();
                return mode.includes(cName) || cardMatch.includes(cName) || descMatch.includes(cName);
              });

              let spend = 0;
              let paid = 0;
              cardTx.forEach((t: any) => {
                const amt = Number(t.amount) || 0;
                const cat = (t.category || '').toLowerCase();
                const desc = (t.description || '').toLowerCase();
                if (cat.includes('credit card bill') || desc.includes('bill payment')) {
                  paid += amt;
                } else if (t.type !== 'income') {
                  spend += amt;
                }
              });

              const netDue = Math.max(0, spend - paid);

              // Check if bill payment was already recorded in current month
              const billPaidThisMonth = allTx.some((t: any) => {
                if (!t.date) return false;
                const [y, m] = String(t.date).slice(0, 10).split('-').map(Number);
                if (y !== currentYear || m !== (currentMonth + 1)) return false;
                const cat = String(t.category || '').toLowerCase();
                const desc = String(t.description || '').toLowerCase();
                const mode = String(t.paymentMode || '').toLowerCase();
                const tCard = String(t.card || '').toLowerCase();
                const cName = card.name.toLowerCase();
                const isPayment = cat.includes('bill') || cat.includes('card payment') || desc.includes('bill payment') || desc.includes('credit card payment');
                return isPayment && (mode.includes(cName) || tCard.includes(cName) || desc.includes(cName));
              });

              // REQUIREMENT: If due amount is 0 or bill already paid this month, DO NOT notify!
              if (netDue <= 0 || billPaidThisMonth) return;

              const label = diff === 0 ? 'DUE TODAY' : `Due in ${diff} day${diff > 1 ? 's' : ''}`;
              dueAlerts.push({
                id: 9000 + idx,
                color: diff === 0 ? '#EF4444' : '#F59E0B',
                title: `Card Due: ${card.name} (${card.bank}) ${label} on ${card.dueDay}th • Due: ${currencyService.format(netDue)}`,
                time: label,
                type: 'due'
              });

              // Trigger floating toast and chime once per session
              const alertKey = `alert_shown_card_${card.id}_${today}`;
              if (!sessionStorage.getItem(alertKey)) {
                sessionStorage.setItem(alertKey, 'true');
                showToast({
                  type: diff === 0 ? 'error' : 'warning',
                  title: 'Credit Card Bill Due Alert',
                  message: `${card.name} bill (${currencyService.format(netDue)}) is ${label.toLowerCase()} (${card.dueDay}th of this month).`
                });
                playNotificationChime();
              }

              // Send email notification for credit card due (once per day/month)
              const emailSentKey = `email_due_sent_card_${card.id}_${today}_${currentMonth}`;
              if (!localStorage.getItem(emailSentKey)) {
                localStorage.setItem(emailSentKey, 'true');
                api.post('/notifications/card-due-alert', {
                  cardName: card.name,
                  bank: card.bank,
                  dueDay: card.dueDay,
                  dueAmount: netDue,
                  daysRemaining: diff
                }).catch(() => {});
              }
            }
          });
        } catch {}
      }

      // Check Loans & EMI
      if (emiAlertEnabled) {
        try {
          const savedLoans = localStorage.getItem(getUserStorageKey('fintrack_loans_list', user?.email));
          if (savedLoans) {
            const loans = JSON.parse(savedLoans);
            if (Array.isArray(loans)) {
              loans.forEach((loan: any, idx: number) => {
                if (loan.status === 'closed') return;
                const dueDay = Number(loan.dueDay) || 5;
                const diff = dueDay - today;
                if (diff >= 0 && diff <= emiDaysBefore) {
                  // Check if this month's EMI is already paid via schedule or ledger
                  let isEmiPaidThisMonth = false;
                  try {
                    const metrics = calculateLoanEMIs(loan);
                    const schedule = generateEmiSchedule(loan, metrics);
                    const curSchedule = schedule.find(s => s.year === currentYear && s.month === currentMonth);
                    if (curSchedule?.status === 'paid' || curSchedule?.emiAmount === 0) {
                      isEmiPaidThisMonth = true;
                    }
                  } catch {}

                  if (!isEmiPaidThisMonth) {
                    isEmiPaidThisMonth = allTx.some((t: any) => {
                      if (!t.date) return false;
                      const [y, m] = String(t.date).slice(0, 10).split('-').map(Number);
                      if (y !== currentYear || m !== (currentMonth + 1)) return false;
                      const desc = String(t.description || '').toLowerCase();
                      const sub = String(t.subcategory || '').toLowerCase();
                      const cat = String(t.category || '').toLowerCase();
                      const lName = String(loan.name || '').toLowerCase();
                      const isRepayment = desc.includes('emi') || sub.includes('emi') || cat.includes('debt') || desc.includes('repayment') || sub.includes('loan');
                      return isRepayment && (desc.includes(lName) || sub.includes(lName));
                    });
                  }

                  // If EMI already paid for this month, DO NOT notify!
                  if (isEmiPaidThisMonth) return;

                  const label = diff === 0 ? 'DUE TODAY' : `Due in ${diff} day${diff > 1 ? 's' : ''}`;
                  dueAlerts.push({
                    id: 8000 + idx,
                    color: diff === 0 ? '#EF4444' : '#F59E0B',
                    title: `EMI Due: ${loan.name} ${label} on ${dueDay}th`,
                    time: label,
                    type: 'due'
                  });

                  // Trigger floating toast and chime once per session
                  const alertKey = `alert_shown_loan_${loan.id || idx}_${today}`;
                  if (!sessionStorage.getItem(alertKey)) {
                    sessionStorage.setItem(alertKey, 'true');
                    showToast({
                      type: diff === 0 ? 'error' : 'warning',
                      title: 'Loan EMI Due Alert',
                      message: `${loan.name} EMI is ${label.toLowerCase()} (${dueDay}th of this month).`
                    });
                    playNotificationChime();
                  }

                  // Send email notification for loan EMI
                  const loanEmailKey = `email_due_sent_loan_${loan.id || idx}_${today}_${currentMonth}`;
                  if (!localStorage.getItem(loanEmailKey)) {
                    localStorage.setItem(loanEmailKey, 'true');
                    api.post('/notifications/loan-due-alert', {
                      loanName: loan.name,
                      lender: loan.lender,
                      loanNumber: loan.accountNumber || '',
                      emiAmount: Number(loan.emi) || 0,
                      dueDay: dueDay,
                      remainingAmount: Number(loan.remaining) || 0
                    }).catch(() => {});
                  }
                }
              });
            }
          }
        } catch {}
      }

      // Map transactions (up to 40 entries for rich scroll history!)
      let txItems: NotificationItem[] = [];
      if (allTx.length > 0) {
        txItems = allTx.slice(0, 40).map((t: any, index: number) => {
          let color = '#3B82F6';
          if (t.type === 'income') color = '#10B981';
          else if (t.type === 'expense') color = '#EF4444';
          else if (t.type === 'savings') color = '#8B5CF6';

          const formattedAmt = currencyService.format(t.amount);
          const cat = t.category || t.description || 'Transaction';

          return {
            id: t.id || index,
            color,
            title: `${t.type ? t.type.toUpperCase() : 'ENTRY'}: ${formattedAmt} — ${cat}`,
            time: t.date ? new Date(t.date).toLocaleDateString() : 'Recent',
            type: 'tx'
          };
        });
      }

      const finalItems = [...dueAlerts, ...txItems];
      if (finalItems.length === 0) {
        setNotifications([
          {
            id: 1,
            color: '#3B82F6',
            title: 'No pending dues or recent transactions.',
            time: 'Synced',
            type: 'tx'
          }
        ]);
      } else {
        setNotifications(finalItems);
      }
    } catch {
      setNotifications([
        {
          id: 1,
          color: '#10B981',
          title: 'FinTrack System Active & Synced.',
          time: 'Online',
          type: 'tx'
        }
      ]);
    }
  };

  const getInitials = (n?: string) => {
    if (!n) return 'U';
    const parts = n.trim().split(' ');
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return n.substring(0, 2).toUpperCase();
  };

  const handleToggleNotifications = () => {
    setShowNotifications(prev => !prev);
  };

  const handleSearchChange = (val: string) => {
    setSearchQuery(val);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (onGlobalSearch) {
        onGlobalSearch(searchQuery);
      }
    }
  };

  const isTabActive = (tab: string) => {
    if (tab === 'Budget & Transactions') {
      return activeTab === 'Budget & Transactions' || activeTab === 'Budget' || activeTab === 'Transactions';
    }
    return activeTab === tab;
  };

  const formattedLastLogin = user?.lastLoginAt
    ? new Date(user.lastLoginAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : 'Just now';

  return (
    <header className="navbar">
      {/* Brand Logo & Title */}
      <div className="navbar-brand">
        <div className="brand-logo" onClick={() => onTabChange('Dashboard')} style={{ cursor: 'pointer' }}>
          <div className="brand-icon">
            <Wallet size={20} />
          </div>
          <div>
            <div className="brand-title">FinTrack</div>
            <div className="brand-subtitle">PERSONAL FINANCE</div>
          </div>
        </div>
      </div>

      {/* Main Desktop Tabs */}
      <nav className="nav-tabs">
        {visibleTabs.map(tab => (
          <button
            key={tab}
            className={`nav-tab ${isTabActive(tab) ? 'active' : ''}`}
            onClick={() => onTabChange(tab)}
          >
            {tab}
          </button>
        ))}
      </nav>

      {/* Right Controls */}
      <div className="nav-controls">
        {/* Search Input */}
        <div className="search-input-wrapper">
          <Search className="search-icon" size={16} />
          <input
            type="text"
            className="search-input"
            placeholder="Search transactions..."
            value={searchQuery}
            onChange={e => handleSearchChange(e.target.value)}
            onKeyDown={handleSearchKeyDown}
          />
        </div>

        {/* Demo Timer Pill (If demo account) */}
        {demoTimeRemaining !== null && (
          <div
            className="demo-timer-badge"
            style={{
              background: 'rgba(59, 130, 246, 0.15)',
              border: '1px solid rgba(59, 130, 246, 0.35)',
              color: '#60A5FA',
              borderRadius: 8,
              padding: '4px 10px',
              fontSize: 11,
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              flexShrink: 0
            }}
            title="Demo session auto-logout timer"
          >
            <Clock size={12} />
            <span className="demo-timer-label">Demo: </span>
            <span>{Math.floor(demoTimeRemaining / 60)}:{String(demoTimeRemaining % 60).padStart(2, '0')}</span>
          </div>
        )}

        {/* Workspace Member Badge */}
        {(user?.isMember || user?.parentUserId) && (
          <div
            style={{
              background: 'rgba(59, 130, 246, 0.15)',
              border: '1px solid rgba(59, 130, 246, 0.35)',
              color: '#60A5FA',
              borderRadius: 8,
              padding: '4px 10px',
              fontSize: 11,
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
            title={`Workspace Member: ${user?.memberPermission === 'CAN_EDIT' ? 'Can Edit' : 'View Only'}`}
          >
            <Users size={12} />
            <span>{user?.memberPermission === 'CAN_EDIT' ? 'Member (Edit)' : 'Member (View-only)'}</span>
          </div>
        )}

        {/* Last Login Timeframe Badge (All users) */}
        <div
          style={{
            background: 'rgba(255, 255, 255, 0.04)',
            border: '1px solid var(--border-color)',
            color: 'var(--text-secondary)',
            borderRadius: 8,
            padding: '4px 10px',
            fontSize: 11,
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 6
          }}
          className="last-login-badge"
          title={`Last login: ${formattedLastLogin}`}
        >
          <Clock size={12} style={{ color: 'var(--text-muted)' }} />
          <span>Last: {formattedLastLogin}</span>
        </div>

        {/* Super Admin Quick Portal Toggle */}
        {isAdmin && (
          <button
            type="button"
            onClick={() => onTabChange(activeTab === 'Admin' ? 'Dashboard' : 'Admin')}
            style={{
              background: activeTab === 'Admin' ? 'linear-gradient(135deg, #7C3AED 0%, #9333EA 100%)' : 'rgba(124, 58, 237, 0.15)',
              border: '1px solid rgba(124, 58, 237, 0.4)',
              color: activeTab === 'Admin' ? '#FFF' : '#C084FC',
              borderRadius: 8,
              padding: '6px 12px',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              boxShadow: activeTab === 'Admin' ? '0 2px 10px rgba(124, 58, 237, 0.4)' : 'none'
            }}
            title="Switch between App View and Super Admin Portal"
          >
            <ShieldCheck size={14} />
            <span>{activeTab === 'Admin' ? 'App View' : 'Admin'}</span>
          </button>
        )}

        {/* Notification Bell with SOLID Popover (No Transparency / Mirroring Bug) */}
        <div style={{ position: 'relative' }} ref={notifRef}>
          <button
            onClick={handleToggleNotifications}
            style={{
              background: showNotifications ? 'rgba(59, 130, 246, 0.15)' : 'transparent',
              border: 'none',
              color: showNotifications ? '#3B82F6' : 'var(--text-secondary)',
              cursor: 'pointer',
              position: 'relative',
              padding: 8,
              borderRadius: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 0.2s'
            }}
            title="Notifications"
          >
            <Bell size={20} />
            {unreadCount > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: 3,
                  right: 3,
                  minWidth: 16,
                  height: 16,
                  padding: '0 4px',
                  background: '#3B82F6',
                  color: '#FFFFFF',
                  borderRadius: 999,
                  fontSize: 9,
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 0 8px rgba(59, 130, 246, 0.65)',
                  lineHeight: 1
                }}
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          {/* SOLID Notifications Pop-up Box */}
          {showNotifications && (
            <div
              style={{
                position: typeof window !== 'undefined' && window.innerWidth <= 768 ? 'fixed' : 'absolute',
                top: typeof window !== 'undefined' && window.innerWidth <= 768 ? 60 : 'calc(100% + 10px)',
                right: typeof window !== 'undefined' && window.innerWidth <= 768 ? 10 : 0,
                left: typeof window !== 'undefined' && window.innerWidth <= 768 ? 10 : 'auto',
                width: typeof window !== 'undefined' && window.innerWidth <= 768 ? 'auto' : 390,
                maxWidth: typeof window !== 'undefined' && window.innerWidth <= 768 ? 'calc(100vw - 20px)' : 390,
                background: 'var(--bg-card, var(--bg-input))',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
                borderRadius: 14,
                boxShadow: 'var(--glass-shadow)',
                padding: 16,
                zIndex: 1000,
                display: 'flex',
                flexDirection: 'column',
                gap: 12
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--border-color)', paddingBottom: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                    Notifications &amp; Activity
                  </span>
                  <span style={{ fontSize: 10.5, color: unreadCount > 0 ? '#2563EB' : 'var(--text-secondary)', fontWeight: 700, background: unreadCount > 0 ? 'rgba(59, 130, 246, 0.14)' : 'var(--bg-secondary)', padding: '2px 7px', borderRadius: 6 }}>
                    {unreadCount > 0 ? `${unreadCount} Unread` : `${notifications.length} Total`}
                  </span>
                </div>
                {notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={unreadCount > 0 ? markAllNotificationsRead : markAllNotificationsUnread}
                    style={{
                      background: 'transparent',
                      border: '1px solid var(--border-color)',
                      color: '#3B82F6',
                      fontSize: 10.5,
                      fontWeight: 700,
                      padding: '3px 8px',
                      borderRadius: 6,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {unreadCount > 0 ? 'Mark all read' : 'Mark all unread'}
                  </button>
                )}
              </div>

              {/* Filter Tabs */}
              <div style={{ display: 'flex', gap: 6 }}>
                {[
                  { id: 'all', label: `All (${notifications.length})` },
                  { id: 'dues', label: `Dues (${notifications.filter(n => n.type === 'due').length})` },
                  { id: 'transactions', label: `Transactions (${notifications.filter(n => n.type === 'tx').length})` }
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setNotifTab(tab.id as any)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 6,
                      border: notifTab === tab.id ? '1px solid #3B82F6' : '1px solid var(--border-color)',
                      background: notifTab === tab.id ? 'rgba(59, 130, 246, 0.14)' : 'var(--bg-secondary)',
                      color: notifTab === tab.id ? '#3B82F6' : 'var(--text-secondary)',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Scrollable Container with Custom Scrollbar */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  maxHeight: 380,
                  overflowY: 'auto',
                  paddingRight: 4
                }}
              >
                {notifications
                  .filter(n => {
                    if (notifTab === 'dues') return n.type === 'due';
                    if (notifTab === 'transactions') return n.type === 'tx';
                    return true;
                  })
                  .map(item => {
                    const isRead = readNotificationIds.has(String(item.id));
                    return (
                      <div
                        key={item.id}
                        onClick={() => markNotificationRead(item.id)}
                        style={{
                          display: 'flex',
                          gap: 10,
                          alignItems: 'flex-start',
                          fontSize: 12,
                          background: isRead
                            ? 'var(--bg-secondary)'
                            : item.type === 'due'
                            ? 'rgba(239, 68, 68, 0.10)'
                            : 'rgba(59, 130, 246, 0.08)',
                          padding: '10px 12px',
                          borderRadius: 8,
                          border: isRead
                            ? '1px solid var(--border-color)'
                            : item.type === 'due'
                            ? '1px solid rgba(239, 68, 68, 0.30)'
                            : '1px solid rgba(59, 130, 246, 0.28)',
                          opacity: isRead ? 0.72 : 1,
                          cursor: 'pointer',
                          transition: 'opacity 0.15s ease, background 0.15s ease'
                        }}
                      >
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: isRead ? 'var(--text-secondary)' : item.color,
                            marginTop: 5,
                            flexShrink: 0,
                            opacity: isRead ? 0.45 : 1
                          }}
                        />
                        <div style={{ flexGrow: 1, minWidth: 0 }}>
                          <div style={{ color: 'var(--text-primary)', fontWeight: isRead ? 500 : 700, lineHeight: 1.4, wordBreak: 'break-word' }}>
                            {item.title}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4 }}>
                            <span style={{ color: 'var(--text-secondary)', fontSize: 11 }}>
                              {item.time}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleNotificationRead(item.id);
                              }}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                padding: 0,
                                color: isRead ? '#3B82F6' : 'var(--text-secondary)',
                                fontSize: 10.5,
                                fontWeight: 700,
                                cursor: 'pointer',
                                flexShrink: 0
                              }}
                              title={isRead ? 'Mark as unread' : 'Mark as read'}
                            >
                              {isRead ? 'Mark unread' : 'Mark read'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </div>

        {/* User Profile Badge (Click opens ProfileModal directly) */}
        <div
          onClick={onOpenProfile}
          className="navbar-user-card"
          style={{
            display: 'flex',
            flexShrink: 0,
            alignItems: 'center',
            gap: 10,
            cursor: 'pointer',
            padding: '4px 8px',
            borderRadius: 8,
            transition: 'background 0.2s'
          }}
          title="Click to update Profile & Photo"
        >
          <div className="user-avatar" style={{ overflow: "hidden", padding: 0, position: "relative", display: "flex", alignItems: "center", justifyContent: "center" }}>
            {profilePhoto ? (
              <img
                src={profilePhoto}
                alt={user?.name || "Profile"}
                style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "50%" }}
                onError={() => setProfilePhoto('')}
              />
            ) : (
              getInitials(user?.name)
            )}
          </div>

          <div className="user-name-text" style={{ display: 'flex', flexDirection: 'column', gap: 2, lineHeight: 1.2 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
              {user?.name || 'User'}
            </span>
            <span style={{
              fontSize: 10,
              fontWeight: 800,
              padding: '1px 6px',
              borderRadius: 4,
              letterSpacing: '0.04em',
              width: 'fit-content',
              background: user?.subscriptionTier === 'ENTERPRISE' ? 'rgba(168, 85, 247, 0.15)' : user?.subscriptionTier === 'PRO' ? 'rgba(59, 130, 246, 0.15)' : 'rgba(100, 116, 139, 0.15)',
              color: user?.subscriptionTier === 'ENTERPRISE' ? '#C084FC' : user?.subscriptionTier === 'PRO' ? '#60A5FA' : '#94A3B8',
              border: `1px solid ${user?.subscriptionTier === 'ENTERPRISE' ? 'rgba(168, 85, 247, 0.3)' : user?.subscriptionTier === 'PRO' ? 'rgba(59, 130, 246, 0.3)' : 'rgba(100, 116, 139, 0.25)'}`
            }}>
              {user?.subscriptionTier || 'FREE'} PLAN
            </span>
          </div>

          <ChevronDown size={15} className="user-chevron" style={{ color: 'var(--text-secondary)' }} />
        </div>

        {/* App Tour Button */}
        {onStartTour && (
          <button
            type="button"
            onClick={onStartTour}
            style={{
              background: 'rgba(99, 102, 241, 0.14)',
              border: '1px solid rgba(99, 102, 241, 0.35)',
              color: '#818CF8',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 32,
              height: 32,
              borderRadius: 8,
              flexShrink: 0,
              transition: 'all 0.15s ease'
            }}
            title="Take Guided App Tour"
          >
            <Compass size={16} />
          </button>
        )}

        {/* Logout */}
        <button
          onClick={logout}
          className="navbar-logout-btn"
          style={{
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.32)',
            color: '#EF4444',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 32,
            height: 32,
            borderRadius: 8,
            flexShrink: 0,
            transition: 'all 0.15s ease'
          }}
          title="Log Out of FinTrack"
        >
          <LogOut size={16} />
        </button>

        {/* Mobile Menu Toggle Button */}
        <button
          type="button"
          className="mobile-menu-toggle-btn"
          onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          title={isMobileMenuOpen ? 'Close Navigation Menu' : 'Open Navigation Menu'}
          aria-label="Toggle navigation menu"
        >
          {isMobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>

      {/* Mobile Navigation Drawer Backdrop & Panel (Rendered at Body level to escape navbar stacking context) */}
      {isMobileMenuOpen && createPortal(
        <div className="mobile-drawer-backdrop" onClick={() => setIsMobileMenuOpen(false)}>
          <div className="mobile-drawer-panel" onClick={e => e.stopPropagation()}>
            <div className="mobile-drawer-header">
              <div className="brand-logo" onClick={() => { onTabChange('Dashboard'); setIsMobileMenuOpen(false); }} style={{ cursor: 'pointer' }}>
                <div className="brand-icon">
                  <Wallet size={18} />
                </div>
                <div>
                  <div className="brand-title" style={{ fontSize: 17, color: '#F8FAFC' }}>FinTrack</div>
                  <div className="brand-subtitle">PERSONAL FINANCE</div>
                </div>
              </div>
              <button
                type="button"
                className="mobile-drawer-close-btn"
                onClick={() => setIsMobileMenuOpen(false)}
                aria-label="Close menu"
              >
                <X size={18} />
              </button>
            </div>

            {/* User Profile Card inside Drawer with Quick Logout (Compact) */}
            <div
              className="mobile-drawer-user-card"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 10px', margin: '8px 0', borderRadius: 10 }}
            >
              <div
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onOpenProfile?.();
                }}
                style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1, cursor: 'pointer' }}
                title="Click to view & edit profile"
              >
                <div className="user-avatar" style={{ width: 34, height: 34, overflow: 'hidden', padding: 0, position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 13 }}>
                  {profilePhoto ? (
                    <img src={profilePhoto} alt={user?.name || 'Profile'} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} />
                  ) : (
                    getInitials(user?.name)
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {user?.name || 'User'}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                    <span style={{
                      fontSize: 8.5,
                      fontWeight: 800,
                      padding: '1px 5px',
                      borderRadius: 4,
                      letterSpacing: '0.04em',
                      background: user?.subscriptionTier === 'ENTERPRISE' ? 'rgba(168, 85, 247, 0.15)' : user?.subscriptionTier === 'PRO' ? 'rgba(59, 130, 246, 0.15)' : 'rgba(100, 116, 139, 0.15)',
                      color: user?.subscriptionTier === 'ENTERPRISE' ? '#C084FC' : user?.subscriptionTier === 'PRO' ? '#60A5FA' : '#94A3B8',
                      border: `1px solid ${user?.subscriptionTier === 'ENTERPRISE' ? 'rgba(168, 85, 247, 0.3)' : user?.subscriptionTier === 'PRO' ? 'rgba(59, 130, 246, 0.3)' : 'rgba(100, 116, 139, 0.25)'}`
                    }}>
                      {user?.subscriptionTier || 'FREE'}
                    </span>
                    <span style={{ fontSize: 10, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {user?.email || 'user@fintrack.app'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Instant Logout Option directly accessible at top of drawer */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMobileMenuOpen(false);
                  logout();
                }}
                style={{
                  background: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  color: '#EF4444',
                  borderRadius: 6,
                  padding: '4px 8px',
                  fontSize: 10.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  flexShrink: 0
                }}
                title="Log Out Account"
              >
                <LogOut size={12} />
                <span>Exit</span>
              </button>
            </div>

            {/* Mobile Nav Links (Compact, Fits without scrolling) */}
            <div className="mobile-drawer-links" style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 4 }}>
              {isAdmin && (
                <button
                  type="button"
                  className={`mobile-drawer-link ${activeTab === 'Admin' ? 'active' : ''}`}
                  onClick={() => {
                    onTabChange(activeTab === 'Admin' ? 'Dashboard' : 'Admin');
                    setIsMobileMenuOpen(false);
                  }}
                  style={{
                    color: '#C084FC',
                    background: activeTab === 'Admin' ? 'rgba(124, 58, 237, 0.2)' : 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '8px 12px',
                    borderRadius: 8,
                    border: 'none',
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: 'pointer'
                  }}
                >
                  <ShieldCheck size={16} />
                  <span>Super Admin Portal</span>
                </button>
              )}

              {visibleTabs.map(tab => {
                const Icon = TAB_ICONS[tab] || LayoutDashboard;
                return (
                  <button
                    key={tab}
                    type="button"
                    className={`mobile-drawer-link ${isTabActive(tab) ? 'active' : ''}`}
                    onClick={() => {
                      onTabChange(tab);
                      setIsMobileMenuOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 12px',
                      borderRadius: 8,
                      border: isTabActive(tab) ? '1px solid rgba(59, 130, 246, 0.4)' : '1px solid transparent',
                      color: isTabActive(tab) ? '#60A5FA' : 'var(--text-primary)',
                      background: isTabActive(tab) ? 'rgba(59, 130, 246, 0.15)' : 'transparent',
                      fontWeight: isTabActive(tab) ? 700 : 600,
                      fontSize: 13,
                      cursor: 'pointer'
                    }}
                  >
                    <Icon size={16} />
                    <span>{tab}</span>
                  </button>
                );
              })}
            </div>

            <div className="mobile-drawer-footer">
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  logout();
                }}
                className="mobile-drawer-logout-btn"
                title="Sign out of FinTrack"
              >
                <div style={{
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  background: 'rgba(239, 68, 68, 0.25)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#EF4444'
                }}>
                  <LogOut size={15} />
                </div>
                <span>Log Out Account</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </header>
  );
};
