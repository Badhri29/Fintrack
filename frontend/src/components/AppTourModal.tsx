import React, { useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  ChevronRight,
  ChevronLeft,
  X,
  CheckCircle2,
  Lock,
  Compass,
  LayoutDashboard,
  PiggyBank,
  Calendar,
  CreditCard,
  Landmark,
  Coins,
  Users,
  Settings,
} from 'lucide-react';
import type { User } from '../context/AuthContext';

export interface TourStep {
  id: string;
  tab: string;
  title: string;
  subtitle: string;
  description: string;
  highlights: string[];
  icon: React.FC<{ size?: number }>;
  isAvailable: (user: User) => boolean;
  lockedReason?: string;
}

const ALL_TOUR_STEPS: TourStep[] = [
  {
    id: 'dashboard',
    tab: 'Dashboard',
    title: 'Financial Dashboard',
    subtitle: 'Your complete money snapshot at a glance',
    description:
      'Monitor your real-time income, expenses, savings rate, net worth, and upcoming dues from a single command center.',
    highlights: [
      'Filter analytics by year or multiple months simultaneously.',
      'Track cashflow trends, top spending categories, and savings goals.',
      'Use quick actions to record new transactions in seconds.',
    ],
    icon: LayoutDashboard,
    isAvailable: (u) => u.canAccessDashboard !== false,
    lockedReason: 'Dashboard access is currently restricted for your account.',
  },
  {
    id: 'budget',
    tab: 'Budget & Transactions',
    title: 'Budget & Transactions',
    subtitle: 'Plan monthly limits & log every rupee',
    description:
      'Set category-wise monthly budgets and record Income, Expenses, or Savings with smart payment mode selection.',
    highlights: [
      'Choose main payment mode (UPI, Cash, Bank Transfer, Credit Card) and then pick your exact UPI app, bank account, or card.',
      'Compare planned vs. actual spending in real time.',
      'Search, filter, edit, or export your full transaction ledger.',
    ],
    icon: PiggyBank,
    isAvailable: () => true,
  },
  {
    id: 'calendar',
    tab: 'Calendar',
    title: 'Financial Calendar',
    subtitle: 'Visualize daily cashflow & upcoming dues',
    description:
      'See transactions, credit card bills, loan EMIs, and expected budget items mapped onto an interactive calendar.',
    highlights: [
      'Click any date to inspect transactions, dues, and pending expected items.',
      'Click and drag across dates to view multi-day cashflow totals.',
      'Completed expected transactions automatically clear from the pending list.',
    ],
    icon: Calendar,
    isAvailable: () => true,
  },
  {
    id: 'credit_cards',
    tab: 'Credit Cards',
    title: 'Credit Cards & Statements',
    subtitle: 'Track limits, utilization, and card bills',
    description:
      'Manage your credit cards, monitor utilization %, share or print card details securely, and keep available balances accurate.',
    highlights: [
      'Manually update any card’s Available Balance—future Credit Card spends and bill payments auto-adjust it.',
      'Use the Share / Print button on any card to copy, share, or print payment details.',
      'Record card spends and pay bills with automatic balance and EMI syncing.',
    ],
    icon: CreditCard,
    isAvailable: () => true,
  },
  {
    id: 'accounts',
    tab: 'Accounts',
    title: 'Bank Accounts & Cash Wallet',
    subtitle: 'Real-time balances across banks & cash',
    description:
      'Keep track of all your bank accounts, linked debit cards, and physical cash in hand.',
    highlights: [
      'Balances automatically update when you record Bank Transfer, UPI, or Cash transactions.',
      'Mark a primary account for default transactions and net worth tracking.',
    ],
    icon: Landmark,
    isAvailable: () => true,
  },
  {
    id: 'loans',
    tab: 'Loans & EMI',
    title: 'Loans & EMI Tracker (PRO)',
    subtitle: 'Amortization schedules, net worth & borrower tracking',
    description:
      'Track personal, home, auto, or third-party loans with full EMI schedules, filters, and partial borrower repayment tracking.',
    highlights: [
      'Filter loans by title, lender, due date, or Net Worth inclusion.',
      'Track both Bank EMI paid status and Borrower receipt status (Full or Partial amount received).',
      'Toggle whether each loan counts toward your Net Worth.',
    ],
    icon: Coins,
    isAvailable: (u) => (u.subscriptionTier || 'FREE').toUpperCase() !== 'FREE',
    lockedReason: 'Requires PRO or ENTERPRISE subscription.',
  },
  {
    id: 'access',
    tab: 'Access',
    title: 'Workspace & Family Access',
    subtitle: 'Collaborate safely with role-based permissions',
    description:
      'Invite family members or partners to view or manage your FinTrack workspace with granular permissions.',
    highlights: [
      'Grant View-Only or Can-Edit permissions per member.',
      'Revoke or update member access at any time.',
    ],
    icon: Users,
    isAvailable: (u) => !(u.isMember || u.parentUserId),
  },
  {
    id: 'settings',
    tab: 'Settings',
    title: 'Settings & Subscription',
    subtitle: 'Customize currency, theme & plan upgrades',
    description:
      'Personalize your currency, light/dark theme, default payment mode, and manage your subscription plan.',
    highlights: [
      'Upgrade from FREE to PRO or ENTERPRISE to unlock Loans & EMI and higher card limits.',
      'Replay this guided tour anytime from the top navigation bar.',
    ],
    icon: Settings,
    isAvailable: (u) => !(u.isMember || u.parentUserId),
  },
];

