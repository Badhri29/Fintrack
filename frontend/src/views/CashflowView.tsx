import React, { useState, useEffect, useMemo } from 'react';
import {
  Activity,
  Wallet,
  Landmark,
  Banknote,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  RotateCcw,
  Eye,
  EyeOff,
  Sliders,
  Edit3
} from 'lucide-react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import api from '../services/api';
import { currencyService } from '../services/currencyService';
import { bankAccountService, type BankAccountModel, type CashWalletModel } from '../services/bankAccountService';
import { cardService, type CardModel } from '../services/cardService';
import { loanService, type LoanModel, calculateLoanEMIs, generateEmiSchedule } from '../services/loanService';
import {
  getPlannedTransactionsForMonth,
  computeDuesForMonth,
  type PrecomputedLoanSchedule,
  type DueItem
} from './CalendarView';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler
);

interface CustomCashflowItem {
  id: string;
  day: number;
  title: string;
  amount: number;
  flow: 'inflow' | 'outflow';
  paymentMethod?: 'liquid' | 'credit_card';
  cardId?: string;
  cardName?: string;
  notes?: string;
}

interface TimelineEvent {
  id: string;
  day: number;
  dateLabel: string;
  title: string;
  subtitle: string;
  flow: 'inflow' | 'outflow';
  amount: number;
  source: 'card' | 'loan' | 'planned_income' | 'planned_expense' | 'borrower_reimbursement' | 'custom';
  isOverdue?: boolean;
  excluded: boolean;
  breakdown?: { id?: string; label: string; amount: number; sublabel?: string }[];
}

interface SimulatedStep extends TimelineEvent {
  balanceBefore: number;
  balanceAfter: number;
  isShortfall: boolean;
  justRecovered: boolean;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

const ordinal = (d: number): string => {
  const mod100 = d % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${d}th`;
  switch (d % 10) {
    case 1: return `${d}st`;
    case 2: return `${d}nd`;
    case 3: return `${d}rd`;
    default: return `${d}th`;
  }
};

export const CashflowView: React.FC = () => {
  const { user } = useAuth();
  const { effectiveTheme } = useTheme();
  const isLight = effectiveTheme === 'light';

  const [isMobileView, setIsMobileView] = useState<boolean>(() => typeof window !== 'undefined' && window.innerWidth <= 768);
  const horizonTouchStartX = React.useRef<number | null>(null);

  useEffect(() => {
    const onResize = () => setIsMobileView(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const isViewOnly = Boolean(user?.isReadOnly || (user?.isMember && user?.memberPermission === 'VIEW_ONLY'));

  const now = new Date();
  const todayYear = now.getFullYear();
  const todayMonth = now.getMonth();
  const todayDay = now.getDate();

  const [viewYear, setViewYear] = useState<number>(todayYear);
  const [viewMonth, setViewMonth] = useState<number>(todayMonth);
  const [startFromToday, setStartFromToday] = useState<boolean>(true);
  const [onlyMyLoans, setOnlyMyLoans] = useState<boolean>(true);
  const [includePlannedItems, setIncludePlannedItems] = useState<boolean>(true);
  const [currencyTick, setCurrencyTick] = useState<number>(0);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  // Live financial data states
  const [accounts, setAccounts] = useState<BankAccountModel[]>(() => bankAccountService.getActiveAccounts(user?.email));
  const [cashWallet, setCashWallet] = useState<CashWalletModel>(() => bankAccountService.getCashBalance(user?.email));
  const [cards, setCards] = useState<CardModel[]>(() => cardService.getCards(user?.email));
  const [loans, setLoans] = useState<LoanModel[]>(() => loanService.getLoans(user?.email));
  const [transactions, setTransactions] = useState<any[]>(() => {
    try {
      const raw = localStorage.getItem(`fintrack_cached_transactions_${user?.email || 'guest'}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  const [apiCategories, setApiCategories] = useState<any[]>(() => {
    try {
      const raw = localStorage.getItem(`fintrack_cached_categories_${user?.email || 'guest'}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  const [apiSubcategories, setApiSubcategories] = useState<any[]>(() => {
    try {
      const raw = localStorage.getItem(`fintrack_cached_subcategories_${user?.email || 'guest'}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  // What-if starting balance override (null = use live liquid balance)
  const [customOpeningInput, setCustomOpeningInput] = useState<string>('');
  const [isEditingOpening, setIsEditingOpening] = useState<boolean>(false);
  const [openingOverride, setOpeningOverride] = useState<number | null>(null);

  // Temporary What-If event exclusions (does NOT mutate real user data)
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set());
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);

  // Custom Cashflow Items persisted per user + month
  const customStorageKey = `fintrack_cashflow_custom_${user?.email || 'guest'}_${viewYear}_${viewMonth}`;
  const [customItems, setCustomItems] = useState<CustomCashflowItem[]>([]);
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [newDay, setNewDay] = useState<string>(String(Math.min(todayDay, 28)));
  const [newTitle, setNewTitle] = useState<string>('');
  const [newAmount, setNewAmount] = useState<string>('');
  const [newFlow, setNewFlow] = useState<'inflow' | 'outflow'>('outflow');
  const [newPaymentMethod, setNewPaymentMethod] = useState<'liquid' | 'credit_card'>('liquid');
  const [newCardId, setNewCardId] = useState<string>('');
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(customStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        setCustomItems(Array.isArray(parsed) ? parsed : []);
      } else {
        setCustomItems([]);
      }
    } catch {
      setCustomItems([]);
    }
    setExcludedIds(new Set());
  }, [customStorageKey]);

  const saveCustomItems = (items: CustomCashflowItem[]) => {
    setCustomItems(items);
    try {
      localStorage.setItem(customStorageKey, JSON.stringify(items));
    } catch {}
  };

