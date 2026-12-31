import { YearWheelPicker } from '../components/YearWheelPicker';
import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Landmark,
  Target,
  Percent,
  CreditCard,
  Layers,
  TrendingUp,
  TrendingDown,
  PiggyBank,
  Eye,
  X,
  Building2,
  Clock,
  CheckCircle2,
  Printer,
  ArrowLeft
} from 'lucide-react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  Filler
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { seedDemoBudgetData } from '../services/demoBudgetSeed';
import { budgetService } from '../services/budgetService';
import { resolveSectionAndCategoryBudgets } from '../services/budgetAggregation';
import { cardService } from '../services/cardService';
import { bankAccountService, type BankAccountModel } from '../services/bankAccountService';
import { loanService, type LoanModel, calculateLoanEMIs, generateEmiSchedule } from '../services/loanService';
import { printLoanDetailsPdf } from '../services/loanPrintService';
import { getUserStorageKey } from '../services/storageHelper';
import { yearService } from '../services/yearService';
import { currencyService } from '../services/currencyService';
import { useTheme } from '../context/ThemeContext';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  Filler
);

interface DashboardViewProps {
  onOpenNewTransaction: () => void;
  onNavigateToLoan?: (loanId: string) => void;
}

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

type SectionKey = 'income' | 'savings' | 'expense';
type DashboardMode = 'combined' | 'estimate' | 'actual';

interface CategoryRowData {
  name: string;
  budget: number;
  actual: number;
  variance: number;
  pctUsed: number;
  status: 'below' | 'within' | 'over' | 'target_met';
  statusText: string;
}

// 4-Stage Color Generator for Percentages (Point 4) with Purple for >100%
export const getPercentageColor = (pct: number, isExpense: boolean = true): string => {
  if (pct > 100) return '#A855F7'; // Excess / Over 100%: Purple as requested
  if (isExpense) {
    if (pct < 50) return '#38BDF8'; // Low (< 50%): Sky / Cyan
    if (pct <= 85) return '#10B981'; // Mid range (50% - 85%): Green
    return '#F59E0B'; // High / Near limit (85% - 100%): Amber
  } else {
    // For Income & Savings
    if (pct < 50) return '#EF4444'; // Low (< 50%): Red
    if (pct < 85) return '#F59E0B'; // Mid (50% - 85%): Amber
    return '#10B981'; // Target Met (85% - 100%): Green
  }
};

// KPI Utilization Color Generator (Point 1): Green (<=70%) -> Sky (70-85%) -> Amber (85-100%) -> Red (>100%)
export const getUtilizationColor = (pct: number): string => {
  if (pct > 100) return '#EF4444'; // Over 100%: Alert / Over-utilized Red
  if (pct > 85) return '#F59E0B';  // 85% - 100%: Warning Amber
  if (pct > 70) return '#38BDF8';  // 70% - 85%: Moderate Sky Blue
  return '#10B981';                // <= 70%: Healthy Green
};

// Compact Currency Formatter: converts from base INR and prepends active currency symbol
export const formatCompactCurrency = (amountInr: number): string => {
  const cfg = currencyService.getActiveCurrencyConfig();
  const converted = currencyService.convertFromBase(amountInr);
  if (Math.abs(converted) < 0.01) {
    return `${cfg.symbol}0`;
  }
  const sign = converted > 0 ? '+' : '-';
  const abs = Math.abs(converted);
  if (abs >= 1000000) {
    return `${sign}${cfg.symbol}${(abs / 1000000).toFixed(1)}M`;
  }
  if (abs >= 1000) {
    return `${sign}${cfg.symbol}${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`;
  }
  return `${sign}${cfg.symbol}${Math.round(abs)}`;
};