interface AppTourModalProps {
  user: User;
  onTabChange: (tab: string) => void;
  forceOpen: boolean;
  onCloseForceOpen: () => void;
}

const getTourStorageKey = (email: string) => `fintrack_tour_completed_steps_${email.toLowerCase()}`;
const getTourDismissedKey = (email: string) => `fintrack_tour_dismissed_${email.toLowerCase()}`;

export const AppTourModal: React.FC<AppTourModalProps> = ({
  user,
  onTabChange,
  forceOpen,
  onCloseForceOpen,
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [tourMode, setTourMode] = useState<'full' | 'upgrade'>('full');
  const [stepsToShow, setStepsToShow] = useState<TourStep[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(0);

  const availableSteps = useMemo(
    () => ALL_TOUR_STEPS.filter((step) => step.isAvailable(user)),
    [user]
  );

  const lockedSteps = useMemo(
    () => ALL_TOUR_STEPS.filter((step) => !step.isAvailable(user) && step.lockedReason),
    [user]
  );

  // Detect new user OR newly unlocked subscription features
  useEffect(() => {
    if (!user?.email) return;

    const completedRaw = localStorage.getItem(getTourStorageKey(user.email));
    const dismissed = localStorage.getItem(getTourDismissedKey(user.email)) === 'true';

    if (!completedRaw) {
      if (!dismissed && availableSteps.length > 0) {
        setTourMode('full');
        setStepsToShow(availableSteps);
        setCurrentIdx(0);
        setIsOpen(true);
      }
      return;
    }

    try {
      const completedIds: string[] = JSON.parse(completedRaw);
      if (Array.isArray(completedIds) && completedIds.length > 0) {
        const newlyUnlocked = availableSteps.filter((s) => !completedIds.includes(s.id));
        if (newlyUnlocked.length > 0) {
          setTourMode('upgrade');
          setStepsToShow(newlyUnlocked);
          setCurrentIdx(0);
          setIsOpen(true);
        }
      }
    } catch {
      // Ignore malformed storage
    }
  }, [user?.email, user?.subscriptionTier, user?.canAccessDashboard, availableSteps]);

  // Handle manual "Take Tour" trigger
  useEffect(() => {
    if (forceOpen && availableSteps.length > 0) {
      setTourMode('full');
      setStepsToShow(availableSteps);
      setCurrentIdx(0);
      setIsOpen(true);
    }
  }, [forceOpen, availableSteps]);

  // Navigate to the current step's tab so the user sees the real view
  useEffect(() => {
    if (isOpen && stepsToShow[currentIdx]) {
      onTabChange(stepsToShow[currentIdx].tab);
    }
  }, [isOpen, currentIdx, stepsToShow, onTabChange]);

  if (!isOpen || stepsToShow.length === 0) return null;

  const step = stepsToShow[currentIdx];
  const StepIcon = step.icon;
  const isFirst = currentIdx === 0;
  const isLast = currentIdx === stepsToShow.length - 1;
  const progressPct = Math.round(((currentIdx + 1) / stepsToShow.length) * 100);

  const markStepsCompleted = (stepIds: string[]) => {
    if (!user?.email) return;
    try {
      const existingRaw = localStorage.getItem(getTourStorageKey(user.email));
      const existing: string[] = existingRaw ? JSON.parse(existingRaw) : [];
      const merged = Array.from(new Set([...(Array.isArray(existing) ? existing : []), ...stepIds]));
      localStorage.setItem(getTourStorageKey(user.email), JSON.stringify(merged));
    } catch {
      localStorage.setItem(getTourStorageKey(user.email), JSON.stringify(stepIds));
    }
  };

  const handleClose = (markAllAvailableDone: boolean) => {
    if (markAllAvailableDone) {
      markStepsCompleted(availableSteps.map((s) => s.id));
    } else if (user?.email) {
      localStorage.setItem(getTourDismissedKey(user.email), 'true');
      // Still record any steps already viewed or available on upgrade so it doesn't loop
      if (tourMode === 'upgrade') {
        markStepsCompleted(stepsToShow.map((s) => s.id));
      }
    }
    setIsOpen(false);
    if (forceOpen) onCloseForceOpen();
  };

  const handleNext = () => {
    markStepsCompleted([step.id]);
    if (isLast) {
      handleClose(true);
    } else {
      setCurrentIdx((prev) => prev + 1);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1400,
        background: 'rgba(2, 6, 23, 0.62)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        padding: 20,
      }}
      onClick={() => handleClose(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 560,
          background: 'var(--bg-card)',
          border: '1px solid rgba(99, 102, 241, 0.35)',
          borderRadius: 18,
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.55)',
          padding: 22,
          marginBottom: 16,
          color: 'var(--text-primary)',
        }}
      >
        {/* Top Bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11,
                fontWeight: 800,
                padding: '4px 10px',
                borderRadius: 999,
                background: tourMode === 'upgrade' ? 'rgba(16, 185, 129, 0.16)' : 'rgba(99, 102, 241, 0.16)',
                color: tourMode === 'upgrade' ? '#10B981' : '#818CF8',
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
              }}
            >
              {tourMode === 'upgrade' ? <Sparkles size={12} /> : <Compass size={12} />}
              <span>{tourMode === 'upgrade' ? 'New Unlocked Feature Tour' : 'FinTrack Guided Tour'}</span>
            </span>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
              Step {currentIdx + 1} of {stepsToShow.length}
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleClose(false)}
            title="Skip Tour"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              padding: 4,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Progress Bar */}
        <div
          style={{
            height: 4,
            width: '100%',
            background: 'rgba(148, 163, 184, 0.18)',
            borderRadius: 999,
            overflow: 'hidden',
            marginBottom: 16,
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${progressPct}%`,
              background: 'linear-gradient(90deg, #6366F1 0%, #10B981 100%)',
              transition: 'width 0.25s ease',
            }}
          />
        </div>

        {/* Step Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.22) 0%, rgba(59, 130, 246, 0.18) 100%)',
              border: '1px solid rgba(99, 102, 241, 0.3)',
              color: '#818CF8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <StepIcon size={22} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: 'var(--text-primary)' }}>{step.title}</h3>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>{step.subtitle}</div>
          </div>
        </div>

        {/* Description & Highlights */}
        <p style={{ fontSize: 13.5, lineHeight: 1.55, color: 'var(--text-secondary)', margin: '0 0 12px' }}>
          {step.description}
        </p>

        <div
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            borderRadius: 12,
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            marginBottom: lockedSteps.length > 0 ? 12 : 16,
          }}
        >
          {step.highlights.map((item, idx) => (
            <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5, color: 'var(--text-primary)' }}>
              <CheckCircle2 size={15} style={{ color: '#10B981', flexShrink: 0, marginTop: 2 }} />
              <span>{item}</span>
            </div>
          ))}
        </div>

        {/* Subscription-locked notice */}
        {lockedSteps.length > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 12px',
              borderRadius: 10,
              background: 'rgba(245, 158, 11, 0.1)',
              border: '1px solid rgba(245, 158, 11, 0.25)',
              fontSize: 11.5,
              color: '#FBBF24',
              marginBottom: 16,
            }}
          >
            <Lock size={14} style={{ flexShrink: 0 }} />
            <span>
              Touring your <strong>{user.subscriptionTier || 'FREE'}</strong> plan features. Locked modules (
              {lockedSteps.map((s) => s.tab).join(', ')}) will automatically get a tour when you upgrade!
            </span>
          </div>
        )}

        {/* Footer Controls */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            onClick={() => handleClose(false)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
              padding: '6px 8px',
            }}
          >
            Skip Tour
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {!isFirst && (
              <button
                type="button"
                onClick={() => setCurrentIdx((prev) => prev - 1)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '8px 14px',
                  borderRadius: 10,
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <ChevronLeft size={15} />
                <span>Back</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleNext}
              className="btn-primary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '8px 18px',
                borderRadius: 10,
                fontSize: 12.5,
                fontWeight: 700,
              }}
            >
              <span>{isLast ? 'Finish Tour' : 'Next'}</span>
              {!isLast && <ChevronRight size={15} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