  useEffect(() => {
    const onCur = () => setCurrencyTick(t => t + 1);
    const onLocalSync = () => {
      setAccounts(bankAccountService.getActiveAccounts(user?.email));
      setCashWallet(bankAccountService.getCashBalance(user?.email));
      setCards(cardService.getCards(user?.email));
      setLoans(loanService.getLoans(user?.email));
    };
    const onTxOrBudgetChange = () => {
      onLocalSync();
      setRefreshTick(t => t + 1);
    };
    window.addEventListener('fintrack-currency-change', onCur);
    window.addEventListener('fintrack-currency-rates-updated', onCur);
    window.addEventListener('fintrack-accounts-updated', onLocalSync);
    window.addEventListener('fintrack-cash-updated', onLocalSync);
    window.addEventListener('fintrack-cards-changed', onLocalSync);
    window.addEventListener('fintrack-loans-changed', onLocalSync);
    window.addEventListener('fintrack-transactions-changed', onTxOrBudgetChange);
    window.addEventListener('fintrack-budget-changed', onTxOrBudgetChange);
    return () => {
      window.removeEventListener('fintrack-currency-change', onCur);
      window.removeEventListener('fintrack-currency-rates-updated', onCur);
      window.removeEventListener('fintrack-accounts-updated', onLocalSync);
      window.removeEventListener('fintrack-cash-updated', onLocalSync);
      window.removeEventListener('fintrack-cards-changed', onLocalSync);
      window.removeEventListener('fintrack-loans-changed', onLocalSync);
      window.removeEventListener('fintrack-transactions-changed', onTxOrBudgetChange);
      window.removeEventListener('fintrack-budget-changed', onTxOrBudgetChange);
    };
  }, [user?.email]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const loadAll = async () => {
      try {
        const [txRes, catRes, subRes, fetchedAccs, fetchedCash, fetchedCards, fetchedLoans] = await Promise.all([
          api.get('/transactions').catch(() => null),
          api.get('/categories').catch(() => null),
          api.get('/subcategories').catch(() => null),
          bankAccountService.fetchAccountsFromServer(user.email).catch(() => bankAccountService.getActiveAccounts(user.email)),
          bankAccountService.fetchCashBalanceFromServer(user.email).catch(() => bankAccountService.getCashBalance(user.email)),
          cardService.fetchCardsFromServer(user.email).catch(() => cardService.getCards(user.email)),
          loanService.fetchLoansFromServer(user.email).catch(() => loanService.getLoans(user.email))
        ]);
        if (cancelled) return;
        if (txRes?.data?.success && Array.isArray(txRes.data.data)) {
          setTransactions(txRes.data.data);
          try { localStorage.setItem(`fintrack_cached_transactions_${user.email || 'guest'}`, JSON.stringify(txRes.data.data)); } catch {}
        }
        if (catRes?.data?.success && Array.isArray(catRes.data.data)) {
          setApiCategories(catRes.data.data);
          try { localStorage.setItem(`fintrack_cached_categories_${user.email || 'guest'}`, JSON.stringify(catRes.data.data)); } catch {}
        }
        if (subRes?.data?.success && Array.isArray(subRes.data.data)) {
          setApiSubcategories(subRes.data.data);
          try { localStorage.setItem(`fintrack_cached_subcategories_${user.email || 'guest'}`, JSON.stringify(subRes.data.data)); } catch {}
        }
        if (Array.isArray(fetchedAccs)) setAccounts(fetchedAccs.filter(a => !a.isFrozen));
        if (fetchedCash) setCashWallet(fetchedCash);
        if (Array.isArray(fetchedCards)) setCards(fetchedCards);
        if (Array.isArray(fetchedLoans)) setLoans(fetchedLoans);
      } catch {
      }
    };
    loadAll();
    return () => { cancelled = true; };
  }, [user?.email, refreshTick]);

  // Calculate live liquid funds (Bank accounts + Cash in hand)
  const totalBankBalance = useMemo(
    () => accounts.reduce((sum, a) => sum + (Number(a.balance) || 0), 0),
    [accounts]
  );
  const cashInHand = useMemo(() => (cashWallet?.isFrozen ? 0 : (Number(cashWallet?.balance) || 0)), [cashWallet]);
  const liveLiquidBalance = Math.round((totalBankBalance + cashInHand) * 100) / 100;
  const effectiveOpeningBalance = openingOverride !== null ? openingOverride : liveLiquidBalance;

  const isViewingCurrentMonth = viewYear === todayYear && viewMonth === todayMonth;
  const daysInViewMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  // First day of simulation window
  const simStartDay = isViewingCurrentMonth && startFromToday ? todayDay : 1;

  const readCustomItemsForMonth = (yr: number, mo: number): CustomCashflowItem[] => {
    if (yr === viewYear && mo === viewMonth) return customItems;
    try {
      const raw = localStorage.getItem(`fintrack_cashflow_custom_${user?.email || 'guest'}_${yr}_${mo}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  };

  // Precompute loan schedules for dues
  const precomputedLoanSchedules = useMemo<PrecomputedLoanSchedule[]>(() => {
    return loans
      .filter(loan => {
        if (loan.status === 'closed') return false;
        if (loan.repaymentSource === 'credit_card') return false;
        if (onlyMyLoans && (loan.isForSomeoneElse || loan.includeInNetWorth === false)) return false;
        return true;
      })
      .map(loan => {
        const dueDay = Number(loan.dueDay) || 5;
        const metrics = calculateLoanEMIs(loan);
        const schedule = generateEmiSchedule(loan, metrics);
        const scheduleMap = new Map<string, { emiAmount: number; index: number; status: string }>();
        schedule.forEach(s => {
          scheduleMap.set(`${s.year}-${s.month}`, {
            emiAmount: s.emiAmount,
            index: s.index,
            status: s.status
          });
        });
        return { loan, dueDay, scheduleMap };
      });
  }, [loans, onlyMyLoans]);

  const allLinkedCardLoanSchedules = useMemo<PrecomputedLoanSchedule[]>(() => {
    return loans
      .filter(loan => {
        if (loan.status === 'closed' || loan.repaymentSource !== 'credit_card') return false;
        if (onlyMyLoans && (loan.isForSomeoneElse || loan.includeInNetWorth === false)) return false;
        return true;
      })
      .map(loan => {
        const dueDay = Number(loan.dueDay) || 5;
        const metrics = calculateLoanEMIs(loan);
        const schedule = generateEmiSchedule(loan, metrics);
        const scheduleMap = new Map<string, { emiAmount: number; index: number; status: string }>();
        schedule.forEach(s => {
          scheduleMap.set(`${s.year}-${s.month}`, {
            emiAmount: s.emiAmount,
            index: s.index,
            status: s.status
          });
        });
        return { loan, dueDay, scheduleMap };
      });
  }, [loans, onlyMyLoans]);

  const manualOutstandingMap = useMemo<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(`fintrack_card_manual_outstanding_${user?.email || ''}`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }, [user?.email, cards, refreshTick]);

  const getCardDuePeriodForTx = (txYear: number, txMonth: number, txDay: number, card: CardModel) => {
    const billingDay = Number(card.billingDay) || 1;
    const dueDay = Number(card.dueDay) || 5;
    const stmtDate = txDay <= billingDay
      ? new Date(txYear, txMonth, billingDay)
      : new Date(txYear, txMonth + 1, billingDay);
    const dueMonthOffset = dueDay < billingDay ? 1 : 0;
    const dueDate = new Date(stmtDate.getFullYear(), stmtDate.getMonth() + dueMonthOffset, dueDay);
    return {
      dueYear: dueDate.getFullYear(),
      dueMonth: dueDate.getMonth(),
      dueDay
    };
  };

  // Build chronological cashflow events for ANY (yr, mo) so months can chain continuously
  const buildEventsForMonth = (yr: number, mo: number, excludedSet: Set<string>): TimelineEvent[] => {
    const events: TimelineEvent[] = [];
    const isCurMo = yr === todayYear && mo === todayMonth;
    const daysInMo = new Date(yr, mo + 1, 0).getDate();

    // 1. Credit Card Bills & Loan EMIs from Calendar logic
    const duesMap = computeDuesForMonth(
      yr,
      mo,
      cards,
      precomputedLoanSchedules,
      allLinkedCardLoanSchedules,
      transactions,
      manualOutstandingMap,
      todayYear,
      todayMonth,
      todayDay
    );

    const cardDueEventsByCardId = new Map<string, TimelineEvent>();

    Object.entries(duesMap).forEach(([dayStr, dayList]) => {
      const dNum = Number(dayStr);
      dayList.forEach((due: DueItem) => {
        if (due.isPaid || due.amount <= 0) return;
        const effectiveDay = (isCurMo && startFromToday && dNum < todayDay)
          ? todayDay
          : Math.min(daysInMo, Math.max(1, dNum));

        const evt: TimelineEvent = {
          id: due.id,
          day: effectiveDay,
          dateLabel: `${String(effectiveDay).padStart(2, '0')} ${MONTH_SHORT[mo]}`,
          title: due.name,
          subtitle: due.isOverdue && effectiveDay === todayDay && dNum < todayDay
            ? `Overdue from ${ordinal(dNum)} • ${due.subtext}`
            : due.subtext,
          flow: 'outflow',
          amount: Math.round(due.amount * 100) / 100,
          source: due.type === 'card' ? 'card' : 'loan',
          isOverdue: due.isOverdue,
          excluded: excludedSet.has(due.id),
          breakdown: due.breakdown?.map(b => ({
            id: b.id,
            label: b.label,
            amount: b.amount,
            sublabel: b.sublabel
          }))
        };
        events.push(evt);
        if (due.type === 'card' && due.cardId) {
          cardDueEventsByCardId.set(due.cardId, evt);
        }
      });
    });

    // 1b. Borrower Reimbursements for 'Not My Loan' (only when My Loans Only is OFF — credit appears right above the debit)
    const fmtYmd = (y: number, m: number, d: number) =>
      `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

    if (!onlyMyLoans) {
      const emittedBorrowerCcKeys = new Set<string>();

      // First: match directly against card bill breakdown items (emi-<loanId>-<index>)
      // so any Not-My-Loan EMI included in a card bill ALWAYS gets its Borrower Inflow credit
      // right before the card bill debit, regardless of how the card was linked.
      cardDueEventsByCardId.forEach((cardDueEvt) => {
        if (!cardDueEvt.breakdown || cardDueEvt.breakdown.length === 0) return;
        cardDueEvt.breakdown.forEach((b) => {
          if (!b.id || !b.id.startsWith('emi-')) return;
          const lastDash = b.id.lastIndexOf('-');
          if (lastDash <= 4) return;
          const loanId = b.id.slice(4, lastDash);
          const emiIdx = Number(b.id.slice(lastDash + 1));
          if (!loanId || Number.isNaN(emiIdx)) return;

          const entry = allLinkedCardLoanSchedules.find(s => s.loan.id === loanId);
          if (!entry) return;
          const { loan } = entry;
          const isProxy = Boolean(loan.isForSomeoneElse || loan.includeInNetWorth === false);
          if (!isProxy) return;

          const key = `${loan.id}-${emiIdx}`;
          if (emittedBorrowerCcKeys.has(key)) return;

          const alreadyReceived = Array.isArray(loan.receivedScheduleIndices) && loan.receivedScheduleIndices.includes(emiIdx);
          if (alreadyReceived) return;

          const partialRec = Number(loan.partialReceivedMap?.[emiIdx]) || 0;
          const netExpected = Math.round(Math.max(0, b.amount - partialRec) * 100) / 100;
          if (netExpected <= 0) return;

          emittedBorrowerCcKeys.add(key);
          const reimburseDay = cardDueEvt.day;
          const borrowerLabel = (loan.borrowerName && loan.borrowerName.trim()) ? loan.borrowerName.trim() : loan.name;
          const evtId = `borrower-cc-${loan.id}-${yr}-${mo}-${emiIdx}`;
          events.push({
            id: evtId,
            day: reimburseDay,
            dateLabel: `${String(reimburseDay).padStart(2, '0')} ${MONTH_SHORT[mo]}`,
            title: borrowerLabel,
            subtitle: `Credit for ${loan.name} → ${cardDueEvt.title} bill`,
            flow: 'inflow',
            amount: netExpected,
            source: 'borrower_reimbursement',
            excluded: excludedSet.has(evtId)
          });
        });
      });

      allLinkedCardLoanSchedules.forEach(({ loan, dueDay: loanDueDay, scheduleMap }) => {
        const isProxy = Boolean(loan.isForSomeoneElse || loan.includeInNetWorth === false);
        if (!isProxy) return;

        const linkedCard = cards.find(c => {
          const cleanCardName = c.name.toLowerCase().trim();
          const cleanLinkedName = (loan.linkedCardName || '').toLowerCase().trim();
          const cleanLender = (loan.lender || '').toLowerCase().trim();
          return (
            (loan.linkedCardId && c.id === loan.linkedCardId) ||
            (cleanLinkedName && (cleanCardName === cleanLinkedName || cleanCardName.includes(cleanLinkedName) || cleanLinkedName.includes(cleanCardName))) ||
            (cleanLender && (cleanCardName.includes(cleanLender) || cleanLender.includes(cleanCardName)))
          );
        });
        if (!linkedCard) return;

        const cardDueEvt = cardDueEventsByCardId.get(linkedCard.id);
        if (!cardDueEvt) return; // Card bill already paid or ₹0

        const cBillingDay = Number(linkedCard.billingDay) || 1;
        const cDueDay = Number(linkedCard.dueDay) || 5;
        const stmtOffset = cDueDay < cBillingDay ? -1 : 0;
        const stmtEnd = new Date(yr, mo + stmtOffset, cBillingDay);
        const stmtStart = new Date(stmtEnd.getFullYear(), stmtEnd.getMonth() - 1, cBillingDay);
        const cycleStartYmd = fmtYmd(stmtStart.getFullYear(), stmtStart.getMonth(), stmtStart.getDate());
        const cycleEndYmd = fmtYmd(stmtEnd.getFullYear(), stmtEnd.getMonth(), stmtEnd.getDate());

        scheduleMap.forEach((item, ymKey) => {
          if (item.emiAmount <= 0) return;
          const key = `${loan.id}-${item.index}`;
          if (emittedBorrowerCcKeys.has(key)) return;

          const [ey, em] = ymKey.split('-').map(Number);
          const emiDateYmd = fmtYmd(ey, em, loanDueDay);
          if (emiDateYmd <= cycleStartYmd || emiDateYmd > cycleEndYmd) return;

          const alreadyReceived = Array.isArray(loan.receivedScheduleIndices) && loan.receivedScheduleIndices.includes(item.index);
          if (alreadyReceived) return;

          const partialRec = Number(loan.partialReceivedMap?.[item.index]) || 0;
          const netExpected = Math.round(Math.max(0, item.emiAmount - partialRec) * 100) / 100;
          if (netExpected <= 0) return;

          emittedBorrowerCcKeys.add(key);
          const reimburseDay = cardDueEvt.day;
          const borrowerLabel = (loan.borrowerName && loan.borrowerName.trim()) ? loan.borrowerName.trim() : loan.name;
          const evtId = `borrower-cc-${loan.id}-${yr}-${mo}-${item.index}`;
          events.push({
            id: evtId,
            day: reimburseDay,
            dateLabel: `${String(reimburseDay).padStart(2, '0')} ${MONTH_SHORT[mo]}`,
            title: borrowerLabel,
            subtitle: `Credit for ${loan.name} → ${linkedCard.name} bill (Due ${ordinal(cDueDay)})`,
            flow: 'inflow',
            amount: netExpected,
            source: 'borrower_reimbursement',
            excluded: excludedSet.has(evtId)
          });
        });
      });

      precomputedLoanSchedules.forEach(({ loan, dueDay: loanDueDay, scheduleMap }) => {
        const isProxy = Boolean(loan.isForSomeoneElse || loan.includeInNetWorth === false);
        if (!isProxy) return;
        const monthItem = scheduleMap.get(`${yr}-${mo}`);
        if (!monthItem || monthItem.status === 'paid' || monthItem.emiAmount <= 0) return;

        const alreadyReceived = Array.isArray(loan.receivedScheduleIndices) && loan.receivedScheduleIndices.includes(monthItem.index);
        if (alreadyReceived) return;

        const partialRec = Number(loan.partialReceivedMap?.[monthItem.index]) || 0;
        const netExpected = Math.round(Math.max(0, monthItem.emiAmount - partialRec) * 100) / 100;
        if (netExpected <= 0) return;

        let reimburseDay = Math.min(daysInMo, Math.max(1, loanDueDay));
        if (isCurMo && startFromToday && reimburseDay < todayDay) {
          reimburseDay = todayDay;
        }

        const borrowerLabel = (loan.borrowerName && loan.borrowerName.trim()) ? loan.borrowerName.trim() : loan.name;
        const evtId = `borrower-loan-${loan.id}-${yr}-${mo}-${monthItem.index}`;
        events.push({
          id: evtId,
          day: reimburseDay,
          dateLabel: `${String(reimburseDay).padStart(2, '0')} ${MONTH_SHORT[mo]}`,
          title: borrowerLabel,
          subtitle: `Credit for ${loan.name} (EMI Due ${ordinal(loanDueDay)})`,
          flow: 'inflow',
          amount: netExpected,
          source: 'borrower_reimbursement',
          excluded: excludedSet.has(evtId)
        });
      });
    }

    // 2. Planned Inflows & Planned Outflows from Budget Planner
    if (includePlannedItems) {
      const planned = getPlannedTransactionsForMonth(
        yr,
        mo,
        user?.email,
        apiCategories,
        apiSubcategories
      );

      const monthPrefix = `${yr}-${String(mo + 1).padStart(2, '0')}`;
      const actualsInMonth = transactions.filter(t => String(t.date || '').slice(0, 7) === monthPrefix);

      planned.forEach((item, idx) => {
        const clampedDay = Math.min(daysInMo, Math.max(1, item.day || 1));
        if (isCurMo && startFromToday && clampedDay < todayDay) {
          return;
        }

        const pMode = String(item.paymentMode || '').toLowerCase();
        if (item.type !== 'income' && (pMode.includes('credit') || pMode.startsWith('cc_'))) {
          return;
        }

        if (isCurMo && startFromToday) {
          const itemLabel = (item.name || item.category || '').toLowerCase().trim();
          const alreadyLogged = actualsInMonth.some(t => {
            if (t.type !== item.type) return false;
            const tAmt = Number(t.amount) || 0;
            if (Math.abs(tAmt - item.amount) > 1) return false;
            const tText = `${t.description || ''} ${t.category || ''} ${t.subcategory || ''}`.toLowerCase();
            return itemLabel && tText.includes(itemLabel);
          });
          if (alreadyLogged) return;
        }

        const evtId = `plan-${item.id || idx}-${clampedDay}`;
        events.push({
          id: evtId,
          day: clampedDay,
          dateLabel: `${String(clampedDay).padStart(2, '0')} ${MONTH_SHORT[mo]}`,
          title: item.name || item.category,
          subtitle: `${item.category}${item.subcategory && item.subcategory !== item.name ? ` • ${item.subcategory}` : ''}`,
          flow: item.type === 'income' ? 'inflow' : 'outflow',
          amount: Math.round(item.amount * 100) / 100,
          source: item.type === 'income' ? 'planned_income' : 'planned_expense',
          excluded: excludedSet.has(evtId)
        });
      });
    }

    // 3. Custom Cashflow Items added on this page
    const moCustomItems = readCustomItemsForMonth(yr, mo);
    moCustomItems.forEach(c => {
      const clampedDay = Math.min(daysInMo, Math.max(1, Number(c.day) || 1));
      const amt = Math.round((Number(c.amount) || 0) * 100) / 100;
      if (c.paymentMethod === 'credit_card') {
        const matchedCard = cards.find(card => card.id === c.cardId) || cards.find(card => card.name === c.cardName);
        if (c.flow === 'inflow') {
          let dueNote = matchedCard ? `Borrowed via ${matchedCard.name}` : 'Borrowed via Credit Card';
          if (matchedCard) {
            const { dueYear, dueMonth, dueDay } = getCardDuePeriodForTx(yr, mo, clampedDay, matchedCard);
            dueNote = `Borrowed via ${matchedCard.name} • Bills on ${ordinal(dueDay)} ${MONTH_SHORT[dueMonth]} ${dueYear}`;
          }
          events.push({
            id: c.id,
            day: clampedDay,
            dateLabel: `${String(clampedDay).padStart(2, '0')} ${MONTH_SHORT[mo]}`,
            title: c.title,
            subtitle: dueNote,
            flow: 'inflow',
            amount: amt,
            source: 'custom',
            excluded: excludedSet.has(c.id)
          });
        }
        // Note: credit_card outflows do not reduce liquid cash on tx day; they are billed on the card's due date below.
      } else {
        events.push({
          id: c.id,
          day: clampedDay,
          dateLabel: `${String(clampedDay).padStart(2, '0')} ${MONTH_SHORT[mo]}`,
          title: c.title,
          subtitle: c.notes || (c.flow === 'inflow' ? 'Custom Expected Inflow' : 'Custom Planned Outflow'),
          flow: c.flow,
          amount: amt,
          source: 'custom',
          excluded: excludedSet.has(c.id)
        });
      }
    });

    // 4. Inject Credit Card custom borrows/spends from this & prior 2 months into their exact billing-cycle Due Date in (yr, mo)
    for (let back = 0; back <= 2; back++) {
      const srcPeriod = yr * 12 + mo - back;
      const srcY = Math.floor(srcPeriod / 12);
      const srcM = srcPeriod % 12;
      const srcCustom = readCustomItemsForMonth(srcY, srcM);
      srcCustom.forEach(c => {
        if (c.paymentMethod !== 'credit_card') return;
        const matchedCard = cards.find(card => card.id === c.cardId) || cards.find(card => card.name === c.cardName);
        if (!matchedCard) return;
        const srcDay = Math.max(1, Math.min(31, Number(c.day) || 1));
        const { dueYear, dueMonth, dueDay } = getCardDuePeriodForTx(srcY, srcM, srcDay, matchedCard);
        if (dueYear !== yr || dueMonth !== mo) return;

        const amt = Math.round((Number(c.amount) || 0) * 100) / 100;
        if (amt <= 0) return;

        const effectiveDueDay = (isCurMo && startFromToday && dueDay < todayDay)
          ? todayDay
          : Math.min(daysInMo, Math.max(1, dueDay));

        const existingCardEvt = cardDueEventsByCardId.get(matchedCard.id);
        const breakdownEntry = {
          label: `${c.title} (${c.flow === 'inflow' ? 'Card Borrow' : 'Card Spend'})`,
          amount: amt,
          sublabel: `${String(srcDay).padStart(2, '0')} ${MONTH_SHORT[srcM]} ${srcY}`
        };

        if (existingCardEvt) {
          existingCardEvt.amount = Math.round((existingCardEvt.amount + amt) * 100) / 100;
          existingCardEvt.breakdown = [...(existingCardEvt.breakdown || []), breakdownEntry];
        } else {
          const newDueId = `card-planned-due-${matchedCard.id}-${yr}-${mo}`;
          const newDueEvt: TimelineEvent = {
            id: newDueId,
            day: effectiveDueDay,
            dateLabel: `${String(effectiveDueDay).padStart(2, '0')} ${MONTH_SHORT[mo]}`,
            title: matchedCard.name,
            subtitle: `Credit Card Bill (Due ${ordinal(dueDay)})`,
            flow: 'outflow',
            amount: amt,
            source: 'card',
            excluded: excludedSet.has(newDueId),
            breakdown: [breakdownEntry]
          };
          events.push(newDueEvt);
          cardDueEventsByCardId.set(matchedCard.id, newDueEvt);
        }
      });
    }

    return events.sort((a, b) => {
      if (a.day !== b.day) return a.day - b.day;
      if (a.flow !== b.flow) return a.flow === 'inflow' ? -1 : 1;
      return b.amount - a.amount;
    });
  };

  // Pure month simulator (reused for continuous multi-month carry-forward + current view)
  const simulateMonth = (
    yr: number,
    mo: number,
    openingBal: number,
    eventsList: TimelineEvent[],
    startDay: number
  ) => {
    const daysInMo = new Date(yr, mo + 1, 0).getDate();
    let running = openingBal;
    let totalInflows = 0;
    let totalOutflows = 0;
    let lowestBalance = openingBal;
    let lowestBalanceDay = startDay;
    let firstDeficitDay: number | null = null;
    let recoveryDay: number | null = null;

    const steps: SimulatedStep[] = [];
    const dailyEndBalance: Record<number, number> = {};
    const activeEvents = eventsList.filter(e => !e.excluded);
    const activeInflows = activeEvents.filter(e => e.flow === 'inflow' && e.amount > 0);
    const primaryInflow = activeInflows.length > 0
      ? activeInflows.reduce((best, cur) => (cur.amount > best.amount ? cur : best), activeInflows[0])
      : null;

    eventsList.forEach(evt => {
      if (evt.excluded) {
        steps.push({
          ...evt,
          balanceBefore: running,
          balanceAfter: running,
          isShortfall: running < 0,
          justRecovered: false
        });
        return;
      }

      const balanceBefore = Math.round(running * 100) / 100;
      if (evt.flow === 'inflow') {
        totalInflows += evt.amount;
        running += evt.amount;
      } else {
        totalOutflows += evt.amount;
        running -= evt.amount;
      }
      const balanceAfter = Math.round(running * 100) / 100;

      if (balanceAfter < lowestBalance) {
        lowestBalance = balanceAfter;
        lowestBalanceDay = evt.day;
      }
      if (balanceAfter < 0 && firstDeficitDay === null) {
        firstDeficitDay = evt.day;
      }
      const justRecovered = balanceBefore < 0 && balanceAfter >= 0;
      if (justRecovered) {
        recoveryDay = evt.day;
      }

      steps.push({
        ...evt,
        balanceBefore,
        balanceAfter,
        isShortfall: balanceAfter < 0,
        justRecovered
      });
    });

    let idx = 0;
    let chartBal = openingBal;
    for (let d = startDay; d <= daysInMo; d++) {
      while (idx < activeEvents.length && activeEvents[idx].day <= d) {
        const e = activeEvents[idx];
        chartBal += e.flow === 'inflow' ? e.amount : -e.amount;
        idx++;
      }
      dailyEndBalance[d] = Math.round(chartBal * 100) / 100;
    }

    const firstInflowDay = activeInflows.length > 0 ? activeInflows[0].day : null;
    const bridgeInflowDay = primaryInflow ? primaryInflow.day : firstInflowDay;

    let inflowsBeforeOrOnBridge = 0;
    let postIncomeInflows = 0;
    let postIncomeOutflows = 0;

    if (bridgeInflowDay !== null) {
      activeEvents.forEach(e => {
        if (e.day < bridgeInflowDay) {
          if (e.flow === 'inflow') inflowsBeforeOrOnBridge += e.amount;
        } else if (e.day === bridgeInflowDay) {
          if (e.flow === 'inflow') inflowsBeforeOrOnBridge += e.amount;
          else postIncomeOutflows += e.amount;
        } else {
          if (e.flow === 'inflow') postIncomeInflows += e.amount;
          else postIncomeOutflows += e.amount;
        }
      });
    }

    const preIncomeOutflowBeforeBridge = activeEvents
      .filter(e => bridgeInflowDay === null ? e.flow === 'outflow' : (e.day < bridgeInflowDay && e.flow === 'outflow'))
      .reduce((s, e) => s + e.amount, 0);

    const preIncomeClosing = Math.round((openingBal - preIncomeOutflowBeforeBridge) * 100) / 100;
    const afterBridgeIncomePool = Math.round((preIncomeClosing + inflowsBeforeOrOnBridge) * 100) / 100;
    const closingBalance = Math.round((openingBal + totalInflows - totalOutflows) * 100) / 100;
    const totalResources = Math.round((openingBal + totalInflows) * 100) / 100;
    const deficitDaysCount = Object.values(dailyEndBalance).filter(v => v < 0).length;

    return {
      steps,
      dailyEndBalance,
      totalInflows: Math.round(totalInflows * 100) / 100,
      totalOutflows: Math.round(totalOutflows * 100) / 100,
      totalResources,
      closingBalance,
      lowestBalance: Math.round(lowestBalance * 100) / 100,
      lowestBalanceDay,
      firstDeficitDay,
      recoveryDay,
      deficitDaysCount,
      bridgeInflowDay,
      primaryInflow,
      preIncomeOutflows: Math.round(preIncomeOutflowBeforeBridge * 100) / 100,
      preIncomeClosing,
      inflowsAtBridge: Math.round(inflowsBeforeOrOnBridge * 100) / 100,
      afterBridgeIncomePool,
      postIncomeInflows: Math.round(postIncomeInflows * 100) / 100,
      postIncomeOutflows: Math.round(postIncomeOutflows * 100) / 100
    };
  };

  // Chain closing balance month-by-month from today's month up to (viewYear, viewMonth)
  const { chainedOpeningBalance, carriedFromLabel, rawEvents, simulation, horizonMonths } = useMemo(() => {
    const curPeriod = todayYear * 12 + todayMonth;
    const targetPeriod = viewYear * 12 + viewMonth;
    const maxChainSteps = 24;

    let runningBal = effectiveOpeningBalance;
    let carriedLabel: string | null = null;

    if (targetPeriod > curPeriod) {
      const stepsToChain = Math.min(maxChainSteps, targetPeriod - curPeriod);
      const startP = targetPeriod - stepsToChain;
      if (startP === curPeriod) {
        for (let p = curPeriod; p < targetPeriod; p++) {
          const y = Math.floor(p / 12);
          const m = p % 12;
          const evts = buildEventsForMonth(y, m, new Set());
          const sDay = (y === todayYear && m === todayMonth && startFromToday) ? todayDay : 1;
          const simRes = simulateMonth(y, m, runningBal, evts, sDay);
          runningBal = simRes.closingBalance;
        }
        const prevP = targetPeriod - 1;
        carriedLabel = `Carried from ${MONTH_SHORT[prevP % 12]} ${Math.floor(prevP / 12)} closing`;
      }
    }

    const viewEvents = buildEventsForMonth(viewYear, viewMonth, excludedIds);
    const viewSim = simulateMonth(viewYear, viewMonth, runningBal, viewEvents, simStartDay);

    // Compute 6-month continuous runway strip starting from current month
    const horizon: {
      year: number;
      month: number;
      label: string;
      opening: number;
      closing: number;
      lowest: number;
    }[] = [];
    let hRunning = effectiveOpeningBalance;
    for (let offset = 0; offset < 6; offset++) {
      const p = curPeriod + offset;
      const y = Math.floor(p / 12);
      const m = p % 12;
      const isSelectedMo = y === viewYear && m === viewMonth;
      const evts = buildEventsForMonth(y, m, isSelectedMo ? excludedIds : new Set());
      const sDay = (y === todayYear && m === todayMonth && startFromToday) ? todayDay : 1;
      const simRes = simulateMonth(y, m, hRunning, evts, sDay);
      horizon.push({
        year: y,
        month: m,
        label: `${MONTH_SHORT[m]} ${y}`,
        opening: hRunning,
        closing: simRes.closingBalance,
        lowest: simRes.lowestBalance
      });
      hRunning = simRes.closingBalance;
    }

    return {
      chainedOpeningBalance: Math.round(runningBal * 100) / 100,
      carriedFromLabel: carriedLabel,
      rawEvents: viewEvents,
      simulation: viewSim,
      horizonMonths: horizon
    };
  }, [
    viewYear,
    viewMonth,
    effectiveOpeningBalance,
    cards,
    precomputedLoanSchedules,
    allLinkedCardLoanSchedules,
    transactions,
    manualOutstandingMap,
    todayYear,
    todayMonth,
    todayDay,
    startFromToday,
    simStartDay,
    excludedIds,
    includePlannedItems,
    user?.email,
    apiCategories,
    apiSubcategories,
    customItems
  ]);

  // Month Navigation
  const goToPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear(y => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth(m => m - 1);
    }
  };

  const goToNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear(y => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth(m => m + 1);
    }
  };

  const jumpToThisMonth = () => {
    setViewYear(todayYear);
    setViewMonth(todayMonth);
    setStartFromToday(true);
  };

  const jumpToNextMonth = () => {
    const nm = todayMonth === 11 ? 0 : todayMonth + 1;
    const ny = todayMonth === 11 ? todayYear + 1 : todayYear;
    setViewYear(ny);
    setViewMonth(nm);
  };

  const toggleEventExcluded = (id: string) => {
    setExcludedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    const d = Math.min(daysInViewMonth, Math.max(1, Number(newDay) || 1));
    const amt = Number(newAmount);
    const title = newTitle.trim();
    if (!title || isNaN(amt) || amt <= 0) return;

    const activeCardsList = cards.filter(c => c.isActive);
    const chosenCard = newPaymentMethod === 'credit_card'
      ? (activeCardsList.find(c => c.id === newCardId) || activeCardsList[0])
      : undefined;

    if (editingCustomId) {
      const updated = customItems.map(item =>
        item.id === editingCustomId
          ? {
              ...item,
              day: d,
              title,
              amount: amt,
              flow: newFlow,
              paymentMethod: newPaymentMethod,
              cardId: chosenCard?.id,
              cardName: chosenCard?.name
            }
          : item
      );
      saveCustomItems(updated);
      setEditingCustomId(null);
    } else {
      const created: CustomCashflowItem = {
        id: `cf-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        day: d,
        title,
        amount: amt,
        flow: newFlow,
        paymentMethod: newPaymentMethod,
        cardId: chosenCard?.id,
        cardName: chosenCard?.name
      };
      saveCustomItems([...customItems, created]);
    }
    setNewTitle('');
    setNewAmount('');
    setShowAddForm(false);
  };

  const handleEditCustomItem = (item: CustomCashflowItem) => {
    setEditingCustomId(item.id);
    setNewDay(String(item.day));
    setNewTitle(item.title);
    setNewAmount(String(item.amount));
    setNewFlow(item.flow);
    setNewPaymentMethod(item.paymentMethod || 'liquid');
    setNewCardId(item.cardId || cards.find(c => c.isActive)?.id || '');
    setShowAddForm(true);
  };

  const handleDeleteCustomItem = (id: string) => {
    saveCustomItems(customItems.filter(c => c.id !== id));
  };

  const handleApplyOpeningOverride = () => {
    const val = Number(customOpeningInput);
    if (!isNaN(val) && val >= 0) {
      setOpeningOverride(Math.round(val * 100) / 100);
    }
    setIsEditingOpening(false);
  };

  // Chart data
  const chartData = useMemo(() => {
    const labels: string[] = [];
    const values: number[] = [];
    const zeroLine: number[] = [];

    for (let d = simStartDay; d <= daysInViewMonth; d++) {
      labels.push(`${d} ${MONTH_SHORT[viewMonth]}`);
      values.push(simulation.dailyEndBalance[d] ?? chainedOpeningBalance);
      zeroLine.push(0);
    }

    return {
      labels,
      datasets: [
        {
          label: 'Running Cash Balance',
          data: values,
          borderWidth: 2.5,
          tension: 0.28,
          fill: {
            target: { value: 0 },
            above: 'rgba(16, 185, 129, 0.14)',
            below: 'rgba(239, 68, 68, 0.22)'
          },
          pointRadius: values.map((v, i) => {
            if (v < 0 && (i === 0 || values[i - 1] >= 0 || v === simulation.lowestBalance)) return 5;
            return 2.5;
          }),
          pointHoverRadius: 6,
          pointBackgroundColor: values.map(v => (v < 0 ? '#EF4444' : '#10B981')),
          pointBorderColor: values.map(v => (v < 0 ? '#EF4444' : '#10B981')),
          segment: {
            borderColor: (ctx: any) => {
              const y0 = ctx.p0?.parsed?.y ?? 0;
              const y1 = ctx.p1?.parsed?.y ?? 0;
              return (y0 < 0 || y1 < 0) ? '#EF4444' : '#10B981';
            }
          }
        },
        {
          label: 'Zero Threshold',
          data: zeroLine,
          borderColor: isLight ? 'rgba(100, 116, 139, 0.45)' : 'rgba(148, 163, 184, 0.4)',
          borderWidth: 1.25,
          borderDash: [5, 5],
          pointRadius: 0,
          fill: false
        }
      ]
    };
  }, [simStartDay, daysInViewMonth, viewMonth, simulation.dailyEndBalance, simulation.lowestBalance, chainedOpeningBalance, isLight]);

  const chartOptions = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index' as const, intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: isLight ? '#0F172A' : '#1E293B',
        titleColor: '#F8FAFC',
        bodyColor: '#E2E8F0',
        borderColor: 'rgba(148, 163, 184, 0.25)',
        borderWidth: 1,
        padding: 10,
        callbacks: {
          label: (ctx: any) => {
            if (ctx.datasetIndex === 1) return '';
            const val = Number(ctx.parsed.y) || 0;
            const prefix = val < 0 ? 'Shortfall: ' : 'Balance: ';
            return `${prefix}${currencyService.format(val)}`;
          }
        }
      }
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: {
          color: isLight ? '#64748B' : '#94A3B8',
          font: { size: isMobileView ? 9.5 : 11 },
          maxTicksLimit: isMobileView ? 7 : 12
        }
      },
      y: {
        grid: {
          color: isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.06)'
        },
        ticks: {
          color: isLight ? '#64748B' : '#94A3B8',
          font: { size: isMobileView ? 9.5 : 11 },
          callback: (val: any) => {
            const n = Number(val) || 0;
            if (isMobileView) {
              if (Math.abs(n) >= 100000) return `${(n / 100000).toFixed(1).replace(/\.0$/, '')}L`;
              if (Math.abs(n) >= 1000) return `${Math.round(n / 1000)}k`;
              return String(n);
            }
            return currencyService.format(n);
          }
        }
      }
    }
  }), [isLight, currencyTick, isMobileView]);

  const hasTimingCrunch = simulation.lowestBalance < 0;
  const endsPositiveDespiteCrunch = hasTimingCrunch && simulation.closingBalance >= 0;

  return (
    <div style={{ maxWidth: 1380, margin: '0 auto', padding: '22px 24px 56px' }}>
      {/* Top Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 16,
          marginBottom: 20
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: isMobileView ? 10 : 14, minWidth: 0, width: isMobileView ? '100%' : 'auto' }}>
          <div
            style={{
              width: isMobileView ? 34 : 46,
              height: isMobileView ? 34 : 46,
              borderRadius: isMobileView ? '50%' : 14,
              flexShrink: 0,
              background: hasTimingCrunch
                ? 'linear-gradient(135deg, rgba(239, 68, 68, 0.18), rgba(245, 158, 11, 0.16))'
                : 'linear-gradient(135deg, rgba(59, 130, 246, 0.18), rgba(16, 185, 129, 0.16))',
              border: `1px solid ${hasTimingCrunch ? 'rgba(239, 68, 68, 0.35)' : 'rgba(59, 130, 246, 0.32)'}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: hasTimingCrunch ? '#EF4444' : '#3B82F6'
            }}
          >
            <Activity size={isMobileView ? 17 : 23} />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h1 style={{ fontSize: isMobileView ? 13 : 23, fontWeight: 800, color: 'var(--text-primary)', margin: 0, letterSpacing: '-0.02em', whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Cashflow Runway &amp; Liquidity Planner
            </h1>
            <p style={{ fontSize: isMobileView ? 10 : 13, color: 'var(--text-secondary)', margin: '2px 0 0', whiteSpace: 'normal', lineHeight: 1.35 }}>
              Track liquid funds, upcoming inflows, and exact pre-income timing shortfalls day by day
            </p>
          </div>
        </div>

        {/* Right Controls: Month Switcher & Add Entry */}
        <div style={{ display: 'flex', flexWrap: isMobileView ? 'nowrap' : 'wrap', alignItems: 'center', gap: isMobileView ? 4 : 10, width: isMobileView ? '100%' : 'auto', justifyContent: isMobileView ? 'space-between' : 'flex-end' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              background: 'var(--bg-card)',
              border: '1px solid var(--border-color)',
              borderRadius: isMobileView ? 8 : 10,
              padding: isMobileView ? 2 : 3,
              gap: isMobileView ? 2 : 3,
              flexShrink: 0
            }}
          >
            <button
              type="button"
              onClick={jumpToThisMonth}
              style={{
                padding: isMobileView ? '4px 6px' : '6px 11px',
                borderRadius: isMobileView ? 6 : 8,
                border: 'none',
                fontSize: isMobileView ? 10 : 12,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                background: (viewYear === todayYear && viewMonth === todayMonth) ? 'rgba(59, 130, 246, 0.16)' : 'transparent',
                color: (viewYear === todayYear && viewMonth === todayMonth) ? '#3B82F6' : 'var(--text-secondary)'
              }}
            >
              This Month
            </button>
            <button
              type="button"
              onClick={jumpToNextMonth}
              style={{
                padding: isMobileView ? '4px 6px' : '6px 11px',
                borderRadius: isMobileView ? 6 : 8,
                border: 'none',
                fontSize: isMobileView ? 10 : 12,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                background: (
                  (todayMonth === 11 && viewYear === todayYear + 1 && viewMonth === 0) ||
                  (todayMonth < 11 && viewYear === todayYear && viewMonth === todayMonth + 1)
                ) ? 'rgba(59, 130, 246, 0.16)' : 'transparent',
                color: (
                  (todayMonth === 11 && viewYear === todayYear + 1 && viewMonth === 0) ||
                  (todayMonth < 11 && viewYear === todayYear && viewMonth === todayMonth + 1)
                ) ? '#3B82F6' : 'var(--text-secondary)'
              }}
            >
              Next Month
            </button>
          </div>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: isMobileView ? 2 : 6,
              background: 'var(--bg-card)',
              border: '1px solid var(--border-color)',
              borderRadius: isMobileView ? 8 : 10,
              padding: isMobileView ? '4px 5px' : '5px 8px',
              flexShrink: 0
            }}
          >
            <button
              type="button"
              onClick={goToPrevMonth}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                padding: isMobileView ? 2 : 4
              }}
              aria-label="Previous month"
            >
              <ChevronLeft size={isMobileView ? 13 : 16} />
            </button>
            <span style={{ fontSize: isMobileView ? 10.5 : 13.5, fontWeight: 700, color: 'var(--text-primary)', minWidth: isMobileView ? 62 : 112, textAlign: 'center', whiteSpace: 'nowrap' }}>
              {isMobileView ? MONTH_NAMES[viewMonth].slice(0, 3) : MONTH_NAMES[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={goToNextMonth}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                padding: isMobileView ? 2 : 4
              }}
              aria-label="Next month"
            >
              <ChevronRight size={isMobileView ? 13 : 16} />
            </button>
          </div>

          {!isViewOnly && (
            <button
              type="button"
              onClick={() => {
                setEditingCustomId(null);
                setNewDay(String(Math.min(daysInViewMonth, Math.max(simStartDay, 10))));
                setNewTitle('');
                setNewAmount('');
                setNewPaymentMethod('liquid');
                setShowAddForm(v => !v);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: isMobileView ? 3 : 6,
                padding: isMobileView ? '5px 8px' : '9px 15px',
                borderRadius: isMobileView ? 8 : 10,
                border: 'none',
                background: 'linear-gradient(135deg, #3B82F6 0%, #2563EB 100%)',
                color: '#FFFFFF',
                fontSize: isMobileView ? 10 : 13,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                flexShrink: 0,
                cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(37, 99, 235, 0.32)'
              }}
            >
              <Plus size={isMobileView ? 12 : 16} />
              <span>{isMobileView ? 'Add Flow' : 'Add Planned Flow'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Liquid Funds Source Bar & Filters */}
      <div
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 14,
          padding: isMobileView ? '10px 10px' : '12px 16px',
          marginBottom: 18,
          display: 'flex',
          flexDirection: isMobileView ? 'column' : 'row',
          flexWrap: isMobileView ? 'nowrap' : 'wrap',
          justifyContent: 'space-between',
          alignItems: isMobileView ? 'stretch' : 'center',
          gap: isMobileView ? 8 : 12
        }}
      >
        {isMobileView && (
          <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Wallet size={14} color="#10B981" />
            Available Liquid Funds:
          </span>
        )}
        <div style={{ display: 'flex', flexWrap: isMobileView ? 'nowrap' : 'wrap', alignItems: 'center', gap: isMobileView ? 8 : 10, fontSize: isMobileView ? 10.5 : undefined }}>
          {!isMobileView && (
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Wallet size={15} color="#10B981" />
            Available Liquid Funds:
          </span>
          )}

          <span
            style={{
              fontSize: isMobileView ? 11 : 12,
              fontWeight: 600,
              color: 'var(--text-primary)',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              padding: isMobileView ? '6px 8px' : '4px 10px',
              borderRadius: 8,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: isMobileView ? 'center' : 'flex-start',
              flex: isMobileView ? 1 : undefined,
              whiteSpace: 'nowrap',
              gap: 5
            }}
          >
            <Landmark size={13} color="#3B82F6" />
            Bank ({accounts.length}): {currencyService.format(totalBankBalance)}
          </span>

          <span
            style={{
              fontSize: isMobileView ? 11 : 12,
              fontWeight: 600,
              color: 'var(--text-primary)',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              padding: isMobileView ? '6px 8px' : '4px 10px',
              borderRadius: 8,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: isMobileView ? 'center' : 'flex-start',
              flex: isMobileView ? 1 : undefined,
              whiteSpace: 'nowrap',
              gap: 5
            }}
          >
            <Banknote size={13} color="#10B981" />
            Cash: {currencyService.format(cashInHand)}
          </span>

          {!isMobileView && (isEditingOpening ? (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <input
                type="number"
                min={0}
                step="any"
                value={customOpeningInput}
                onChange={e => setCustomOpeningInput(e.target.value)}
                placeholder={String(liveLiquidBalance)}
                style={{
                  width: 120,
                  padding: '4px 9px',
                  borderRadius: 8,
                  border: '1px solid #3B82F6',
                  background: 'var(--bg-input)',
                  color: 'var(--text-primary)',
                  fontSize: 12.5,
                  fontWeight: 700,
                  outline: 'none'
                }}
              />
              <button
                type="button"
                onClick={handleApplyOpeningOverride}
                style={{
                  padding: '4px 10px',
                  borderRadius: 7,
                  border: 'none',
                  background: '#3B82F6',
                  color: '#FFF',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Apply
              </button>
              <button
                type="button"
                onClick={() => setIsEditingOpening(false)}
                style={{
                  padding: '4px 8px',
                  borderRadius: 7,
                  border: '1px solid var(--border-color)',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                onClick={() => {
                  setCustomOpeningInput(String(effectiveOpeningBalance));
                  setIsEditingOpening(true);
                }}
                style={{
                  padding: '4px 10px',
                  borderRadius: 8,
                  border: '1px dashed var(--border-color)',
                  background: openingOverride !== null ? 'rgba(245, 158, 11, 0.14)' : 'transparent',
                  color: openingOverride !== null ? '#F59E0B' : 'var(--text-secondary)',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5
                }}
              >
                <Sliders size={12} />
                {openingOverride !== null ? `What-If Fund: ${currencyService.format(openingOverride)}` : 'Test Starting Cash'}
              </button>
              {openingOverride !== null && (
                <button
                  type="button"
                  onClick={() => setOpeningOverride(null)}
                  style={{
                    padding: '4px 8px',
                    borderRadius: 7,
                    border: '1px solid rgba(16, 185, 129, 0.35)',
                    background: 'rgba(16, 185, 129, 0.12)',
                    color: '#10B981',
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4
                  }}
                >
                  <RotateCcw size={11} />
                  Live
                </button>
              )}
            </div>
          ))}
        </div>

        {/* Simulation Filter Pills */}
        <div style={{ display: 'flex', flexWrap: isMobileView ? 'nowrap' : 'wrap', alignItems: 'center', gap: isMobileView ? 5 : 8 }}>
          {isViewingCurrentMonth && (
            <button
              type="button"
              onClick={() => setStartFromToday(v => !v)}
              style={{
                padding: isMobileView ? '5px 4px' : '5px 10px',
                borderRadius: 8,
                border: `1px solid ${startFromToday ? 'rgba(59, 130, 246, 0.4)' : 'var(--border-color)'}`,
                background: startFromToday ? 'rgba(59, 130, 246, 0.12)' : 'transparent',
                color: startFromToday ? '#3B82F6' : 'var(--text-secondary)',
                fontSize: isMobileView ? 10 : 11.5,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                flex: isMobileView ? 1 : undefined,
                textAlign: 'center',
                cursor: 'pointer'
              }}
            >
              {startFromToday ? `From Today (${ordinal(todayDay)})` : 'Full Month (Day 1)'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setOnlyMyLoans(v => !v)}
            style={{
              padding: isMobileView ? '5px 4px' : '5px 10px',
              borderRadius: 8,
              border: `1px solid ${onlyMyLoans ? 'rgba(139, 92, 246, 0.4)' : 'var(--border-color)'}`,
              background: onlyMyLoans ? 'rgba(139, 92, 246, 0.12)' : 'transparent',
              color: onlyMyLoans ? '#8B5CF6' : 'var(--text-secondary)',
              fontSize: isMobileView ? 10 : 11.5,
              fontWeight: 700,
              whiteSpace: 'nowrap',
              flex: isMobileView ? 1 : undefined,
              textAlign: 'center',
              cursor: 'pointer'
            }}
          >
            {onlyMyLoans ? 'My Loans Only' : 'All Loans'}
          </button>

          <button
            type="button"
            onClick={() => setIncludePlannedItems(v => !v)}
            style={{
              padding: isMobileView ? '5px 4px' : '5px 10px',
              borderRadius: 8,
              border: `1px solid ${includePlannedItems ? 'rgba(16, 185, 129, 0.4)' : 'var(--border-color)'}`,
              background: includePlannedItems ? 'rgba(16, 185, 129, 0.12)' : 'transparent',
              color: includePlannedItems ? '#10B981' : 'var(--text-secondary)',
              fontSize: isMobileView ? 10 : 11.5,
              fontWeight: 700,
              whiteSpace: 'nowrap',
              flex: isMobileView ? 1 : undefined,
              textAlign: 'center',
              cursor: 'pointer'
            }}
          >
            {includePlannedItems ? 'Budget Plans: ON' : 'Budget Plans: OFF'}
          </button>
        </div>
      </div>

      {/* Inline Add / Edit Custom Cashflow Form */}
      {showAddForm && (
        <form
          onSubmit={handleSaveCustomItem}
          style={{
            background: 'var(--bg-card)',
            border: '1px solid rgba(59, 130, 246, 0.35)',
            borderRadius: 14,
            padding: 16,
            marginBottom: 18,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-end',
            gap: 12
          }}
        >
          <div>
            <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
              Day of {MONTH_SHORT[viewMonth]}
            </label>
            <input
              type="number"
              min={1}
              max={daysInViewMonth}
              value={newDay}
              onChange={e => setNewDay(e.target.value)}
              required
              style={{
                width: 82,
                padding: '8px 10px',
                borderRadius: 8,
                border: '1px solid var(--border-color)',
                background: 'var(--bg-input)',
                color: 'var(--text-primary)',
                fontSize: 13,
                fontWeight: 600
              }}
            />
          </div>

          <div style={{ flex: '1 1 220px' }}>
            <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
              Description
            </label>
            <input
              type="text"
              value={newTitle}
              onChange={e => setNewTitle(e.target.value)}
              placeholder="e.g., Salary Credit, Rent, Insurance Due"
              required
              style={{
                width: '100%',
                padding: '8px 12px',
                borderRadius: 8,
                border: '1px solid var(--border-color)',
                background: 'var(--bg-input)',
                color: 'var(--text-primary)',
                fontSize: 13,
                fontWeight: 600
              }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
              Flow Type
            </label>
            <div style={{ display: 'inline-flex', background: 'var(--bg-secondary)', borderRadius: 8, padding: 3, border: '1px solid var(--border-color)' }}>
              <button
                type="button"
                onClick={() => setNewFlow('inflow')}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: newFlow === 'inflow' ? '#10B981' : 'transparent',
                  color: newFlow === 'inflow' ? '#FFF' : 'var(--text-secondary)'
                }}
              >
                + Inflow
              </button>
              <button
                type="button"
                onClick={() => setNewFlow('outflow')}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: newFlow === 'outflow' ? '#EF4444' : 'transparent',
                  color: newFlow === 'outflow' ? '#FFF' : 'var(--text-secondary)'
                }}
              >
                - Outflow
              </button>
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
              Payment Method
            </label>
            <div style={{ display: 'inline-flex', background: 'var(--bg-secondary)', borderRadius: 8, padding: 3, border: '1px solid var(--border-color)' }}>
              <button
                type="button"
                onClick={() => setNewPaymentMethod('liquid')}
                style={{
                  padding: '6px 11px',
                  borderRadius: 6,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: newPaymentMethod === 'liquid' ? '#3B82F6' : 'transparent',
                  color: newPaymentMethod === 'liquid' ? '#FFF' : 'var(--text-secondary)'
                }}
              >
                Bank / Cash
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewPaymentMethod('credit_card');
                  if (!newCardId) {
                    const first = cards.find(c => c.isActive);
                    if (first) setNewCardId(first.id);
                  }
                }}
                style={{
                  padding: '6px 11px',
                  borderRadius: 6,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: newPaymentMethod === 'credit_card' ? '#F59E0B' : 'transparent',
                  color: newPaymentMethod === 'credit_card' ? '#FFF' : 'var(--text-secondary)'
                }}
              >
                Credit Card
              </button>
            </div>
          </div>

          {newPaymentMethod === 'credit_card' && (
            <div style={{ minWidth: 190 }}>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
                Select Credit Card
              </label>
              <select
                value={newCardId || cards.find(c => c.isActive)?.id || ''}
                onChange={e => setNewCardId(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-input)',
                  color: 'var(--text-primary)',
                  fontSize: 12.5,
                  fontWeight: 600
                }}
              >
                {cards.filter(c => c.isActive).map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name} (Bill {c.billingDay}th • Due {c.dueDay}th)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
              Amount
            </label>
            <input
              type="number"
              min="0.01"
              step="any"
              value={newAmount}
              onChange={e => setNewAmount(e.target.value)}
              placeholder="0"
              required
              style={{
                width: 140,
                padding: '8px 12px',
                borderRadius: 8,
                border: '1px solid var(--border-color)',
                background: 'var(--bg-input)',
                color: 'var(--text-primary)',
                fontSize: 13,
                fontWeight: 700
              }}
            />
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="submit"
              style={{
                padding: '9px 16px',
                borderRadius: 8,
                border: 'none',
                background: '#3B82F6',
                color: '#FFF',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              {editingCustomId ? 'Update' : 'Add Item'}
            </button>
            <button
              type="button"
              onClick={() => { setShowAddForm(false); setEditingCustomId(null); }}
              style={{
                padding: '9px 12px',
                borderRadius: 8,
                border: '1px solid var(--border-color)',
                background: 'transparent',
                color: 'var(--text-secondary)',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Critical Timing Gap Alert Banner */}
      {endsPositiveDespiteCrunch && (
        <div
          style={{
            background: isLight
              ? 'linear-gradient(135deg, rgba(239, 68, 68, 0.08), rgba(245, 158, 11, 0.08))'
              : 'linear-gradient(135deg, rgba(239, 68, 68, 0.14), rgba(245, 158, 11, 0.12))',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            borderRadius: 14,
            padding: '14px 18px',
            marginBottom: 18,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: isMobileView ? 8 : 12, minWidth: 0, width: '100%' }}>
            <AlertTriangle size={isMobileView ? 18 : 22} color="#EF4444" style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: isMobileView ? 11.5 : 14, fontWeight: 800, color: '#EF4444', whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Pre-Income Cashflow Shortfall Detected ({currencyService.format(simulation.lowestBalance)})
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-primary)', marginTop: 3, lineHeight: 1.5 }}>
                Your month ends positive at <strong>{currencyService.format(simulation.closingBalance)}</strong>, but your liquid balance drops into deficit on{' '}
                <strong>{ordinal(simulation.firstDeficitDay || simulation.lowestBalanceDay)} {MONTH_SHORT[viewMonth]}</strong> and bottoms out at{' '}
                <strong>{currencyService.format(simulation.lowestBalance)}</strong> on <strong>{ordinal(simulation.lowestBalanceDay)} {MONTH_SHORT[viewMonth]}</strong>
                {simulation.recoveryDay ? (
                  <> before recovering on <strong>{ordinal(simulation.recoveryDay)} {MONTH_SHORT[viewMonth]}</strong>.</>
                ) : '.'}
              </div>
            </div>
          </div>
          <div
            style={{
              background: 'rgba(239, 68, 68, 0.15)',
              color: '#EF4444',
              borderRadius: 10,
              padding: '8px 14px',
              fontSize: 12.5,
              fontWeight: 800,
              whiteSpace: 'nowrap'
            }}
          >
            Bridge Needed: {currencyService.format(Math.abs(simulation.lowestBalance))}
          </div>
        </div>
      )}

      {/* 6-Month Continuous Runway Strip (Closing Balance Carry-Forward) */}
      {isMobileView ? (
        (() => {
          const activeIdx = Math.max(0, horizonMonths.findIndex(hm => hm.year === viewYear && hm.month === viewMonth));
          const hm = horizonMonths[activeIdx] || horizonMonths[0];
          if (!hm) return null;
          const hasDip = hm.lowest < 0;
          const stepHorizon = (delta: number) => {
            const nextIdx = (activeIdx + delta + horizonMonths.length) % horizonMonths.length;
            const target = horizonMonths[nextIdx];
            if (target) {
              setViewYear(target.year);
              setViewMonth(target.month);
            }
          };
          return (
            <div
              onTouchStart={e => { horizonTouchStartX.current = e.touches[0]?.clientX ?? null; }}
              onTouchEnd={e => {
                if (horizonTouchStartX.current === null) return;
                const endX = e.changedTouches[0]?.clientX ?? horizonTouchStartX.current;
                const dx = endX - horizonTouchStartX.current;
                horizonTouchStartX.current = null;
                if (Math.abs(dx) > 35) stepHorizon(dx < 0 ? 1 : -1);
              }}
              style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}
            >
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => stepHorizon(-1)}
                style={{ width: 28, height: 28, borderRadius: '50%', border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, cursor: 'pointer' }}
              >
                <ChevronLeft size={15} />
              </button>
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: isLight ? 'rgba(59, 130, 246, 0.08)' : 'rgba(59, 130, 246, 0.14)',
                  border: '1.5px solid #3B82F6'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <span style={{ fontSize: 13, fontWeight: 800, color: '#3B82F6' }}>{hm.label}</span>
                  <span style={{ fontSize: 9.5, fontWeight: 800, padding: '2px 7px', borderRadius: 999, background: hasDip ? 'rgba(239, 68, 68, 0.15)' : 'rgba(16, 185, 129, 0.14)', color: hasDip ? '#EF4444' : '#10B981' }}>
                    {hasDip ? 'Shortfall' : 'Safe'}
                  </span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                  <span>Open: <strong style={{ color: hm.opening < 0 ? '#EF4444' : 'var(--text-primary)' }}>{currencyService.format(hm.opening)}</strong></span>
                  <span>Close: <strong style={{ color: hm.closing < 0 ? '#EF4444' : '#10B981' }}>{currencyService.format(hm.closing)}</strong></span>
                </div>
              </div>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => stepHorizon(1)}
                style={{ width: 28, height: 28, borderRadius: '50%', border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, cursor: 'pointer' }}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          );
        })()
      ) : (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
          gap: 10,
          marginBottom: 18
        }}
      >
        {horizonMonths.map(hm => {
          const isSelectedMo = hm.year === viewYear && hm.month === viewMonth;
          const hasDip = hm.lowest < 0;
          return (
            <button
              key={`${hm.year}-${hm.month}`}
              type="button"
              onClick={() => { setViewYear(hm.year); setViewMonth(hm.month); }}
              style={{
                textAlign: 'left',
                padding: '11px 13px',
                borderRadius: 12,
                background: isSelectedMo
                  ? (isLight ? 'rgba(59, 130, 246, 0.08)' : 'rgba(59, 130, 246, 0.14)')
                  : 'var(--bg-card)',
                border: isSelectedMo
                  ? '1.5px solid #3B82F6'
                  : hasDip
                    ? '1px solid rgba(239, 68, 68, 0.35)'
                    : '1px solid var(--border-color)',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 12.5, fontWeight: 800, color: isSelectedMo ? '#3B82F6' : 'var(--text-primary)' }}>
                  {hm.label}
                </span>
                <span
                  style={{
                    fontSize: 9.5,
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: 999,
                    background: hasDip ? 'rgba(239, 68, 68, 0.15)' : 'rgba(16, 185, 129, 0.14)',
                    color: hasDip ? '#EF4444' : '#10B981'
                  }}
                >
                  {hasDip ? 'Shortfall' : 'Safe'}
                </span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                <span>Open</span>
                <span style={{ fontWeight: 700, color: hm.opening < 0 ? '#EF4444' : 'var(--text-primary)' }}>{currencyService.format(hm.opening)}</span>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', marginTop: 2 }}>
                <span>Close</span>
                <span style={{ fontWeight: 800, color: hm.closing < 0 ? '#EF4444' : '#10B981' }}>{currencyService.format(hm.closing)}</span>
              </div>
            </button>
          );
        })}
      </div>
      )}

      {/* 4 KPI Summary Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isMobileView ? '1fr 1fr' : 'repeat(auto-fit, minmax(235px, 1fr))',
          gap: isMobileView ? 8 : 14,
          marginBottom: 18
        }}
      >
        {/* KPI 1: Liquid Opening Balance */}
        <div
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: isMobileView ? 12 : 16,
            padding: isMobileView ? '10px 10px' : '16px 18px',
            minWidth: 0
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, marginBottom: isMobileView ? 4 : 8 }}>
            <span style={{ fontSize: isMobileView ? 9 : 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: isMobileView ? '0.01em' : '0.04em', color: 'var(--text-secondary)', whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
              {carriedFromLabel ? (isMobileView ? 'Opening Balance' : 'Opening Balance (Carried)') : (openingOverride !== null ? 'Starting Cash (What-If)' : 'Available Liquid Funds')}
            </span>
            <Wallet size={isMobileView ? 13 : 17} color="#3B82F6" style={{ flexShrink: 0 }} />
          </div>
          <div style={{ fontSize: isMobileView ? 18 : 24, fontWeight: 800, color: chainedOpeningBalance < 0 ? '#EF4444' : 'var(--text-primary)', whiteSpace: 'nowrap' }}>
            {currencyService.format(chainedOpeningBalance)}
          </div>
          <div style={{ fontSize: isMobileView ? 9.5 : 11.5, color: 'var(--text-secondary)', marginTop: 4, whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {carriedFromLabel || `Day ${simStartDay} starting balance (${MONTH_SHORT[viewMonth]})`}
          </div>
        </div>

        {/* KPI 2: Upcoming Inflows */}
        <div
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: isMobileView ? 12 : 16,
            padding: isMobileView ? '10px 10px' : '16px 18px',
            minWidth: 0
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, marginBottom: isMobileView ? 4 : 8 }}>
            <span style={{ fontSize: isMobileView ? 9 : 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: isMobileView ? '0.01em' : '0.04em', color: 'var(--text-secondary)', whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
              Expected Inflows
            </span>
            <TrendingUp size={isMobileView ? 13 : 17} color="#10B981" style={{ flexShrink: 0 }} />
          </div>
          <div style={{ fontSize: isMobileView ? 18 : 24, fontWeight: 800, color: '#10B981', whiteSpace: 'nowrap' }}>
            +{currencyService.format(simulation.totalInflows)}
          </div>
          <div style={{ fontSize: isMobileView ? 9.5 : 11.5, color: 'var(--text-secondary)', marginTop: 4, whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {simulation.primaryInflow
              ? `Main: ${currencyService.format(simulation.primaryInflow.amount)} on ${ordinal(simulation.primaryInflow.day)} • Total Pool ${currencyService.format(simulation.totalResources)}`
              : `Total Pool: ${currencyService.format(simulation.totalResources)}`}
          </div>
        </div>

        {/* KPI 3: Total Scheduled Outflows */}
        <div
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: isMobileView ? 12 : 16,
            padding: isMobileView ? '10px 10px' : '16px 18px',
            minWidth: 0
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, marginBottom: isMobileView ? 4 : 8 }}>
            <span style={{ fontSize: isMobileView ? 9 : 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: isMobileView ? '0.01em' : '0.04em', color: 'var(--text-secondary)', whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
              Scheduled Outflows
            </span>
            <TrendingDown size={isMobileView ? 13 : 17} color="#F59E0B" style={{ flexShrink: 0 }} />
          </div>
          <div style={{ fontSize: isMobileView ? 18 : 24, fontWeight: 800, color: '#F59E0B', whiteSpace: 'nowrap' }}>
            -{currencyService.format(simulation.totalOutflows)}
          </div>
          <div style={{ fontSize: isMobileView ? 9.5 : 11.5, color: 'var(--text-secondary)', marginTop: 4, whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {simulation.bridgeInflowDay !== null
              ? `Before ${ordinal(simulation.bridgeInflowDay)}: ${currencyService.format(simulation.preIncomeOutflows)} • After: ${currencyService.format(simulation.postIncomeOutflows)}`
              : `${rawEvents.filter(e => !e.excluded && e.flow === 'outflow').length} active obligations`}
          </div>
        </div>

        {/* KPI 4: Lowest Cash Point / Month-End Closing */}
        <div
          style={{
            background: hasTimingCrunch
              ? (isLight ? 'rgba(239, 68, 68, 0.06)' : 'rgba(239, 68, 68, 0.12)')
              : (isLight ? 'rgba(16, 185, 129, 0.06)' : 'rgba(16, 185, 129, 0.10)'),
            border: `1px solid ${hasTimingCrunch ? 'rgba(239, 68, 68, 0.4)' : 'rgba(16, 185, 129, 0.35)'}`,
            borderRadius: isMobileView ? 12 : 16,
            padding: isMobileView ? '10px 10px' : '16px 18px',
            minWidth: 0
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, marginBottom: isMobileView ? 4 : 8 }}>
            <span style={{ fontSize: isMobileView ? 9 : 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: isMobileView ? '0.01em' : '0.04em', color: hasTimingCrunch ? '#EF4444' : '#10B981', whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
              {hasTimingCrunch ? 'Peak Cash Deficit' : 'Lowest Cash Runway'}
            </span>
            {hasTimingCrunch ? <AlertTriangle size={isMobileView ? 13 : 17} color="#EF4444" style={{ flexShrink: 0 }} /> : <CheckCircle2 size={isMobileView ? 13 : 17} color="#10B981" style={{ flexShrink: 0 }} />}
          </div>
          <div style={{ fontSize: isMobileView ? 18 : 24, fontWeight: 800, color: hasTimingCrunch ? '#EF4444' : '#10B981', whiteSpace: 'nowrap' }}>
            {currencyService.format(simulation.lowestBalance)}
          </div>
          <div style={{ fontSize: isMobileView ? 9.5 : 11.5, color: 'var(--text-secondary)', marginTop: 4, whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            On {ordinal(simulation.lowestBalanceDay)} {MONTH_SHORT[viewMonth]} • Month-End: <strong>{currencyService.format(simulation.closingBalance)}</strong>
          </div>
        </div>
      </div>

      {/* Pre-Income vs Post-Income Cashflow Bridge */}
      <div
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 16,
          padding: 18,
          marginBottom: 18
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 6 }}>
          <div style={{ fontSize: isMobileView ? 13 : 14, fontWeight: 800, color: 'var(--text-primary)', whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
            Pre-Income vs Post-Income Cashflow Bridge
          </div>
          <span style={{ fontSize: isMobileView ? 10.5 : 12, color: 'var(--text-secondary)', whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
            {simulation.bridgeInflowDay !== null
              ? `Split around ${ordinal(simulation.bridgeInflowDay)} ${MONTH_SHORT[viewMonth]} income (${currencyService.format(simulation.inflowsAtBridge)})`
              : `No upcoming inflow scheduled in ${MONTH_SHORT[viewMonth]}`}
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 12,
            alignItems: 'stretch'
          }}
        >
          {/* Phase 1: Before Income */}
          <div
            style={{
              background: 'var(--bg-secondary)',
              border: `1px solid ${simulation.preIncomeClosing < 0 ? 'rgba(239, 68, 68, 0.45)' : 'var(--border-color)'}`,
              borderRadius: 12,
              padding: 14
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: 8 }}>
              1. Before Income {simulation.bridgeInflowDay !== null ? `(Days ${simStartDay}–${Math.max(simStartDay, simulation.bridgeInflowDay - 1)})` : ''}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
              <span style={{ color: 'var(--text-secondary)' }}>Opening Available</span>
              <span style={{ fontWeight: 700, color: chainedOpeningBalance < 0 ? '#EF4444' : 'var(--text-primary)' }}>{currencyService.format(chainedOpeningBalance)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 8 }}>
              <span style={{ color: 'var(--text-secondary)' }}>Pre-Income Expenses</span>
              <span style={{ fontWeight: 700, color: '#F59E0B' }}>-{currencyService.format(simulation.preIncomeOutflows)}</span>
            </div>
            <div style={{ borderTop: '1px dashed var(--border-color)', paddingTop: 8, display: 'flex', justifyContent: 'space-between', fontSize: 13.5, fontWeight: 800 }}>
              <span style={{ color: 'var(--text-primary)' }}>Pre-Income Balance</span>
              <span style={{ color: simulation.preIncomeClosing < 0 ? '#EF4444' : '#10B981' }}>
                {currencyService.format(simulation.preIncomeClosing)}
              </span>
            </div>
          </div>

          {/* Phase 2: Income Arrival */}
          <div
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              borderRadius: 12,
              padding: 14
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: 8 }}>
              2. Income Arrival {simulation.bridgeInflowDay !== null ? `(${ordinal(simulation.bridgeInflowDay)} ${MONTH_SHORT[viewMonth]})` : ''}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
              <span style={{ color: 'var(--text-secondary)' }}>Carry-In Balance</span>
              <span style={{ fontWeight: 700, color: simulation.preIncomeClosing < 0 ? '#EF4444' : 'var(--text-primary)' }}>
                {currencyService.format(simulation.preIncomeClosing)}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 8 }}>
              <span style={{ color: 'var(--text-secondary)' }}>Income Credited</span>
              <span style={{ fontWeight: 700, color: '#10B981' }}>+{currencyService.format(simulation.inflowsAtBridge)}</span>
            </div>
            <div style={{ borderTop: '1px dashed var(--border-color)', paddingTop: 8, display: 'flex', justifyContent: 'space-between', fontSize: 13.5, fontWeight: 800 }}>
              <span style={{ color: 'var(--text-primary)' }}>Available After Income</span>
              <span style={{ color: simulation.afterBridgeIncomePool < 0 ? '#EF4444' : '#10B981' }}>
                {currencyService.format(simulation.afterBridgeIncomePool)}
              </span>
            </div>
          </div>

          {/* Phase 3: Remaining Month */}
          <div
            style={{
              background: 'var(--bg-secondary)',
              border: `1px solid ${simulation.closingBalance < 0 ? 'rgba(239, 68, 68, 0.45)' : 'rgba(16, 185, 129, 0.3)'}`,
              borderRadius: 12,
              padding: 14
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: 8 }}>
              3. Post-Income → Month End
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
              <span style={{ color: 'var(--text-secondary)' }}>Post-Income + Later Inflows</span>
              <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                {currencyService.format(simulation.afterBridgeIncomePool + simulation.postIncomeInflows)}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 8 }}>
              <span style={{ color: 'var(--text-secondary)' }}>Remaining Expenses</span>
              <span style={{ fontWeight: 700, color: '#F59E0B' }}>-{currencyService.format(simulation.postIncomeOutflows)}</span>
            </div>
            <div style={{ borderTop: '1px dashed var(--border-color)', paddingTop: 8, display: 'flex', justifyContent: 'space-between', fontSize: 13.5, fontWeight: 800 }}>
              <span style={{ color: 'var(--text-primary)' }}>Closing Balance</span>
              <span style={{ color: simulation.closingBalance < 0 ? '#EF4444' : '#10B981' }}>
                {currencyService.format(simulation.closingBalance)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Split: Running Balance Curve + Chronological Timeline Ledger */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 18 }}>
        {/* Running Balance Curve */}
        <div
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 16,
            padding: isMobileView ? 12 : 18,
            minWidth: 0,
            maxWidth: '100%',
            overflow: 'hidden'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 6 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: isMobileView ? 13 : 15, fontWeight: 800, color: 'var(--text-primary)', whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Daily Running Balance — {MONTH_NAMES[viewMonth]} {viewYear}
              </div>
              <div style={{ fontSize: isMobileView ? 10 : 12, color: 'var(--text-secondary)', marginTop: 2, whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Green stays funded above {currencyService.format(0)} • Red highlights shortfall days
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: isMobileView ? 10.5 : 12, fontWeight: 700, flexShrink: 0 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#10B981' }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#10B981' }} /> Surplus
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#EF4444' }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#EF4444' }} /> Deficit
              </span>
            </div>
          </div>
          <div style={{ height: isMobileView ? 200 : 240, width: '100%', minWidth: 0, maxWidth: '100%', position: 'relative' }}>
            <Line data={chartData} options={chartOptions} />
          </div>
        </div>

        {/* Chronological Day-by-Day Cashflow Ledger */}
        <div
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 16,
            padding: isMobileView ? 12 : 18,
            minWidth: 0,
            maxWidth: '100%',
            overflow: 'hidden'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <div style={{ minWidth: 0, maxWidth: '100%' }}>
              <div style={{ fontSize: isMobileView ? 13.5 : 15, fontWeight: 800, color: 'var(--text-primary)', whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Chronological Cashflow Timeline ({simulation.steps.length} events)
              </div>
              <div style={{ fontSize: isMobileView ? 10 : 12, color: 'var(--text-secondary)', marginTop: 2, whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Toggle the eye icon on any item to test deferring or skipping an expense
              </div>
            </div>
            {excludedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setExcludedIds(new Set())}
                style={{
                  padding: '6px 12px',
                  borderRadius: 8,
                  border: '1px solid rgba(59, 130, 246, 0.35)',
                  background: 'rgba(59, 130, 246, 0.12)',
                  color: '#3B82F6',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5
                }}
              >
                <RotateCcw size={13} />
                Restore {excludedIds.size} Skipped
              </button>
            )}
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 680 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-color)', textAlign: 'left' }}>
                  <th style={{ padding: '10px 8px', fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Include</th>
                  <th style={{ padding: '10px 8px', fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Date</th>
                  <th style={{ padding: '10px 8px', fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Cashflow Event</th>
                  <th style={{ padding: '10px 8px', fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', textAlign: 'right' }}>Inflow / Outflow</th>
                  <th style={{ padding: '10px 8px', fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', textAlign: 'right' }}>Running Balance</th>
                  <th style={{ padding: '10px 8px', fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', textAlign: 'right' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {/* Opening Liquid Fund Row */}
                <tr style={{ borderBottom: '1px solid var(--border-color)', background: isLight ? 'rgba(59, 130, 246, 0.04)' : 'rgba(59, 130, 246, 0.06)' }}>
                  <td style={{ padding: '11px 8px' }}>
                    <Wallet size={15} color="#3B82F6" />
                  </td>
                  <td style={{ padding: '11px 8px', fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                    {String(simStartDay).padStart(2, '0')} {MONTH_SHORT[viewMonth]}
                  </td>
                  <td style={{ padding: '11px 8px' }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                      Opening Liquid Balance
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {carriedFromLabel
                        ? carriedFromLabel
                        : openingOverride !== null
                          ? 'Custom What-If starting balance'
                          : `Bank (${currencyService.format(totalBankBalance)}) + Cash (${currencyService.format(cashInHand)})`}
                    </div>
                  </td>
                  <td style={{ padding: '11px 8px', textAlign: 'right', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    —
                  </td>
                  <td style={{ padding: '11px 8px', textAlign: 'right', fontSize: 13.5, fontWeight: 800, color: chainedOpeningBalance < 0 ? '#EF4444' : '#3B82F6' }}>
                    {currencyService.format(chainedOpeningBalance)}
                  </td>
                  <td style={{ padding: '11px 8px', textAlign: 'right' }}>
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: 'rgba(59, 130, 246, 0.14)', color: '#3B82F6' }}>
                      Starting Cash
                    </span>
                  </td>
                </tr>

                {simulation.steps.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>
                      No upcoming credit card bills, loan EMIs, or planned cashflow events found for {MONTH_NAMES[viewMonth]} {viewYear}.
                      {!isViewOnly && ' Click "Add Planned Flow" above to simulate your upcoming salary and expenses.'}
                    </td>
                  </tr>
                ) : (
                  simulation.steps.map(step => {
                    const sourceBadge =
                      step.source === 'card'
                        ? { text: 'Credit Card Bill', bg: 'rgba(245, 158, 11, 0.14)', color: '#F59E0B' }
                        : step.source === 'loan'
                          ? { text: 'Loan EMI', bg: 'rgba(139, 92, 246, 0.14)', color: '#8B5CF6' }
                          : step.source === 'planned_income'
                            ? { text: 'Expected Income', bg: 'rgba(16, 185, 129, 0.14)', color: '#10B981' }
                            : step.source === 'planned_expense'
                              ? { text: 'Planned Spend', bg: 'rgba(59, 130, 246, 0.14)', color: '#3B82F6' }
                              : step.source === 'borrower_reimbursement'
                                ? { text: 'Borrower Inflow', bg: 'rgba(20, 184, 166, 0.16)', color: '#14B8A6' }
                                : { text: 'Custom Flow', bg: 'rgba(148, 163, 184, 0.16)', color: 'var(--text-secondary)' };

                    const rowNegBg = !step.excluded && step.isShortfall
                      ? (isLight ? 'rgba(239, 68, 68, 0.05)' : 'rgba(239, 68, 68, 0.09)')
                      : step.justRecovered && !step.excluded
                        ? (isLight ? 'rgba(16, 185, 129, 0.05)' : 'rgba(16, 185, 129, 0.08)')
                        : 'transparent';

                    const hasBreakdown = step.breakdown && step.breakdown.length > 0;
                    const isExp = expandedEventId === step.id;

                    return (
                      <React.Fragment key={step.id}>
                        <tr
                          style={{
                            borderBottom: '1px solid var(--border-color)',
                            background: rowNegBg,
                            opacity: step.excluded ? 0.45 : 1
                          }}
                        >
                          <td style={{ padding: '11px 8px' }}>
                            <button
                              type="button"
                              onClick={() => toggleEventExcluded(step.id)}
                              title={step.excluded ? 'Include in cashflow' : 'Temporarily skip to test'}
                              style={{
                                background: 'transparent',
                                border: '1px solid var(--border-color)',
                                borderRadius: 7,
                                padding: 5,
                                cursor: 'pointer',
                                color: step.excluded ? 'var(--text-muted)' : '#3B82F6',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center'
                              }}
                            >
                              {step.excluded ? <EyeOff size={14} /> : <Eye size={14} />}
                            </button>
                          </td>

                          <td style={{ padding: '11px 8px', fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                            {step.dateLabel}
                          </td>

                          <td style={{ padding: '11px 8px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', textDecoration: step.excluded ? 'line-through' : 'none' }}>
                                {step.title}
                              </span>
                              <span
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  padding: '2px 7px',
                                  borderRadius: 6,
                                  background: sourceBadge.bg,
                                  color: sourceBadge.color
                                }}
                              >
                                {sourceBadge.text}
                              </span>
                              {hasBreakdown && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedEventId(isExp ? null : step.id)}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: '#3B82F6',
                                    fontSize: 11,
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    padding: 0
                                  }}
                                >
                                  {isExp ? 'Hide items' : `${step.breakdown!.length} items`}
                                </button>
                              )}
                              {step.source === 'custom' && !isViewOnly && (
                                <span style={{ display: 'inline-flex', gap: 4, marginLeft: 4 }}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const full = customItems.find(ci => ci.id === step.id);
                                      handleEditCustomItem(full || {
                                        id: step.id,
                                        day: step.day,
                                        title: step.title,
                                        amount: step.amount,
                                        flow: step.flow
                                      });
                                    }}
                                    style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 2 }}
                                    title="Edit item"
                                  >
                                    <Edit3 size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCustomItem(step.id)}
                                    style={{ background: 'transparent', border: 'none', color: '#EF4444', cursor: 'pointer', padding: 2 }}
                                    title="Delete item"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </span>
                              )}
                            </div>
                            {step.subtitle && (
                              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                                {step.subtitle}
                              </div>
                            )}
                          </td>

                          <td
                            style={{
                              padding: '11px 8px',
                              textAlign: 'right',
                              fontSize: 13,
                              fontWeight: 800,
                              color: step.flow === 'inflow' ? '#10B981' : '#EF4444',
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {step.flow === 'inflow' ? '+' : '-'}{currencyService.format(step.amount)}
                          </td>

                          <td
                            style={{
                              padding: '11px 8px',
                              textAlign: 'right',
                              fontSize: 13.5,
                              fontWeight: 800,
                              color: step.excluded
                                ? 'var(--text-muted)'
                                : step.balanceAfter < 0
                                  ? '#EF4444'
                                  : '#10B981',
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {currencyService.format(step.balanceAfter)}
                          </td>

                          <td style={{ padding: '11px 8px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {step.excluded ? (
                              <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: 'var(--bg-secondary)', color: 'var(--text-muted)' }}>
                                Skipped
                              </span>
                            ) : step.balanceAfter < 0 ? (
                              <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: 'rgba(239, 68, 68, 0.16)', color: '#EF4444' }}>
                                Deficit {currencyService.format(step.balanceAfter)}
                              </span>
                            ) : step.justRecovered ? (
                              <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: 'rgba(16, 185, 129, 0.18)', color: '#10B981' }}>
                                Recovered
                              </span>
                            ) : (
                              <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: 'rgba(16, 185, 129, 0.12)', color: '#10B981' }}>
                                Covered
                              </span>
                            )}
                          </td>
                        </tr>

                        {isExp && hasBreakdown && (
                          <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)' }}>
                            <td colSpan={6} style={{ padding: '10px 18px 12px 48px' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                                {step.breakdown!.map((b, bi) => (
                                  <div key={bi} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-secondary)' }}>
                                    <span>
                                      {b.label} {b.sublabel ? <span style={{ opacity: 0.75 }}>({b.sublabel})</span> : null}
                                    </span>
                                    <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                                      {currencyService.format(b.amount)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