export const DashboardView: React.FC<DashboardViewProps> = ({ onOpenNewTransaction, onNavigateToLoan }) => {
  const { user } = useAuth();
  const isViewOnly = Boolean(user?.isReadOnly || (user?.isMember && user?.memberPermission === 'VIEW_ONLY'));
  const { effectiveTheme } = useTheme();
  const isLight = effectiveTheme === 'light';

  // Currency reactivity
  const [currencyTick, setCurrencyTick] = useState<number>(0);
  useEffect(() => {
    const onCurChange = () => setCurrencyTick(t => t + 1);
    window.addEventListener('fintrack-currency-change', onCurChange);
    window.addEventListener('fintrack-currency-rates-updated', onCurChange);
    return () => {
      window.removeEventListener('fintrack-currency-change', onCurChange);
      window.removeEventListener('fintrack-currency-rates-updated', onCurChange);
    };
  }, []);

  // Synchronized Year State (Point 3)
  const [selectedYear, setSelectedYear] = useState<number>(() => yearService.getSelectedYear());

  // Multi-Month Selection State (Point 5): Default to current month
  const [selectedMonths, setSelectedMonths] = useState<number[]>([new Date().getMonth()]);

  // Dashboard Mode Toggle (Point 7): 'combined' | 'estimate' | 'actual'
  const [dashboardMode, setDashboardMode] = useState<DashboardMode>('combined');

  // Percentage Basis for Combined & Actual Modes: default to 'income' as requested
  const [pctBasis, setPctBasis] = useState<'estimate' | 'income'>('income');

  // Smooth Trend Chart Metric: 'income' | 'expense' | 'savings' | 'net' (Income first by default)
  type GraphDuration = '3m' | '6m' | '12m' | '3y' | '5y' | 'overall';
  const [trendMetric, setTrendMetric] = useState<'savings' | 'income' | 'expense' | 'net'>('income');
  const [trendDuration, setTrendDuration] = useState<GraphDuration>('12m');

  // Credit Card Overview Inner Section 2 (Expandable Graph, collapsed by default)
  const [isCcGraphExpanded, setIsCcGraphExpanded] = useState<boolean>(false);
  const [ccGraphDuration, setCcGraphDuration] = useState<GraphDuration>('12m');
  const [ccGraphBilledOnly, setCcGraphBilledOnly] = useState<boolean>(true);
  const [selectedCcGraphCardId, setSelectedCcGraphCardId] = useState<string>('all');

  // Mobile responsive view & single-card swipe carousel state
  const [isMobileView, setIsMobileView] = useState<boolean>(() => typeof window !== 'undefined' && window.innerWidth <= 768);
  const [mobileCardIdx, setMobileCardIdx] = useState<number>(0);
  const [mobileCardDir, setMobileCardDir] = useState<'next' | 'prev'>('next');
  const cardTouchStartX = React.useRef<number | null>(null);

  useEffect(() => {
    const onResize = () => setIsMobileView(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Drag-to-select Months State (Point 1)
  const [isDraggingMonths, setIsDraggingMonths] = useState<boolean>(false);
  const [dragStartMonth, setDragStartMonth] = useState<number | null>(null);

  // Global mouseup listener for smooth drag-to-select release
  useEffect(() => {
    const handleMouseUp = () => {
      setIsDraggingMonths(false);
      setDragStartMonth(null);
    };
    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, []);

  const [loading, setLoading] = useState<boolean>(true);

  // Synchronize year changes between Dashboard and Budget & Transactions
  useEffect(() => {
    const handleYearChange = (e: any) => {
      if (e.detail && e.detail !== selectedYear) {
        setSelectedYear(e.detail);
        if (e.detail === new Date().getFullYear()) {
          setSelectedMonths([new Date().getMonth()]);
        }
      }
    };
    window.addEventListener('fintrack-year-changed', handleYearChange);
    return () => window.removeEventListener('fintrack-year-changed', handleYearChange);
  }, [selectedYear]);

  const changeYear = (yr: number) => {
    setSelectedYear(yr);
    yearService.setSelectedYear(yr);
  };

  // Raw data from backend and local storage
  const [transactions, setTransactions] = useState<any[]>([]);
  const [backendCategories, setBackendCategories] = useState<any[]>([]);
  const [backendSubcategories, setBackendSubcategories] = useState<any[]>([]);
  const [budgetTick, setBudgetTick] = useState(0);
  const [summaryData, setSummaryData] = useState<any>({
    totalIncome: 0,
    totalExpenses: 0,
    totalSavings: 0,
    netWorth: 0,
    cashFlow: 0,
    savingsRate: 0
  });

  // Expandable sections state (Income, Savings, Expenses)
  // Point 2: DEFAULT TO COLLAPSED (false) so sections do not expand by default on refresh or reload!
  const [expandedSections, setExpandedSections] = useState<Record<SectionKey, boolean>>({
    income: false,
    savings: false,
    expense: false
  });

  const toggleSection = (sec: SectionKey) => {
    setExpandedSections(prev => ({
      ...prev,
      [sec]: !prev[sec]
    }));
  };

  // Month multi-selection handler (Point 5)
  const toggleMonth = (mIdx: number) => {
    setSelectedMonths(prev => {
      if (prev.length === 12) {
        // If all 12 months were selected, switch to just this clicked month
        return [mIdx];
      }
      if (prev.includes(mIdx)) {
        if (prev.length === 1) return prev; // keep at least 1 month
        return prev.filter(m => m !== mIdx);
      } else {
        return [...prev, mIdx].sort((a, b) => a - b);
      }
    });
  };

  // Drag-to-select Month Range (Point 1)
  const handleMonthMouseDown = (mIdx: number, e: React.MouseEvent) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      toggleMonth(mIdx);
      return;
    }
    setIsDraggingMonths(true);
    setDragStartMonth(mIdx);
    setSelectedMonths([mIdx]);
  };

  const handleMonthMouseEnter = (mIdx: number) => {
    if (isDraggingMonths && dragStartMonth !== null) {
      const start = Math.min(dragStartMonth, mIdx);
      const end = Math.max(dragStartMonth, mIdx);
      const range: number[] = [];
      for (let i = start; i <= end; i++) {
        range.push(i);
      }
      setSelectedMonths(range);
    }
  };

  const selectFullYear = () => {
    setSelectedMonths([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  };

  // Fetch all live data
  const fetchData = async () => {
    setLoading(true);
    try {
      const [sumRes, txRes, catRes, subRes] = await Promise.all([
        api.get('/dashboard/summary').catch(() => null),
        api.get('/transactions').catch(() => null),
        api.get('/categories').catch(() => null),
        api.get('/subcategories').catch(() => null),
        budgetService.fetchBudgetFromServer(selectedYear, user?.email).catch(() => null)
      ]);

      if (sumRes?.data?.success && sumRes.data.data) {
        setSummaryData(sumRes.data.data);
      }

      if (txRes?.data?.success && Array.isArray(txRes.data.data)) {
        setTransactions(txRes.data.data);
      }

      if (catRes?.data?.success && Array.isArray(catRes.data.data)) {
        setBackendCategories(catRes.data.data);
      }

      if (subRes?.data?.success && Array.isArray(subRes.data.data)) {
        setBackendSubcategories(subRes.data.data);
      }
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
    } finally {
      setBudgetTick(t => t + 1);
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    const onTxChange = () => {
      fetchData();
    };
    const onBudgetChange = (e: any) => {
      if (e?.detail?.year !== undefined && Number(e.detail.year) !== selectedYear) return;
      setBudgetTick(t => t + 1);
    };
    const onStorageChange = (e: StorageEvent) => {
      if (!e.key || e.key.includes('fintrack-budget')) {
        setBudgetTick(t => t + 1);
      }
    };
    window.addEventListener('fintrack-transactions-changed', onTxChange);
    window.addEventListener('fintrack-categories-changed', onTxChange);
    window.addEventListener('fintrack-category-updated', onTxChange);
    window.addEventListener('fintrack-cloud-sync-completed', onTxChange);
    window.addEventListener('fintrack-data-synced', onTxChange);
    window.addEventListener('fintrack-budget-changed', onBudgetChange);
    window.addEventListener('fintrack-budget-transactions-changed', onBudgetChange);
    window.addEventListener('storage', onStorageChange);
    return () => {
      window.removeEventListener('fintrack-transactions-changed', onTxChange);
      window.removeEventListener('fintrack-categories-changed', onTxChange);
      window.removeEventListener('fintrack-category-updated', onTxChange);
      window.removeEventListener('fintrack-cloud-sync-completed', onTxChange);
      window.removeEventListener('fintrack-data-synced', onTxChange);
      window.removeEventListener('fintrack-budget-changed', onBudgetChange);
      window.removeEventListener('fintrack-budget-transactions-changed', onBudgetChange);
      window.removeEventListener('storage', onStorageChange);
    };
  }, [selectedYear, user?.email]);

  // Read budgeted values from localStorage for selected year
  const budgetStore = useMemo(() => {
    try {
      if (user?.email === 'demo@fintrack.io') {
        seedDemoBudgetData();
      }
      return {
        tx: budgetService.getBudgetTransactionsMap(selectedYear, user?.email),
        direct: budgetService.getBudgetMap(selectedYear, user?.email)
      };
    } catch {
      return { tx: {}, direct: {} };
    }
  }, [selectedYear, user, budgetTick]);

  // Parse transaction date
  const parseDate = (dStr: string) => {
    if (!dStr) return null;
    const parts = dStr.split('-');
    if (parts.length >= 3) {
      return {
        year: parseInt(parts[0], 10),
        month: parseInt(parts[1], 10) - 1, // 0-based
        day: parseInt(parts[2], 10)
      };
    }
    return null;
  };

  // Helper to determine transaction section
  const getSectionForTransaction = (t: any): SectionKey => {
    const rawType = String(t.type || '').toLowerCase();
    const cat = String(t.category || '').toLowerCase();

    if (rawType === 'income' || cat.includes('salary') || cat.includes('income') || cat.includes('bonus')) {
      return 'income';
    }
    if (rawType === 'savings' || cat.includes('saving') || cat.includes('invest') || cat.includes('mutual') || cat.includes('emergency')) {
      return 'savings';
    }
    return 'expense';
  };

  // Aggregate budget estimates across DB subcategories, aliases, and synced stores
  const resolvedBudgets = useMemo(
    () =>
      resolveSectionAndCategoryBudgets({
        userEmail: user?.email,
        apiCategories: backendCategories,
        apiSubcategories: backendSubcategories,
        transactions,
        budgetTxMap: budgetStore.tx,
        budgetDirectMap: budgetStore.direct
      }),
    [user?.email, backendCategories, backendSubcategories, transactions, budgetStore]
  );

  // Build Category Breakdown for each section
  const sectionData = useMemo(() => {
    const junkNames = new Set(['ht', 'sd', 'tes', 'test', 'uncategorized']);
    const catSet: Record<SectionKey, Set<string>> = {
      income: new Set<string>(resolvedBudgets.categoriesBySection.income.map(r => r.name)),
      savings: new Set<string>(resolvedBudgets.categoriesBySection.savings.map(r => r.name)),
      expense: new Set<string>(resolvedBudgets.categoriesBySection.expense.map(r => r.name))
    };

    transactions.forEach(t => {
      const rawCat = String(t.category || '').trim();
      if (rawCat && !junkNames.has(rawCat.toLowerCase())) {
        const sec = getSectionForTransaction(t);
        const canonicalName = resolvedBudgets.resolveCategoryName(sec, rawCat);
        if (canonicalName) catSet[sec].add(canonicalName);
      }
    });

    const result: Record<SectionKey, { rows: CategoryRowData[]; totalBudget: number; totalActual: number; totalVariance: number }> = {
      income: { rows: [], totalBudget: 0, totalActual: 0, totalVariance: 0 },
      savings: { rows: [], totalBudget: 0, totalActual: 0, totalVariance: 0 },
      expense: { rows: [], totalBudget: 0, totalActual: 0, totalVariance: 0 }
    };

    (['income', 'savings', 'expense'] as SectionKey[]).forEach(sec => {
      const names = Array.from(catSet[sec]);

      const rows: CategoryRowData[] = names.map(catName => {
        // Calculate actual across all selected months
        const actual = transactions.reduce((sum, t) => {
          const p = parseDate(t.date);
          if (!p || p.year !== selectedYear) return sum;
          if (!selectedMonths.includes(p.month)) return sum;

          const tSec = getSectionForTransaction(t);
          if (tSec !== sec) return sum;

          if (resolvedBudgets.resolveCategoryName(sec, String(t.category || '')).toLowerCase() === catName.toLowerCase()) {
            return sum + (Number(t.amount) || 0);
          }
          return sum;
        }, 0);

        // Calculate budget across all selected months
        const budgetRow = resolvedBudgets.categoriesBySection[sec].find(
          r => r.name.toLowerCase() === catName.toLowerCase()
        );
        const budget = budgetRow
          ? selectedMonths.reduce((sum, m) => sum + (budgetRow.monthlyBudgets[m] || 0), 0)
          : 0;

        let variance = 0;
        let pctUsed = 0;
        let status: 'below' | 'within' | 'over' | 'target_met' = 'below';
        let statusText = 'Below Estimate';

        if (sec === 'expense') {
          variance = budget - actual;
          pctUsed = budget > 0 ? Math.round((actual / budget) * 100) : (actual > 0 ? 100 : 0);
          if (budget > 0) {
            if (actual <= budget) {
              status = 'within';
              statusText = 'Within Estimate';
            } else {
              status = 'over';
              statusText = 'Over Estimate';
            }
          } else {
            status = actual > 0 ? 'over' : 'below';
            statusText = actual > 0 ? 'Over Estimate' : 'Below Estimate';
          }
        } else {
          // Income & Savings
          variance = actual - budget;
          pctUsed = budget > 0 ? Math.round((actual / budget) * 100) : (actual > 0 ? 100 : 0);
          if (budget > 0 && actual >= budget) {
            status = 'target_met';
            statusText = 'Target Met';
          } else {
            status = 'below';
            statusText = 'Below Estimate';
          }
        }

        return {
          name: catName,
          budget,
          actual,
          variance,
          pctUsed,
          status,
          statusText
        };
      });

      const activeRows = rows.filter(r => r.actual > 0 || r.budget > 0);
      const finalRows = activeRows.length > 0 ? activeRows : rows;

      const totalBudget = finalRows.reduce((s, r) => s + r.budget, 0);
      const totalActual = finalRows.reduce((s, r) => s + r.actual, 0);
      const totalVariance = sec === 'expense' ? (totalBudget - totalActual) : (totalActual - totalBudget);

      result[sec] = {
        rows: finalRows,
        totalBudget,
        totalActual,
        totalVariance
      };
    });

    return result;
  }, [transactions, backendCategories, resolvedBudgets, selectedYear, selectedMonths]);

  const [loansVersion, setLoansVersion] = useState<number>(0);
  const [accountsVersion, setAccountsVersion] = useState<number>(0);
  useEffect(() => {
    const onLoansChanged = () => {
      setLoansVersion(v => v + 1);
    };
    const onAccountsChanged = () => {
      setAccountsVersion(v => v + 1);
    };
    window.addEventListener('fintrack-loans-changed', onLoansChanged);
    window.addEventListener('fintrack-accounts-updated', onAccountsChanged);
    window.addEventListener('fintrack-cash-updated', onAccountsChanged);
    return () => {
      window.removeEventListener('fintrack-loans-changed', onLoansChanged);
      window.removeEventListener('fintrack-accounts-updated', onAccountsChanged);
      window.removeEventListener('fintrack-cash-updated', onAccountsChanged);
    };
  }, []);

  // Overall Top Metrics & Comprehensive Net Worth Calculation (Point 4 & Point 6)
  const metrics = useMemo(() => {
    const estimateIncome = sectionData.income.totalBudget;
    const estimateExpenses = sectionData.expense.totalBudget;
    const estimateSavings = sectionData.savings.totalBudget;

    const actualIncome = sectionData.income.totalActual;
    const actualExpenses = sectionData.expense.totalActual;
    const actualSavings = sectionData.savings.totalActual;

    // Estimate mode allocation relative to income (Point 3 & 4)
    const totalEstimateAllocated = estimateExpenses + estimateSavings;
    const estimateAllocationPct = estimateIncome > 0
      ? ((totalEstimateAllocated / estimateIncome) * 100).toFixed(1)
      : '0.0';

    // Actual mode utilization relative to income (Point 3 & 4)
    const totalActualUtilized = actualExpenses + actualSavings;
    const actualUtilizationPct = actualIncome > 0
      ? ((totalActualUtilized / actualIncome) * 100).toFixed(1)
      : '0.0';

    const variance = estimateExpenses - actualExpenses;
    const budgetUsedPct = estimateExpenses > 0
      ? ((actualExpenses / estimateExpenses) * 100).toFixed(1)
      : (actualExpenses > 0 ? '100.0' : '0.0');

    const savingsRate = actualIncome > 0
      ? Math.max(0, Math.round((actualSavings / actualIncome) * 100))
      : 0;

    // 1. Liquid Accounts (Bank Accounts + Cash in Hand) from Accounts View
    let totalBankBalance = 0;
    let totalCashBalance = 0;
    try {
      const bankAccounts = bankAccountService.getActiveAccounts(user?.email);
      totalBankBalance = bankAccounts.reduce((sum, acc) => sum + (Number(acc.balance) || 0), 0);
      totalCashBalance = bankAccountService.getActiveCashBalance(user?.email);
    } catch {}

    const totalLiquidAccountsBalance = totalBankBalance + totalCashBalance;

    // Assets & Comprehensive Debt/Liability calculation (Point 6)
    let transactionCashDelta = 0;
    let totalInvestments = 0;
    let peerDebts = 0;

    transactions.forEach(t => {
      const type = String(t.type || '').toLowerCase();
      const cat = String(t.category || '').toLowerCase();
      const sub = String(t.subcategory || '').toLowerCase();
      const desc = String(t.description || '').toLowerCase();
      const amt = Number(t.amount) || 0;

      if (type === 'income' || cat.includes('salary') || cat.includes('income')) {
        transactionCashDelta += amt;
      } else if (type === 'expense') {
        transactionCashDelta -= amt;
      } else if (type === 'savings' || cat.includes('invest') || cat.includes('mutual') || cat.includes('emergency')) {
        totalInvestments += amt;
      }

      // Check for peer debt or borrowed money (Point 6)
      if (cat.includes('borrow') || sub.includes('borrow') || desc.includes('borrow') || cat.includes('debt taken')) {
        peerDebts += amt;
      }
    });

    // When bank accounts or cash exist in Accounts tab, use the real liquid account balances!
    // If no bank accounts or cash configured yet, fallback to cumulative transaction cash.
    const totalCashAssets = totalLiquidAccountsBalance > 0
      ? totalLiquidAccountsBalance
      : Math.max(0, transactionCashDelta);

    let totalLoanDebt = 0;
    let physicalAssets = 0;

    try {
      const savedLoans = localStorage.getItem(getUserStorageKey('fintrack_loans_list', user?.email));
      if (savedLoans) {
        const parsed = JSON.parse(savedLoans);
        if (Array.isArray(parsed)) {
          parsed.forEach((l: any) => {
            // Exclude loan if unchecked for Net Worth calculation
            if (l.includeInNetWorth === false) return;

            const p = Number(l.principal) || 0;
            let remaining = 0;
            if (typeof l.remainingAmount === 'number' && !isNaN(l.remainingAmount)) {
              remaining = l.remainingAmount;
            } else {
              const tenure = Number(l.tenureMonths) || 1;
              const paid = Number(l.paidMonths) || 0;
              remaining = Math.max(0, p * ((tenure - paid) / tenure));
            }
            totalLoanDebt += remaining;

            if (l.type === 'Home Loan') {
              physicalAssets += p * 1.35; // Market property asset
            } else if (l.type === 'Auto Loan') {
              physicalAssets += p * 1.1; // Vehicle asset
            }
          });
        }
      }
    } catch {}

    // Credit card current outstanding liability (Point 6)
    let ccOutstanding = 0;
    try {
      const ccTxs = transactions.filter(t => {
        const p = parseDate(t.date);
        return String(t.paymentMode || '').toLowerCase() === 'credit' && p && p.year === selectedYear && selectedMonths.includes(p.month);
      });
      ccOutstanding = ccTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0);
    } catch {}

    const totalAssets = totalCashAssets + totalInvestments + physicalAssets;
    const totalLiabilities = totalLoanDebt + ccOutstanding + peerDebts;
    const netWorth = totalAssets - totalLiabilities;

    return {
      estimateIncome,
      estimateExpenses,
      estimateSavings,
      actualIncome,
      actualExpenses,
      actualSavings,
      totalEstimateAllocated,
      estimateAllocationPct,
      totalActualUtilized,
      actualUtilizationPct,
      totalBudgeted: estimateExpenses,
      totalSpent: actualExpenses,
      variance,
      budgetUsedPct,
      totalIncome: actualIncome,
      totalSavings: actualSavings,
      netSavings: actualSavings,
      savingsRate,
      totalAssets,
      totalLiabilities,
      totalLoanDebt,
      ccOutstanding,
      peerDebts,
      totalLiquidAccountsBalance,
      totalBankBalance,
      totalCashBalance,
      netWorth: !isNaN(netWorth) ? netWorth : (summaryData.netWorth || 0)
    };
  }, [sectionData, transactions, selectedYear, selectedMonths, summaryData, loansVersion, accountsVersion]);

  // Credit Card Overview Data (Point 3 matching user Image 2)
  const [creditCards, setCreditCards] = useState<any[]>(() => {
    return cardService.getCards(user?.email);
  });

  useEffect(() => {
    setCreditCards(cardService.getCards(user?.email));
  }, [user]);

  useEffect(() => {
    const onCardsUpdated = (e: any) => {
      if (e.detail && Array.isArray(e.detail)) {
        setCreditCards(e.detail);
      } else {
        setCreditCards(cardService.getCards(user?.email));
      }
    };
    window.addEventListener('fintrack-cards-updated', onCardsUpdated);
    return () => window.removeEventListener('fintrack-cards-updated', onCardsUpdated);
  }, [user]);

  const cardStats = useMemo(() => {
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const fmtYmd = (y: number, m: number, d: number) => {
      const dt = new Date(y, m, d);
      return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
    };
    const shortFmt = (y: number, m: number, d: number) => {
      const dt = new Date(y, m, d);
      return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    };
    const isBillPayTx = (t: any) => {
      const sub = String(t.subcategory || '').toLowerCase();
      const desc = String(t.description || '').toLowerCase();
      const cat = String(t.category || '').toLowerCase();
      return (
        sub.includes('credit card bill') ||
        sub.includes('card bill payment') ||
        desc.includes('credit card bill') ||
        desc.includes('card bill payment') ||
        (desc.includes('payment towards') && desc.includes('bill')) ||
        (cat.includes('utilities') && sub.includes('bill payment'))
      );
    };

    const today = new Date();
    const todayY = today.getFullYear();
    const todayM = today.getMonth();
    const todayD = today.getDate();
    const todayYmd = fmtYmd(todayY, todayM, todayD);
    const allLoansList = loanService.getLoans(user?.email);

    return creditCards.map(c => {
      const billingDay = Number(c.billingDay) || 1;
      const cleanCardName = (c.name || '').toLowerCase().trim();
      const cleanBank = (c.bank || '').toLowerCase().trim();
      const cleanLast4 = c.last4 ? String(c.last4).trim() : '';

      // Latest GENERATED statement close date on or before today
      const stmtEndDate = todayD >= billingDay
        ? new Date(todayY, todayM, billingDay)
        : new Date(todayY, todayM - 1, billingDay);
      const stmtStartDate = new Date(stmtEndDate.getFullYear(), stmtEndDate.getMonth() - 1, billingDay);
      const cycleStartDisplay = new Date(stmtStartDate.getFullYear(), stmtStartDate.getMonth(), stmtStartDate.getDate() + 1);
      const cycleStartYmd = fmtYmd(stmtStartDate.getFullYear(), stmtStartDate.getMonth(), stmtStartDate.getDate());
      const cycleEndYmd = fmtYmd(stmtEndDate.getFullYear(), stmtEndDate.getMonth(), stmtEndDate.getDate());
      const cycleLabel = `${shortFmt(cycleStartDisplay.getFullYear(), cycleStartDisplay.getMonth(), cycleStartDisplay.getDate())} – ${shortFmt(stmtEndDate.getFullYear(), stmtEndDate.getMonth(), stmtEndDate.getDate())}`;

      const matchesCard = (t: any) => {
        const tCard = String(t.card || '').toLowerCase().trim();
        const tDesc = String(t.description || '').toLowerCase().trim();
        const mode = String(t.paymentMode || '').toLowerCase().trim();
        return (
          (Boolean(tCard) && (tCard === cleanCardName || tCard.includes(cleanCardName) || cleanCardName.includes(tCard))) ||
          (Boolean(cleanBank) && (tCard.includes(cleanBank) || tDesc.includes(cleanBank) || mode.includes(cleanBank))) ||
          (Boolean(cleanLast4) && (tCard.includes(cleanLast4) || tDesc.includes(cleanLast4))) ||
          (Boolean(cleanCardName) && (tDesc.includes(cleanCardName) || mode.includes(cleanCardName)))
        );
      };

      // Check if this generated statement was already paid after its close date
      const isCyclePaid = transactions.some(t => {
        if (!t.date || !isBillPayTx(t)) return false;
        if (!matchesCard(t)) return false;
        const tDate = String(t.date).slice(0, 10);
        return tDate > cycleEndYmd && tDate <= todayYmd;
      });

      let cycleSpend = 0;
      if (!isCyclePaid) {
        // 1. Spends dated strictly inside (stmtStart, stmtEnd]
        transactions.forEach(t => {
          if (!t.date || t.type === 'income' || isBillPayTx(t)) return;
          const pm = String(t.paymentMode || '').toLowerCase();
          if (pm !== 'credit') return;
          if (!matchesCard(t)) return;
          const tDate = String(t.date).slice(0, 10);
          if (tDate > cycleStartYmd && tDate <= cycleEndYmd) {
            cycleSpend += Number(t.amount) || 0;
          }
        });

        // 2. Linked credit-card loan EMIs dated strictly inside (stmtStart, stmtEnd]
        const candidateYms = [
          { y: stmtEndDate.getFullYear(), m: stmtEndDate.getMonth() },
          { y: stmtStartDate.getFullYear(), m: stmtStartDate.getMonth() }
        ];
        const seenEmiKeys = new Set<string>();
        allLoansList.forEach(l => {
          if (l.status === 'closed' || l.repaymentSource !== 'credit_card') return;
          const isLinked = l.linkedCardId === c.id ||
            (l.linkedCardName && l.linkedCardName.toLowerCase().trim() === cleanCardName) ||
            (l.lender && cleanCardName.includes(l.lender.toLowerCase().trim()));
          if (!isLinked) return;
          const loanDueDay = Number(l.dueDay) || 5;
          const metrics = calculateLoanEMIs(l);
          const schedule = generateEmiSchedule(l, metrics);
          candidateYms.forEach(({ y, m }) => {
            const item = schedule.find(s => s.year === y && s.month === m);
            if (!item || (item.emiAmount || 0) <= 0) return;
            const emiYmd = fmtYmd(y, m, loanDueDay);
            if (emiYmd > cycleStartYmd && emiYmd <= cycleEndYmd) {
              const key = `${l.id}-${item.index}`;
              if (seenEmiKeys.has(key)) return;
              seenEmiKeys.add(key);
              cycleSpend += item.emiAmount || 0;
            }
          });
        });
      }

      const spent = Math.round(cycleSpend * 100) / 100;
      const limit = Number(c.limit) || 100000;
      const usedPct = limit > 0 ? Math.min(100, Math.round((spent / limit) * 1000) / 10) : 0;
      const avail = c.availableBalance !== undefined && c.availableBalance !== null && !isNaN(Number(c.availableBalance))
        ? Math.max(0, Number(c.availableBalance))
        : Math.max(0, limit - spent);

      return {
        ...c,
        spent,
        limit,
        usedPct,
        avail,
        cycleLabel,
        isCyclePaid
      };
    });
  }, [creditCards, transactions, user?.email, loansVersion]);

  const totalCreditSpent = cardStats.reduce((sum, c) => sum + c.spent, 0);

  const totalCreditLimit = useMemo(() => {
    const primaryCards = cardStats.filter(c => !c.isAddon);
    return primaryCards.length > 0
      ? primaryCards.reduce((sum, c) => sum + (Number(c.limit) || 0), 0)
      : cardStats.reduce((sum, c) => sum + (Number(c.limit) || 0), 0);
  }, [cardStats]);

  const totalCreditAvailable = useMemo(() => {
    const primaryCards = cardStats.filter(c => !c.isAddon);
    return primaryCards.length > 0
      ? primaryCards.reduce((sum, c) => sum + (Number(c.avail) || 0), 0)
      : cardStats.reduce((sum, c) => sum + (Number(c.avail) || 0), 0);
  }, [cardStats]);

  // Right-Side Portfolio Inspector Drawer State
  const [activeDrawer, setActiveDrawer] = useState<'bank_accounts' | 'credit_cards' | 'active_loans' | 'monthly_emi' | null>(null);
  const [selectedLoanDetail, setSelectedLoanDetail] = useState<any | null>(null);

  // Bank Accounts State
  const [bankAccountsList, setBankAccountsList] = useState<BankAccountModel[]>(() => {
    try {
      return bankAccountService.getActiveAccounts(user?.email);
    } catch {
      return [];
    }
  });

  const [cashWallet, setCashWallet] = useState(() => {
    try {
      return bankAccountService.getCashBalance(user?.email);
    } catch {
      return { balance: 0, lastUpdated: '' };
    }
  });

  // Loans State
  const [allLoansList, setAllLoansList] = useState<LoanModel[]>(() => {
    try {
      return loanService.getLoans(user?.email);
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      setBankAccountsList(bankAccountService.getActiveAccounts(user?.email));
      setCashWallet(bankAccountService.getCashBalance(user?.email));
      setAllLoansList(loanService.getLoans(user?.email));
    } catch {}
  }, [user, accountsVersion, loansVersion]);

  // Handle ESC key to close drawer or return from loan detail
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeDrawer) {
        if (selectedLoanDetail) {
          setSelectedLoanDetail(null);
        } else {
          setActiveDrawer(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeDrawer, selectedLoanDetail]);

  const totalBankAccountsBalance = useMemo(() => {
    return bankAccountsList.reduce((sum, acc) => sum + (Number(acc.balance) || 0), 0);
  }, [bankAccountsList]);

  // Active Loans (Strictly active only - excluding closed loans)
  const activeLoansList = useMemo(() => {
    return allLoansList.filter(l => {
      if (l.status === 'closed') return false;
      const emiMetrics = calculateLoanEMIs(l);
      if (emiMetrics.isClosed) return false;
      return true;
    });
  }, [allLoansList]);

  const activeLoansDetails = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    return activeLoansList.map(loan => {
      const emiMetrics = calculateLoanEMIs(loan);
      const schedule = generateEmiSchedule(loan, emiMetrics);
      const currentMonthItem = schedule.find(s => s.year === currentYear && s.month === currentMonth);
      const isCurrentMonthPaid = currentMonthItem ? currentMonthItem.status === 'paid' : false;

      return {
        ...loan,
        emiMetrics,
        schedule,
        isCurrentMonthPaid,
        currentMonthDueDay: loan.dueDay || 5
      };
    });
  }, [activeLoansList]);

  const totalActiveLoansPrincipal = useMemo(() => {
    return activeLoansDetails.reduce((sum, l) => sum + (Number(l.principal) || 0), 0);
  }, [activeLoansDetails]);

  const totalActiveLoansRemaining = useMemo(() => {
    return activeLoansDetails.reduce((sum, l) => sum + (Number(l.emiMetrics.remaining) || 0), 0);
  }, [activeLoansDetails]);

  const totalMonthlyEmi = useMemo(() => {
    return activeLoansDetails.reduce((sum, l) => sum + (Number(l.emiMetrics.emi) || 0), 0);
  }, [activeLoansDetails]);

  const activeLoansWithEmiCount = useMemo(() => {
    return activeLoansDetails.filter(l => l.emiMetrics.emi > 0).length;
  }, [activeLoansDetails]);

  // Monthly Trade Statistics (Profit / Loss / Even) for Month Selector (Point 2)
  const monthlyTrades = useMemo(() => {
    const trades: { [month: number]: { income: number; expense: number; net: number; status: 'profit' | 'loss' | 'even' } } = {};
    for (let m = 0; m < 12; m++) {
      let mInc = 0;
      let mExp = 0;
      transactions.forEach(t => {
        const p = parseDate(t.date);
        if (p && p.year === selectedYear && p.month === m) {
          const sec = getSectionForTransaction(t);
          if (sec === 'income') mInc += (Number(t.amount) || 0);
          else if (sec === 'expense') mExp += (Number(t.amount) || 0);
        }
      });
      const net = mInc - mExp;
      trades[m] = {
        income: mInc,
        expense: mExp,
        net,
        status: net > 0 ? 'profit' : net < 0 ? 'loss' : 'even'
      };
    }
    return trades;
  }, [transactions, selectedYear, currencyTick]);

  // Full Year Trade Statistics (sum across all 12 months for Full Year button)
  const fullYearTrade = useMemo(() => {
    let income = 0;
    let expense = 0;
    Object.values(monthlyTrades).forEach(t => {
      income += t.income;
      expense += t.expense;
    });
    const net = income - expense;
    return {
      income,
      expense,
      net,
      status: net > 0 ? 'profit' : net < 0 ? 'loss' : 'even'
    };
  }, [monthlyTrades, currencyTick]);

  // Helper to build month timeline slots for 3M, 6M, 12M, 3Y, 5Y, Overall
  const buildDurationMonths = (duration: GraphDuration) => {
    const now = new Date();
    const anchorMonth = selectedYear === now.getFullYear() ? now.getMonth() : 11;
    const slots: { year: number; month: number; label: string }[] = [];

    if (duration === '12m') {
      for (let m = 0; m < 12; m++) {
        slots.push({ year: selectedYear, month: m, label: MONTH_NAMES[m] });
      }
      return slots;
    }

    if (duration === '3m' || duration === '6m') {
      const count = duration === '3m' ? 3 : 6;
      for (let i = count - 1; i >= 0; i--) {
        const d = new Date(selectedYear, anchorMonth - i, 1);
        const y = d.getFullYear();
        const m = d.getMonth();
        const yrShort = String(y).slice(-2);
        slots.push({
          year: y,
          month: m,
          label: y === selectedYear ? MONTH_NAMES[m] : `${MONTH_NAMES[m]} '${yrShort}`
        });
      }
      return slots;
    }

    if (duration === '3y' || duration === '5y') {
      const yearsCount = duration === '3y' ? 3 : 5;
      const startYear = selectedYear - (yearsCount - 1);
      for (let y = startYear; y <= selectedYear; y++) {
        const yrShort = String(y).slice(-2);
        const maxM = y === selectedYear ? anchorMonth : 11;
        for (let m = 0; m <= maxM; m++) {
          slots.push({ year: y, month: m, label: `${MONTH_NAMES[m]} '${yrShort}` });
        }
      }
      return slots;
    }

    // 'overall': from earliest transaction year up to selectedYear
    let minYear = selectedYear;
    transactions.forEach(t => {
      const p = parseDate(t.date);
      if (p && p.year >= 2000 && p.year < minYear) {
        minYear = p.year;
      }
    });
    for (let y = minYear; y <= selectedYear; y++) {
      const yrShort = String(y).slice(-2);
      const maxM = y === selectedYear ? 11 : 11;
      for (let m = 0; m <= maxM; m++) {
        slots.push({
          year: y,
          month: m,
          label: minYear === selectedYear ? MONTH_NAMES[m] : `${MONTH_NAMES[m]} '${yrShort}`
        });
      }
    }
    return slots;
  };

  // Smooth Cumulative Trend Chart Data across selected duration
  const trendMonths = useMemo(
    () => buildDurationMonths(trendDuration),
    [trendDuration, selectedYear, transactions]
  );

  const smoothTrendChartData = useMemo(() => {
    let cumEst = 0;
    let cumAct = 0;
    const estCumulative: number[] = [];
    const actCumulative: number[] = [];

    // Cache resolved budgets per year for multi-year durations
    const budgetsByYear: Record<number, ReturnType<typeof resolveSectionAndCategoryBudgets>> = {
      [selectedYear]: resolvedBudgets
    };
    const getYearBudgets = (yr: number) => {
      if (!budgetsByYear[yr]) {
        const txMap = budgetService.getBudgetMap(yr, user?.email);
        budgetsByYear[yr] = resolveSectionAndCategoryBudgets({
          userEmail: user?.email,
          apiCategories: backendCategories,
          apiSubcategories: backendSubcategories,
          transactions,
          budgetTxMap: txMap,
          budgetDirectMap: {}
        });
      }
      return budgetsByYear[yr];
    };

    trendMonths.forEach(({ year: yr, month: m }) => {
      let mEst = 0;
      let mAct = 0;
      const yrBudgets = getYearBudgets(yr);

      if (trendMetric === 'income') {
        mEst += yrBudgets.sectionMonthlyTotals.income[m] || 0;
        transactions.forEach(t => {
          const p = parseDate(t.date);
          if (p && p.year === yr && p.month === m && getSectionForTransaction(t) === 'income') {
            mAct += (Number(t.amount) || 0);
          }
        });
      } else if (trendMetric === 'expense') {
        mEst += yrBudgets.sectionMonthlyTotals.expense[m] || 0;
        transactions.forEach(t => {
          const p = parseDate(t.date);
          if (p && p.year === yr && p.month === m && getSectionForTransaction(t) === 'expense') {
            mAct += (Number(t.amount) || 0);
          }
        });
      } else if (trendMetric === 'savings') {
        mEst += yrBudgets.sectionMonthlyTotals.savings[m] || 0;
        transactions.forEach(t => {
          const p = parseDate(t.date);
          if (p && p.year === yr && p.month === m && getSectionForTransaction(t) === 'savings') {
            mAct += (Number(t.amount) || 0);
          }
        });
      } else {
        // Net Surplus (Income - Expense)
        const incEst = yrBudgets.sectionMonthlyTotals.income[m] || 0;
        const expEst = yrBudgets.sectionMonthlyTotals.expense[m] || 0;
        let incAct = 0, expAct = 0;
        transactions.forEach(t => {
          const p = parseDate(t.date);
          if (p && p.year === yr && p.month === m) {
            const sec = getSectionForTransaction(t);
            if (sec === 'income') incAct += (Number(t.amount) || 0);
            if (sec === 'expense') expAct += (Number(t.amount) || 0);
          }
        });
        mEst = Math.max(0, incEst - expEst);
        mAct = Math.max(0, incAct - expAct);
      }

      cumEst += currencyService.convertFromBase(mEst);
      cumAct += currencyService.convertFromBase(mAct);

      estCumulative.push(Math.round(cumEst));
      actCumulative.push(Math.round(cumAct));
    });

    const primaryColor = trendMetric === 'income' ? '#10B981' : trendMetric === 'expense' ? '#EF4444' : '#3B82F6';
    const metricName = trendMetric === 'savings' ? 'Savings' : trendMetric === 'income' ? 'Income' : trendMetric === 'expense' ? 'Expenses' : 'Net Surplus';

    const datasets: any[] = [];

    if (dashboardMode === 'estimate') {
      datasets.push({
        label: `Estimate ${metricName} (Cumulative)`,
        data: estCumulative,
        borderColor: primaryColor,
        borderWidth: 2.5,
        fill: true,
        backgroundColor: (context: any) => {
          const chart = context.chart;
          const { ctx, chartArea } = chart;
          if (!chartArea) return `${primaryColor}22`;
          const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          gradient.addColorStop(0, `${primaryColor}55`);
          gradient.addColorStop(1, `${primaryColor}00`);
          return gradient;
        },
        tension: 0.45,
        cubicInterpolationMode: 'monotone',
        pointRadius: 0,
        pointHoverRadius: 6,
        pointHoverBackgroundColor: primaryColor,
        pointHoverBorderColor: '#fff',
        pointHoverBorderWidth: 2
      });
    } else if (dashboardMode === 'actual') {
      datasets.push({
        label: `Actual ${metricName} (Cumulative)`,
        data: actCumulative,
        borderColor: primaryColor,
        borderWidth: 2.5,
        fill: true,
        backgroundColor: (context: any) => {
          const chart = context.chart;
          const { ctx, chartArea } = chart;
          if (!chartArea) return `${primaryColor}22`;
          const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          gradient.addColorStop(0, `${primaryColor}55`);
          gradient.addColorStop(1, `${primaryColor}00`);
          return gradient;
        },
        tension: 0.45,
        cubicInterpolationMode: 'monotone',
        pointRadius: 0,
        pointHoverRadius: 6,
        pointHoverBackgroundColor: primaryColor,
        pointHoverBorderColor: '#fff',
        pointHoverBorderWidth: 2
      });
    } else {
      // Combined mode: Estimate Target (dashed) + Actual Cumulative (glowing curve)
      datasets.push({
        label: `Estimate Target`,
        data: estCumulative,
        borderColor: 'rgba(148, 163, 184, 0.6)',
        borderWidth: 2,
        borderDash: [5, 5],
        fill: false,
        tension: 0.45,
        cubicInterpolationMode: 'monotone',
        pointRadius: 0,
        pointHoverRadius: 4
      });
      datasets.push({
        label: `Actual Cumulative`,
        data: actCumulative,
        borderColor: primaryColor,
        borderWidth: 2.5,
        fill: true,
        backgroundColor: (context: any) => {
          const chart = context.chart;
          const { ctx, chartArea } = chart;
          if (!chartArea) return `${primaryColor}22`;
          const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          gradient.addColorStop(0, `${primaryColor}55`);
          gradient.addColorStop(1, `${primaryColor}00`);
          return gradient;
        },
        tension: 0.45,
        cubicInterpolationMode: 'monotone',
        pointRadius: 0,
        pointHoverRadius: 6,
        pointHoverBackgroundColor: primaryColor,
        pointHoverBorderColor: '#fff',
        pointHoverBorderWidth: 2
      });
    }

    return {
      labels: trendMonths.map(s => s.label),
      datasets
    };
  }, [resolvedBudgets, transactions, selectedYear, trendMetric, trendMonths, dashboardMode, currencyTick, backendCategories, backendSubcategories, user?.email]);

  // Credit Card Usage Graph Data (Inner Section 2 of Credit Card Overview)
  const ccGraphMonths = useMemo(
    () => buildDurationMonths(ccGraphDuration),
    [ccGraphDuration, selectedYear, transactions]
  );

  const ccUsageChartData = useMemo(() => {
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const fmtYmd = (y: number, m: number, d: number) => {
      const dt = new Date(y, m, d);
      return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
    };
    const isBillPayTx = (t: any) => {
      const sub = String(t.subcategory || '').toLowerCase();
      const desc = String(t.description || '').toLowerCase();
      const cat = String(t.category || '').toLowerCase();
      return (
        sub.includes('credit card bill') ||
        sub.includes('card bill payment') ||
        desc.includes('credit card bill') ||
        desc.includes('card bill payment') ||
        (desc.includes('payment towards') && desc.includes('bill')) ||
        (cat.includes('utilities') && sub.includes('bill payment'))
      );
    };
    const allLoansList = loanService.getLoans(user?.email);

    const targetCards = selectedCcGraphCardId === 'all'
      ? cardStats
      : cardStats.filter(c => c.id === selectedCcGraphCardId);

    const datasets = targetCards.map(card => {
      const accent = card.accent || '#3B82F6';
      const billingDay = Number(card.billingDay) || 1;
      const cleanCardName = (card.name || '').toLowerCase().trim();
      const cleanBank = (card.bank || '').toLowerCase().trim();
      const cleanLast4 = card.last4 ? String(card.last4).trim() : '';

      const matchesCard = (t: any) => {
        const tCard = String(t.card || '').toLowerCase().trim();
        const tDesc = String(t.description || '').toLowerCase().trim();
        const mode = String(t.paymentMode || '').toLowerCase().trim();
        return (
          (Boolean(tCard) && (tCard === cleanCardName || tCard.includes(cleanCardName) || cleanCardName.includes(tCard))) ||
          (Boolean(cleanBank) && (tCard.includes(cleanBank) || tDesc.includes(cleanBank) || mode.includes(cleanBank))) ||
          (Boolean(cleanLast4) && (tCard.includes(cleanLast4) || tDesc.includes(cleanLast4))) ||
          (Boolean(cleanCardName) && (tDesc.includes(cleanCardName) || mode.includes(cleanCardName)))
        );
      };

      // Precompute schedules for all active loans linked to this credit card
      const linkedLoanSchedules = allLoansList
        .filter(l => {
          if (l.status === 'closed' || l.repaymentSource !== 'credit_card') return false;
          return (
            l.linkedCardId === card.id ||
            (l.linkedCardName && l.linkedCardName.toLowerCase().trim() === cleanCardName) ||
            (l.lender && cleanCardName.includes(l.lender.toLowerCase().trim()))
          );
        })
        .map(l => {
          const metrics = calculateLoanEMIs(l);
          return {
            loan: l,
            loanDueDay: Number(l.dueDay) || 5,
            schedule: generateEmiSchedule(l, metrics)
          };
        });

      const today = new Date();
      const todayY = today.getFullYear();
      const todayM = today.getMonth();
      const todayYmd = fmtYmd(todayY, todayM, today.getDate());

      const monthlyData = ccGraphMonths.map(({ year: yr, month: m }) => {
        const stmtEnd = new Date(yr, m, billingDay);
        const stmtStart = new Date(stmtEnd.getFullYear(), stmtEnd.getMonth() - 1, billingDay);
        const nextStmtEnd = new Date(stmtEnd.getFullYear(), stmtEnd.getMonth() + 1, billingDay);
        const cycleStartYmd = fmtYmd(stmtStart.getFullYear(), stmtStart.getMonth(), stmtStart.getDate());
        const cycleEndYmd = fmtYmd(stmtEnd.getFullYear(), stmtEnd.getMonth(), stmtEnd.getDate());
        const nextStmtEndYmd = fmtYmd(nextStmtEnd.getFullYear(), nextStmtEnd.getMonth(), nextStmtEnd.getDate());
        const isCurrentOrFutureMonth = yr > todayY || (yr === todayY && m >= todayM);

        // In "Billed Only" mode (default ON): only show generated bills not yet paid
        if (ccGraphBilledOnly) {
          if (cycleEndYmd > todayYmd) return 0; // statement not generated yet
          const isCyclePaid = transactions.some(t => {
            if (!t.date || !isBillPayTx(t)) return false;
            if (!matchesCard(t)) return false;
            const tDate = String(t.date).slice(0, 10);
            return tDate > cycleEndYmd && tDate <= nextStmtEndYmd;
          });
          if (isCyclePaid) return 0;
        }

        // 1. Regular credit spends inside (stmtStart, stmtEnd]
        let cycleSpend = transactions.reduce((sum, t) => {
          if (!t.date || t.type === 'income' || isBillPayTx(t)) return sum;
          const pm = String(t.paymentMode || '').toLowerCase();
          if (pm !== 'credit') return sum;
          if (!matchesCard(t)) return sum;
          const tDate = String(t.date).slice(0, 10);
          if (tDate > cycleStartYmd && tDate <= cycleEndYmd) {
            return sum + (Number(t.amount) || 0);
          }
          return sum;
        }, 0);

        // 2. Linked credit-card loan EMIs inside (stmtStart, stmtEnd]
        const candidateYms = [
          { y: stmtEnd.getFullYear(), m: stmtEnd.getMonth() },
          { y: stmtStart.getFullYear(), m: stmtStart.getMonth() }
        ];
        const seenKeys = new Set<string>();
        let cycleEmis = 0;
        let unpaidCycleEmis = 0;
        linkedLoanSchedules.forEach(({ loan, loanDueDay, schedule }) => {
          candidateYms.forEach(({ y, m: cm }) => {
            const item = schedule.find(s => s.year === y && s.month === cm);
            if (!item || (item.emiAmount || 0) <= 0) return;
            const emiYmd = fmtYmd(y, cm, loanDueDay);
            if (emiYmd > cycleStartYmd && emiYmd <= cycleEndYmd) {
              const key = `${loan.id}-${item.index}`;
              if (seenKeys.has(key)) return;
              seenKeys.add(key);
              cycleEmis += item.emiAmount || 0;
              if (item.status !== 'paid') unpaidCycleEmis += item.emiAmount || 0;
            }
          });
        });

        // In "Billed Only" mode, suppress already-paid past cycles so old flat EMI history doesn't repeat
        if (ccGraphBilledOnly && !isCurrentOrFutureMonth && unpaidCycleEmis === 0 && cycleSpend === 0) {
          return 0;
        }

        const cycleTotal = cycleSpend + cycleEmis;
        return Math.round(currencyService.convertFromBase(cycleTotal));
      });

      const isSingle = targetCards.length === 1;
      return {
        label: `${card.name} (••${card.last4})`,
        data: monthlyData,
        borderColor: accent,
        borderWidth: 2.5,
        fill: isSingle,
        backgroundColor: isSingle ? `${accent}26` : 'transparent',
        tension: 0.4,
        cubicInterpolationMode: 'monotone' as const,
        pointRadius: ccGraphMonths.length <= 12 ? 3 : 0,
        pointHoverRadius: 6,
        pointBackgroundColor: accent
      };
    });

    return {
      labels: ccGraphMonths.map(s => s.label),
      datasets
    };
  }, [cardStats, selectedCcGraphCardId, ccGraphMonths, transactions, currencyTick, user?.email, loansVersion, ccGraphBilledOnly]);

  // Smooth Chart config
  const smoothChartOptions: any = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      mode: 'index',
      intersect: false
    },
    plugins: {
      legend: {
        position: 'top',
        align: isMobileView ? 'center' : 'end',
        labels: {
          color: isLight ? '#475569' : '#94A3B8',
          font: { family: 'Plus Jakarta Sans', size: isMobileView ? 8.5 : 11, weight: '600' },
          boxWidth: isMobileView ? 6 : 10,
          boxHeight: isMobileView ? 6 : 10,
          padding: isMobileView ? 6 : 12,
          usePointStyle: true
        }
      },
      tooltip: {
        backgroundColor: isLight ? '#FFFFFF' : '#1E293B',
        titleColor: isLight ? '#0F172A' : '#F8FAFC',
        bodyColor: isLight ? '#334155' : '#CBD5E1',
        borderColor: isLight ? '#E2E8F0' : '#334155',
        borderWidth: 1,
        padding: 10,
        cornerRadius: 8,
        callbacks: {
          label: (ctx: any) => ` ${ctx.dataset.label}: ${currencyService.format(ctx.raw)}`
        }
      }
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { color: isLight ? '#64748B' : '#94A3B8', font: { family: 'Plus Jakarta Sans', size: isMobileView ? 8 : 11, weight: '500' } }
      },
      y: {
        border: { dash: [4, 4] },
        grid: { color: isLight ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.04)' },
        ticks: {
          color: isLight ? '#64748B' : '#94A3B8',
          font: { family: 'Plus Jakarta Sans', size: isMobileView ? 8 : 11 },
          precision: 0,
          callback: (val: any) => currencyService.format(val)
        }
      }
    }
  };

  // Dedicated options for Credit Card Usage Graph (never shows negative ticks or repeated ₹0/₹1 when all points are 0)
  const ccUsageChartOptions: any = {
    ...smoothChartOptions,
    plugins: {
      ...smoothChartOptions.plugins,
      legend: {
        ...smoothChartOptions.plugins.legend,
        display: !isMobileView
      }
    },
    scales: {
      ...smoothChartOptions.scales,
      y: {
        ...smoothChartOptions.scales.y,
        beginAtZero: true,
        min: 0,
        suggestedMax: 1000,
        ticks: {
          ...smoothChartOptions.scales.y.ticks,
          precision: 0,
          callback: (val: any) => {
            const n = Math.max(0, Math.round(Number(val) || 0));
            if (isMobileView) {
              if (n >= 100000) return `${(n / 100000).toFixed(1).replace(/\.0$/, '')}L`;
              if (n >= 1000) return `${Math.round(n / 1000)}k`;
              return String(n);
            }
            return currencyService.format(n);
          }
        }
      }
    }
  };

  // High-level statistics for the Full-Width Growth Trend Panel (Point 4)
  const trendStats = useMemo(() => {
    const monthlyVals: number[] = [];
    trendMonths.forEach(({ year: yr, month: m }) => {
      let val = 0;
      if (trendMetric === 'income') {
        transactions.forEach(t => {
          const p = parseDate(t.date);
          if (p && p.year === yr && p.month === m && getSectionForTransaction(t) === 'income') {
            val += (Number(t.amount) || 0);
          }
        });
      } else if (trendMetric === 'expense') {
        transactions.forEach(t => {
          const p = parseDate(t.date);
          if (p && p.year === yr && p.month === m && getSectionForTransaction(t) === 'expense') {
            val += (Number(t.amount) || 0);
          }
        });
      } else if (trendMetric === 'savings') {
        transactions.forEach(t => {
          const p = parseDate(t.date);
          if (p && p.year === yr && p.month === m && getSectionForTransaction(t) === 'savings') {
            val += (Number(t.amount) || 0);
          }
        });
      } else {
        // net
        let inc = 0, exp = 0;
        transactions.forEach(t => {
          const p = parseDate(t.date);
          if (p && p.year === yr && p.month === m) {
            const sec = getSectionForTransaction(t);
            if (sec === 'income') inc += (Number(t.amount) || 0);
            else if (sec === 'expense') exp += (Number(t.amount) || 0);
          }
        });
        val = inc - exp;
      }
      monthlyVals.push(val);
    });

    const total = monthlyVals.reduce((a, b) => a + b, 0);
    const avg = monthlyVals.length > 0 ? Math.round(total / monthlyVals.length) : 0;
    let peakVal = -Infinity;
    let peakMonthIdx = 0;
    monthlyVals.forEach((v, idx) => {
      if (v > peakVal) {
        peakVal = v;
        peakMonthIdx = idx;
      }
    });

    return {
      total,
      avg,
      peakVal: peakVal === -Infinity ? 0 : peakVal,
      peakMonth: trendMonths[peakMonthIdx]?.label || MONTH_NAMES[0]
    };
  }, [transactions, trendMonths, trendMetric, currencyTick]);

  if (loading && transactions.length === 0) {
    return (
      <main
        className="fintrack-page-container"
        style={{
          minHeight: 'calc(100vh - 140px)',
          display: 'flex',
          flexDirection: 'column',
          gap: 24,
          padding: '28px 24px',
          boxSizing: 'border-box'
        }}
      >
        <style>{`
          @keyframes ftDashSpin {
            to { transform: rotate(360deg); }
          }
          @keyframes ftDashSpinRev {
            to { transform: rotate(-360deg); }
          }
          @keyframes ftDashPulse {
            0%, 100% { opacity: 0.55; transform: scale(0.96); }
            50% { opacity: 1; transform: scale(1.04); }
          }
          @keyframes ftDashBar {
            0% { transform: translateX(-100%); }
            100% { transform: translateX(250%); }
          }
          @keyframes ftSkeletonShimmer {
            0% { background-position: -200% 0; }
            100% { background-position: 200% 0; }
          }
          .ft-dash-skel {
            border-radius: 14px;
            background: ${isLight
              ? 'linear-gradient(90deg, rgba(226,232,240,0.65) 25%, rgba(241,245,249,0.95) 50%, rgba(226,232,240,0.65) 75%)'
              : 'linear-gradient(90deg, rgba(30,41,59,0.55) 25%, rgba(51,65,85,0.7) 50%, rgba(30,41,59,0.55) 75%)'};
            background-size: 200% 100%;
            animation: ftSkeletonShimmer 1.6s ease-in-out infinite;
            border: 1px solid var(--border-color);
          }
        `}</style>

        {/* Centered Animated Brand Loader */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
            padding: '28px 16px 12px'
          }}
        >
          <div style={{ position: 'relative', width: 68, height: 68, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: '50%',
                border: '2.5px solid transparent',
                borderTopColor: '#6366F1',
                borderRightColor: '#3B82F6',
                animation: 'ftDashSpin 1.1s linear infinite'
              }}
            />
            <div
              style={{
                position: 'absolute',
                inset: 8,
                borderRadius: '50%',
                border: '2px solid transparent',
                borderBottomColor: '#10B981',
                borderLeftColor: '#8B5CF6',
                animation: 'ftDashSpinRev 1.5s linear infinite'
              }}
            />
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: 'linear-gradient(135deg, #6366F1 0%, #3B82F6 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#FFFFFF',
                boxShadow: '0 6px 18px rgba(99, 102, 241, 0.45)',
                animation: 'ftDashPulse 1.8s ease-in-out infinite'
              }}
            >
              <CreditCard size={18} />
            </div>
          </div>

          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
              Syncing your financial overview
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
              Loading live balances, billing cycles, loans &amp; budgets...
            </div>
          </div>

          {/* Smooth Indeterminate Progress Track */}
          <div
            style={{
              width: 240,
              maxWidth: '80vw',
              height: 4,
              borderRadius: 999,
              background: isLight ? 'rgba(99,102,241,0.14)' : 'rgba(99,102,241,0.2)',
              overflow: 'hidden',
              position: 'relative'
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                width: '40%',
                borderRadius: 999,
                background: 'linear-gradient(90deg, #6366F1, #3B82F6, #10B981)',
                animation: 'ftDashBar 1.3s cubic-bezier(0.4, 0, 0.2, 1) infinite'
              }}
            />
          </div>
        </div>

        {/* Modern Skeleton Preview Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="ft-dash-skel" style={{ height: 104, animationDelay: `${i * 0.12}s` }} />
          ))}
        </div>
        <div className="ft-dash-skel" style={{ height: 220, animationDelay: '0.25s' }} />
      </main>
    );
  }

  // Month selection label helper with compact contiguous range formatting
  const getSelectedMonthLabel = () => {
    if (selectedMonths.length === 12) return 'Full Year (12 mos)';
    if (selectedMonths.length === 1) return `${MONTH_NAMES[selectedMonths[0]]}`;
    const sorted = [...selectedMonths].sort((a, b) => a - b);
    const isContiguous = sorted.every((m, idx) => idx === 0 || m === sorted[idx - 1] + 1);
    if (isContiguous && sorted.length > 2) {
      return `${MONTH_NAMES[sorted[0]]} - ${MONTH_NAMES[sorted[sorted.length - 1]]} (${sorted.length} mos)`;
    }
    if (sorted.length > 3) {
      return `${MONTH_NAMES[sorted[0]]}, ${MONTH_NAMES[sorted[1]]} +${sorted.length - 2} (${sorted.length} mos)`;
    }
    return `${sorted.map(m => MONTH_NAMES[m]).join(', ')} (${sorted.length} mos)`;
  };

  return (
    <main className="fintrack-page-container">
      {/* 1. Page Header matching Image 1 */}
      <div className="page-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14, marginBottom: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              background: 'rgba(139, 92, 246, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#8B5CF6'
            }}
          >
            <Target size={22} />
          </div>
          <div>
            <h1 className="page-title" style={{ margin: 0, fontSize: 22 }}>
              {dashboardMode === 'combined'
                ? 'Financial Performance & Tracking'
                : dashboardMode === 'estimate'
                ? 'Budget Plan & Allocations'
                : 'Real-time Cash Flow & Spending'}
            </h1>
            <p className="page-subtitle" style={{ margin: '2px 0 0', fontSize: 13 }}>
              {dashboardMode === 'combined'
                ? 'Unified overview comparing estimated targets with real cash flow & wealth metrics'
                : dashboardMode === 'estimate'
                ? 'Estimated income targets, expense caps & planned savings allocations'
                : 'Verified actual income receipts, real expenditures & realized savings surplus'}
            </p>
          </div>
        </div>
      </div>

      {/* 2. PERFORMANCE & NET WORTH SUMMARY (Positioned right at the top under Page Header) */}
      <div className="dashboard-kpi-grid">
        {/* Card 1: COMPREHENSIVE NET WORTH (Moved to Top #1 Position as requested) */}
        <div
          className="kpi-card dashboard-net-worth-card"
          style={{
            padding: '13px 18px',
            borderLeft: '4px solid #8B5CF6',
            background: 'var(--bg-secondary)',
            borderRadius: 12,
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span className="kpi-title" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>TOTAL NET WORTH</span>
              <div className="kpi-value" style={{ marginTop: 2, fontSize: 24, fontWeight: 800, color: '#8B5CF6', lineHeight: 1.15 }}>
                {currencyService.format(metrics.netWorth)}
              </div>
            </div>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: 'rgba(139, 92, 246, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8B5CF6' }}>
              <Landmark size={16} />
            </div>
          </div>
          <div className="dashboard-kpi-footer-row" style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', fontSize: 11.5, flexWrap: 'wrap', gap: 6 }}>
            <span style={{ color: 'var(--text-muted)' }}>
              Assets: <strong style={{ color: '#10B981' }}>{currencyService.format(metrics.totalAssets)}</strong>
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              Debts: <strong style={{ color: '#EF4444' }}>-{currencyService.format(metrics.totalLiabilities)}</strong>
            </span>
          </div>
        </div>

        {/* Card 2: AVAILABLE LIQUID FUNDS (BANK & CASH IN HAND) */}
        <div
          className="kpi-card"
          style={{
            padding: '13px 18px',
            borderLeft: '4px solid #10B981',
            background: 'var(--bg-secondary)',
            borderRadius: 12,
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span className="kpi-title" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                AVAILABLE LIQUID FUNDS
              </span>
              <div className="kpi-value" style={{ marginTop: 2, fontSize: 24, fontWeight: 800, color: '#10B981', lineHeight: 1.15 }}>
                {currencyService.format(metrics.totalLiquidAccountsBalance)}
              </div>
            </div>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: 'rgba(16, 185, 129, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10B981' }}>
              <PiggyBank size={16} />
            </div>
          </div>
          <div className="dashboard-kpi-footer-row" style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', fontSize: 11.5, flexWrap: 'wrap', gap: 6 }}>
            <span style={{ color: 'var(--text-muted)' }}>
              Bank: <strong style={{ color: 'var(--text-primary)' }}>{currencyService.format(metrics.totalBankBalance)}</strong>
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              Cash: <strong style={{ color: 'var(--text-primary)' }}>{currencyService.format(metrics.totalCashBalance)}</strong>
            </span>
          </div>
        </div>

        {/* Card 3: Dynamic KPI Card based on Toggle Mode with 4-level color coding */}
        {dashboardMode === 'estimate' && (() => {
          const kpiPct = parseFloat(metrics.estimateAllocationPct);
          const kpiColor = getUtilizationColor(kpiPct);
          return (
            <div
              className="kpi-card"
              style={{
                padding: '13px 18px',
                borderLeft: `4px solid ${kpiColor}`,
                background: 'var(--bg-secondary)',
                borderRadius: 12,
                boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span className="kpi-title" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    ESTIMATE INCOME UTILIZATION
                  </span>
                  <div
                    className="kpi-value"
                    style={{
                      marginTop: 2,
                      fontSize: 24,
                      fontWeight: 800,
                      color: kpiColor,
                      lineHeight: 1.15
                    }}
                  >
                    {metrics.estimateAllocationPct}%
                  </div>
                </div>
                <div
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    background: `${kpiColor}22`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: kpiColor
                  }}
                >
                  <Percent size={16} />
                </div>
              </div>
              {/* Visual progress bar */}
              <div style={{ marginTop: 8, height: 5, width: '100%', background: 'rgba(255, 255, 255, 0.08)', borderRadius: 3, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.min(100, Math.max(0, kpiPct))}%`,
                    height: '100%',
                    background: kpiColor,
                    borderRadius: 3,
                    transition: 'width 0.3s'
                  }}
                />
              </div>
              <div className="dashboard-kpi-footer-row" style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6, display: 'flex', justifyContent: 'space-between' }}>
                <span>{kpiPct <= 100 ? 'Within planned income' : 'Over-allocated income'}</span>
                <span style={{ fontWeight: 600, color: kpiColor }}>
                  {kpiPct <= 100
                    ? `+${currencyService.format(metrics.estimateIncome - metrics.totalEstimateAllocated)} unallocated`
                    : `-${currencyService.format(metrics.totalEstimateAllocated - metrics.estimateIncome)} over-budgeted`}
                </span>
              </div>
            </div>
          );
        })()}

        {dashboardMode === 'actual' && (() => {
          const isIncomeBasis = pctBasis === 'income';
          const kpiPct = parseFloat(isIncomeBasis ? metrics.actualUtilizationPct : metrics.budgetUsedPct);
          const kpiColor = getUtilizationColor(kpiPct);
          return (
            <div
              className="kpi-card"
              style={{
                padding: '13px 18px',
                borderLeft: `4px solid ${kpiColor}`,
                background: 'var(--bg-secondary)',
                borderRadius: 12,
                boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span className="kpi-title" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    {isIncomeBasis ? 'ACTUAL INCOME UTILIZATION' : 'ESTIMATE BUDGET USED'}
                  </span>
                  <div
                    className="kpi-value"
                    style={{
                      marginTop: 2,
                      fontSize: 24,
                      fontWeight: 800,
                      color: kpiColor,
                      lineHeight: 1.15
                    }}
                  >
                    {isIncomeBasis ? `${metrics.actualUtilizationPct}%` : `${metrics.budgetUsedPct}%`}
                  </div>
                </div>
                <div
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    background: `${kpiColor}22`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: kpiColor
                  }}
                >
                  <Percent size={16} />
                </div>
              </div>
              {/* Visual progress bar */}
              <div style={{ marginTop: 8, height: 5, width: '100%', background: 'rgba(255, 255, 255, 0.08)', borderRadius: 3, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.min(100, Math.max(0, kpiPct))}%`,
                    height: '100%',
                    background: kpiColor,
                    borderRadius: 3,
                    transition: 'width 0.3s'
                  }}
                />
              </div>
              <div className="dashboard-kpi-footer-row" style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6, display: 'flex', justifyContent: 'space-between' }}>
                {isIncomeBasis ? (
                  <>
                    <span>
                      {kpiPct <= 100
                        ? 'Within received income'
                        : metrics.totalLiquidAccountsBalance > 0
                        ? 'Covered by Balance'
                        : 'Over-utilized income'}
                    </span>
                    <span style={{ fontWeight: 600, color: (kpiPct <= 100 || metrics.totalLiquidAccountsBalance > 0) ? '#10B981' : kpiColor }}>
                      {kpiPct <= 100
                        ? `+${currencyService.format(metrics.actualIncome - metrics.totalActualUtilized)} unspent`
                        : `-${currencyService.format(metrics.totalActualUtilized - metrics.actualIncome)} excess`}
                    </span>
                  </>
                ) : (
                  <>
                    <span>{metrics.actualExpenses <= metrics.estimateExpenses ? 'Within ceiling' : 'Over ceiling'}</span>
                    <span style={{ fontWeight: 600, color: metrics.variance >= 0 ? '#10B981' : '#EF4444' }}>
                      {metrics.variance >= 0 ? `+${currencyService.format(metrics.variance)} saved` : `-${currencyService.format(Math.abs(metrics.variance))} over`}
                    </span>
                  </>
                )}
              </div>
            </div>
          );
        })()}

        {dashboardMode === 'combined' && (() => {
          const isIncomeBasis = pctBasis === 'income';
          const kpiPct = parseFloat(isIncomeBasis ? metrics.actualUtilizationPct : metrics.budgetUsedPct);
          const kpiColor = getUtilizationColor(kpiPct);
          return (
            <div
              className="kpi-card"
              style={{
                padding: '13px 18px',
                borderLeft: `4px solid ${kpiColor}`,
                background: 'var(--bg-secondary)',
                borderRadius: 12,
                boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <span className="kpi-title" style={{ fontSize: isMobileView ? 8.5 : 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: isMobileView ? '0.01em' : '0.03em', whiteSpace: 'nowrap', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {isIncomeBasis ? 'COMBINED INCOME UTILIZATION' : 'ESTIMATE BUDGET USED'}
                  </span>
                  <div
                    className="kpi-value"
                    style={{
                      marginTop: 2,
                      fontSize: 24,
                      fontWeight: 800,
                      color: kpiColor,
                      lineHeight: 1.15
                    }}
                  >
                    {isIncomeBasis ? `${metrics.actualUtilizationPct}%` : `${metrics.budgetUsedPct}%`}
                  </div>
                </div>
                <div
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    background: `${kpiColor}22`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: kpiColor
                  }}
                >
                  <Percent size={16} />
                </div>
              </div>
              {/* Visual progress bar */}
              <div style={{ marginTop: 8, height: 5, width: '100%', background: 'rgba(255, 255, 255, 0.08)', borderRadius: 3, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.min(100, Math.max(0, kpiPct))}%`,
                    height: '100%',
                    background: kpiColor,
                    borderRadius: 3,
                    transition: 'width 0.3s'
                  }}
                />
              </div>
              <div className="dashboard-kpi-footer-row" style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6, display: 'flex', justifyContent: 'space-between' }}>
                {isIncomeBasis ? (
                  <>
                    <span>
                      {kpiPct <= 100
                        ? 'Within received income'
                        : metrics.totalLiquidAccountsBalance > 0
                        ? 'Covered by Balance'
                        : 'Over-utilized income'}
                    </span>
                    <span style={{ fontWeight: 600, color: (kpiPct <= 100 || metrics.totalLiquidAccountsBalance > 0) ? '#10B981' : kpiColor }}>
                      {kpiPct <= 100
                        ? `+${currencyService.format(metrics.actualIncome - metrics.totalActualUtilized)} unspent`
                        : `-${currencyService.format(metrics.totalActualUtilized - metrics.actualIncome)} excess`}
                    </span>
                  </>
                ) : (
                  <>
                    <span>{metrics.actualExpenses <= metrics.estimateExpenses ? 'Within ceiling' : 'Over ceiling'}</span>
                    <span style={{ fontWeight: 600, color: metrics.variance >= 0 ? '#10B981' : '#EF4444' }}>
                      {metrics.variance >= 0 ? `+${currencyService.format(metrics.variance)} saved` : `-${currencyService.format(Math.abs(metrics.variance))} over`}
                    </span>
                  </>
                )}
              </div>
            </div>
          );
        })()}

        {/* Card 4: NET SAVINGS & SURPLUS (Keeps all 4 card widths 100% equal and same size) */}
        {(() => {
          const isEstimate = dashboardMode === 'estimate';
          const displaySavings = isEstimate ? metrics.estimateSavings : metrics.actualSavings;
          const savingsRate = metrics.savingsRate;
          return (
            <div
              className="kpi-card"
              style={{
                padding: '13px 18px',
                borderLeft: '4px solid #3B82F6',
                background: 'var(--bg-secondary)',
                borderRadius: 12,
                boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span className="kpi-title" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    {isEstimate ? 'PLANNED SAVINGS' : 'NET SAVINGS & SURPLUS'}
                  </span>
                  <div className="kpi-value" style={{ marginTop: 2, fontSize: 24, fontWeight: 800, color: '#3B82F6', lineHeight: 1.15 }}>
                    {currencyService.format(displaySavings)}
                  </div>
                </div>
                <div style={{ width: 32, height: 32, borderRadius: 8, background: 'rgba(59, 130, 246, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#3B82F6' }}>
                  <TrendingUp size={16} />
                </div>
              </div>
              <div className="dashboard-kpi-footer-row" style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', fontSize: 11.5, flexWrap: 'wrap', gap: 6 }}>
                <span style={{ color: 'var(--text-muted)' }}>
                  Savings Rate: <strong style={{ color: '#3B82F6' }}>{savingsRate}%</strong>
                </span>
                <span style={{ color: 'var(--text-muted)' }}>
                  Total Income: <strong style={{ color: 'var(--text-primary)' }}>{currencyService.format(isEstimate ? metrics.estimateIncome : metrics.actualIncome)}</strong>
                </span>
              </div>
            </div>
          );
        })()}
      </div>

      {/* 3.1 Portfolio & Liability Breakdown Quick Cards (Bank Accounts, Credit Cards, Active Loans, Monthly EMI) */}
      <div className="dashboard-quick-cards-grid">
        {/* Card 1: Bank Accounts */}
        <div
          onClick={() => setActiveDrawer('bank_accounts')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveDrawer('bank_accounts'); } }}
          className="kpi-card"
          style={{
            padding: '14px 18px',
            borderLeft: '4px solid #0EA5E9',
            background: 'var(--bg-secondary)',
            borderRadius: 12,
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            outline: activeDrawer === 'bank_accounts' ? '2px solid #0EA5E9' : 'none'
          }}
          title="Click to inspect all bank accounts in inspector"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span className="kpi-title" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                BANK ACCOUNTS
              </span>
              <div className="kpi-value" style={{ marginTop: 2, fontSize: 24, fontWeight: 800, color: '#0EA5E9', lineHeight: 1.15 }}>
                {bankAccountsList.length}{' '}<span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-secondary)', marginLeft: 4 }}>{bankAccountsList.length === 1 ? 'Account' : 'Accounts'}</span>
              </div>
            </div>
            <div style={{ width: 34, height: 34, borderRadius: 8, background: 'rgba(14, 165, 233, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0EA5E9' }}>
              <Landmark size={18} />
            </div>
          </div>
          <div className="quick-card-footer" style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
            <span style={{ color: 'var(--text-muted)' }}>
              Total Balance: <strong style={{ color: '#10B981' }}>{currencyService.format(totalBankAccountsBalance)}</strong>
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 2, color: '#0EA5E9', fontWeight: 600, fontSize: 11 }}>
              Inspect <ChevronRight size={13} />
            </span>
          </div>
        </div>

        {/* Card 2: Credit Cards */}
        <div
          onClick={() => setActiveDrawer('credit_cards')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveDrawer('credit_cards'); } }}
          className="kpi-card"
          style={{
            padding: '14px 18px',
            borderLeft: '4px solid #8B5CF6',
            background: 'var(--bg-secondary)',
            borderRadius: 12,
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            outline: activeDrawer === 'credit_cards' ? '2px solid #8B5CF6' : 'none'
          }}
          title="Click to view credit card details & limits in inspector"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span className="kpi-title" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                CREDIT CARDS
              </span>
              <div className="kpi-value" style={{ marginTop: 2, fontSize: 24, fontWeight: 800, color: '#8B5CF6', lineHeight: 1.15 }}>
                {creditCards.length}{' '}<span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-secondary)', marginLeft: 4 }}>{creditCards.length === 1 ? 'Card' : 'Cards'}</span>
              </div>
            </div>
            <div style={{ width: 34, height: 34, borderRadius: 8, background: 'rgba(139, 92, 246, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8B5CF6' }}>
              <CreditCard size={18} />
            </div>
          </div>
          <div className="quick-card-footer" style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
            <span style={{ color: 'var(--text-muted)' }}>
              Available: <strong style={{ color: '#8B5CF6' }}>{currencyService.format(totalCreditAvailable)}</strong>
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 2, color: '#8B5CF6', fontWeight: 600, fontSize: 11 }}>
              Inspect <ChevronRight size={13} />
            </span>
          </div>
        </div>

        {/* Card 3: Active Loans */}
        <div
          onClick={() => setActiveDrawer('active_loans')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveDrawer('active_loans'); } }}
          className="kpi-card"
          style={{
            padding: '14px 18px',
            borderLeft: '4px solid #F59E0B',
            background: 'var(--bg-secondary)',
            borderRadius: 12,
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            outline: activeDrawer === 'active_loans' ? '2px solid #F59E0B' : 'none'
          }}
          title="Click to inspect active loan portfolios in inspector"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span className="kpi-title" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                ACTIVE LOANS
              </span>
              <div className="kpi-value" style={{ marginTop: 2, fontSize: 24, fontWeight: 800, color: '#F59E0B', lineHeight: 1.15 }}>
                {activeLoansList.length} <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-secondary)' }}>{activeLoansList.length === 1 ? 'Loan' : 'Loans'}</span>
              </div>
            </div>
            <div style={{ width: 34, height: 34, borderRadius: 8, background: 'rgba(245, 158, 11, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#F59E0B' }}>
              <Building2 size={18} />
            </div>
          </div>
          <div className="quick-card-footer" style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
            <span style={{ color: 'var(--text-muted)' }}>
              Principal: <strong style={{ color: '#F59E0B' }}>{currencyService.format(totalActiveLoansPrincipal)}</strong>
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 2, color: '#F59E0B', fontWeight: 600, fontSize: 11 }}>
              Inspect <ChevronRight size={13} />
            </span>
          </div>
        </div>

        {/* Card 4: Overall Monthly EMI */}
        <div
          onClick={() => setActiveDrawer('monthly_emi')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveDrawer('monthly_emi'); } }}
          className="kpi-card"
          style={{
            padding: '14px 18px',
            borderLeft: '4px solid #EC4899',
            background: 'var(--bg-secondary)',
            borderRadius: 12,
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            outline: activeDrawer === 'monthly_emi' ? '2px solid #EC4899' : 'none'
          }}
          title="Click to view monthly EMI obligations in inspector"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span className="kpi-title" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                OVERALL MONTHLY EMI
              </span>
              <div className="kpi-value" style={{ marginTop: 2, fontSize: 24, fontWeight: 800, color: '#EC4899', lineHeight: 1.15 }}>
                {currencyService.format(totalMonthlyEmi)}
              </div>
            </div>
            <div style={{ width: 34, height: 34, borderRadius: 8, background: 'rgba(236, 72, 153, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#EC4899' }}>
              <Clock size={18} />
            </div>
          </div>
          <div className="quick-card-footer" style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
            <span style={{ color: 'var(--text-muted)' }}>
              Active EMIs: <strong style={{ color: '#EC4899' }}>{activeLoansWithEmiCount} {activeLoansWithEmiCount === 1 ? 'Loan' : 'Loans'}</strong>
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 2, color: '#EC4899', fontWeight: 600, fontSize: 11 }}>
              Inspect <ChevronRight size={13} />
            </span>
          </div>
        </div>
      </div>


      {/* 3. Dashboard View Mode Toggle, Year/Month, and Overview Controls */}
      <div className="dashboard-overview-header-container">
        <div className="dashboard-overview-title-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Layers size={16} color="var(--accent-indigo)" />
            <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
              Financial Overview & Breakdown
            </span>
          </div>

          {/* Controls next to title: Current Year + Add Transaction + Expand/Collapse */}
          <div className="dashboard-overview-actions" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-secondary hide-on-mobile"
              onClick={() => changeYear(new Date().getFullYear())}
              style={{ padding: '5px 10px', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 5, borderRadius: 8 }}
              title={`Go to current year (${new Date().getFullYear()})`}
            >
              <CalendarDays size={13} />
              <span>Current Year</span>
            </button>

            {!isViewOnly ? (
              <button
                type="button"
                className="btn-primary hide-on-mobile"
                onClick={onOpenNewTransaction}
                style={{ padding: '5px 10px', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 5, borderRadius: 8 }}
              >
                <Plus size={14} />
                <span>Add Transaction</span>
              </button>
            ) : (
              <div
                className="hide-on-mobile"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  background: 'rgba(59, 130, 246, 0.12)',
                  border: '1px solid rgba(59, 130, 246, 0.3)',
                  color: '#60A5FA',
                  padding: '5px 10px',
                  borderRadius: 8,
                  fontSize: 11,
                  fontWeight: 700
                }}
              >
                <Eye size={13} />
                <span>View-only</span>
              </div>
            )}

            {/* Quick Expand All / Collapse All Button */}
            <button
              type="button"
              onClick={() => {
                const allExpanded = expandedSections.income && expandedSections.expense && expandedSections.savings;
                setExpandedSections({
                  income: !allExpanded,
                  expense: !allExpanded,
                  savings: !allExpanded
                });
              }}
              className="dashboard-collapse-btn"
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-secondary)',
                padding: '4px 9px',
                borderRadius: 8,
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                transition: 'all 0.15s ease'
              }}
              title={expandedSections.income && expandedSections.expense && expandedSections.savings ? 'Collapse all 3 columns' : 'Expand all 3 columns'}
            >
              <ChevronDown
                size={13}
                style={{
                  transform: expandedSections.income && expandedSections.expense && expandedSections.savings ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 0.25s ease'
                }}
              />
              <span className="hide-on-mobile">
                {expandedSections.income && expandedSections.expense && expandedSections.savings ? 'Collapse All' : 'Expand All'}
              </span>
            </button>
          </div>
        </div>

        {/* Year & Month Selection: Left Vertical Year Wheel Picker + Right Month Selector Grid */}
        <div className="credit-cards-year-month-row dashboard-year-month-row" style={{ display: 'flex', gap: 8, alignItems: 'stretch', width: '100%', margin: '6px 0 10px' }}>
          {/* Left: Smooth Scrolling Wheel Year Picker */}
          <YearWheelPicker selectedYear={selectedYear} onYearChange={changeYear} />

          {/* Right: Month Selector Grid (6x2 with Active Status and Full Year) */}
          <div className="dashboard-month-selector-bar credit-cards-month-bar" style={{ flex: 1, margin: 0 }}>
            <div className="dashboard-month-bar-header cc-month-bar-header">
              <div className="cc-month-active-group" style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                {/* Clickable Calendar Icon for Current Year */}
                <button
                  type="button"
                  onClick={() => changeYear(new Date().getFullYear())}
                  title={`Go to current year (${new Date().getFullYear()})`}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    margin: 0,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: selectedYear === new Date().getFullYear() ? 'var(--accent-indigo, #6366F1)' : 'var(--text-secondary, #94A3B8)'
                  }}
                >
                  <CalendarDays size={13} />
                </button>
                <span className="hide-on-mobile cc-month-label" style={{ fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Month:
                </span>
                <span className="cc-month-active-text" style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                  Active: <strong style={{ color: 'var(--text-primary)' }}>{getSelectedMonthLabel()}</strong>
                </span>
              </div>

              {/* Full Year Option */}
              {(() => {
                const isFullYear = selectedMonths.length === 12;
                const isProfit = fullYearTrade.status === 'profit';
                const isLoss = fullYearTrade.status === 'loss';
                const tradeColor = isProfit ? '#10B981' : isLoss ? '#EF4444' : '#94A3B8';
                const tradeIcon = isProfit ? '▲' : isLoss ? '▼' : '—';
                const compactNet = formatCompactCurrency(fullYearTrade.net);

                return (
                  <button
                    type="button"
                    onClick={selectFullYear}
                    className="dashboard-full-year-btn cc-full-year-btn"
                    style={{
                      background: isFullYear ? 'rgba(99, 102, 241, 0.18)' : 'rgba(255, 255, 255, 0.02)',
                      border: isFullYear ? '1px solid rgba(99, 102, 241, 0.5)' : '1px solid var(--border-color)',
                      color: isFullYear ? 'var(--accent-indigo)' : 'var(--text-secondary)',
                      fontWeight: isFullYear ? 700 : 500,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center'
                    }}
                    title={isProfit ? `Full Year: +${currencyService.format(fullYearTrade.net)} Profit` : isLoss ? `Full Year: -${currencyService.format(Math.abs(fullYearTrade.net))} Deficit` : 'Full Year'}
                  >
                    <span>Full Year</span>
                    {isFullYear && <span style={{ color: 'var(--accent-indigo)', fontWeight: 800 }}>✓</span>}
                    <span className="cc-full-year-net" style={{ color: tradeColor, fontWeight: 700 }}>{tradeIcon}{compactNet}</span>
                  </button>
                );
              })()}
            </div>

            <div className="dashboard-months-grid no-scrollbar">
              {MONTH_NAMES.map((mName, idx) => {
                const isSelected = selectedMonths.includes(idx);
                const trade = monthlyTrades[idx] || { income: 0, expense: 0, net: 0, status: 'even' };
                const isProfit = trade.status === 'profit';
                const isLoss = trade.status === 'loss';
                const tradeColor = isProfit ? '#10B981' : isLoss ? '#EF4444' : '#94A3B8';
                const tradeIcon = isProfit ? '▲' : isLoss ? '▼' : '—';
                const compactNet = formatCompactCurrency(trade.net);

                return (
                  <button
                    key={mName}
                    type="button"
                    onMouseDown={(e) => handleMonthMouseDown(idx, e)}
                    onMouseEnter={() => handleMonthMouseEnter(idx)}
                    onClick={(e) => e.preventDefault()}
                    className={`dashboard-month-btn ${isSelected ? 'selected' : ''}`}
                    title={`${mName} ${selectedYear}: ${isProfit ? '+' : isLoss ? '-' : ''}${currencyService.format(Math.abs(trade.net))}`}
                    style={{
                      background: isSelected ? 'rgba(99, 102, 241, 0.18)' : 'rgba(255, 255, 255, 0.02)',
                      border: isSelected ? '1px solid rgba(99, 102, 241, 0.5)' : '1px solid var(--border-color)',
                      color: isSelected ? 'var(--accent-indigo)' : 'var(--text-secondary)',
                      fontWeight: isSelected ? 700 : 500,
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxSizing: 'border-box'
                    }}
                  >
                    <div className="month-name-row" style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                      <span>{mName}</span>
                      {isSelected && <span style={{ color: 'var(--accent-indigo)', fontWeight: 800 }}>✓</span>}
                    </div>
                    <div className="month-net-row" style={{ color: tradeColor }}>
                      <span>{tradeIcon}</span>
                      <span>{compactNet}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Mode Toggle: Estimate | Actual | Combined + % Basis Sub-Toggle */}
        <div className="dashboard-overview-toggles-row">
          {(dashboardMode === 'combined' || dashboardMode === 'actual') && (
            <div className="dashboard-pct-basis-control" style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'var(--bg-secondary)', padding: '3px 4px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
              <span className="dashboard-pct-label" style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>% Basis:</span>
              <button
                type="button"
                className={`segmented-btn ${pctBasis === 'estimate' ? 'active' : ''}`}
                onClick={() => setPctBasis('estimate')}
                style={{ padding: '3px 8px', fontSize: 11, fontWeight: pctBasis === 'estimate' ? 700 : 500, borderRadius: 6 }}
                title="Calculate percentage by comparing Actual vs Estimate"
              >
                <span className="desktop-text">vs Estimate</span>
                <span className="mobile-text">vs Est</span>
              </button>
              <button
                type="button"
                className={`segmented-btn ${pctBasis === 'income' ? 'active' : ''}`}
                onClick={() => setPctBasis('income')}
                style={{ padding: '3px 8px', fontSize: 11, fontWeight: pctBasis === 'income' ? 700 : 500, borderRadius: 6 }}
                title="Calculate percentage relative to Income (Income Base)"
              >
                <span className="desktop-text">vs Income</span>
                <span className="mobile-text">vs Inc</span>
              </button>
            </div>
          )}

          <div className="segmented-control dashboard-mode-control" style={{ background: 'var(--bg-secondary)', padding: '3px 4px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
            <button
              type="button"
              className={`segmented-btn ${dashboardMode === 'estimate' ? 'active' : ''}`}
              onClick={() => setDashboardMode('estimate')}
              style={{ padding: '5px 12px', fontSize: 12, fontWeight: dashboardMode === 'estimate' ? 700 : 500 }}
            >
              <span className="desktop-text">Estimate</span>
              <span className="mobile-text">Est</span>
            </button>
            <button
              type="button"
              className={`segmented-btn ${dashboardMode === 'actual' ? 'active' : ''}`}
              onClick={() => setDashboardMode('actual')}
              style={{ padding: '5px 12px', fontSize: 12, fontWeight: dashboardMode === 'actual' ? 700 : 500 }}
            >
              <span className="desktop-text">Actual</span>
              <span className="mobile-text">Act</span>
            </button>
            <button
              type="button"
              className={`segmented-btn ${dashboardMode === 'combined' ? 'active' : ''}`}
              onClick={() => setDashboardMode('combined')}
              style={{ padding: '5px 12px', fontSize: 12, fontWeight: dashboardMode === 'combined' ? 700 : 500 }}
            >
              <span className="desktop-text">Combined</span>
              <span className="mobile-text">Comb</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4. PRIMARY EXPANDABLE COLUMNS: Income, Expenses, Savings in 3 Distinct Columns Side-by-Side */}
      <div className="dashboard-columns-grid">
        {(['income', 'expense', 'savings'] as SectionKey[]).map(sec => {
          const isExpanded = expandedSections[sec];
          const secInfo = sectionData[sec];
          const title = sec === 'income' ? 'Income' : sec === 'expense' ? 'Expenses' : 'Savings';
          const accentColor = sec === 'income' ? '#10B981' : sec === 'expense' ? '#EF4444' : '#3B82F6';
          const SecIcon = sec === 'income' ? TrendingUp : sec === 'expense' ? TrendingDown : PiggyBank;

          // Percentage calculations based on Dashboard Mode & Basis
          let pctValue = 0;
          let pctLabel = '';
          let subtextLabel = '';
          let subtextColor = 'var(--text-muted)';

          if (dashboardMode === 'combined') {
            if (pctBasis === 'estimate') {
              // Compare Actual vs Estimate for each card
              pctValue = secInfo.totalBudget > 0
                ? (secInfo.totalActual / secInfo.totalBudget) * 100
                : (secInfo.totalActual > 0 ? 100 : 0);
              const formattedPct = pctValue.toFixed(1);

              if (sec === 'income') {
                pctLabel = `${formattedPct}% received`;
                if (secInfo.totalActual < secInfo.totalBudget) {
                  const diff = secInfo.totalBudget - secInfo.totalActual;
                  const remPct = Math.max(0, 100 - pctValue);
                  subtextLabel = `${currencyService.format(diff)} pending (${remPct.toFixed(1)}% remaining)`;
                  subtextColor = '#F59E0B';
                } else if (secInfo.totalActual === secInfo.totalBudget) {
                  subtextLabel = `${currencyService.format(0)} pending (100% completed)`;
                  subtextColor = '#10B981';
                } else {
                  const extra = secInfo.totalActual - secInfo.totalBudget;
                  const extraPct = pctValue - 100;
                  subtextLabel = `+${currencyService.format(extra)} surplus (+${extraPct.toFixed(1)}% extra)`;
                  subtextColor = '#10B981';
                }
              } else if (sec === 'expense') {
                pctLabel = `${formattedPct}% used`;
                if (secInfo.totalActual <= secInfo.totalBudget) {
                  const diff = secInfo.totalBudget - secInfo.totalActual;
                  const leftPct = Math.max(0, 100 - pctValue);
                  subtextLabel = `+${currencyService.format(diff)} budget left (${leftPct.toFixed(1)}% remaining)`;
                  subtextColor = '#10B981';
                } else {
                  const over = secInfo.totalActual - secInfo.totalBudget;
                  const overPct = pctValue - 100;
                  subtextLabel = `-${currencyService.format(over)} over budget (${overPct.toFixed(1)}% excess)`;
                  subtextColor = '#EF4444';
                }
              } else {
                // savings
                pctLabel = `${formattedPct}% saved`;
                if (secInfo.totalActual < secInfo.totalBudget) {
                  const diff = secInfo.totalBudget - secInfo.totalActual;
                  const defPct = Math.max(0, 100 - pctValue);
                  subtextLabel = `${currencyService.format(diff)} to target (${defPct.toFixed(1)}% pending)`;
                  subtextColor = '#EF4444';
                } else {
                  const ahead = secInfo.totalActual - secInfo.totalBudget;
                  const aheadPct = pctValue - 100;
                  subtextLabel = `+${currencyService.format(ahead)} ahead (+${aheadPct.toFixed(1)}% surplus)`;
                  subtextColor = '#10B981';
                }
              }
            } else {
              // pctBasis === 'income': compare Actual against Income
              const baseIncome = metrics.actualIncome;
              if (sec === 'income') {
                pctValue = 100;
                pctLabel = '100% (Income Base)';
                if (secInfo.totalActual < secInfo.totalBudget) {
                  const diff = secInfo.totalBudget - secInfo.totalActual;
                  const remPct = metrics.estimateIncome > 0 ? (diff / metrics.estimateIncome) * 100 : 0;
                  subtextLabel = `${currencyService.format(diff)} pending (${remPct.toFixed(1)}% remaining)`;
                  subtextColor = '#F59E0B';
                } else {
                  const extra = secInfo.totalActual - secInfo.totalBudget;
                  subtextLabel = `+${currencyService.format(extra)} surplus received`;
                  subtextColor = '#10B981';
                }
              } else if (sec === 'expense') {
                pctValue = baseIncome > 0 ? (secInfo.totalActual / baseIncome) * 100 : 0;
                const formattedPct = pctValue.toFixed(1);
                pctLabel = `${formattedPct}% of income`;
                const diff = baseIncome - secInfo.totalActual;
                if (diff >= 0) {
                  const remPct = Math.max(0, 100 - pctValue);
                  subtextLabel = `+${currencyService.format(diff)} remaining after expense (${remPct.toFixed(1)}% left)`;
                  subtextColor = '#10B981';
                } else if (metrics.totalLiquidAccountsBalance > 0) {
                  subtextLabel = `+${currencyService.format(metrics.totalLiquidAccountsBalance)} available in accounts (drawing from balance)`;
                  subtextColor = '#10B981';
                } else {
                  const overPct = pctValue - 100;
                  subtextLabel = `-${currencyService.format(Math.abs(diff))} over income (${overPct.toFixed(1)}% excess)`;
                  subtextColor = '#EF4444';
                }
              } else {
                // savings
                pctValue = baseIncome > 0 ? (secInfo.totalActual / baseIncome) * 100 : 0;
                const formattedPct = pctValue.toFixed(1);
                pctLabel = `${formattedPct}% of income`;
                const net = baseIncome - (sectionData.expense.totalActual + secInfo.totalActual);
                const netPct = baseIncome > 0 ? (net / baseIncome) * 100 : 0;
                if (net >= 0) {
                  subtextLabel = `+${currencyService.format(net)} net cash remaining (${netPct.toFixed(1)}% surplus)`;
                  subtextColor = '#10B981';
                } else if (metrics.totalLiquidAccountsBalance > 0) {
                  subtextLabel = `+${currencyService.format(metrics.totalLiquidAccountsBalance)} available in accounts (surplus in reserve)`;
                  subtextColor = '#10B981';
                } else {
                  subtextLabel = `-${currencyService.format(Math.abs(net))} net cash deficit (${Math.abs(netPct).toFixed(1)}% deficit)`;
                  subtextColor = '#EF4444';
                }
              }
            }
          } else if (dashboardMode === 'estimate') {
            const baseIncome = metrics.estimateIncome;
            if (sec === 'income') {
              pctValue = 100;
              pctLabel = '100% (Income Base)';
              subtextLabel = `Planned base: ${currencyService.format(metrics.estimateIncome)}`;
              subtextColor = 'var(--text-muted)';
            } else if (sec === 'expense') {
              pctValue = baseIncome > 0 ? (secInfo.totalBudget / baseIncome) * 100 : 0;
              const formattedPct = pctValue.toFixed(1);
              pctLabel = `${formattedPct}% of income`;
              const rem = baseIncome - secInfo.totalBudget;
              const remPct = baseIncome > 0 ? (rem / baseIncome) * 100 : 0;
              if (rem >= 0) {
                subtextLabel = `+${currencyService.format(rem)} remaining after expense (${remPct.toFixed(1)}% left)`;
                subtextColor = '#10B981';
              } else {
                subtextLabel = `-${currencyService.format(Math.abs(rem))} over planned income (${Math.abs(remPct).toFixed(1)}% excess)`;
                subtextColor = '#EF4444';
              }
            } else {
              pctValue = baseIncome > 0 ? (secInfo.totalBudget / baseIncome) * 100 : 0;
              const formattedPct = pctValue.toFixed(1);
              pctLabel = `${formattedPct}% of income`;
              const net = baseIncome - (sectionData.expense.totalBudget + secInfo.totalBudget);
              const netPct = baseIncome > 0 ? (net / baseIncome) * 100 : 0;
              if (net >= 0) {
                subtextLabel = `+${currencyService.format(net)} unallocated surplus (${netPct.toFixed(1)}% remaining)`;
                subtextColor = '#10B981';
              } else {
                subtextLabel = `-${currencyService.format(Math.abs(net))} over-allocated deficit (${Math.abs(netPct).toFixed(1)}% deficit)`;
                subtextColor = '#EF4444';
              }
            }
          } else {
            // actual mode: branches based on pctBasis ('estimate' vs 'income')
            if (pctBasis === 'estimate') {
              pctValue = secInfo.totalBudget > 0
                ? (secInfo.totalActual / secInfo.totalBudget) * 100
                : (secInfo.totalActual > 0 ? 100 : 0);
              const formattedPct = pctValue.toFixed(1);

              if (sec === 'income') {
                pctLabel = `${formattedPct}% received`;
                if (secInfo.totalActual < secInfo.totalBudget) {
                  const diff = secInfo.totalBudget - secInfo.totalActual;
                  const remPct = Math.max(0, 100 - pctValue);
                  subtextLabel = `${currencyService.format(diff)} pending (${remPct.toFixed(1)}% remaining)`;
                  subtextColor = '#F59E0B';
                } else if (secInfo.totalActual === secInfo.totalBudget) {
                  subtextLabel = `${currencyService.format(0)} pending (100% completed)`;
                  subtextColor = '#10B981';
                } else {
                  const extra = secInfo.totalActual - secInfo.totalBudget;
                  const extraPct = pctValue - 100;
                  subtextLabel = `+${currencyService.format(extra)} surplus (+${extraPct.toFixed(1)}% extra)`;
                  subtextColor = '#10B981';
                }
              } else if (sec === 'expense') {
                pctLabel = `${formattedPct}% used`;
                if (secInfo.totalActual <= secInfo.totalBudget) {
                  const diff = secInfo.totalBudget - secInfo.totalActual;
                  const leftPct = Math.max(0, 100 - pctValue);
                  subtextLabel = `+${currencyService.format(diff)} budget left (${leftPct.toFixed(1)}% remaining)`;
                  subtextColor = '#10B981';
                } else {
                  const over = secInfo.totalActual - secInfo.totalBudget;
                  const overPct = pctValue - 100;
                  subtextLabel = `-${currencyService.format(over)} over budget (${overPct.toFixed(1)}% excess)`;
                  subtextColor = '#EF4444';
                }
              } else {
                // savings
                pctLabel = `${formattedPct}% saved`;
                if (secInfo.totalActual < secInfo.totalBudget) {
                  const diff = secInfo.totalBudget - secInfo.totalActual;
                  const defPct = Math.max(0, 100 - pctValue);
                  subtextLabel = `${currencyService.format(diff)} to target (${defPct.toFixed(1)}% pending)`;
                  subtextColor = '#EF4444';
                } else {
                  const ahead = secInfo.totalActual - secInfo.totalBudget;
                  const aheadPct = pctValue - 100;
                  subtextLabel = `+${currencyService.format(ahead)} ahead (+${aheadPct.toFixed(1)}% surplus)`;
                  subtextColor = '#10B981';
                }
              }
            } else {
              // pctBasis === 'income'
              const baseIncome = metrics.actualIncome;
              if (sec === 'income') {
                pctValue = 100;
                pctLabel = '100% (Income Base)';
                subtextLabel = `Total received: ${currencyService.format(metrics.actualIncome)}`;
                subtextColor = 'var(--text-muted)';
              } else if (sec === 'expense') {
                pctValue = baseIncome > 0 ? (secInfo.totalActual / baseIncome) * 100 : 0;
                const formattedPct = pctValue.toFixed(1);
                pctLabel = `${formattedPct}% of income spent`;
                const rem = baseIncome - secInfo.totalActual;
                const remPct = baseIncome > 0 ? (rem / baseIncome) * 100 : 0;
                if (rem >= 0) {
                  subtextLabel = `+${currencyService.format(rem)} cash left after expense (${remPct.toFixed(1)}% unspent)`;
                  subtextColor = '#10B981';
                } else if (metrics.totalLiquidAccountsBalance > 0) {
                  subtextLabel = `+${currencyService.format(metrics.totalLiquidAccountsBalance)} available in accounts (drawing from balance)`;
                  subtextColor = '#10B981';
                } else {
                  subtextLabel = `-${currencyService.format(Math.abs(rem))} cash deficit (${Math.abs(remPct).toFixed(1)}% excess)`;
                  subtextColor = '#EF4444';
                }
              } else {
                pctValue = baseIncome > 0 ? (secInfo.totalActual / baseIncome) * 100 : 0;
                const formattedPct = pctValue.toFixed(1);
                pctLabel = `${formattedPct}% of income saved`;
                const net = baseIncome - (sectionData.expense.totalActual + secInfo.totalActual);
                const netPct = baseIncome > 0 ? (net / baseIncome) * 100 : 0;
                if (net >= 0) {
                  subtextLabel = `+${currencyService.format(net)} net unspent cash (${netPct.toFixed(1)}% cash left)`;
                  subtextColor = '#10B981';
                } else if (metrics.totalLiquidAccountsBalance > 0) {
                  subtextLabel = `+${currencyService.format(metrics.totalLiquidAccountsBalance)} available in accounts (surplus in reserve)`;
                  subtextColor = '#10B981';
                } else {
                  subtextLabel = `-${currencyService.format(Math.abs(net))} net cash deficit (${Math.abs(netPct).toFixed(1)}% deficit)`;
                  subtextColor = '#EF4444';
                }
              }
            }
          }

          const badgeColor = getPercentageColor(pctValue, sec === 'expense');

          return (
            <div
              key={sec}
              className="summary-card"
              style={{
                borderRadius: 16,
                border: '1px solid var(--border-color)',
                background: 'var(--bg-secondary)',
                boxShadow: '0 4px 16px rgba(0,0,0,0.06)',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                transition: 'box-shadow 0.25s ease, border-color 0.25s ease'
              }}
            >
              {/* Accordion Card Header - Natural compact height so categories align perfectly! (Point 3) */}
              <div
                onClick={() => toggleSection(sec)}
                style={{
                  padding: '18px 20px',
                  cursor: 'pointer',
                  userSelect: 'none',
                  background: isExpanded ? 'rgba(255, 255, 255, 0.03)' : 'transparent',
                  borderTop: `4px solid ${accentColor}`,
                  borderRadius: '16px 16px 0 0',
                  transition: 'background 0.2s ease',
                  display: 'flex',
                  flexDirection: 'column'
                }}
              >
                {/* Header Top: Icon + Title + Category Count, and Rotating Chevron */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 10,
                        background: `${accentColor}18`,
                        color: accentColor,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                    >
                      <SecIcon size={19} />
                    </div>
                    <div>
                      <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0, lineHeight: 1.2 }}>
                        {title}
                      </h3>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {secInfo.rows.length} {secInfo.rows.length === 1 ? 'category' : 'categories'}
                      </span>
                    </div>
                  </div>

                  {/* Rotating Chevron for smooth interactive feel */}
                  <div
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--text-secondary)',
                      transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                      transition: 'transform 0.3s cubic-bezier(0.4, 0, 0.2, 1)'
                    }}
                  >
                    <ChevronDown size={16} />
                  </div>
                </div>

                {/* Header Metrics Block */}
                <div
                  style={{
                    background: 'var(--bg-primary)',
                    borderRadius: 10,
                    padding: '12px 14px',
                    border: '1px solid var(--border-color)',
                    marginBottom: 12
                  }}
                >
                  {dashboardMode === 'combined' && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div>
                        <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' }}>
                          Estimate Budget
                        </span>
                        <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                          {currencyService.format(secInfo.totalBudget)}
                        </span>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' }}>
                          Actual
                        </span>
                        <span style={{ fontSize: 15, fontWeight: 800, color: accentColor }}>
                          {currencyService.format(secInfo.totalActual)}
                        </span>
                      </div>
                    </div>
                  )}

                  {dashboardMode === 'estimate' && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' }}>
                          Estimate Plan
                        </span>
                        <span style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-primary)' }}>
                          {currencyService.format(secInfo.totalBudget)}
                        </span>
                      </div>
                    </div>
                  )}

                  {dashboardMode === 'actual' && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' }}>
                          Actual Amount
                        </span>
                        <span style={{ fontSize: 18, fontWeight: 800, color: accentColor }}>
                          {currencyService.format(secInfo.totalActual)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Progress Bar + % Badge with 4-stage color */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ height: 6, width: '100%', background: 'rgba(255, 255, 255, 0.08)', borderRadius: 4, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.min(100, Math.max(0, pctValue))}%`,
                          height: '100%',
                          background: badgeColor,
                          borderRadius: 4,
                          transition: 'width 0.35s ease'
                        }}
                      />
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: `${badgeColor}22`,
                      color: badgeColor,
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {pctLabel}
                  </span>
                </div>

                {/* Uniform Subtext Row on ALL 3 cards with fixed 18px height */}
                <div
                  style={{
                    fontSize: 11,
                    color: subtextColor,
                    marginTop: 6,
                    height: 18,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis'
                  }}
                >
                  {subtextLabel}
                </div>

                {/* Subtle Click affordance indicator */}
                <div style={{ marginTop: 10, textAlign: 'center', fontSize: 11, color: 'var(--text-muted)', opacity: 0.75 }}>
                  {isExpanded ? '▲ Click to collapse' : '▼ Click to expand breakdown'}
                </div>
              </div>

              {/* Smooth Expandable Body using CSS Grid-Template-Rows transition */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateRows: isExpanded ? '1fr' : '0fr',
                  transition: 'grid-template-rows 0.38s cubic-bezier(0.4, 0, 0.2, 1)',
                  borderTop: isExpanded ? '1px solid var(--border-color)' : '1px solid transparent',
                  transitionProperty: 'grid-template-rows, border-top-color'
                }}
              >
                <div style={{ overflow: 'hidden' }}>
                  <div
                    style={{
                      padding: '16px 18px 20px',
                      opacity: isExpanded ? 1 : 0,
                      transform: isExpanded ? 'translateY(0)' : 'translateY(-6px)',
                      transition: 'opacity 0.28s ease, transform 0.28s ease'
                    }}
                  >
                    <table className="dashboard-category-desktop-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 12 }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)', fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                          <th style={{ padding: '8px 4px', fontWeight: 600 }}>Category</th>
                          {dashboardMode !== 'actual' && (
                            <th style={{ padding: '8px 4px', fontWeight: 600, textAlign: 'right' }}>Estimate</th>
                          )}
                          {dashboardMode !== 'estimate' && (
                            <th style={{ padding: '8px 4px', fontWeight: 600, textAlign: 'right' }}>Actual</th>
                          )}
                          <th style={{ padding: '8px 4px', fontWeight: 600, textAlign: 'right' }}>%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {secInfo.rows.map(row => {
                          let rowPct = 0;
                          if (dashboardMode === 'combined' || dashboardMode === 'actual') {
                            if (pctBasis === 'income') {
                              rowPct = metrics.actualIncome > 0 ? Math.round((row.actual / metrics.actualIncome) * 100) : 0;
                            } else {
                              rowPct = row.pctUsed;
                            }
                          } else {
                            // estimate mode
                            rowPct = metrics.estimateIncome > 0 ? Math.round((row.budget / metrics.estimateIncome) * 100) : 0;
                          }

                          const rowColor = getPercentageColor(rowPct, sec === 'expense');

                          return (
                            <tr
                              key={row.name}
                              style={{
                                borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
                                transition: 'background 0.15s'
                              }}
                            >
                              <td style={{ padding: '9px 4px' }}>
                                <div style={{ fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 140 }}>
                                  {row.name}
                                </div>
                                <div style={{ marginTop: 4, height: 4, width: '100%', maxWidth: 100, background: 'rgba(255, 255, 255, 0.08)', borderRadius: 2, overflow: 'hidden' }}>
                                  <div
                                    style={{
                                      width: `${Math.min(100, Math.max(0, rowPct))}%`,
                                      height: '100%',
                                      background: rowColor,
                                      borderRadius: 2
                                    }}
                                  />
                                </div>
                              </td>

                              {dashboardMode !== 'actual' && (
                                <td style={{ padding: '9px 4px', textAlign: 'right', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                                  {row.budget > 0 ? currencyService.format(row.budget) : '—'}
                                </td>
                              )}

                              {dashboardMode !== 'estimate' && (
                                <td style={{ padding: '9px 4px', textAlign: 'right', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                                  {row.actual > 0 ? currencyService.format(row.actual) : '—'}
                                </td>
                              )}

                              <td style={{ padding: '9px 4px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                <span
                                  style={{
                                    fontSize: 11,
                                    fontWeight: 700,
                                    padding: '2px 6px',
                                    borderRadius: 4,
                                    background: `${rowColor}22`,
                                    color: rowColor
                                  }}
                                >
                                  {rowPct}%
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>

                    {/* Dedicated Mobile Category Breakdown Cards (3-Line UI Layout) */}
                    <div className="dashboard-category-mobile-cards">
                      {secInfo.rows.length === 0 ? (
                        <div style={{ textAlign: 'center', padding: '14px 0', color: 'var(--text-muted)', fontSize: 12 }}>
                          No categories found in this period
                        </div>
                      ) : (
                        secInfo.rows.map(row => {
                          const effectivePct = row.budget > 0
                            ? Math.round((row.actual / row.budget) * 100)
                            : (row.actual > 0 ? 100 : 0);

                          let badgeText = 'Under Budget';
                          let badgeColor = '#10B981';
                          let badgeBg = 'rgba(16, 185, 129, 0.12)';
                          let badgeBorder = 'rgba(16, 185, 129, 0.28)';

                          let varianceText = `${currencyService.format(0)} (0%)`;
                          let varianceColor = 'var(--text-muted)';
                          let barColor = '#10B981';

                          if (sec === 'expense') {
                            const isOver = row.actual > row.budget;
                            if (isOver) {
                              badgeText = 'Over Budget';
                              badgeColor = '#EF4444';
                              badgeBg = 'rgba(239, 68, 68, 0.12)';
                              badgeBorder = 'rgba(239, 68, 68, 0.28)';
                              const diff = row.actual - row.budget;
                              varianceText = `-${currencyService.format(diff)} (${effectivePct}%)`;
                              varianceColor = '#EF4444';
                              barColor = '#EF4444';
                            } else {
                              badgeText = 'Under Budget';
                              badgeColor = '#10B981';
                              badgeBg = 'rgba(16, 185, 129, 0.12)';
                              badgeBorder = 'rgba(16, 185, 129, 0.28)';
                              const diff = row.budget - row.actual;
                              varianceText = diff > 0
                                ? `+${currencyService.format(diff)} (${effectivePct}%)`
                                : `${currencyService.format(0)} (${effectivePct}%)`;
                              varianceColor = '#10B981';
                              barColor = effectivePct > 85 ? '#F59E0B' : '#10B981';
                            }
                          } else if (sec === 'income') {
                            const isMet = row.actual >= row.budget;
                            if (row.budget === 0 && row.actual === 0) {
                              badgeText = 'On Track';
                              badgeColor = '#10B981';
                              badgeBg = 'rgba(16, 185, 129, 0.12)';
                              badgeBorder = 'rgba(16, 185, 129, 0.28)';
                              varianceText = `${currencyService.format(0)} (0%)`;
                              varianceColor = 'var(--text-muted)';
                              barColor = '#10B981';
                            } else if (isMet) {
                              badgeText = 'Target Met';
                              badgeColor = '#10B981';
                              badgeBg = 'rgba(16, 185, 129, 0.12)';
                              badgeBorder = 'rgba(16, 185, 129, 0.28)';
                              const diff = row.actual - row.budget;
                              varianceText = `+${currencyService.format(diff)} (${effectivePct}%)`;
                              varianceColor = '#10B981';
                              barColor = '#10B981';
                            } else {
                              badgeText = 'Under Target';
                              badgeColor = '#F59E0B';
                              badgeBg = 'rgba(245, 158, 11, 0.12)';
                              badgeBorder = 'rgba(245, 158, 11, 0.28)';
                              const diff = row.budget - row.actual;
                              varianceText = `-${currencyService.format(diff)} (${effectivePct}%)`;
                              varianceColor = '#F59E0B';
                              barColor = '#10B981';
                            }
                          } else {
                            // savings
                            const isMet = row.actual >= row.budget;
                            if (row.budget === 0 && row.actual === 0) {
                              badgeText = 'On Track';
                              badgeColor = '#38BDF8';
                              badgeBg = 'rgba(56, 189, 248, 0.12)';
                              badgeBorder = 'rgba(56, 189, 248, 0.28)';
                              varianceText = `${currencyService.format(0)} (0%)`;
                              varianceColor = 'var(--text-muted)';
                              barColor = '#38BDF8';
                            } else if (isMet) {
                              badgeText = 'Target Met';
                              badgeColor = '#10B981';
                              badgeBg = 'rgba(16, 185, 129, 0.12)';
                              badgeBorder = 'rgba(16, 185, 129, 0.28)';
                              const diff = row.actual - row.budget;
                              varianceText = `+${currencyService.format(diff)} (${effectivePct}%)`;
                              varianceColor = '#10B981';
                              barColor = '#10B981';
                            } else {
                              badgeText = 'Under Target';
                              badgeColor = '#38BDF8';
                              badgeBg = 'rgba(56, 189, 248, 0.12)';
                              badgeBorder = 'rgba(56, 189, 248, 0.28)';
                              const diff = row.budget - row.actual;
                              varianceText = `-${currencyService.format(diff)} (${effectivePct}%)`;
                              varianceColor = '#38BDF8';
                              barColor = '#38BDF8';
                            }
                          }

                          return (
                            <div
                              key={row.name}
                              style={{
                                background: 'rgba(255, 255, 255, 0.03)',
                                border: '1px solid rgba(255, 255, 255, 0.07)',
                                borderRadius: 12,
                                padding: '12px 13px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 9,
                                boxShadow: '0 2px 6px rgba(0, 0, 0, 0.12)'
                              }}
                            >
                              {/* Line 1: Category Name (Left) + Status Badge (Right) */}
                              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                                  <span
                                    style={{
                                      width: 8,
                                      height: 8,
                                      borderRadius: '50%',
                                      background: accentColor,
                                      flexShrink: 0,
                                      marginTop: 1
                                    }}
                                  />
                                  <span
                                    style={{
                                      fontSize: 13,
                                      fontWeight: 600,
                                      color: 'var(--text-primary)',
                                      wordBreak: 'break-word',
                                      lineHeight: 1.3
                                    }}
                                  >
                                    {row.name}
                                  </span>
                                </div>

                                <span
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: 700,
                                    padding: '3px 8px',
                                    borderRadius: 6,
                                    background: badgeBg,
                                    color: badgeColor,
                                    border: `1px solid ${badgeBorder}`,
                                    whiteSpace: 'nowrap',
                                    flexShrink: 0,
                                    letterSpacing: '0.02em'
                                  }}
                                >
                                  {badgeText}
                                </span>
                              </div>

                              {/* Line 2: 3 Columns (Estimate | Actual | Variance (%)) */}
                              <div
                                style={{
                                  display: 'grid',
                                  gridTemplateColumns: 'repeat(3, 1fr)',
                                  gap: 6,
                                  alignItems: 'baseline'
                                }}
                              >
                                <div>
                                  <div style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 2 }}>
                                    ESTIMATE
                                  </div>
                                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                                    {row.budget > 0 ? currencyService.format(row.budget) : '₹0'}
                                  </div>
                                </div>

                                <div>
                                  <div style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 2 }}>
                                    ACTUAL
                                  </div>
                                  <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                                    {row.actual > 0 ? currencyService.format(row.actual) : '₹0'}
                                  </div>
                                </div>

                                <div style={{ textAlign: 'right' }}>
                                  <div style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 2 }}>
                                    VARIANCE (%)
                                  </div>
                                  <div
                                    style={{
                                      fontSize: 11.5,
                                      fontWeight: 700,
                                      color: varianceColor,
                                      whiteSpace: 'nowrap'
                                    }}
                                  >
                                    {varianceText}
                                  </div>
                                </div>
                              </div>

                              {/* Line 3: Progress Line / Utilization Fill Line */}
                              <div
                                style={{
                                  width: '100%',
                                  height: 6,
                                  background: 'rgba(255, 255, 255, 0.08)',
                                  borderRadius: 999,
                                  overflow: 'hidden',
                                  marginTop: 2
                                }}
                              >
                                <div
                                  style={{
                                    width: `${Math.min(100, Math.max(0, effectivePct))}%`,
                                    height: '100%',
                                    background: barColor,
                                    borderRadius: 999,
                                    transition: 'width 0.45s cubic-bezier(0.4, 0, 0.2, 1)'
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 5. CREDIT CARD OVERVIEW PANEL (Section 1: Outer tinted container -> Inner Section 1: Cards Row + Inner Section 2: Expandable Usage Graph) */}
      <style>{`
        @keyframes ftCardSlideNext {
          from { opacity: 0; transform: translateX(28px); }
          to { opacity: 1; transform: translateX(0); }
        }
        @keyframes ftCardSlidePrev {
          from { opacity: 0; transform: translateX(-28px); }
          to { opacity: 1; transform: translateX(0); }
        }
        .ft-cc-hide-scroll::-webkit-scrollbar { display: none; }
      `}</style>
      <div
        className="credit-card-overview-panel"
        style={{
          background: isLight
            ? 'linear-gradient(135deg, rgba(99, 102, 241, 0.06) 0%, rgba(241, 245, 249, 0.95) 100%)'
            : 'linear-gradient(135deg, rgba(99, 102, 241, 0.10) 0%, rgba(15, 23, 42, 0.78) 100%)',
          border: '1px solid rgba(99, 102, 241, 0.25)',
          borderRadius: 16,
          padding: isMobileView ? '14px 12px' : '18px 22px',
          marginBottom: 28,
          boxShadow: isLight ? '0 4px 18px rgba(15, 23, 42, 0.05)' : '0 8px 24px rgba(0, 0, 0, 0.22)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CreditCard size={18} color="var(--accent-indigo)" />
            <h3 style={{ fontSize: isMobileView ? 14 : 15, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
              Credit Card Overview
            </h3>
          </div>
          <div style={{ fontSize: isMobileView ? 12 : 13, color: 'var(--text-muted)' }}>
            Total: <strong style={{ color: 'var(--text-primary)' }}>{currencyService.format(totalCreditSpent)}</strong>
          </div>
        </div>

        {/* Inner Section 1: Horizontal Card Row (Desktop) OR Single-Card Swipe Carousel (Mobile) */}
        {creditCards.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--text-secondary)', background: 'var(--bg-card)', borderRadius: 12, border: '1px dashed var(--border-color)' }}>
            <p style={{ margin: '0 0 6px', fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>No credit cards added yet</p>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
              Visit the Credit Cards tab to add your cards and track limits and expenditures.
            </p>
          </div>
        ) : (
        <>
        {isMobileView ? (
          (() => {
            const safeIdx = ((mobileCardIdx % cardStats.length) + cardStats.length) % cardStats.length;
            const activeCard = cardStats[safeIdx];
            const accent = activeCard.accent || '#3B82F6';
            const isCardSelectedForGraph = selectedCcGraphCardId === activeCard.id;
            const stepMobileCard = (delta: number) => {
              setMobileCardDir(delta > 0 ? 'next' : 'prev');
              setMobileCardIdx(prev => ((prev + delta) % cardStats.length + cardStats.length) % cardStats.length);
            };
            return (
              <div>
                <div
                  onTouchStart={e => { cardTouchStartX.current = e.touches[0]?.clientX ?? null; }}
                  onTouchEnd={e => {
                    if (cardTouchStartX.current === null) return;
                    const endX = e.changedTouches[0]?.clientX ?? cardTouchStartX.current;
                    const dx = endX - cardTouchStartX.current;
                    cardTouchStartX.current = null;
                    if (Math.abs(dx) > 35 && cardStats.length > 1) {
                      stepMobileCard(dx < 0 ? 1 : -1);
                    }
                  }}
                  style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  {cardStats.length > 1 && (
                    <button
                      type="button"
                      aria-label="Previous card"
                      onClick={() => stepMobileCard(-1)}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                        border: '1px solid var(--border-color)',
                        background: isLight ? '#FFFFFF' : 'rgba(30, 41, 59, 0.9)',
                        color: 'var(--text-primary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        cursor: 'pointer'
                      }}
                    >
                      <ChevronLeft size={16} />
                    </button>
                  )}

                  <div
                    key={`${activeCard.id}-${safeIdx}`}
                    onClick={() => setSelectedCcGraphCardId(prev => prev === activeCard.id ? 'all' : activeCard.id)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      background: isLight
                        ? `linear-gradient(135deg, #FFFFFF 0%, ${accent}12 100%)`
                        : `linear-gradient(135deg, rgba(30, 41, 59, 0.85) 0%, ${accent}1F 100%)`,
                      border: isCardSelectedForGraph ? `1.5px solid ${accent}` : '1px solid var(--border-color)',
                      borderRadius: 12,
                      padding: '13px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      cursor: 'pointer',
                      animation: `${mobileCardDir === 'next' ? 'ftCardSlideNext' : 'ftCardSlidePrev'} 0.22s ease-out`
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <div style={{ width: 22, height: 15, borderRadius: 3, background: accent, flexShrink: 0 }} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {activeCard.name}
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            •• {activeCard.last4} • {activeCard.cycleLabel}{activeCard.isCyclePaid ? ' • Paid' : ''}
                          </div>
                        </div>
                      </div>
                      <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', flexShrink: 0 }}>
                        {safeIdx + 1}/{cardStats.length}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 2 }}>
                      <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-primary)' }}>
                        {currencyService.format(activeCard.spent)}
                      </div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                        {activeCard.usedPct}% used
                      </div>
                    </div>

                    <div style={{ height: 4, width: '100%', background: isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.08)', borderRadius: 2, overflow: 'hidden' }}>
                      <div style={{ width: `${Math.min(100, activeCard.usedPct)}%`, height: '100%', background: accent, borderRadius: 2 }} />
                    </div>
                  </div>

                  {cardStats.length > 1 && (
                    <button
                      type="button"
                      aria-label="Next card"
                      onClick={() => stepMobileCard(1)}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                        border: '1px solid var(--border-color)',
                        background: isLight ? '#FFFFFF' : 'rgba(30, 41, 59, 0.9)',
                        color: 'var(--text-primary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        cursor: 'pointer'
                      }}
                    >
                      <ChevronRight size={16} />
                    </button>
                  )}
                </div>

                {cardStats.length > 1 && (
                  <div style={{ display: 'flex', justifyContent: 'center', gap: 5, marginTop: 8 }}>
                    {cardStats.map((c, idx) => (
                      <span
                        key={c.id}
                        onClick={() => { setMobileCardDir(idx > safeIdx ? 'next' : 'prev'); setMobileCardIdx(idx); }}
                        style={{
                          width: idx === safeIdx ? 14 : 6,
                          height: 6,
                          borderRadius: 999,
                          background: idx === safeIdx ? 'var(--accent-indigo)' : 'var(--border-color)',
                          transition: 'all 0.2s ease',
                          cursor: 'pointer'
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })()
        ) : (
        <div className="dashboard-credit-cards-grid">
          {cardStats.map(card => {
            const accent = card.accent || '#3B82F6';
            const isCardSelectedForGraph = selectedCcGraphCardId === card.id;
            return (
              <div
                key={card.id}
                onClick={() => setSelectedCcGraphCardId(prev => prev === card.id ? 'all' : card.id)}
                title="Click to filter usage graph for this card"
                style={{
                  background: isLight
                    ? `linear-gradient(135deg, #FFFFFF 0%, ${accent}12 100%)`
                    : `linear-gradient(135deg, rgba(30, 41, 59, 0.78) 0%, ${accent}1A 100%)`,
                  border: isCardSelectedForGraph ? `1.5px solid ${accent}` : '1px solid var(--border-color)',
                  borderRadius: 12,
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  position: 'relative',
                  minWidth: 0,
                  overflow: 'hidden',
                  cursor: 'pointer',
                  boxShadow: isCardSelectedForGraph
                    ? `0 4px 16px ${accent}2E`
                    : isLight
                    ? '0 2px 8px rgba(15, 23, 42, 0.04)'
                    : '0 2px 8px rgba(0, 0, 0, 0.18)',
                  transition: 'all 0.2s ease'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, overflow: 'hidden' }}>
                    <div
                      style={{
                        width: 24,
                        height: 16,
                        borderRadius: 3,
                        background: accent,
                        opacity: 0.9,
                        flexShrink: 0
                      }}
                    />
                    <div style={{ minWidth: 0, overflow: 'hidden' }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {card.name}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        •• {card.last4} • {card.cycleLabel}{card.isCyclePaid ? ' • Paid' : ''}
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 4 }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-primary)' }}>
                    {currencyService.format(card.spent)}
                  </div>
                  <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                    {card.usedPct}% used
                  </div>
                </div>

                {/* Card mini progress bar */}
                <div style={{ height: 4, width: '100%', background: isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.08)', borderRadius: 2, overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${Math.min(100, card.usedPct)}%`,
                      height: '100%',
                      background: accent,
                      borderRadius: 2
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
        )}

        {/* Inner Section 2: Expandable / Collapsible Credit Card Usage Graph (Collapsed by default) */}
        <div
          style={{
            marginTop: 16,
            background: isLight ? 'rgba(255, 255, 255, 0.85)' : 'rgba(15, 23, 42, 0.55)',
            border: '1px solid var(--border-color)',
            borderRadius: 12,
            overflow: 'hidden'
          }}
        >
          <button
            type="button"
            onClick={() => setIsCcGraphExpanded(prev => !prev)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '11px 16px',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-primary)',
              gap: 10
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <TrendingUp size={15} color="var(--accent-indigo)" />
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                Credit Card Usage Graph
              </span>
              {!isMobileView && (
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'rgba(99, 102, 241, 0.14)',
                    color: 'var(--accent-indigo)'
                  }}
                >
                  {selectedCcGraphCardId === 'all'
                    ? 'All Cards Combined'
                    : (cardStats.find(c => c.id === selectedCcGraphCardId)?.name || 'Selected Card')} • {ccGraphDuration.toUpperCase()}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              <span>{isCcGraphExpanded ? 'Hide Graph' : 'Show Graph'}</span>
              <ChevronDown
                size={15}
                style={{
                  transform: isCcGraphExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 0.2s ease'
                }}
              />
            </div>
          </button>

          {isCcGraphExpanded && (
            <div style={{ padding: isMobileView ? '6px 8px 10px' : '4px 16px 16px', borderTop: '1px solid var(--border-color)', overflow: 'hidden', maxWidth: '100%' }}>
              {/* Controls: Card Filter + Duration Filter */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, margin: '8px 0 8px' }}>
                <div
                  className="ft-cc-hide-scroll"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    flexWrap: isMobileView ? 'nowrap' : 'wrap',
                    overflowX: isMobileView ? 'auto' : 'visible',
                    maxWidth: '100%',
                    paddingBottom: isMobileView ? 2 : 0
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedCcGraphCardId('all')}
                    style={{
                      padding: isMobileView ? '4px 8px' : '4px 10px',
                      borderRadius: 7,
                      fontSize: isMobileView ? 10.5 : 11.5,
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                      fontWeight: selectedCcGraphCardId === 'all' ? 700 : 500,
                      cursor: 'pointer',
                      border: selectedCcGraphCardId === 'all' ? '1px solid rgba(99, 102, 241, 0.5)' : '1px solid var(--border-color)',
                      background: selectedCcGraphCardId === 'all' ? 'rgba(99, 102, 241, 0.16)' : 'transparent',
                      color: selectedCcGraphCardId === 'all' ? 'var(--accent-indigo)' : 'var(--text-secondary)'
                    }}
                  >
                    {isMobileView ? 'All' : 'All Cards (Combined)'}
                  </button>
                  {cardStats.map(c => {
                    const accent = c.accent || '#3B82F6';
                    const active = selectedCcGraphCardId === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedCcGraphCardId(c.id)}
                        style={{
                          padding: isMobileView ? '4px 8px' : '4px 10px',
                          borderRadius: 7,
                          fontSize: isMobileView ? 10.5 : 11.5,
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                          fontWeight: active ? 700 : 500,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          border: active ? `1px solid ${accent}` : '1px solid var(--border-color)',
                          background: active ? `${accent}20` : 'transparent',
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)'
                        }}
                      >
                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: accent }} />
                        <span>{c.name}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Billed Only / All Spends Toggle + Duration Filter Pills */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap', width: isMobileView ? '100%' : 'auto', justifyContent: isMobileView ? 'space-between' : 'flex-end' }}>
                  <button
                    type="button"
                    onClick={() => setCcGraphBilledOnly(prev => !prev)}
                    title={ccGraphBilledOnly ? 'Showing generated unpaid bills only (click to show all spends including unbilled & paid history)' : 'Showing all spends & EMIs including unbilled and paid history (click for generated bills only)'}
                    style={{
                      padding: isMobileView ? '4px 8px' : '5px 10px',
                      borderRadius: 8,
                      fontSize: isMobileView ? 10 : 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                      textAlign: 'center',
                      border: ccGraphBilledOnly ? '1.5px solid rgba(16, 185, 129, 0.5)' : '1px solid var(--border-color)',
                      background: ccGraphBilledOnly ? 'rgba(16, 185, 129, 0.14)' : 'transparent',
                      color: ccGraphBilledOnly ? '#10B981' : 'var(--text-secondary)',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    {ccGraphBilledOnly ? 'Billed' : 'All Spends'}
                  </button>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: isMobileView ? 2 : 4,
                      background: isLight ? 'rgba(0, 0, 0, 0.04)' : 'rgba(0, 0, 0, 0.25)',
                      padding: '2px 3px',
                      borderRadius: 8,
                      border: '1px solid var(--border-color)',
                      flexWrap: 'nowrap'
                    }}
                  >
                    {[
                      { id: '3m', label: '3M' },
                      { id: '6m', label: '6M' },
                      { id: '12m', label: '12M' },
                      { id: '3y', label: '3Y' },
                      { id: '5y', label: '5Y' },
                      { id: 'overall', label: 'All' }
                    ].map(d => {
                      const active = ccGraphDuration === d.id;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setCcGraphDuration(d.id as GraphDuration)}
                          style={{
                            padding: isMobileView ? '3px 6px' : '4px 9px',
                            borderRadius: 6,
                            fontSize: isMobileView ? 10 : 11,
                            fontWeight: active ? 700 : 500,
                            whiteSpace: 'nowrap',
                            border: 'none',
                            cursor: 'pointer',
                            background: active ? 'var(--accent-indigo)' : 'transparent',
                            color: active ? '#FFFFFF' : 'var(--text-secondary)'
                          }}
                        >
                          {!isMobileView && d.id === 'overall' ? 'Overall' : d.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="dashboard-chart-canvas-container" style={{ width: '100%', maxWidth: '100%', height: isMobileView ? 195 : 240, position: 'relative', overflow: 'hidden' }}>
                <Line data={ccUsageChartData} options={ccUsageChartOptions} />
              </div>
            </div>
          )}
        </div>
        </>
        )}
      </div>

      {/* 7. Bottom Full-Width Growth Trend & Trade Performance Panel (Point 4) */}
      <div
        className="glass-card full-width-trend-panel"
        style={{
          background: isLight ? 'linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 100%)' : 'linear-gradient(180deg, var(--bg-secondary) 0%, rgba(15, 23, 42, 0.75) 100%)',
          borderRadius: 16,
          border: '1px solid var(--border-color)',
          padding: isMobileView ? '14px 10px' : '24px 28px',
          boxShadow: '0 8px 32px rgba(0, 0, 0, 0.15)',
          position: 'relative',
          overflow: 'hidden'
        }}
      >
        {/* Panel Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: isMobileView ? 10 : 16, marginBottom: isMobileView ? 12 : 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobileView ? 10 : 12, minWidth: 0, width: isMobileView ? '100%' : 'auto' }}>
            <div
              style={{
                width: isMobileView ? 34 : 42,
                height: isMobileView ? 34 : 42,
                borderRadius: '50%',
                flexShrink: 0,
                background: trendMetric === 'income'
                  ? 'rgba(16, 185, 129, 0.15)'
                  : trendMetric === 'expense'
                  ? 'rgba(239, 68, 68, 0.15)'
                  : 'rgba(59, 130, 246, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: trendMetric === 'income' ? '#10B981' : trendMetric === 'expense' ? '#EF4444' : '#3B82F6',
                border: `1px solid ${trendMetric === 'income' ? 'rgba(16, 185, 129, 0.3)' : trendMetric === 'expense' ? 'rgba(239, 68, 68, 0.3)' : 'rgba(59, 130, 246, 0.3)'}`
              }}
            >
              <TrendingUp size={isMobileView ? 16 : 22} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <span style={{ fontSize: isMobileView ? 13.5 : 17, fontWeight: 800, color: 'var(--text-primary)', display: 'block', letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Financial Growth &amp; Trajectory Analytics
              </span>
              <span style={{ fontSize: isMobileView ? 10 : 12, color: 'var(--text-muted)', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {trendMonths.length}-month cumulative trajectory ({trendDuration === 'overall' ? 'Overall' : trendDuration.toUpperCase()}) • {dashboardMode.toUpperCase()} MODE
              </span>
            </div>
          </div>

          {/* Quick Category Pills (Income first by default) + Duration Filter Pills */}
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobileView ? 8 : 10, flexWrap: 'wrap', width: isMobileView ? '100%' : 'auto' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: isMobileView ? 3 : 6,
                background: isLight ? 'rgba(0, 0, 0, 0.05)' : 'rgba(0, 0, 0, 0.25)',
                padding: isMobileView ? '3px 4px' : '4px 6px',
                borderRadius: 10,
                border: '1px solid var(--border-color)',
                backdropFilter: 'blur(8px)',
                flexWrap: 'nowrap',
                width: isMobileView ? '100%' : 'auto'
              }}
            >
              {[
                { id: 'income', label: 'Income', color: '#10B981' },
                { id: 'expense', label: 'Expenses', color: '#EF4444' },
                { id: 'savings', label: 'Savings', color: '#3B82F6' },
                { id: 'net', label: 'Net Surplus', color: '#8B5CF6' }
              ].map(tab => {
                const isActive = trendMetric === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTrendMetric(tab.id as any)}
                    style={{
                      flex: isMobileView ? 1 : undefined,
                      background: isActive ? `${tab.color}25` : 'transparent',
                      border: isActive ? `1px solid ${tab.color}60` : '1px solid transparent',
                      color: isActive ? tab.color : 'var(--text-secondary)',
                      fontWeight: isActive ? 700 : 500,
                      fontSize: isMobileView ? 10.5 : 12,
                      padding: isMobileView ? '5px 4px' : '6px 14px',
                      whiteSpace: 'nowrap',
                      textAlign: 'center',
                      borderRadius: 8,
                      cursor: 'pointer',
                      transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                      boxShadow: isActive ? `0 2px 10px ${tab.color}30` : 'none'
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Duration Filter Pills: 3M, 6M, 12M (default), 3Y, 5Y, Overall */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: isMobileView ? 2 : 4,
                background: isLight ? 'rgba(0, 0, 0, 0.05)' : 'rgba(0, 0, 0, 0.25)',
                padding: isMobileView ? '3px 4px' : '4px 5px',
                borderRadius: 10,
                border: '1px solid var(--border-color)',
                flexWrap: 'nowrap',
                width: isMobileView ? '100%' : 'auto',
                justifyContent: isMobileView ? 'space-between' : 'flex-start'
              }}
            >
              {[
                { id: '3m', label: '3M' },
                { id: '6m', label: '6M' },
                { id: '12m', label: '12M' },
                { id: '3y', label: '3Y' },
                { id: '5y', label: '5Y' },
                { id: 'overall', label: 'Overall' }
              ].map(d => {
                const active = trendDuration === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setTrendDuration(d.id as GraphDuration)}
                    style={{
                      flex: isMobileView ? 1 : undefined,
                      padding: isMobileView ? '4px 4px' : '5px 10px',
                      borderRadius: 7,
                      fontSize: isMobileView ? 10.5 : 11.5,
                      fontWeight: active ? 700 : 500,
                      whiteSpace: 'nowrap',
                      border: 'none',
                      cursor: 'pointer',
                      background: active ? 'var(--accent-indigo)' : 'transparent',
                      color: active ? '#FFFFFF' : 'var(--text-secondary)',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* High-Level Stat Summary Chips */}
        <div className="dashboard-stat-chips-grid">
          <div
            style={{
              background: isLight ? '#F8FAFC' : 'rgba(255, 255, 255, 0.03)',
              border: '1px solid var(--border-color)',
              borderRadius: 12,
              padding: '12px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: 3
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Cumulative {trendDuration === 'overall' ? 'Overall' : trendDuration.toUpperCase()} {trendMetric === 'savings' ? 'Savings' : trendMetric === 'income' ? 'Income' : trendMetric === 'expense' ? 'Expenses' : 'Surplus'}
            </span>
            <span style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)' }}>
              {currencyService.format(trendStats.total)}
            </span>
          </div>

          <div
            style={{
              background: isLight ? '#F8FAFC' : 'rgba(255, 255, 255, 0.03)',
              border: '1px solid var(--border-color)',
              borderRadius: 12,
              padding: '12px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: 3
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Monthly Average
            </span>
            <span style={{ fontSize: 20, fontWeight: 800, color: 'var(--accent-indigo)' }}>
              {currencyService.format(trendStats.avg)} <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}>/ mo</span>
            </span>
          </div>

          <div
            style={{
              background: isLight ? '#F8FAFC' : 'rgba(255, 255, 255, 0.03)',
              border: '1px solid var(--border-color)',
              borderRadius: 12,
              padding: '12px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: 3
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Peak Performance Month
            </span>
            <span style={{ fontSize: 20, fontWeight: 800, color: '#10B981' }}>
              {trendStats.peakMonth} <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>({currencyService.format(trendStats.peakVal)})</span>
            </span>
          </div>

          <div
            style={{
              background: isLight ? '#F8FAFC' : 'rgba(255, 255, 255, 0.03)',
              border: '1px solid var(--border-color)',
              borderRadius: 12,
              padding: '12px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: 3
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Overall Trajectory
            </span>
            <span
              style={{
                fontSize: 18,
                fontWeight: 800,
                color: trendStats.total >= 0 ? '#10B981' : '#EF4444',
                display: 'flex',
                alignItems: 'center',
                gap: 6
              }}
            >
              <span>{trendStats.total >= 0 ? '▲ Upward Growth' : '▼ Downward Deficit'}</span>
            </span>
          </div>
        </div>

        {/* Full-width Smooth Bezier Chart Canvas */}
        <div className="dashboard-chart-canvas-container" style={{ width: '100%', position: 'relative' }}>
          <Line data={smoothTrendChartData} options={smoothChartOptions} />
        </div>
      </div>

      {/* ========================================================================= */}
      {/* Right-Side Portfolio Inspector Drawer (Bank Accounts, Cards, Loans, EMI) */}
      {/* ========================================================================= */}
      {activeDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Portfolio Inspector"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            display: 'flex',
            justifyContent: 'flex-end'
          }}
        >
          {/* Backdrop */}
          <div
            onClick={() => { setActiveDrawer(null); setSelectedLoanDetail(null); }}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0, 0, 0, 0.55)',
              backdropFilter: 'blur(3px)',
              cursor: 'pointer'
            }}
          />

          {/* Slide-over Right Panel */}
          <div
            style={{
              position: 'relative',
              width: '100%',
              maxWidth: 540,
              height: '100vh',
              background: isLight ? '#FFFFFF' : '#0F172A',
              color: 'var(--text-primary)',
              boxShadow: '-8px 0 32px rgba(0, 0, 0, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              zIndex: 10000,
              overflow: 'hidden',
              borderLeft: '1px solid var(--border-color)'
            }}
          >
            {/* Panel Header */}
            <div
              style={{
                padding: '20px 24px 16px',
                borderBottom: '1px solid var(--border-color)',
                background: isLight ? '#F8FAFC' : 'rgba(255, 255, 255, 0.02)',
                display: 'flex',
                flexDirection: 'column',
                gap: 14
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {selectedLoanDetail ? (
                    <button
                      type="button"
                      onClick={() => setSelectedLoanDetail(null)}
                      style={{
                        background: isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)',
                        border: 'none',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                        borderRadius: 8,
                        width: 32,
                        height: 32,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                      title="Back to Loans List"
                    >
                      <ArrowLeft size={16} />
                    </button>
                  ) : (
                    <div
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 10,
                        background:
                          activeDrawer === 'bank_accounts'
                            ? 'rgba(14, 165, 233, 0.15)'
                            : activeDrawer === 'credit_cards'
                            ? 'rgba(139, 92, 246, 0.15)'
                            : activeDrawer === 'active_loans'
                            ? 'rgba(245, 158, 11, 0.15)'
                            : 'rgba(236, 72, 153, 0.15)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color:
                          activeDrawer === 'bank_accounts'
                            ? '#0EA5E9'
                            : activeDrawer === 'credit_cards'
                            ? '#8B5CF6'
                            : activeDrawer === 'active_loans'
                            ? '#F59E0B'
                            : '#EC4899'
                      }}
                    >
                      {activeDrawer === 'bank_accounts' && <Landmark size={20} />}
                      {activeDrawer === 'credit_cards' && <CreditCard size={20} />}
                      {activeDrawer === 'active_loans' && <Building2 size={20} />}
                      {activeDrawer === 'monthly_emi' && <Clock size={20} />}
                    </div>
                  )}
                  <div>
                    <h3 style={{ fontSize: 16, fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                      {selectedLoanDetail ? selectedLoanDetail.name : (
                        activeDrawer === 'bank_accounts' ? 'Bank Accounts Inspector' :
                        activeDrawer === 'credit_cards' ? 'Credit Cards Inspector' :
                        activeDrawer === 'active_loans' ? 'Active Loans Inspector' :
                        'Monthly EMI Obligations'
                      )}
                    </h3>
                    <p style={{ fontSize: 12, margin: 0, color: 'var(--text-muted)' }}>
                      {selectedLoanDetail
                        ? `${selectedLoanDetail.lender}${selectedLoanDetail.loanNumber ? ' • Acc: ' + selectedLoanDetail.loanNumber : ''}`
                        : 'Detailed asset & liability audit breakdown'}
                    </p>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {selectedLoanDetail && (
                    <button
                      type="button"
                      onClick={() => printLoanDetailsPdf(selectedLoanDetail, user?.name, user?.email)}
                      style={{
                        background: '#6366F1',
                        border: 'none',
                        color: '#FFFFFF',
                        borderRadius: 8,
                        padding: '6px 12px',
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        boxShadow: '0 2px 8px rgba(99, 102, 241, 0.35)'
                      }}
                      title="Print / Save Loan Details as PDF"
                    >
                      <Printer size={13} />
                      <span>Print PDF</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => { setActiveDrawer(null); setSelectedLoanDetail(null); }}
                    style={{
                      border: 'none',
                      background: isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.08)',
                      borderRadius: 8,
                      width: 32,
                      height: 32,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      color: 'var(--text-secondary)'
                    }}
                    title="Close (Esc)"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Inspector Sub-Tabs Switcher */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 1fr)',
                  gap: 4,
                  background: isLight ? '#EDE9FE' : 'rgba(0, 0, 0, 0.25)',
                  padding: 4,
                  borderRadius: 10,
                  border: '1px solid var(--border-color)'
                }}
              >
                <button
                  type="button"
                  onClick={() => { setActiveDrawer('bank_accounts'); setSelectedLoanDetail(null); }}
                  style={{
                    padding: isMobileView ? '6px 2px' : '7px 4px',
                    borderRadius: 7,
                    border: 'none',
                    fontSize: isMobileView ? 9.5 : 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    background: activeDrawer === 'bank_accounts' ? '#0EA5E9' : 'transparent',
                    color: activeDrawer === 'bank_accounts' ? '#FFFFFF' : 'var(--text-secondary)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 2
                  }}
                >
                  <span>Bank Accounts</span>
                  <span style={{ fontSize: 10, opacity: 0.9 }}>({bankAccountsList.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => { setActiveDrawer('credit_cards'); setSelectedLoanDetail(null); }}
                  style={{
                    padding: isMobileView ? '6px 2px' : '7px 4px',
                    borderRadius: 7,
                    border: 'none',
                    fontSize: isMobileView ? 9.5 : 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    background: activeDrawer === 'credit_cards' ? '#8B5CF6' : 'transparent',
                    color: activeDrawer === 'credit_cards' ? '#FFFFFF' : 'var(--text-secondary)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 2
                  }}
                >
                  <span>Credit Cards</span>
                  <span style={{ fontSize: 10, opacity: 0.9 }}>({creditCards.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => { setActiveDrawer('active_loans'); setSelectedLoanDetail(null); }}
                  style={{
                    padding: isMobileView ? '6px 2px' : '7px 4px',
                    borderRadius: 7,
                    border: 'none',
                    fontSize: isMobileView ? 9.5 : 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    background: activeDrawer === 'active_loans' ? '#F59E0B' : 'transparent',
                    color: activeDrawer === 'active_loans' ? '#FFFFFF' : 'var(--text-secondary)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 2
                  }}
                >
                  <span>Active Loans</span>
                  <span style={{ fontSize: 10, opacity: 0.9 }}>({activeLoansList.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => { setActiveDrawer('monthly_emi'); setSelectedLoanDetail(null); }}
                  style={{
                    padding: isMobileView ? '6px 2px' : '7px 4px',
                    borderRadius: 7,
                    border: 'none',
                    fontSize: isMobileView ? 9.5 : 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    background: activeDrawer === 'monthly_emi' ? '#EC4899' : 'transparent',
                    color: activeDrawer === 'monthly_emi' ? '#FFFFFF' : 'var(--text-secondary)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 2
                  }}
                >
                  <span>Monthly EMI</span>
                  <span style={{ fontSize: 10, opacity: 0.9 }}>({activeLoansWithEmiCount})</span>
                </button>
              </div>
            </div>

            {/* Panel Scrollable Body */}
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                padding: '20px 24px',
                display: 'flex',
                flexDirection: 'column',
                gap: 16
              }}
            >
              {/* TAB 1: BANK ACCOUNTS */}
              {activeDrawer === 'bank_accounts' && (
                <>
                  {/* Summary Metric Header */}
                  <div
                    style={{
                      background: isLight ? '#F0F9FF' : 'rgba(14, 165, 233, 0.08)',
                      border: '1px solid rgba(14, 165, 233, 0.25)',
                      borderRadius: 12,
                      padding: '14px 16px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 10
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: '#0EA5E9', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Total Bank Balance ({bankAccountsList.length} Accounts)
                      </div>
                      <div style={{ fontSize: 22, fontWeight: 800, color: '#0EA5E9', marginTop: 2 }}>
                        {currencyService.format(totalBankAccountsBalance)}
                      </div>
                    </div>
                    {cashWallet && (
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                          Cash in Hand
                        </div>
                        <div style={{ fontSize: 16, fontWeight: 700, color: '#10B981', marginTop: 2 }}>
                          {currencyService.format(Number(cashWallet.balance) || 0)}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Bank Accounts List */}
                  {bankAccountsList.length === 0 ? (
                    <div
                      style={{
                        padding: '40px 20px',
                        textAlign: 'center',
                        color: 'var(--text-muted)',
                        background: 'var(--bg-secondary)',
                        borderRadius: 12,
                        border: '1px dashed var(--border-color)'
                      }}
                    >
                      <Landmark size={36} style={{ opacity: 0.4, marginBottom: 8 }} />
                      <div style={{ fontWeight: 600 }}>No Bank Accounts Found</div>
                      <div style={{ fontSize: 12, marginTop: 4 }}>Add your bank accounts in the Accounts page.</div>
                    </div>
                  ) : (
                    bankAccountsList.map((acc, index) => (
                      <div
                        key={acc.id || index}
                        style={{
                          background: 'var(--bg-secondary)',
                          border: '1px solid var(--border-color)',
                          borderRadius: 14,
                          padding: 16,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 12,
                          transition: 'all 0.15s ease'
                        }}
                      >
                        {/* Top Row: Bank Name, Badges */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div
                              style={{
                                width: 28,
                                height: 28,
                                borderRadius: 7,
                                background: 'rgba(14, 165, 233, 0.12)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: '#0EA5E9',
                                fontWeight: 800,
                                fontSize: 12
                              }}
                            >
                              🏦
                            </div>
                            <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                              {acc.bankName}
                            </span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            {acc.isPrimary && (
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 800,
                                  padding: '2px 8px',
                                  borderRadius: 999,
                                  background: 'rgba(16, 185, 129, 0.15)',
                                  color: '#10B981',
                                  textTransform: 'uppercase'
                                }}
                              >
                                Primary
                              </span>
                            )}
                            <span
                              style={{
                                fontSize: 10,
                                fontWeight: 700,
                                padding: '2px 8px',
                                borderRadius: 999,
                                background: 'rgba(14, 165, 233, 0.15)',
                                color: '#0EA5E9',
                                textTransform: 'uppercase'
                              }}
                            >
                              {acc.accountType}
                            </span>
                          </div>
                        </div>

                        {/* Middle Row: Last 4 digits & Account Balance */}
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'baseline',
                            padding: '10px 12px',
                            background: isLight ? '#FFFFFF' : 'rgba(0, 0, 0, 0.2)',
                            borderRadius: 10,
                            border: '1px solid var(--border-color)'
                          }}
                        >
                          <div>
                            <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-muted)' }}>
                              ACCOUNT NUMBER
                            </div>
                            <div style={{ fontSize: 14, fontWeight: 700, fontFamily: 'monospace', color: 'var(--text-primary)', marginTop: 2 }}>
                              •••• {acc.accountNumberLast4 || 'XXXX'}
                            </div>
                          </div>

                          <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-muted)' }}>
                              CURRENT BALANCE
                            </div>
                            <div style={{ fontSize: 17, fontWeight: 800, color: '#10B981', marginTop: 2 }}>
                              {currencyService.format(Number(acc.balance) || 0)}
                            </div>
                          </div>
                        </div>

                        {/* Bottom Row: Holder Name & Branch / IFSC */}
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: 11.5,
                            color: 'var(--text-muted)',
                            flexWrap: 'wrap',
                            gap: 6
                          }}
                        >
                          <span>Holder: <strong style={{ color: 'var(--text-secondary)' }}>{acc.holderName || user?.name || 'Primary User'}</strong></span>
                          <span>
                            {acc.branch ? acc.branch : ''}
                            {acc.branch && acc.ifscCode ? ' • ' : ''}
                            {acc.ifscCode ? 'IFSC: ' + acc.ifscCode : ''}
                          </span>
                        </div>

                        {/* Debit Cards attached */}
                        {acc.debitCards && acc.debitCards.length > 0 && (
                          <div style={{ paddingTop: 8, borderTop: '1px dashed var(--border-color)', display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)' }}>
                            <CreditCard size={12} color="#0EA5E9" />
                            <span>Linked Debit Card:</span>
                            {acc.debitCards.map(dc => (
                              <span key={dc.id || dc.last4} style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>
                                {dc.name} (•••• {dc.last4})
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  )}

                  {/* Cash in Hand Card */}
                  {cashWallet && Number(cashWallet.balance) > 0 && (
                    <div
                      style={{
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                        borderRadius: 14,
                        padding: 16,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <div style={{ width: 32, height: 32, borderRadius: 8, background: 'rgba(16, 185, 129, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10B981', fontSize: 15 }}>
                          💵
                        </div>
                        <div>
                          <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                            Cash in Hand (Physical Wallet)
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            Ready cash reserves available immediately
                          </div>
                        </div>
                      </div>
                      <div style={{ fontSize: 16, fontWeight: 800, color: '#10B981' }}>
                        {currencyService.format(Number(cashWallet.balance) || 0)}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* TAB 2: CREDIT CARDS */}
              {activeDrawer === 'credit_cards' && (
                <>
                  {/* Summary Metric Header */}
                  <div
                    style={{
                      background: isLight ? '#FAF5FF' : 'rgba(139, 92, 246, 0.08)',
                      border: '1px solid rgba(139, 92, 246, 0.25)',
                      borderRadius: 12,
                      padding: '14px 16px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: isMobileView ? 'nowrap' : 'wrap',
                      gap: isMobileView ? 8 : 10
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: isMobileView ? 10 : 11, fontWeight: 700, color: '#8B5CF6', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                        Total Available Limit ({creditCards.length} Cards)
                      </div>
                      <div style={{ fontSize: isMobileView ? 17 : 22, fontWeight: 800, color: '#8B5CF6', marginTop: 2, whiteSpace: 'nowrap' }}>
                        {currencyService.format(totalCreditAvailable)}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: isMobileView ? 10 : 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                        Combined Credit Limit
                      </div>
                      <div style={{ fontSize: isMobileView ? 15 : 16, fontWeight: 700, color: 'var(--text-primary)', marginTop: 2, whiteSpace: 'nowrap' }}>
                        {currencyService.format(totalCreditLimit)}
                      </div>
                    </div>
                  </div>

                  {/* Cards List */}
                  {cardStats.length === 0 ? (
                    <div
                      style={{
                        padding: '40px 20px',
                        textAlign: 'center',
                        color: 'var(--text-muted)',
                        background: 'var(--bg-secondary)',
                        borderRadius: 12,
                        border: '1px dashed var(--border-color)'
                      }}
                    >
                      <CreditCard size={36} style={{ opacity: 0.4, marginBottom: 8 }} />
                      <div style={{ fontWeight: 600 }}>No Credit Cards Registered</div>
                      <div style={{ fontSize: 12, marginTop: 4 }}>Add cards in the Credit Cards page.</div>
                    </div>
                  ) : (
                    cardStats.map((card, index) => {
                      const avail = typeof card.avail === 'number' ? card.avail : Math.max(0, (card.limit || 0) - (card.spent || 0));
                      const usedPct = card.usedPct || 0;
                      const isOverUtilized = usedPct > 70;
                      const isModerate = usedPct >= 30 && usedPct <= 70;
                      const utilColor = isOverUtilized ? '#EF4444' : isModerate ? '#F59E0B' : '#10B981';

                      return (
                        <div
                          key={card.id || index}
                          style={{
                            background: 'var(--bg-secondary)',
                            border: '1px solid var(--border-color)',
                            borderRadius: 14,
                            padding: 16,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 12
                          }}
                        >
                          {/* Top Row: Card Name, Bank, Network */}
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                                {card.name}
                              </div>
                              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                {card.bank}
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              {card.isAddon && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 800,
                                    padding: '2px 8px',
                                    borderRadius: 999,
                                    background: 'rgba(236, 72, 153, 0.15)',
                                    color: '#EC4899',
                                    textTransform: 'uppercase'
                                  }}
                                >
                                  Add-on Card
                                </span>
                              )}
                              <span
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 800,
                                  padding: '2px 8px',
                                  borderRadius: 999,
                                  background: 'rgba(139, 92, 246, 0.15)',
                                  color: '#8B5CF6'
                                }}
                              >
                                {card.network || 'Card'}
                              </span>
                            </div>
                          </div>

                          {/* Card Basic Details Box: Last 4 digits, Cardholder */}
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              padding: '10px 12px',
                              background: isLight ? '#FFFFFF' : 'rgba(0, 0, 0, 0.2)',
                              borderRadius: 10,
                              border: '1px solid var(--border-color)'
                            }}
                          >
                            <div>
                              <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-muted)' }}>
                                CARD NUMBER
                              </div>
                              <div style={{ fontSize: 13.5, fontWeight: 700, fontFamily: 'monospace', color: 'var(--text-primary)', marginTop: 2 }}>
                                •••• •••• •••• {card.last4 || 'XXXX'}
                              </div>
                            </div>

                            <div style={{ textAlign: 'right' }}>
                              <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-muted)' }}>
                                CARDHOLDER
                              </div>
                              <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-secondary)', marginTop: 2 }}>
                                {card.holderName || user?.name || 'Primary User'}
                              </div>
                            </div>
                          </div>

                          {/* Available Balance & Limit */}
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, textAlign: 'center' }}>
                            <div style={{ background: isLight ? '#F8FAFC' : 'rgba(255, 255, 255, 0.03)', padding: '8px 6px', borderRadius: 8 }}>
                              <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)' }}>AVAILABLE</div>
                              <div style={{ fontSize: 13.5, fontWeight: 800, color: '#10B981', marginTop: 2 }}>
                                {currencyService.format(avail)}
                              </div>
                            </div>

                            <div style={{ background: isLight ? '#F8FAFC' : 'rgba(255, 255, 255, 0.03)', padding: '8px 6px', borderRadius: 8 }}>
                              <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)' }}>TOTAL LIMIT</div>
                              <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)', marginTop: 2 }}>
                                {currencyService.format(card.limit || 0)}
                              </div>
                            </div>

                            <div style={{ background: isLight ? '#F8FAFC' : 'rgba(255, 255, 255, 0.03)', padding: '8px 6px', borderRadius: 8 }}>
                              <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)' }}>SPENT / BILLED</div>
                              <div style={{ fontSize: 13.5, fontWeight: 700, color: '#EF4444', marginTop: 2 }}>
                                {currencyService.format(card.spent || 0)}
                              </div>
                            </div>
                          </div>

                          {/* Utilization Bar */}
                          <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 4 }}>
                              <span style={{ color: 'var(--text-muted)' }}>Credit Utilization</span>
                              <span style={{ fontWeight: 700, color: utilColor }}>{usedPct}%</span>
                            </div>
                            <div style={{ height: 6, borderRadius: 999, background: isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.1)', overflow: 'hidden' }}>
                              <div
                                style={{
                                  height: '100%',
                                  width: Math.min(100, Math.max(2, usedPct)) + '%',
                                  background: utilColor,
                                  borderRadius: 999,
                                  transition: 'width 0.3s ease'
                                }}
                              />
                            </div>
                          </div>

                          {/* Billing & Due Dates */}
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)', paddingTop: 4, borderTop: '1px solid var(--border-color)' }}>
                            <span>Billing Date: <strong style={{ color: 'var(--text-secondary)' }}>{card.billingDay || 15}th</strong></span>
                            <span>Due Date: <strong style={{ color: '#8B5CF6' }}>{card.dueDay || 5}th of month</strong></span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </>
              )}

              {/* TAB 3: ACTIVE LOANS */}
              {activeDrawer === 'active_loans' && (
                <>
                  {selectedLoanDetail ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      {/* Top Action Bar: Back Button & Print PDF Button */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 10, borderBottom: '1px solid var(--border-color)' }}>
                        <button
                          type="button"
                          onClick={() => setSelectedLoanDetail(null)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--text-secondary)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 12.5,
                            fontWeight: 700,
                            padding: '4px 0'
                          }}
                        >
                          <ArrowLeft size={16} />
                          <span>Back to Loans List</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => printLoanDetailsPdf(selectedLoanDetail, user?.name, user?.email)}
                          style={{
                            background: '#6366F1',
                            border: 'none',
                            color: '#FFFFFF',
                            borderRadius: 8,
                            padding: '7px 14px',
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            boxShadow: '0 2px 8px rgba(99, 102, 241, 0.35)'
                          }}
                          title="Print and download complete Loan Statement as PDF"
                        >
                          <Printer size={14} />
                          <span>Print PDF</span>
                        </button>
                      </div>

                      {/* Loan Title & Badges */}
                      <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 14 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <div>
                            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: 'var(--text-primary)' }}>
                              {selectedLoanDetail.name}
                            </h3>
                            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                              Lender: <strong style={{ color: 'var(--text-primary)' }}>{selectedLoanDetail.lender}</strong>
                              {selectedLoanDetail.loanNumber && ` • Acc: ${selectedLoanDetail.loanNumber}`}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'rgba(16, 185, 129, 0.15)', color: '#10B981', textTransform: 'uppercase' }}>
                              Active
                            </span>
                            <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: 'rgba(245, 158, 11, 0.15)', color: '#F59E0B' }}>
                              {selectedLoanDetail.type || 'Loan'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* 4 Key Figures */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
                        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 10, padding: 12 }}>
                          <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 600 }}>PRINCIPAL AMOUNT</span>
                          <div style={{ fontSize: 16, fontWeight: 800, color: '#F59E0B', marginTop: 2 }}>
                            {currencyService.format(selectedLoanDetail.principal)}
                          </div>
                        </div>
                        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 10, padding: 12 }}>
                          <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 600 }}>MONTHLY EMI</span>
                          <div style={{ fontSize: 16, fontWeight: 800, color: '#EC4899', marginTop: 2 }}>
                            {currencyService.format(selectedLoanDetail.emiMetrics.emi)}
                          </div>
                        </div>
                        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 10, padding: 12 }}>
                          <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 600 }}>OUTSTANDING BALANCE</span>
                          <div style={{ fontSize: 16, fontWeight: 800, color: '#EF4444', marginTop: 2 }}>
                            {currencyService.format(selectedLoanDetail.emiMetrics.remaining)}
                          </div>
                        </div>
                        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 10, padding: 12 }}>
                          <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 600 }}>TOTAL INTEREST</span>
                          <div style={{ fontSize: 16, fontWeight: 800, color: '#8B5CF6', marginTop: 2 }}>
                            {currencyService.format(selectedLoanDetail.emiMetrics.totalInterest)}
                          </div>
                        </div>
                      </div>

                      {/* Critical EMI & Outstanding Breakdown (Explicitly requested by user) */}
                      <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 14 }}>
                        <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 10 }}>
                          📊 EMI Settlement &amp; Outstanding Breakdown
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                          <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                            <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>TOTAL EMIs COMPLETED</span>
                            <strong style={{ fontSize: 13.5, color: '#10B981', fontWeight: 800 }}>
                              {selectedLoanDetail.emiMetrics.completedEmis} of {selectedLoanDetail.emiMetrics.totalEmis} EMIs
                            </strong>
                            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                              Completion: <strong>{selectedLoanDetail.emiMetrics.paidPct}%</strong>
                            </div>
                          </div>

                          <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                            <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>TOTAL AMOUNT PAID</span>
                            <strong style={{ fontSize: 13.5, color: '#10B981', fontWeight: 800 }}>
                              {currencyService.format(selectedLoanDetail.emiMetrics.completedEmis * selectedLoanDetail.emiMetrics.emi)}
                            </strong>
                            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                              Paid to date
                            </div>
                          </div>

                          <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                            <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>REMAINING EMIs</span>
                            <strong style={{ fontSize: 13.5, color: '#F59E0B', fontWeight: 800 }}>
                              {selectedLoanDetail.emiMetrics.remainingEmis} Months
                            </strong>
                            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                              Installments remaining
                            </div>
                          </div>

                          <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                            <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>REMAINING EMI AMOUNT</span>
                            <strong style={{ fontSize: 13.5, color: '#EC4899', fontWeight: 800 }}>
                              {currencyService.format(selectedLoanDetail.emiMetrics.remainingEmis * selectedLoanDetail.emiMetrics.emi)}
                            </strong>
                            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                              Future EMI obligation
                            </div>
                          </div>
                        </div>

                        <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Remaining Amount Outstanding:</span>
                          <strong style={{ fontSize: 15, color: selectedLoanDetail.emiMetrics.remaining > 0 ? '#EF4444' : '#10B981', fontWeight: 800 }}>
                            {currencyService.format(selectedLoanDetail.emiMetrics.remaining)}
                          </strong>
                        </div>
                      </div>

                      {/* Loan Details Specifications */}
                      <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-muted)' }}>Interest Rate:</span>
                          <strong style={{ color: 'var(--text-primary)' }}>{selectedLoanDetail.interestRate || 0}% p.a.</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-muted)' }}>Monthly Due Date:</span>
                          <strong style={{ color: '#F59E0B' }}>{selectedLoanDetail.dueDay || 5}th of every month</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-muted)' }}>Repayment Source:</span>
                          <strong style={{ color: 'var(--text-secondary)' }}>
                            {selectedLoanDetail.repaymentSource === 'credit_card'
                              ? '💳 Credit Card (' + (selectedLoanDetail.linkedCardName || 'Linked Card') + ')'
                              : '🏦 Direct Bank Auto-Debit'}
                          </strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-muted)' }}>Period:</span>
                          <strong style={{ color: 'var(--text-primary)' }}>{selectedLoanDetail.startDate || 'N/A'} &rarr; {selectedLoanDetail.endDate || 'N/A'}</strong>
                        </div>
                      </div>

                      {/* Repayment Schedule */}
                      <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 14 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8, textTransform: 'uppercase' }}>
                          Repayment Schedule ({selectedLoanDetail.schedule.length} Months)
                        </div>
                        <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {selectedLoanDetail.schedule.map((s: any) => (
                            <div
                              key={s.index}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                padding: '6px 10px',
                                borderRadius: 8,
                                background: s.isCurrentMonth ? 'rgba(99, 102, 241, 0.1)' : 'var(--bg-primary)',
                                border: s.isCurrentMonth ? '1px solid rgba(99, 102, 241, 0.3)' : '1px solid var(--border-color)',
                                fontSize: 11.5
                              }}
                            >
                              <div>
                                <span style={{ fontWeight: 700, color: s.isCurrentMonth ? '#6366F1' : 'var(--text-primary)' }}>
                                  #{s.index} {s.monthStr}
                                </span>
                                {s.isCurrentMonth && <span style={{ marginLeft: 6, fontSize: 10, color: '#6366F1', fontWeight: 700 }}>(Current)</span>}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <strong style={{ color: 'var(--text-primary)' }}>{currencyService.format(s.emiAmount)}</strong>
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 700,
                                    padding: '2px 6px',
                                    borderRadius: 6,
                                    background: s.status === 'paid' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                                    color: s.status === 'paid' ? '#10B981' : '#F59E0B'
                                  }}
                                >
                                  {s.status === 'paid' ? 'PAID' : 'PENDING'}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Action Buttons */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                        <button
                          type="button"
                          onClick={() => printLoanDetailsPdf(selectedLoanDetail, user?.name, user?.email)}
                          style={{
                            width: '100%',
                            padding: '11px',
                            borderRadius: 10,
                            background: '#6366F1',
                            border: 'none',
                            color: '#FFFFFF',
                            fontSize: 13,
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 8,
                            boxShadow: '0 4px 12px rgba(99, 102, 241, 0.35)'
                          }}
                        >
                          <Printer size={16} />
                          <span>Print Loan Statement (PDF)</span>
                        </button>

                        {onNavigateToLoan && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveDrawer(null);
                              setSelectedLoanDetail(null);
                              onNavigateToLoan(selectedLoanDetail.id);
                            }}
                            style={{
                              width: '100%',
                              padding: '9px',
                              borderRadius: 10,
                              background: 'var(--bg-secondary)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: 'pointer'
                            }}
                          >
                            Open in Loans &amp; EMI Manager &rarr;
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Summary Metric Header */}
                      <div
                        style={{
                          background: isLight ? '#FFFBEB' : 'rgba(245, 158, 11, 0.08)',
                          border: '1px solid rgba(245, 158, 11, 0.25)',
                          borderRadius: 12,
                          padding: '14px 16px',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: isMobileView ? 'nowrap' : 'wrap',
                          gap: isMobileView ? 8 : 10
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: isMobileView ? 10 : 11, fontWeight: 700, color: '#F59E0B', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                            Total Active Loans Principal ({activeLoansList.length} Active)
                          </div>
                          <div style={{ fontSize: isMobileView ? 17 : 22, fontWeight: 800, color: '#F59E0B', marginTop: 2, whiteSpace: 'nowrap' }}>
                            {currencyService.format(totalActiveLoansPrincipal)}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: isMobileView ? 10 : 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                            Outstanding Remaining
                          </div>
                          <div style={{ fontSize: isMobileView ? 15 : 16, fontWeight: 700, color: '#EF4444', marginTop: 2, whiteSpace: 'nowrap' }}>
                            {currencyService.format(totalActiveLoansRemaining)}
                          </div>
                        </div>
                      </div>

                      {/* Active Loans List */}
                      {activeLoansDetails.length === 0 ? (
                        <div
                          style={{
                            padding: '40px 20px',
                            textAlign: 'center',
                            color: 'var(--text-muted)',
                            background: 'var(--bg-secondary)',
                            borderRadius: 12,
                            border: '1px dashed var(--border-color)'
                          }}
                        >
                          <Building2 size={36} style={{ opacity: 0.4, marginBottom: 8 }} />
                          <div style={{ fontWeight: 600 }}>No Active Loans</div>
                          <div style={{ fontSize: 12, marginTop: 4 }}>All loans are either closed or you have no active loan accounts.</div>
                        </div>
                      ) : (
                        activeLoansDetails.map((loan, index) => (
                          <div
                            key={loan.id || index}
                            onClick={() => setSelectedLoanDetail(loan)}
                            style={{
                              background: 'var(--bg-secondary)',
                              border: '1px solid var(--border-color)',
                              borderRadius: 14,
                              padding: 16,
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 12,
                              cursor: 'pointer',
                              transition: 'all 0.15s ease'
                            }}
                            title="Click to view complete details & print PDF"
                          >
                            {/* Top Row: Loan Name, Lender, Status & Print Button */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: isMobileView ? 13 : 14.5, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {loan.name}
                                </div>
                                <div style={{ fontSize: isMobileView ? 11 : 11.5, color: 'var(--text-muted)', whiteSpace: isMobileView ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  Lender: <strong style={{ color: 'var(--text-secondary)' }}>{loan.lender}</strong>
                                </div>
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                                {!isMobileView && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        printLoanDetailsPdf(loan, user?.name, user?.email);
                                      }}
                                      style={{
                                        background: 'rgba(99, 102, 241, 0.12)',
                                        border: '1px solid rgba(99, 102, 241, 0.25)',
                                        color: '#6366F1',
                                        borderRadius: 6,
                                        padding: '4px 8px',
                                        fontSize: 11,
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4
                                      }}
                                      title="Print / Save Loan Details as PDF"
                                    >
                                      <Printer size={12} />
                                      <span>Print PDF</span>
                                    </button>

                                    <span
                                      style={{
                                        fontSize: 10,
                                        fontWeight: 800,
                                        padding: '2px 8px',
                                        borderRadius: 999,
                                        background: 'rgba(16, 185, 129, 0.15)',
                                        color: '#10B981',
                                        textTransform: 'uppercase'
                                      }}
                                    >
                                      Active
                                    </span>
                                  </>
                                )}
                                <span
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: 700,
                                    padding: '2px 8px',
                                    borderRadius: 999,
                                    background: 'rgba(245, 158, 11, 0.15)',
                                    color: '#F59E0B',
                                    whiteSpace: 'nowrap'
                                  }}
                                >
                                  {isMobileView
                                    ? (loan.type === 'Personal Loan' ? 'PL' : loan.type === 'Credit Card EMI' ? 'CC' : (loan.type || 'Loan'))
                                    : (loan.type || 'Loan')}
                                </span>
                              </div>
                            </div>

                            {/* Loan ID / Account Number */}
                            <div
                              style={{
                                padding: '6px 10px',
                                background: isLight ? '#FFFFFF' : 'rgba(0, 0, 0, 0.2)',
                                borderRadius: 8,
                                fontSize: 11.5,
                                fontFamily: 'monospace',
                                color: 'var(--text-secondary)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between'
                              }}
                            >
                              <span>Loan ID: <strong style={{ color: 'var(--text-primary)' }}>{loan.loanNumber || loan.id}</strong></span>
                              <span>Interest: <strong>{loan.interestRate || 0}% p.a.</strong></span>
                            </div>

                            {/* Middle Row: Principal, Monthly EMI, Remaining */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, textAlign: 'center' }}>
                              <div style={{ background: isLight ? '#F8FAFC' : 'rgba(255, 255, 255, 0.03)', padding: '8px 6px', borderRadius: 8 }}>
                                <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)' }}>PRINCIPAL</div>
                                <div style={{ fontSize: 13.5, fontWeight: 800, color: '#F59E0B', marginTop: 2 }}>
                                  {currencyService.format(loan.principal)}
                                </div>
                              </div>

                              <div style={{ background: isLight ? '#F8FAFC' : 'rgba(255, 255, 255, 0.03)', padding: '8px 6px', borderRadius: 8 }}>
                                <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)' }}>MONTHLY EMI</div>
                                <div style={{ fontSize: 13.5, fontWeight: 800, color: '#EC4899', marginTop: 2 }}>
                                  {currencyService.format(loan.emiMetrics.emi)}
                                </div>
                              </div>

                              <div style={{ background: isLight ? '#F8FAFC' : 'rgba(255, 255, 255, 0.03)', padding: '8px 6px', borderRadius: 8 }}>
                                <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)' }}>REMAINING</div>
                                <div style={{ fontSize: 13.5, fontWeight: 800, color: '#EF4444', marginTop: 2 }}>
                                  {currencyService.format(loan.emiMetrics.remaining)}
                                </div>
                              </div>
                            </div>

                            {/* Loan Repayment Progress Bar */}
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 4 }}>
                                <span style={{ color: 'var(--text-muted)' }}>
                                  Repayment ({loan.emiMetrics.completedEmis} of {loan.emiMetrics.totalEmis} EMIs Paid)
                                </span>
                                <span style={{ fontWeight: 700, color: '#10B981' }}>{loan.emiMetrics.paidPct}%</span>
                              </div>
                              <div style={{ height: 6, borderRadius: 999, background: isLight ? '#E2E8F0' : 'rgba(255, 255, 255, 0.1)', overflow: 'hidden' }}>
                                <div
                                  style={{
                                    height: '100%',
                                    width: Math.min(100, Math.max(2, loan.emiMetrics.paidPct)) + '%',
                                    background: '#10B981',
                                    borderRadius: 999,
                                    transition: 'width 0.3s ease'
                                  }}
                                />
                              </div>
                            </div>

                            {/* Footer Details: Repayment Source, Due Day & View details hint */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: 'var(--text-muted)', paddingTop: 4, borderTop: '1px solid var(--border-color)' }}>
                              <span>
                                Source:{' '}
                                <strong style={{ color: 'var(--text-secondary)' }}>
                                  {loan.repaymentSource === 'credit_card'
                                    ? '💳 Credit Card (' + (loan.linkedCardName || 'Linked') + ')'
                                    : '🏦 Direct Bank Auto-Debit'}
                                </strong>
                              </span>
                              <span style={{ color: '#6366F1', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                                View Details &rarr;
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </>
                  )}
                </>
              )}

              {/* TAB 4: MONTHLY EMI */}
              {activeDrawer === 'monthly_emi' && (
                <>
                  {selectedLoanDetail ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      {/* Top Action Bar: Back Button & Print PDF Button */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 10, borderBottom: '1px solid var(--border-color)' }}>
                        <button
                          type="button"
                          onClick={() => setSelectedLoanDetail(null)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--text-secondary)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 12.5,
                            fontWeight: 700,
                            padding: '4px 0'
                          }}
                        >
                          <ArrowLeft size={16} />
                          <span>Back to Monthly EMIs</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => printLoanDetailsPdf(selectedLoanDetail, user?.name, user?.email)}
                          style={{
                            background: '#6366F1',
                            border: 'none',
                            color: '#FFFFFF',
                            borderRadius: 8,
                            padding: '7px 14px',
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            boxShadow: '0 2px 8px rgba(99, 102, 241, 0.35)'
                          }}
                          title="Print and download complete Loan Statement as PDF"
                        >
                          <Printer size={14} />
                          <span>Print PDF</span>
                        </button>
                      </div>

                      {/* Loan Title & Badges */}
                      <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 14 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <div>
                            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: 'var(--text-primary)' }}>
                              {selectedLoanDetail.name}
                            </h3>
                            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                              Lender: <strong style={{ color: 'var(--text-primary)' }}>{selectedLoanDetail.lender}</strong>
                              {selectedLoanDetail.loanNumber && ` • Acc: ${selectedLoanDetail.loanNumber}`}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'rgba(16, 185, 129, 0.15)', color: '#10B981', textTransform: 'uppercase' }}>
                              Active
                            </span>
                            <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: 'rgba(245, 158, 11, 0.15)', color: '#F59E0B' }}>
                              {selectedLoanDetail.type || 'Loan'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* 4 Key Figures */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
                        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 10, padding: 12 }}>
                          <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 600 }}>PRINCIPAL AMOUNT</span>
                          <div style={{ fontSize: 16, fontWeight: 800, color: '#F59E0B', marginTop: 2 }}>
                            {currencyService.format(selectedLoanDetail.principal)}
                          </div>
                        </div>
                        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 10, padding: 12 }}>
                          <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 600 }}>MONTHLY EMI</span>
                          <div style={{ fontSize: 16, fontWeight: 800, color: '#EC4899', marginTop: 2 }}>
                            {currencyService.format(selectedLoanDetail.emiMetrics.emi)}
                          </div>
                        </div>
                        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 10, padding: 12 }}>
                          <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 600 }}>OUTSTANDING BALANCE</span>
                          <div style={{ fontSize: 16, fontWeight: 800, color: '#EF4444', marginTop: 2 }}>
                            {currencyService.format(selectedLoanDetail.emiMetrics.remaining)}
                          </div>
                        </div>
                        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 10, padding: 12 }}>
                          <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 600 }}>TOTAL INTEREST</span>
                          <div style={{ fontSize: 16, fontWeight: 800, color: '#8B5CF6', marginTop: 2 }}>
                            {currencyService.format(selectedLoanDetail.emiMetrics.totalInterest)}
                          </div>
                        </div>
                      </div>

                      {/* Critical EMI & Outstanding Breakdown (Explicitly requested by user) */}
                      <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 14 }}>
                        <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 10 }}>
                          📊 EMI Settlement &amp; Outstanding Breakdown
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                          <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                            <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>TOTAL EMIs COMPLETED</span>
                            <strong style={{ fontSize: 13.5, color: '#10B981', fontWeight: 800 }}>
                              {selectedLoanDetail.emiMetrics.completedEmis} of {selectedLoanDetail.emiMetrics.totalEmis} EMIs
                            </strong>
                            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                              Completion: <strong>{selectedLoanDetail.emiMetrics.paidPct}%</strong>
                            </div>
                          </div>

                          <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                            <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>TOTAL AMOUNT PAID</span>
                            <strong style={{ fontSize: 13.5, color: '#10B981', fontWeight: 800 }}>
                              {currencyService.format(selectedLoanDetail.emiMetrics.completedEmis * selectedLoanDetail.emiMetrics.emi)}
                            </strong>
                            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                              Paid to date
                            </div>
                          </div>

                          <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                            <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>REMAINING EMIs</span>
                            <strong style={{ fontSize: 13.5, color: '#F59E0B', fontWeight: 800 }}>
                              {selectedLoanDetail.emiMetrics.remainingEmis} Months
                            </strong>
                            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                              Installments remaining
                            </div>
                          </div>

                          <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                            <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>REMAINING EMI AMOUNT</span>
                            <strong style={{ fontSize: 13.5, color: '#EC4899', fontWeight: 800 }}>
                              {currencyService.format(selectedLoanDetail.emiMetrics.remainingEmis * selectedLoanDetail.emiMetrics.emi)}
                            </strong>
                            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                              Future EMI obligation
                            </div>
                          </div>
                        </div>

                        <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Remaining Amount Outstanding:</span>
                          <strong style={{ fontSize: 15, color: selectedLoanDetail.emiMetrics.remaining > 0 ? '#EF4444' : '#10B981', fontWeight: 800 }}>
                            {currencyService.format(selectedLoanDetail.emiMetrics.remaining)}
                          </strong>
                        </div>
                      </div>

                      {/* Loan Details Specifications */}
                      <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-muted)' }}>Interest Rate:</span>
                          <strong style={{ color: 'var(--text-primary)' }}>{selectedLoanDetail.interestRate || 0}% p.a.</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-muted)' }}>Monthly Due Date:</span>
                          <strong style={{ color: '#F59E0B' }}>{selectedLoanDetail.dueDay || 5}th of every month</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-muted)' }}>Repayment Source:</span>
                          <strong style={{ color: 'var(--text-secondary)' }}>
                            {selectedLoanDetail.repaymentSource === 'credit_card'
                              ? '💳 Credit Card (' + (selectedLoanDetail.linkedCardName || 'Linked Card') + ')'
                              : '🏦 Direct Bank Auto-Debit'}
                          </strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-muted)' }}>Period:</span>
                          <strong style={{ color: 'var(--text-primary)' }}>{selectedLoanDetail.startDate || 'N/A'} &rarr; {selectedLoanDetail.endDate || 'N/A'}</strong>
                        </div>
                      </div>

                      {/* Repayment Schedule */}
                      <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 14 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8, textTransform: 'uppercase' }}>
                          Repayment Schedule ({selectedLoanDetail.schedule.length} Months)
                        </div>
                        <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {selectedLoanDetail.schedule.map((s: any) => (
                            <div
                              key={s.index}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                padding: '6px 10px',
                                borderRadius: 8,
                                background: s.isCurrentMonth ? 'rgba(99, 102, 241, 0.1)' : 'var(--bg-primary)',
                                border: s.isCurrentMonth ? '1px solid rgba(99, 102, 241, 0.3)' : '1px solid var(--border-color)',
                                fontSize: 11.5
                              }}
                            >
                              <div>
                                <span style={{ fontWeight: 700, color: s.isCurrentMonth ? '#6366F1' : 'var(--text-primary)' }}>
                                  #{s.index} {s.monthStr}
                                </span>
                                {s.isCurrentMonth && <span style={{ marginLeft: 6, fontSize: 10, color: '#6366F1', fontWeight: 700 }}>(Current)</span>}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <strong style={{ color: 'var(--text-primary)' }}>{currencyService.format(s.emiAmount)}</strong>
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 700,
                                    padding: '2px 6px',
                                    borderRadius: 6,
                                    background: s.status === 'paid' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                                    color: s.status === 'paid' ? '#10B981' : '#F59E0B'
                                  }}
                                >
                                  {s.status === 'paid' ? 'PAID' : 'PENDING'}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Action Buttons */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                        <button
                          type="button"
                          onClick={() => printLoanDetailsPdf(selectedLoanDetail, user?.name, user?.email)}
                          style={{
                            width: '100%',
                            padding: '11px',
                            borderRadius: 10,
                            background: '#6366F1',
                            border: 'none',
                            color: '#FFFFFF',
                            fontSize: 13,
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 8,
                            boxShadow: '0 4px 12px rgba(99, 102, 241, 0.35)'
                          }}
                        >
                          <Printer size={16} />
                          <span>Print Loan Statement (PDF)</span>
                        </button>

                        {onNavigateToLoan && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveDrawer(null);
                              setSelectedLoanDetail(null);
                              onNavigateToLoan(selectedLoanDetail.id);
                            }}
                            style={{
                              width: '100%',
                              padding: '9px',
                              borderRadius: 10,
                              background: 'var(--bg-secondary)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: 'pointer'
                            }}
                          >
                            Open in Loans &amp; EMI Manager &rarr;
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Summary Metric Header */}
                      <div
                        style={{
                          background: isLight ? '#FDF2F8' : 'rgba(236, 72, 153, 0.08)',
                          border: '1px solid rgba(236, 72, 153, 0.25)',
                          borderRadius: 12,
                          padding: '14px 16px',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 10
                        }}
                      >
                        <div>
                          <div style={{ fontSize: 11, fontWeight: 700, color: '#EC4899', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                            Total Monthly EMI Outflow ({activeLoansWithEmiCount} Active EMIs)
                          </div>
                          <div style={{ fontSize: 22, fontWeight: 800, color: '#EC4899', marginTop: 2 }}>
                            {currencyService.format(totalMonthlyEmi)}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                            Monthly Obligation
                          </div>
                          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-secondary)', marginTop: 2 }}>
                            Due Every Month
                          </div>
                        </div>
                      </div>

                      {/* Active EMIs List */}
                      {activeLoansDetails.filter(l => l.emiMetrics.emi > 0).length === 0 ? (
                        <div
                          style={{
                            padding: '40px 20px',
                            textAlign: 'center',
                            color: 'var(--text-muted)',
                            background: 'var(--bg-secondary)',
                            borderRadius: 12,
                            border: '1px dashed var(--border-color)'
                          }}
                        >
                          <Clock size={36} style={{ opacity: 0.4, marginBottom: 8 }} />
                          <div style={{ fontWeight: 600 }}>No Active Monthly EMIs</div>
                          <div style={{ fontSize: 12, marginTop: 4 }}>You have no recurring loan EMI obligations.</div>
                        </div>
                      ) : (
                        activeLoansDetails
                          .filter(l => l.emiMetrics.emi > 0)
                          .map((loan, index) => (
                            <div
                              key={loan.id || index}
                              onClick={() => setSelectedLoanDetail(loan)}
                              style={{
                                background: 'var(--bg-secondary)',
                                border: '1px solid var(--border-color)',
                                borderRadius: 14,
                                padding: 16,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 12,
                                cursor: 'pointer',
                                transition: 'all 0.15s ease'
                              }}
                              title="Click to view complete details & print PDF"
                            >
                              {/* Top Row: Loan Name, Status Badge & Print PDF Button */}
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <div>
                                  <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                                    {loan.name}
                                  </div>
                                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                    Lender: <strong style={{ color: 'var(--text-secondary)' }}>{loan.lender}</strong>
                                  </div>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      printLoanDetailsPdf(loan, user?.name, user?.email);
                                    }}
                                    style={{
                                      background: 'rgba(99, 102, 241, 0.12)',
                                      border: '1px solid rgba(99, 102, 241, 0.25)',
                                      color: '#6366F1',
                                      borderRadius: 6,
                                      padding: '4px 8px',
                                      fontSize: 11,
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4
                                    }}
                                    title="Print / Save Loan Details as PDF"
                                  >
                                    <Printer size={12} />
                                    <span>Print PDF</span>
                                  </button>

                                  {loan.isCurrentMonthPaid ? (
                                    <span
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                        fontSize: 10.5,
                                        fontWeight: 800,
                                        padding: '3px 8px',
                                        borderRadius: 999,
                                        background: 'rgba(16, 185, 129, 0.15)',
                                        color: '#10B981'
                                      }}
                                    >
                                      <CheckCircle2 size={12} />
                                      PAID
                                    </span>
                                  ) : (
                                    <span
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                        fontSize: 10.5,
                                        fontWeight: 800,
                                        padding: '3px 8px',
                                        borderRadius: 999,
                                        background: 'rgba(245, 158, 11, 0.15)',
                                        color: '#F59E0B'
                                      }}
                                    >
                                      <Clock size={12} />
                                      PENDING
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* EMI Details Box: EMI Amount & Due Date */}
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  padding: '12px 14px',
                                  background: isLight ? '#FFFFFF' : 'rgba(0, 0, 0, 0.2)',
                                  borderRadius: 10,
                                  border: '1px solid var(--border-color)'
                                }}
                              >
                                <div>
                                  <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-muted)' }}>
                                    MONTHLY EMI AMOUNT
                                  </div>
                                  <div style={{ fontSize: 20, fontWeight: 800, color: '#EC4899', marginTop: 2 }}>
                                    {currencyService.format(loan.emiMetrics.emi)}
                                  </div>
                                </div>

                                <div style={{ textAlign: 'right' }}>
                                  <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-muted)' }}>
                                    DUE SCHEDULE
                                  </div>
                                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginTop: 2 }}>
                                    Due on {loan.currentMonthDueDay}th of month
                                  </div>
                                </div>
                              </div>

                              {/* Repayment Channel & Remaining Tenures */}
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  fontSize: 11.5,
                                  color: 'var(--text-muted)',
                                  flexWrap: 'wrap',
                                  gap: 6
                                }}
                              >
                                <span>
                                  Payment Mode:{' '}
                                  <strong style={{ color: 'var(--text-secondary)' }}>
                                    {loan.repaymentSource === 'credit_card'
                                      ? '💳 ' + (loan.linkedCardName || 'Credit Card')
                                      : '🏦 Auto-Debit Bank Account'}
                                  </strong>
                                </span>
                                <span>
                                  Remaining: <strong style={{ color: '#F59E0B' }}>{loan.emiMetrics.remainingEmis} of {loan.emiMetrics.totalEmis} months</strong>
                                </span>
                              </div>

                              {/* Principal vs Remaining mini row */}
                              <div
                                style={{
                                  paddingTop: 8,
                                  borderTop: '1px dashed var(--border-color)',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  fontSize: 11,
                                  color: 'var(--text-muted)'
                                }}
                              >
                                <span>Principal: <strong>{currencyService.format(loan.principal)}</strong></span>
                                <span style={{ color: '#6366F1', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                                  View Details &rarr;
                                </span>
                              </div>
                            </div>
                          ))
                      )}
                    </>
                  )}
                </>
              )}
            </div>

            {/* Panel Footer */}
            <div
              style={{
                padding: '14px 24px',
                borderTop: '1px solid var(--border-color)',
                background: isLight ? '#F8FAFC' : 'rgba(255, 255, 255, 0.02)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}
            >
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                Press <kbd style={{ padding: '2px 5px', borderRadius: 4, background: isLight ? '#E2E8F0' : 'rgba(255,255,255,0.1)', fontSize: 10, fontFamily: 'monospace' }}>ESC</kbd> or click outside to close
              </div>
              <button
                type="button"
                onClick={() => setActiveDrawer(null)}
                style={{
                  padding: '7px 16px',
                  borderRadius: 8,
                  border: 'none',
                  background: 'var(--accent-indigo)',
                  color: '#FFFFFF',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}

    </main>
  );
};
