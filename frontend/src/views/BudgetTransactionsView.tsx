import { YearWheelPicker } from '../components/YearWheelPicker';
import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  Pencil,
  PiggyBank,
  Plus,
  Trash2,
  TrendingDown,
  TrendingUp,
  ArrowUpRight,
  ArrowDownRight,
  Search,
  Filter,
  X,
  Table as TableIcon,
  ReceiptText,
  Check,
  FolderPlus,
  Layers,
  Loader2,
  AlertCircle,
  RotateCcw,
  SlidersHorizontal,
  ExternalLink,
  Calendar,
  Building2,
  Monitor
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { seedDemoBudgetData } from '../services/demoBudgetSeed';
import { getUserStorageKey } from '../services/storageHelper';
import { yearService } from '../services/yearService';
import { currencyService } from '../services/currencyService';
import { cardService } from '../services/cardService';
import { bankAccountService } from '../services/bankAccountService';
import { budgetService } from '../services/budgetService';
import { categoryService } from '../services/categoryService';
import { loanService, type LoanModel, calculateLoanEMIs, generateEmiSchedule } from '../services/loanService';
import { TransactionModal } from '../components/TransactionModal';
import { CategoryModal } from '../components/CategoryModal';
import { EditCategoryModal, type EditCategoryTarget } from '../components/EditCategoryModal';

interface BudgetTransactionsViewProps {
  onOpenNewTransaction: (category?: string, subcategory?: string, type?: 'income' | 'expense' | 'savings') => void;
  globalSearchQuery?: string;
  initialViewMode?: 'combined' | 'budget' | 'transactions';
}

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const DEFAULT_CATEGORIES = {
  income: ['Salary', 'Bonus & Incentives', 'Other Income', 'Investments'],
  savings: ['Investments', 'Emergency Fund', 'Mutual Funds', 'Savings'],
  expense: [
    'Food & Dining',
    'Housing',
    'Maintanance & Insurance',
    'Utilities & Internet',
    'Dining & Entertainment',
    'Shopping & Travel',
    'Health & Insurance',
    'Loans & EMI',
    'Repair & Maintenance',
  ],
};

export const DEFAULT_SUBCATEGORIES_BY_CATEGORY: Record<string, string[]> = {
  'Food & Dining': ['Groceries', 'Restaurants', 'Food Delivery', 'Supermarket', 'Cafes & Snacks'],
  'Maintanance & Insurance': ['Health Insurance', 'Life Insurance', 'Medicine', 'Vehicle Insurance', 'Home Maintenance'],
  'Salary': ['Monthly Salary', 'Bonus & Incentives', 'Overtime'],
  'Bonus & Incentives': ['Performance Bonus', 'Festival Bonus', 'Incentives'],
  'Other Income': ['Cash in Hand', 'Freelance & Consulting', 'Rental Income', 'Dividends', 'Side Business'],
  'Investments': ['Mutual Funds', 'Stocks & Equity', 'Fixed Deposit', 'Dividends', 'Capital Gains', 'Gold'],
  'Emergency Fund': ['Savings Account', 'Liquid Funds', 'Emergency Reserve'],
  'Mutual Funds': ['SIP Investment', 'Index Funds', 'ELSS / Tax Saver'],
  'Housing & Rent': ['Rent/Mortgage', 'Maintenance', 'Property Tax', 'Electricity', 'Water', 'Gas'],
  'Housing': ['Rent/Mortgage', 'Utilities', 'Rent', 'Gas', 'Food & Groceries', 'Electricity'],
  'Food & Groceries': ['Groceries', 'Supermarket', 'Vegetables & Fruits', 'Dairy & Milk'],
  'Utilities & Internet': ['Network & Internet', 'Electricity', 'Water Bill', 'Mobile Recharge', 'Gas'],
  'Dining & Entertainment': ['Restaurants', 'Food Delivery', 'Movies & OTT', 'Outing & Events'],
  'Shopping & Travel': ['Clothing', 'Electronics', 'Petrol & Fuel', 'Travel & Commute', 'Personal Care'],
  'Health & Insurance': ['Medicine', 'Doctor Consultation', 'Health Insurance', 'Life Insurance'],
  'Loans & EMI': ['ChitFund', 'Credit Card Bill', 'Personal Loan', 'Home Loan EMI', 'KreditBee'],
  'Repair & Maintance': ['Bike Maintenance', 'Car Service', 'Home Repair', 'Appliance Repair'],
  'Repair & Maintenance': ['Bike Maintenance', 'Car Service', 'Home Repair', 'Appliance Repair'],
};


export const getDeletedCategorySet = (email?: string): Set<string> => {
  try {
    const raw = localStorage.getItem(`fintrack_deleted_categories_${email || 'global'}`);
    return raw ? new Set(JSON.parse(raw).map((k: string) => String(k).toLowerCase().trim())) : new Set();
  } catch {
    return new Set();
  }
};

export const addDeletedCategory = (email: string | undefined, items: string[]) => {
  try {
    const set = getDeletedCategorySet(email);
    items.forEach(it => {
      if (it) set.add(String(it).toLowerCase().trim());
    });
    localStorage.setItem(`fintrack_deleted_categories_${email || 'global'}`, JSON.stringify(Array.from(set)));
  } catch {}
};

export const unmarkDeletedCategory = (email: string | undefined, name: string) => {
  try {
    const clean = String(name).toLowerCase().trim();
    const set = getDeletedCategorySet(email);
    set.delete(clean);
    set.delete(`expense:${clean}`);
    set.delete(`income:${clean}`);
    set.delete(`savings:${clean}`);
    localStorage.setItem(`fintrack_deleted_categories_${email || 'global'}`, JSON.stringify(Array.from(set)));
  } catch {}
};

export const getRenamedCategoryMap = (email?: string): Record<string, string> => {
  try {
    const raw = localStorage.getItem(`fintrack_renamed_categories_${email || 'global'}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

export const setRenamedCategoryMap = (email: string | undefined, map: Record<string, string>) => {
  try {
    localStorage.setItem(`fintrack_renamed_categories_${email || 'global'}`, JSON.stringify(map));
  } catch {}
};

export const getRenamedSubcategoryMap = (email?: string): Record<string, string> => {
  try {
    const raw = localStorage.getItem(`fintrack_renamed_subcategories_${email || 'global'}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

export const setRenamedSubcategoryMap = (email: string | undefined, map: Record<string, string>) => {
  try {
    localStorage.setItem(`fintrack_renamed_subcategories_${email || 'global'}`, JSON.stringify(map));
  } catch {}
};

export const getMigratedBudgetTransactions = (year: number, userEmail?: string): Record<string, TransactionDetail[]> => {
  const primaryKey = getUserStorageKey(`fintrack-budget-transactions-${year}`, userEmail);
  try {
    const direct = localStorage.getItem(primaryKey);
    if (direct) {
      const parsed = JSON.parse(direct);
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch {}

  const cleanEmail = (userEmail && userEmail.trim()) ? userEmail.trim().toLowerCase() : '';
  // Authenticated real users must NEVER load guest or legacy demo keys
  if (cleanEmail && cleanEmail !== 'guest' && cleanEmail !== 'demo@fintrack.io') {
    return {};
  }

  const candidateKeys = [
    `fintrack-budget-transactions-${year}`,
    `fintrack-budget-transactions-${year}_guest`,
    `fintrack-budget-transactions-${year}_${cleanEmail}`
  ];

  for (const k of candidateKeys) {
    if (k === primaryKey) continue;
    try {
      const val = localStorage.getItem(k);
      if (val) {
        const parsed = JSON.parse(val);
        if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
          return parsed;
        }
      }
    } catch {}
  }

  return {};
};

type Section = 'income' | 'savings' | 'expense';
type Mode = 'actual' | 'budget';
type ViewMode = 'combined' | 'budget' | 'transactions';

interface Line {
  id: string;
  name: string;
  values: number[];
  transactions?: TransactionDetail[];
}

interface TransactionDetail extends Line {
  date: string;
  paymentMode?: string;
  monthPaymentModes?: string[];
  type?: string;
  category?: string;
  subcategory?: string;
}

interface Category extends Line {
  categoryId?: number;
  subcategories: Line[];
}

interface ApiCategory {
  id: number;
  name: string;
  type: string;
}

interface ApiSubcategory {
  id: number;
  categoryId: number;
  name: string;
}

const zeros = () => new Array(12).fill(0) as number[];

const getSection = (item: any): Section => {
  const type = String(item?.type || '').toLowerCase();
  const cat = String(item?.category || '').trim();

  // If item explicitly has type 'savings' or belongs to known savings categories:
  if (type === 'savings' || ['Investments', 'Savings', 'Mutual Funds', 'Emergency Fund'].includes(cat)) {
    return 'savings';
  }
  if (type === 'income' || ['Salary', 'Bonus & Incentives', 'Other Income', 'Freelance & Business'].includes(cat)) {
    return 'income';
  }
  if (type === 'expense') return 'expense';

  return 'expense';
};

export const BudgetTransactionsView: React.FC<BudgetTransactionsViewProps> = ({
  onOpenNewTransaction,
  globalSearchQuery,
  initialViewMode = 'combined',
}) => {
  const { user } = useAuth();
  const isViewOnly = Boolean(user?.isReadOnly || (user?.isMember && user?.memberPermission === 'VIEW_ONLY'));
  const [viewMode, setViewMode] = useState<ViewMode>(
    globalSearchQuery ? 'transactions' : initialViewMode
  );
  const [selectedYear, setSelectedYear] = useState<number>(() => yearService.getSelectedYear());
  const [mode, setMode] = useState<Mode>('actual');

  // Mobile View state (auto-detects width <= 768px, also supports manual toggle)
  const [isMobile, setIsMobile] = useState<boolean>(() => typeof window !== 'undefined' && window.innerWidth <= 768);
  const [forceMobileView, setForceMobileView] = useState<boolean>(false);
  const isMobileEffective = isMobile || forceMobileView;

  const [mobileTab, setMobileTab] = useState<'budget' | 'transactions'>(() => {
    if (initialViewMode === 'budget') return 'budget';
    return 'transactions';
  });

  useEffect(() => {
    if (globalSearchQuery) {
      setMobileTab('transactions');
    }
  }, [globalSearchQuery]);

  const [mobileSelectedMonth, setMobileSelectedMonth] = useState<number | 'all'>(() => new Date().getMonth());
  const activeMonthChipRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (typeof mobileSelectedMonth === 'number' && activeMonthChipRef.current) {
      activeMonthChipRef.current.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, []);
  const [mobileExpandedCategories, setMobileExpandedCategories] = useState<Set<string>>(new Set());
  const [mobileSectionOpen, setMobileSectionOpen] = useState<Record<Section, boolean>>({
    income: false,
    expense: false,
    savings: false,
  });

  const toggleMobileSection = (sec: Section) => {
    setMobileSectionOpen(prev => ({ ...prev, [sec]: !prev[sec] }));
  };
  const [mobileDrilldown, setMobileDrilldown] = useState<{
    section: Section;
    category: Category;
    subcategory: Line;
    monthIdx: number | null;
  } | null>(null);
  const [mobileSearchQuery] = useState<string>('');

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth <= 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const toggleMobileCategoryExpanded = (catKey: string) => {
    setMobileExpandedCategories(prev => {
      const next = new Set(prev);
      if (next.has(catKey)) next.delete(catKey);
      else next.add(catKey);
      return next;
    });
  };

  // Sync year changes across pages
  useEffect(() => {
    const onYearChange = (e: any) => {
      if (e.detail && e.detail !== selectedYear) {
        setSelectedYear(e.detail);
        if (e.detail === new Date().getFullYear()) {
          setMobileSelectedMonth(new Date().getMonth());
        }
      }
    };
    window.addEventListener('fintrack-year-changed', onYearChange);
    return () => window.removeEventListener('fintrack-year-changed', onYearChange);
  }, [selectedYear]);

  // Section references for scroll-to navigation and scroll-spy
  const budgetSectionRef = useRef<HTMLElement>(null);
  const transactionsSectionRef = useRef<HTMLElement>(null);
  const [activeSection, setActiveSection] = useState<'budget' | 'transactions'>('transactions');

  // Stale-while-revalidate instant cache keys for fast transactions rendering
  const txCacheKey = `fintrack_cached_transactions_${user?.email || 'guest'}`;
  const catCacheKey = `fintrack_cached_categories_${user?.email || 'guest'}`;
  const subCacheKey = `fintrack_cached_subcategories_${user?.email || 'guest'}`;

  const readCachedList = (key: string): any[] => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  };

  // Transactions ledger state (instant render from cache while fresh data syncs in background)
  const [rawTransactions, setRawTransactions] = useState<any[]>(() => readCachedList(txCacheKey));
  const [loadingTransactions, setLoadingTransactions] = useState<boolean>(() => readCachedList(txCacheKey).length === 0);
  const [filterType, setFilterType] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('All Categories');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [showMobileCategoryModal, setShowMobileCategoryModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState<string>(globalSearchQuery || '');

  // Account balance summary state
  const [accounts, setAccounts] = useState(() => bankAccountService.getActiveAccounts(user?.email));
  const [cashWallet, setCashWallet] = useState(() => {
    const cw = bankAccountService.getCashBalance(user?.email);
    return cw.isFrozen ? { ...cw, balance: 0 } : cw;
  });
  const [showAccountSummary, setShowAccountSummary] = useState(false);
  const [showMobileAccountSummary, setShowMobileAccountSummary] = useState(false);

  // Collapsible Annual Estimate & Budget Planner section (closed by default)
  const [isBudgetPlannerExpanded, setIsBudgetPlannerExpanded] = useState<boolean>(false);

  // Transactions Ledger scope sub-tabs: Overall, Credit Cards, Loans & EMI
  const [ledgerScope, setLedgerScope] = useState<'overall' | 'credit_card' | 'loans'>('overall');
  const [ledgerCardFilter, setLedgerCardFilter] = useState<string>('all');
  const [selectedPaymentModeFilter, setSelectedPaymentModeFilter] = useState<string>('All Payment Modes');

  // Pagination state for transactions table
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // Categories API state
  const [apiCategories, setApiCategories] = useState<ApiCategory[]>(() => readCachedList(catCacheKey));
  const [apiSubcategories, setApiSubcategories] = useState<ApiSubcategory[]>(() => readCachedList(subCacheKey));
  const [loans, setLoans] = useState<LoanModel[]>(() => loanService.getLoans(user?.email));
  const createdAutoLoanSubsRef = useRef<Set<string>>(new Set());

  // Budget spreadsheet state
  const [sections, setSections] = useState<Record<Section, Category[]>>({
    income: [],
    savings: [],
    expense: [],
  });

  // Default to collapsed so sections do not expand by default
  const [sectionOpen, setSectionOpen] = useState<Record<Section, boolean>>({
    income: false,
    savings: false,
    expense: false,
  });

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [expandedSubcategories, setExpandedSubcategories] = useState<Set<string>>(new Set());

  const [budgetValues, setBudgetValues] = useState<Record<string, number[]>>({});
  const [budgetTransactions, setBudgetTransactions] = useState<Record<string, TransactionDetail[]>>({});
  const [budgetTransactionDrafts, setBudgetTransactionDrafts] = useState<Record<string, TransactionDetail>>({});

  const [showYearPicker, setShowYearPicker] = useState<boolean>(false);
  const yearPickerRef = useRef<HTMLDivElement>(null);

  // Edit transaction modal state
  const [editingTransaction, setEditingTransaction] = useState<any | null>(null);

  interface EditingBudgetPlan {
    subcategory: Line;
    category: Category;
    section: Section;
    transaction?: TransactionDetail;
    isDirect?: boolean;
    monthIdx: number;
    name: string;
    amount: number | string;
    day: string;
    paymentMode: string;
  }
  const [editingBudgetPlan, setEditingBudgetPlan] = useState<EditingBudgetPlan | null>(null);

  // Additional Transaction Section Filters (From/To Date, From/To Amount)
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [minAmount, setMinAmount] = useState<string>('');
  const [maxAmount, setMaxAmount] = useState<string>('');

  // 5-Second Undo Delete System State (supports multiple concurrent items like IntelliJ notifications)
  interface PendingDeletionItem {
    id: string;
    targetKey: string;
    name: string;
    secondsLeft: number;
    executeDelete: () => void | Promise<void>;
  }

  const [pendingDeletions, setPendingDeletions] = useState<PendingDeletionItem[]>([]);

  const pendingDeleteKeys = useMemo(
    () => new Set(pendingDeletions.map((p) => p.targetKey)),
    [pendingDeletions]
  );

  useEffect(() => {
    if (pendingDeletions.length === 0) return;

    const timer = setInterval(() => {
      setPendingDeletions((current) => {
        const nextList: PendingDeletionItem[] = [];
        for (const item of current) {
          if (item.secondsLeft <= 1) {
            try {
              void item.executeDelete();
            } catch (err) {
              console.error('Error executing pending delete:', err);
            }
          } else {
            nextList.push({ ...item, secondsLeft: item.secondsLeft - 1 });
          }
        }
        return nextList;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [pendingDeletions]);

  // Undo simply cancels the pending deletion timer with ZERO mutations and ZERO duplicates
  const handleUndoDeletionItem = (id: string) => {
    setPendingDeletions((current) => current.filter((item) => item.id !== id));
  };

  // Popover state for Date & Amount filter dropdowns
  const [showDateFilterPopover, setShowDateFilterPopover] = useState(false);
  const [showAmountFilterPopover, setShowAmountFilterPopover] = useState(false);
  const dateFilterRef = useRef<HTMLDivElement>(null);
  const amountFilterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dateFilterRef.current && !dateFilterRef.current.contains(e.target as Node)) {
        setShowDateFilterPopover(false);
      }
      if (amountFilterRef.current && !amountFilterRef.current.contains(e.target as Node)) {
        setShowAmountFilterPopover(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Month Spend Details Drawer State (Persisted in sessionStorage so submitting form returns right back to this popup)
  const [monthDrawer, setMonthDrawer] = useState<{
    isOpen: boolean;
    section: Section;
    categoryName: string;
    subcategoryName?: string;
    subcategoryId?: string;
    monthIndex: number;
    monthName: string;
    totalAmount: number;
  } | null>(() => {
    try {
      const saved = sessionStorage.getItem('fintrack_active_drawer');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [drawerSearch, setDrawerSearch] = useState<string>('');

  const handleOpenMonthDrawer = (
    section: Section,
    categoryName: string,
    subcategoryName: string | undefined,
    monthIndex: number,
    monthName: string,
    totalAmount: number,
    subcategoryId?: string
  ) => {
    if (mode !== 'actual') return;
    const drawerState = {
      isOpen: true,
      section,
      categoryName,
      subcategoryName,
      subcategoryId,
      monthIndex,
      monthName,
      totalAmount,
    };
    setMonthDrawer(drawerState);
    try {
      sessionStorage.setItem('fintrack_active_drawer', JSON.stringify(drawerState));
    } catch {}
    setDrawerSearch('');
  };

  const handleCloseMonthDrawer = () => {
    setMonthDrawer(null);
    try {
      sessionStorage.removeItem('fintrack_active_drawer');
    } catch {}
  };

  // Automatically clear unadded transaction drafts when switching year, mode, or view
  useEffect(() => {
    setBudgetTransactionDrafts({});
  }, [selectedYear, mode, viewMode]);

  // Filter labels helper for Date & Amount buttons
  const getDateFilterLabel = () => {
    if (fromDate && toDate) return `${fromDate.slice(5)} to ${toDate.slice(5)}`;
    if (fromDate) return `From ${fromDate.slice(5)}`;
    if (toDate) return `Until ${toDate.slice(5)}`;
    return 'Date Range';
  };

  const activeCurSym = currencyService.getActiveCurrencyConfig().symbol;
  const getAmountFilterLabel = () => {
    if (minAmount && maxAmount) return `${activeCurSym}${minAmount} - ${activeCurSym}${maxAmount}`;
    if (minAmount) return `> ${activeCurSym}${minAmount}`;
    if (maxAmount) return `< ${activeCurSym}${maxAmount}`;
    return 'Amount Range';
  };

  const applyDatePreset = (preset: 'all' | 'this_month' | 'last_month' | 'last_30' | 'this_year') => {
    const now = new Date();
    if (preset === 'all') {
      setFromDate('');
      setToDate('');
    } else if (preset === 'this_month') {
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const lastDay = new Date(y, now.getMonth() + 1, 0).getDate();
      setFromDate(`${y}-${m}-01`);
      setToDate(`${y}-${m}-${String(lastDay).padStart(2, '0')}`);
    } else if (preset === 'last_month') {
      const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const lastDay = new Date(y, d.getMonth() + 1, 0).getDate();
      setFromDate(`${y}-${m}-01`);
      setToDate(`${y}-${m}-${String(lastDay).padStart(2, '0')}`);
    } else if (preset === 'last_30') {
      const end = new Date().toISOString().slice(0, 10);
      const start = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
      setFromDate(start);
      setToDate(end);
    } else if (preset === 'this_year') {
      setFromDate(`${selectedYear}-01-01`);
      setToDate(`${selectedYear}-12-31`);
    }
  };

  const applyAmountPreset = (preset: 'all' | 'under_1k' | '1k_5k' | '5k_20k' | 'above_20k') => {
    if (preset === 'all') {
      setMinAmount('');
      setMaxAmount('');
    } else if (preset === 'under_1k') {
      setMinAmount('');
      setMaxAmount('1000');
    } else if (preset === '1k_5k') {
      setMinAmount('1000');
      setMaxAmount('5000');
    } else if (preset === '5k_20k') {
      setMinAmount('5000');
      setMaxAmount('20000');
    } else if (preset === 'above_20k') {
      setMinAmount('20000');
      setMaxAmount('');
    }
  };
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);

  const handleEditTransaction = (tx: any) => {
    setEditingTransaction(tx);
    setIsEditModalOpen(true);
  };

  // Category & Subcategory Modal State
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState<boolean>(false);
  const [categoryModalInitialMode, setCategoryModalInitialMode] = useState<'category' | 'subcategory'>('category');
  const [categoryModalInitialSection, setCategoryModalInitialSection] = useState<Section>('expense');
  const [categoryModalInitialCategoryName, setCategoryModalInitialCategoryName] = useState<string>('');

  // Edit / Rename Category & Subcategory Modal State
  const [editingCategoryTarget, setEditingCategoryTarget] = useState<EditCategoryTarget | null>(null);
  const [isEditCategoryModalOpen, setIsEditCategoryModalOpen] = useState<boolean>(false);

  // Inline Category Add State
  const [activeAddCategorySection, setActiveAddCategorySection] = useState<Section | null>(null);
  const [categoryInputName, setCategoryInputName] = useState<string>('');
  const [categoryInlineError, setCategoryInlineError] = useState<string | null>(null);
  const [isCategorySubmitting, setIsCategorySubmitting] = useState<boolean>(false);
  const categoryInputRef = useRef<HTMLInputElement>(null);

  // Inline Subcategory Add State
  const [activeAddSubcategoryId, setActiveAddSubcategoryId] = useState<string | null>(null);
  const [subcategoryInputName, setSubcategoryInputName] = useState<string>('');
  const [subcategoryInlineError, setSubcategoryInlineError] = useState<string | null>(null);
  const [isSubcategorySubmitting, setIsSubcategorySubmitting] = useState<boolean>(false);
  const subcategoryInputRef = useRef<HTMLInputElement>(null);

  const modalCategoriesBySection = useMemo(() => ({
    income: (sections.income || []).map((c) => ({ id: c.categoryId, name: c.name })),
    savings: (sections.savings || []).map((c) => ({ id: c.categoryId, name: c.name })),
    expense: (sections.expense || []).map((c) => ({ id: c.categoryId, name: c.name })),
  }), [sections]);

  // Robust date parser supporting YYYY-MM-DD, DD-MM-YYYY, and timestamps
  const parseTransactionDate = (
    dateStr?: string,
  ): { year: number; month: number; day: number; formatted: string; iso: string } | null => {
    if (!dateStr) return null;
    const s = String(dateStr).trim();

    // Case 1: YYYY-MM-DD or ISO string starting with YYYY-MM-DD
    const ymdMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (ymdMatch) {
      const year = parseInt(ymdMatch[1], 10);
      const month = parseInt(ymdMatch[2], 10) - 1; // 0-indexed (0=Jan)
      const day = parseInt(ymdMatch[3], 10);
      const dStr = String(day).padStart(2, '0');
      const mStr = String(month + 1).padStart(2, '0');
      return {
        year,
        month,
        day,
        formatted: `${dStr}-${mStr}-${year}`,
        iso: `${year}-${mStr}-${dStr}`,
      };
    }

    // Case 2: DD-MM-YYYY or DD/MM/YYYY
    const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (dmyMatch) {
      const day = parseInt(dmyMatch[1], 10);
      const month = parseInt(dmyMatch[2], 10) - 1; // 0-indexed (0=Jan)
      const year = parseInt(dmyMatch[3], 10);
      const dStr = String(day).padStart(2, '0');
      const mStr = String(month + 1).padStart(2, '0');
      return {
        year,
        month,
        day,
        formatted: `${dStr}-${mStr}-${year}`,
        iso: `${year}-${mStr}-${dStr}`,
      };
    }

    // Fallback Date parser
    const parsed = new Date(s);
    if (!isNaN(parsed.getTime())) {
      const year = parsed.getFullYear();
      const month = parsed.getMonth();
      const day = parsed.getDate();
      const dStr = String(day).padStart(2, '0');
      const mStr = String(month + 1).padStart(2, '0');
      return {
        year,
        month,
        day,
        formatted: `${dStr}-${mStr}-${year}`,
        iso: `${year}-${mStr}-${dStr}`,
      };
    }

    return null;
  };

  // Date formatter: DD-MM-YYYY
  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '';
    const parsed = parseTransactionDate(dateStr);
    return parsed ? parsed.formatted : dateStr;
  };

  // Automatically close year picker popover on scroll or click outside
  useEffect(() => {
    if (!showYearPicker) return;

    const handleScroll = () => {
      setShowYearPicker(false);
    };

    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (yearPickerRef.current && !yearPickerRef.current.contains(e.target as Node)) {
        setShowYearPicker(false);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);

    return () => {
      window.removeEventListener('scroll', handleScroll, { capture: true });
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [showYearPicker]);

  // Scroll to section helper
  const scrollToSection = (sec: 'budget' | 'transactions') => {
    setActiveSection(sec);
    if (sec === 'budget') {
      setIsBudgetPlannerExpanded(true);
    }
    setBudgetTransactionDrafts({});
    if (viewMode !== 'combined') {
      setViewMode('combined');
      setTimeout(() => {
        const el = sec === 'budget' ? budgetSectionRef.current : transactionsSectionRef.current;
        if (!el) return;
        const navbarHeight = 72;
        const top = el.getBoundingClientRect().top + window.pageYOffset - navbarHeight;
        window.scrollTo({
          top: Math.max(0, top),
          behavior: 'smooth',
        });
      }, 50);
      return;
    }

    const el = sec === 'budget' ? budgetSectionRef.current : transactionsSectionRef.current;
    if (!el) return;
    const navbarHeight = 72;
    const top = el.getBoundingClientRect().top + window.pageYOffset - navbarHeight;
    window.scrollTo({
      top: Math.max(0, top),
      behavior: 'smooth',
    });
  };

  // Scroll-spy: update active section as user crosses section boundaries
  useEffect(() => {
    if (viewMode !== 'combined') {
      setActiveSection(viewMode === 'transactions' ? 'transactions' : 'budget');
      return;
    }

    const handleScroll = () => {
      if (!budgetSectionRef.current) {
        setActiveSection('transactions');
        return;
      }
      const budgetRect = budgetSectionRef.current.getBoundingClientRect();
      // If budget planner section has reached upper screen area (<= 320px)
      if (budgetRect.top <= 320) {
        setActiveSection('budget');
      } else {
        setActiveSection('transactions');
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();

    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, [viewMode]);

  const [defaultPaymentMode] = useState<string>(() => {
    try {
      return localStorage.getItem('fintrack-default-payment-mode') || 'upi';
    } catch {
      return 'upi';
    }
  });

  const [paymentModeOptions, setPaymentModeOptions] = useState(() =>
    bankAccountService.getPaymentModeOptions(user?.email)
  );

  useEffect(() => {
    setPaymentModeOptions(bankAccountService.getPaymentModeOptions(user?.email));
    const handleAccUpdated = () => {
      setPaymentModeOptions(bankAccountService.getPaymentModeOptions(user?.email));
    };
    window.addEventListener('fintrack-accounts-updated', handleAccUpdated);
    return () => window.removeEventListener('fintrack-accounts-updated', handleAccUpdated);
  }, [user?.email]);

  const formatPaymentModeName = (pm?: string) => {
    if (!pm) return 'UPI';
    const clean = pm.trim();
    const lower = clean.toLowerCase();
    // Simplify all UPI variants (UPI / GPay / PhonePe / Paytm) to plain "UPI"
    if (lower.includes('upi') || lower.includes('gpay') || lower.includes('phonepe') || lower.includes('paytm')) {
      return 'UPI';
    }
    const stripIcons = (s: string) => s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, '').replace(/\s+/g, ' ').trim();
    const opt = paymentModeOptions.find((p) => p.value.toLowerCase() === lower);
    if (opt) {
      const cleaned = stripIcons(opt.label);
      const cl = cleaned.toLowerCase();
      if (cl.includes('upi') || cl.includes('gpay') || cl.includes('phonepe') || cl.includes('paytm')) {
        return 'UPI';
      }
      return cleaned;
    }
    if (lower === 'cash') return 'Cash';
    if (clean.startsWith('bank_')) {
      const parts = clean.slice(5).split('_');
      const last = parts.pop();
      return `${parts.join(' ').toUpperCase()} (•••• ${last})`;
    }
    return stripIcons(clean.replace(/_/g, ' ').toUpperCase());
  };

  // Sync global search query from Navbar
  useEffect(() => {
    if (globalSearchQuery !== undefined) {
      setSearchQuery(globalSearchQuery);
      if (globalSearchQuery.trim()) {
        setViewMode('combined');
      }
    }
  }, [globalSearchQuery]);

  // Dedicated helper to apply server budgets (MySQL Database is Source of Truth)
  const applyServerBudgets = (serverBudgets: Record<string, any>) => {
    const { serverValues, serverTxs } = budgetService.splitServerBudgets(serverBudgets);

    // Overwrite state completely with MySQL database data
    setBudgetValues(serverValues);
    setBudgetTransactions(serverTxs);

    const txKey = getUserStorageKey(`fintrack-budget-transactions-${selectedYear}`, user?.email);
    try {
      const nextStr = JSON.stringify(serverTxs);
      if (localStorage.getItem(txKey) !== nextStr) {
        localStorage.setItem(txKey, nextStr);
        window.dispatchEvent(
          new CustomEvent('fintrack-budget-transactions-changed', {
            detail: { year: selectedYear, source: 'apply-server' },
          }),
        );
      }
    } catch {}
  };

  useEffect(() => {
    if (user?.email === 'demo@fintrack.io') {
      seedDemoBudgetData();
    } else if (user?.email) {
      // Clear legacy unscoped demo keys that might linger in mobile browser cache
      ['2022', '2023', '2024', '2025', '2026', '2027', '2028'].forEach((y) => {
        localStorage.removeItem(`fintrack-budget-${y}`);
        localStorage.removeItem(`fintrack-budget-transactions-${y}`);
        localStorage.removeItem(`fintrack-budget-${y}_guest`);
        localStorage.removeItem(`fintrack-budget-transactions-${y}_guest`);
      });
    }

    // Load initial cached values for current user
    const retrievedBudget = budgetService.getBudgetMap(selectedYear, user?.email);
    const retrievedTx = getMigratedBudgetTransactions(selectedYear, user?.email);
    setBudgetValues(retrievedBudget || {});
    setBudgetTransactions(retrievedTx || {});

    // Always fetch fresh from backend MySQL database across all devices
    budgetService.fetchBudgetFromServer(selectedYear, user?.email).then((serverBudgets) => {
      applyServerBudgets(serverBudgets);
    }).catch(() => {});
  }, [selectedYear, user?.email]);

  // Synchronize on cross-device cloud sync events (listen ONLY to cloud-sync-completed to avoid recursive loops)
  useEffect(() => {
    const onCloudSync = () => {
      loadAllData();
      budgetService.fetchBudgetFromServer(selectedYear, user?.email).then((serverBudgets) => {
        applyServerBudgets(serverBudgets);
      }).catch(() => {});
    };
    window.addEventListener('fintrack-cloud-sync-completed', onCloudSync);
    return () => {
      window.removeEventListener('fintrack-cloud-sync-completed', onCloudSync);
    };
  }, [selectedYear, user?.email]);

  // Synchronize budget values when budget updates locally or from server without calling fetchBudgetFromServer
  useEffect(() => {
    const onBudgetChanged = (e: any) => {
      if (e?.detail?.year !== undefined && Number(e.detail.year) !== selectedYear) return;
      if (e?.detail?.source === 'local-tx') return;
      const rawMap = e?.detail?.budgetMap || budgetService.getBudgetMap(selectedYear, user?.email) || {};
      const { serverValues, serverTxs } = budgetService.splitServerBudgets(rawMap);
      setBudgetValues(serverValues);
      if (e?.detail?.source === 'server') {
        setBudgetTransactions(serverTxs);
      }
    };
    window.addEventListener('fintrack-budget-changed', onBudgetChanged);
    return () => {
      window.removeEventListener('fintrack-budget-changed', onBudgetChanged);
    };
  }, [selectedYear, user?.email]);

  // Load data from backend
  useEffect(() => {
    loadAllData();
    const onTxChange = () => {
      loadAllData();
    };
    window.addEventListener('fintrack-transactions-changed', onTxChange);
    window.addEventListener('fintrack-categories-changed', onTxChange);
    window.addEventListener('fintrack-category-updated', onTxChange);
    return () => {
      window.removeEventListener('fintrack-transactions-changed', onTxChange);
      window.removeEventListener('fintrack-categories-changed', onTxChange);
      window.removeEventListener('fintrack-category-updated', onTxChange);
    };
  }, [selectedYear, user?.email]);

  useEffect(() => {
    setAccounts(bankAccountService.getActiveAccounts(user?.email));
    const cwInit = bankAccountService.getCashBalance(user?.email);
    setCashWallet(cwInit.isFrozen ? { ...cwInit, balance: 0 } : cwInit);
    const handleAccUpdate = () => {
      setAccounts(bankAccountService.getActiveAccounts(user?.email));
      const cw = bankAccountService.getCashBalance(user?.email);
      setCashWallet(cw.isFrozen ? { ...cw, balance: 0 } : cw);
    };
    window.addEventListener('fintrack-accounts-updated', handleAccUpdate);
    window.addEventListener('fintrack-cash-updated', handleAccUpdate);
    window.addEventListener('fintrack-transactions-changed', handleAccUpdate);
    return () => {
      window.removeEventListener('fintrack-accounts-updated', handleAccUpdate);
      window.removeEventListener('fintrack-cash-updated', handleAccUpdate);
      window.removeEventListener('fintrack-transactions-changed', handleAccUpdate);
    };
  }, [user?.email]);

  useEffect(() => {
    setLoans(loanService.getLoans(user?.email));
    loanService.fetchLoansFromServer(user?.email).then((fetched) => {
      if (Array.isArray(fetched)) setLoans(fetched);
    }).catch(() => {});
    const onLoansChanged = () => {
      setLoans(loanService.getLoans(user?.email));
    };
    window.addEventListener('fintrack-loans-changed', onLoansChanged);
    return () => window.removeEventListener('fintrack-loans-changed', onLoansChanged);
  }, [user?.email]);

  useEffect(() => {
    const cachedTxs = readCachedList(txCacheKey);
    const cachedCats = readCachedList(catCacheKey);
    const cachedSubs = readCachedList(subCacheKey);
    setRawTransactions(cachedTxs);
    setApiCategories(cachedCats);
    setApiSubcategories(cachedSubs);
    setLoadingTransactions(cachedTxs.length === 0);
    latestDataRef.current = { txs: cachedTxs, cats: cachedCats, subcats: cachedSubs };
  }, [txCacheKey, catCacheKey, subCacheKey]);

  const isFetchingDataRef = useRef<boolean>(false);
  const latestDataRef = useRef<{ txs: any[]; cats: ApiCategory[]; subcats: ApiSubcategory[] }>({
    txs: rawTransactions,
    cats: apiCategories,
    subcats: apiSubcategories
  });

  useEffect(() => {
    latestDataRef.current = { txs: rawTransactions, cats: apiCategories, subcats: apiSubcategories };
  }, [rawTransactions, apiCategories, apiSubcategories]);

  const loadAllData = async (force: boolean = false) => {
    if (isFetchingDataRef.current && !force) return;
    isFetchingDataRef.current = true;
    if (latestDataRef.current.txs.length === 0) {
      setLoadingTransactions(true);
    }

    const extractArray = (res: any) =>
      res?.data?.success && Array.isArray(res.data.data)
        ? res.data.data
        : (Array.isArray(res?.data) ? res.data : null);

    try {
      // Progressive non-blocking fetches: transactions render as soon as /transactions resolves
      // without waiting for /categories or /subcategories.
      const txPromise = api.get('/transactions')
        .then((res) => {
          const txs = extractArray(res);
          if (txs) {
            latestDataRef.current.txs = txs;
            setRawTransactions(txs);
            setSections(makeSections(txs, latestDataRef.current.cats, latestDataRef.current.subcats));
            try { localStorage.setItem(txCacheKey, JSON.stringify(txs)); } catch {}
          }
        })
        .catch((err) => {
          console.debug('Transactions fetch notice:', err?.message);
        })
        .finally(() => {
          setLoadingTransactions(false);
        });

      const catSubPromise = Promise.all([
        api.get('/categories').catch((err) => {
          console.debug('Categories fetch notice:', err?.message);
          return null;
        }),
        api.get('/subcategories').catch((err) => {
          console.debug('Subcategories fetch notice:', err?.message);
          return null;
        }),
      ]).then(([categoriesResult, subcategoriesResult]) => {
        const cats = extractArray(categoriesResult);
        const subcats = extractArray(subcategoriesResult);
        if (cats) {
          latestDataRef.current.cats = cats;
          setApiCategories(cats);
          try { localStorage.setItem(catCacheKey, JSON.stringify(cats)); } catch {}
        }
        if (subcats) {
          latestDataRef.current.subcats = subcats;
          setApiSubcategories(subcats);
          try { localStorage.setItem(subCacheKey, JSON.stringify(subcats)); } catch {}
        }
        if (cats || subcats) {
          setSections(makeSections(latestDataRef.current.txs, latestDataRef.current.cats, latestDataRef.current.subcats));
        }
      });

      await Promise.all([txPromise, catSubPromise]);
    } catch (err) {
      console.error('Data load notice:', err);
    } finally {
      isFetchingDataRef.current = false;
      setLoadingTransactions(false);
    }
  };

  const makeSections = (
    transactions: any[],
    cats: ApiCategory[],
    subcats: ApiSubcategory[],
  ) => {
    const result: Record<Section, Category[]> = {
      income: [],
      savings: [],
      expense: [],
    };

    const map = new Map<string, Category>();

    // Retrieve deleted category blacklist and renamed mappings
    const deletedSet = getDeletedCategorySet(user?.email);
    const renamedCatMap = getRenamedCategoryMap(user?.email);
    const renamedSubMap = getRenamedSubcategoryMap(user?.email);

    const resolveCategoryName = (sec: Section, origName: string): string => {
      const clean = origName.trim().toLowerCase();
      return renamedCatMap[`${sec}:${clean}`] || renamedCatMap[clean] || origName;
    };

    const resolveSubcategoryName = (catName: string, origSubName: string): string => {
      const cleanSub = origSubName.trim().toLowerCase();
      const cleanCat = catName.trim().toLowerCase();
      return renamedSubMap[`${cleanCat}:${cleanSub}`] || renamedSubMap[cleanSub] || origSubName;
    };

    const ensureCategory = (
      section: Section,
      name: string,
      categoryId?: number,
    ) => {
      const resolvedName = resolveCategoryName(section, name);
      const id = `${section}:${resolvedName}`;

      if (!map.has(id)) {
        const category: Category = {
          id,
          name: resolvedName,
          categoryId,
          values: zeros(),
          subcategories: [],
        };

        map.set(id, category);
        result[section].push(category);
      } else {
        const existing = map.get(id)!;
        if (!existing.categoryId && categoryId) {
          existing.categoryId = categoryId;
        }
      }

      return map.get(id)!;
    };

    const ensureSubcategory = (
      category: Category,
      name: string,
      id?: string,
    ) => {
      const resolvedName = resolveSubcategoryName(category.name, name);
      let found = category.subcategories.find((item) => item.name === resolvedName || item.name === name);

      if (!found) {
        found = {
          id: id || `${category.id}:${resolvedName}`,
          name: resolvedName,
          values: zeros(),
          transactions: [],
        };

        category.subcategories.push(found);
      } else {
        found.name = resolvedName;
      }

      return found;
    };

    // 1. Sanitize deletedSet: ANY category that actively exists in the user's database MUST NOT be deleted!
    cats.forEach((cat) => {
      if (cat?.name) {
        const clean = cat.name.trim().toLowerCase();
        deletedSet.delete(clean);
        deletedSet.delete(`income:${clean}`);
        deletedSet.delete(`expense:${clean}`);
        deletedSet.delete(`savings:${clean}`);
      }
    });

    // 2. Add all custom categories from database FIRST (Source of Truth)
    cats.forEach((category) => {
      if (!category?.name) return;
      const section: Section =
        category.type === 'income'
          ? 'income'
          : category.type === 'savings'
            ? 'savings'
            : 'expense';

      ensureCategory(section, category.name, category.id);
    });

    // 3. Add all custom subcategories from database
    subcats.forEach((subcategory) => {
      if (!subcategory?.name) return;
      const parent = cats.find(
        (category) => String(category.id) === String(subcategory.categoryId)
      );

      if (parent) {
        const section: Section =
          parent.type === 'income'
            ? 'income'
            : parent.type === 'savings'
              ? 'savings'
              : 'expense';

        ensureSubcategory(
          ensureCategory(section, parent.name, parent.id),
          subcategory.name,
          `sub:${subcategory.id}`,
        );
      }
    });

    // 4. Populate default categories for any missing ones (unless explicitly deleted by user)
    (Object.keys(DEFAULT_CATEGORIES) as Section[]).forEach((section) =>
      DEFAULT_CATEGORIES[section].forEach((name) => {
        const clean = name.trim().toLowerCase();
        if (deletedSet.has(clean) || deletedSet.has(`${section}:${clean}`)) {
          return; // Skip deleted category
        }
        const cat = ensureCategory(section, name);
        if (cat.subcategories.length === 0) {
          const defaultSubs = DEFAULT_SUBCATEGORIES_BY_CATEGORY[name] || DEFAULT_SUBCATEGORIES_BY_CATEGORY[cat.name] || [];
          defaultSubs.forEach((subName) => {
            ensureSubcategory(cat, subName);
          });
        }
      }),
    );

    // 5. Fallback safety net: if ANY section is completely empty, restore default categories
    (Object.keys(DEFAULT_CATEGORIES) as Section[]).forEach((section) => {
      if (result[section].length === 0) {
        DEFAULT_CATEGORIES[section].forEach((name) => {
          const cat = ensureCategory(section, name);
          const defaultSubs = DEFAULT_SUBCATEGORIES_BY_CATEGORY[name] || [];
          defaultSubs.forEach((subName) => {
            ensureSubcategory(cat, subName);
          });
        });
      }
    });

    // 6. For any category that still has 0 subcategories, provide standard default subcategories or 'General'
    (Object.keys(result) as Section[]).forEach((section) => {
      result[section].forEach((category) => {
        if (category.subcategories.length === 0) {
          const defaultSubs = DEFAULT_SUBCATEGORIES_BY_CATEGORY[category.name] || ['General'];
          defaultSubs.forEach((subName) => {
            ensureSubcategory(category, subName);
          });
        }
      });
    });

    // 6b. Ensure active My Loan subcategories (loan titles + 'Credit Bill' for CC loans) exist under 'Loan & Emi'
    const myActiveLoans = loans.filter(
      (loan) => loan.status !== 'closed' && !loan.isForSomeoneElse && loan.includeInNetWorth !== false
    );
    if (myActiveLoans.length > 0) {
      const loanCat = result.expense.find((c) => {
        const nc = c.name.trim().toLowerCase();
        return nc === 'loan & emi' || nc === 'loan and emi' || nc === 'loans & emi' || nc === 'loans & emis';
      }) || ensureCategory('expense', 'Loan & Emi');

      const desiredSubs = new Set<string>();
      myActiveLoans.forEach((loan) => {
        if (loan.repaymentSource === 'credit_card') {
          desiredSubs.add('Credit Bill');
        } else {
          const lenderSub = (loan.lender || loan.name || '').trim();
          if (lenderSub) desiredSubs.add(lenderSub);
        }
      });

      desiredSubs.forEach((subName) => {
        const existsInCat = loanCat.subcategories.some(
          (s) => s.name.trim().toLowerCase() === subName.toLowerCase()
        );
        if (!existsInCat) {
          ensureSubcategory(loanCat, subName);
          if (!isViewOnly && loanCat.categoryId) {
            const trackKey = `${loanCat.categoryId}:${subName.toLowerCase()}`;
            if (!createdAutoLoanSubsRef.current.has(trackKey)) {
              createdAutoLoanSubsRef.current.add(trackKey);
              categoryService.addSubcategory(loanCat.categoryId, loanCat.name, subName, 'expense', user?.email).catch(() => {});
            }
          }
        }
      });
    }

    // 7. Map actual transactions
    transactions
      .map((item) => ({ item, parsedDate: parseTransactionDate(item.date) }))
      .filter(({ parsedDate }) => parsedDate && parsedDate.year === selectedYear)
      .sort((a, b) => {
        if (a.parsedDate!.month !== b.parsedDate!.month) {
          return a.parsedDate!.month - b.parsedDate!.month;
        }
        if (a.parsedDate!.day !== b.parsedDate!.day) {
          return a.parsedDate!.day - b.parsedDate!.day;
        }
        return String(a.item.id).localeCompare(String(b.item.id));
      })
      .forEach(({ item, parsedDate }) => {
        const month = parsedDate!.month;

        if (month < 0 || month > 11) return;

        const category = ensureCategory(
          getSection(item),
          item.category || 'Uncategorized',
        );

        const subcategory = ensureSubcategory(
          category,
          item.subcategory || 'Uncategorized',
        );

        const amount = Number(item.amount) || 0;

        category.values[month] += amount;
        subcategory.values[month] += amount;

        const txName = (item.description || item.subcategory || 'Transaction').trim();
        const txKey = txName.toLowerCase();
        const existingRow = subcategory.transactions?.find(
          (row) => row.name.trim().toLowerCase() === txKey
        );
        if (existingRow) {
          existingRow.values[month] = (existingRow.values[month] || 0) + amount;
          if (parsedDate!.iso && (!existingRow.date || parsedDate!.iso > existingRow.date)) {
            existingRow.date = parsedDate!.iso;
          }
        } else {
          subcategory.transactions?.push({
            id: `transaction:${item.id}`,
            name: txName,
            date: parsedDate!.iso,
            values: MONTHS.map((_, index) => (index === month ? amount : 0)),
          });
        }
      });

    // 8. Lookup cache
    try {
      const lookup: Record<string, { type: Section; categoryName: string; subcategoryName: string }> = {};
      (Object.keys(result) as Section[]).forEach((sec) => {
        (result[sec] || []).forEach((cat) => {
          if (!cat) return;
          lookup[cat.id] = { type: sec, categoryName: cat.name, subcategoryName: cat.name };
          if (cat.name) {
            lookup[cat.name.toLowerCase().trim()] = { type: sec, categoryName: cat.name, subcategoryName: cat.name };
          }
          if (cat.categoryId) {
            lookup[String(cat.categoryId)] = { type: sec, categoryName: cat.name, subcategoryName: cat.name };
          }
          (cat.subcategories || []).forEach((sub) => {
            if (!sub) return;
            lookup[sub.id] = { type: sec, categoryName: cat.name, subcategoryName: sub.name };
            if (sub.name) {
              lookup[sub.name.toLowerCase().trim()] = { type: sec, categoryName: cat.name, subcategoryName: sub.name };
            }
            if (sub.id && sub.id.startsWith('sub:')) {
              lookup[sub.id.slice(4)] = { type: sec, categoryName: cat.name, subcategoryName: sub.name };
            }
          });
        });
      });
      localStorage.setItem('fintrack_category_sections_lookup', JSON.stringify(lookup));
    } catch {}

    return result;
  };

  // Month Transactions Drawer List Computation
  const drawerTransactions = useMemo(() => {
    if (!monthDrawer || !monthDrawer.isOpen) return [];
    const { categoryName, subcategoryName, subcategoryId, monthIndex } = monthDrawer;

    if (mode === 'actual') {
      return rawTransactions
        .filter((t) => {
          const pd = parseTransactionDate(t.date);
          if (!pd || pd.year !== selectedYear || pd.month !== monthIndex) return false;
          if (t.category !== categoryName) return false;
          if (
            subcategoryName &&
            subcategoryName !== 'Unallocated' &&
            t.subcategory &&
            t.subcategory !== subcategoryName
          ) {
            return false;
          }
          return true;
        })
        .map((t) => {
          const pd = parseTransactionDate(t.date);
          return {
            id: t.id,
            day: pd ? String(pd.day).padStart(2, '0') : '01',
            name: t.description || t.subcategory || t.category || 'Transaction',
            paymentMode: t.paymentMode || 'Bank Transfer',
            amount: Number(t.amount) || 0,
            date: t.date,
            raw: t,
          };
        });
    } else {
      const list = subcategoryId ? budgetTransactions[subcategoryId] || [] : [];
      return list
        .filter((tx) => (tx.values[monthIndex] || 0) > 0)
        .map((tx) => {
          const pd = parseTransactionDate(tx.date);
          return {
            id: tx.id,
            day: pd ? String(pd.day).padStart(2, '0') : tx.date?.slice(8, 10) || '01',
            name: tx.name,
            paymentMode: tx.paymentMode || 'Bank Transfer',
            amount: tx.values[monthIndex] || 0,
            date: tx.date,
            raw: tx,
          };
        });
    }
  }, [monthDrawer, mode, rawTransactions, budgetTransactions, selectedYear]);

  const filteredDrawerTransactions = useMemo(() => {
    if (!drawerSearch.trim()) return drawerTransactions;
    const q = drawerSearch.toLowerCase().trim();
    return drawerTransactions.filter(
      (tx) =>
        tx.name.toLowerCase().includes(q) ||
        tx.paymentMode.toLowerCase().includes(q) ||
        String(tx.amount).includes(q)
    );
  }, [drawerTransactions, drawerSearch]);

  const drawerTotal = useMemo(() => {
    return drawerTransactions.reduce((sum, tx) => sum + tx.amount, 0);
  }, [drawerTransactions]);

  // Transactions Ledger filtering
  const categoryFilterOptions = useMemo(() => {
    const deletedSet = getDeletedCategorySet(user?.email);
    const set = new Set<string>();
    set.add('All Categories');
    (Object.keys(sections) as Section[]).forEach((sec) => {
      (sections[sec] || []).forEach((c) => {
        if (c?.name && !deletedSet.has(c.name.toLowerCase())) {
          set.add(c.name);
        }
      });
    });
    apiCategories.forEach((c) => {
      if (c?.name && !deletedSet.has(c.name.toLowerCase())) set.add(c.name);
    });
    rawTransactions.forEach((t) => {
      if (t?.category && !deletedSet.has(t.category.toLowerCase())) set.add(t.category);
    });
    return Array.from(set);
  }, [apiCategories, rawTransactions, sections, user?.email]);

  const isCreditCardTransaction = (t: any) => {
    const pm = String(t.paymentMode || '').toLowerCase().trim();
    const isCreditMode =
      pm === 'credit' ||
      pm === 'credit card' ||
      pm === 'credit_card' ||
      pm === 'card' ||
      pm.startsWith('cc_');
    const hasCard = Boolean(t.card && String(t.card).trim());
    const cat = String(t.category || '').toLowerCase();
    const sub = String(t.subcategory || '').toLowerCase();
    const desc = String(t.description || '').toLowerCase();
    const isBillPay =
      cat.includes('credit card') ||
      sub.includes('credit card') ||
      desc.includes('credit card bill') ||
      desc.includes('card payment');
    return isCreditMode || hasCard || isBillPay;
  };

  const isLoanEmiTransaction = (t: any) => {
    const cat = String(t.category || '').toLowerCase();
    const sub = String(t.subcategory || '').toLowerCase();
    const desc = String(t.description || '').toLowerCase();
    return (
      cat.includes('loan') ||
      cat.includes('debt') ||
      cat.includes('emi') ||
      cat.includes('mortgage') ||
      sub.includes('loan') ||
      sub.includes('emi') ||
      desc.includes('emi') ||
      desc.includes('loan payment')
    );
  };

  const scopeCounts = useMemo(() => {
    let cc = 0;
    let loans = 0;
    rawTransactions.forEach((t) => {
      if (isCreditCardTransaction(t)) cc += 1;
      if (isLoanEmiTransaction(t)) loans += 1;
    });
    return {
      overall: rawTransactions.length,
      credit_card: cc,
      loans,
    };
  }, [rawTransactions]);

  const availableCreditCards = useMemo(() => cardService.getCards(user?.email), [user?.email, rawTransactions]);

  const getTxPaymentModeLabel = (t: any) =>
    `${formatPaymentModeName(t.paymentMode)}${t.card ? ` (${t.card})` : ''}`.trim();

  // Base rows for the currently selected sub-tab (Overall / Credit Cards / Loans & EMI)
  const scopeTransactions = useMemo(() => {
    return rawTransactions.filter((t) => {
      if (ledgerScope === 'credit_card') {
        if (!isCreditCardTransaction(t)) return false;
        if (ledgerCardFilter !== 'all') {
          const cardName = ledgerCardFilter.toLowerCase();
          const txCard = String(t.card || '').toLowerCase();
          const txPm = String(t.paymentMode || '').toLowerCase();
          const txDesc = String(t.description || '').toLowerCase();
          const txSub = String(t.subcategory || '').toLowerCase();
          if (
            txCard !== cardName &&
            !txPm.includes(cardName) &&
            !txDesc.includes(cardName) &&
            !txSub.includes(cardName)
          ) {
            return false;
          }
        }
      } else if (ledgerScope === 'loans') {
        if (!isLoanEmiTransaction(t)) return false;
      }
      return true;
    }).sort((a, b) => {
      const da = String(a.date || '');
      const db = String(b.date || '');
      if (db !== da) return db.localeCompare(da);
      return Number(b.id || 0) - Number(a.id || 0);
    });
  }, [rawTransactions, ledgerScope, ledgerCardFilter]);

  // Dynamic filter options derived strictly from rows present in the active tab table
  const typeFilterOptions = useMemo(() => {
    const present = new Set<string>();
    scopeTransactions.forEach((t) => {
      present.add(getSection(t));
    });
    return ['all', ...(['income', 'expense', 'savings'].filter((tp) => present.has(tp)))];
  }, [scopeTransactions]);

  const dynamicCategoryFilterOptions = useMemo(() => {
    const set = new Set<string>();
    scopeTransactions.forEach((t) => {
      if (t?.category && String(t.category).trim()) {
        set.add(String(t.category).trim());
      }
    });
    return ['All Categories', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [scopeTransactions]);

  const paymentModeFilterOptions = useMemo(() => {
    const set = new Set<string>();
    scopeTransactions.forEach((t) => {
      const label = getTxPaymentModeLabel(t);
      if (label) set.add(label);
    });
    return ['All Payment Modes', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [scopeTransactions]);

  useEffect(() => {
    if (!typeFilterOptions.includes(filterType)) {
      setFilterType('all');
    }
    if (!dynamicCategoryFilterOptions.includes(selectedCategory)) {
      setSelectedCategory('All Categories');
    }
    if (!paymentModeFilterOptions.includes(selectedPaymentModeFilter)) {
      setSelectedPaymentModeFilter('All Payment Modes');
    }
  }, [typeFilterOptions, dynamicCategoryFilterOptions, paymentModeFilterOptions, filterType, selectedCategory, selectedPaymentModeFilter]);

  const filteredTransactions = useMemo(() => {
    return scopeTransactions.filter((t) => {
      // 1. Filter by Type (consistently using getSection)
      if (filterType !== 'all') {
        const itemSection = getSection(t);
        if (itemSection !== filterType) {
          return false;
        }
      }

      // 2. Filter by Category
      if (selectedCategories.length > 0) {
        if (!selectedCategories.includes(t.category)) return false;
      } else if (selectedCategory !== 'All Categories' && t.category !== selectedCategory) {
        return false;
      }

      // 2b. Filter by Payment Mode
      if (
        selectedPaymentModeFilter !== 'All Payment Modes' &&
        getTxPaymentModeLabel(t) !== selectedPaymentModeFilter
      ) {
        return false;
      }

      // 3. Filter by Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchCat = t.category && String(t.category).toLowerCase().includes(q);
        const matchSub = t.subcategory && String(t.subcategory).toLowerCase().includes(q);
        const matchDesc = t.description && String(t.description).toLowerCase().includes(q);
        const matchMode = t.paymentMode && String(t.paymentMode).toLowerCase().includes(q);
        const matchDate = t.date && (String(t.date).toLowerCase().includes(q) || formatDate(t.date).toLowerCase().includes(q));
        const matchAmt = t.amount && String(t.amount).includes(q);
        if (!matchCat && !matchSub && !matchDesc && !matchMode && !matchDate && !matchAmt) {
          return false;
        }
      }

      // 4. Filter by Date Range (From / To)
      if (fromDate) {
        const txDate = t.date ? String(t.date).slice(0, 10) : '';
        if (txDate && txDate < fromDate) return false;
      }
      if (toDate) {
        const txDate = t.date ? String(t.date).slice(0, 10) : '';
        if (txDate && txDate > toDate) return false;
      }

      // 5. Filter by Amount Range (Min / Max)
      const numAmt = Number(t.amount) || 0;
      if (minAmount.trim() !== '') {
        const minVal = Number(minAmount);
        if (!isNaN(minVal) && numAmt < minVal) return false;
      }
      if (maxAmount.trim() !== '') {
        const maxVal = Number(maxAmount);
        if (!isNaN(maxVal) && numAmt > maxVal) return false;
      }

      return true;
    }).sort((a, b) => {
      const da = String(a.date || '');
      const db = String(b.date || '');
      if (db !== da) return db.localeCompare(da);
      return Number(b.id || 0) - Number(a.id || 0);
    });
  }, [scopeTransactions, filterType, selectedCategory, selectedPaymentModeFilter, searchQuery, fromDate, toDate, minAmount, maxAmount]);

  // Reset to first page when filtering or searching
  useEffect(() => {
    setCurrentPage(1);
  }, [filterType, selectedCategory, searchQuery, fromDate, toDate, minAmount, maxAmount]);

  const totalPages = Math.max(1, Math.ceil(filteredTransactions.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedTransactions = useMemo(() => {
    const startIndex = (safeCurrentPage - 1) * pageSize;
    return filteredTransactions.slice(startIndex, startIndex + pageSize);
  }, [filteredTransactions, safeCurrentPage, pageSize]);

  const hasActiveFilters =
    filterType !== 'all' ||
    selectedCategory !== 'All Categories' ||
    selectedPaymentModeFilter !== 'All Payment Modes' ||
    searchQuery.trim().length > 0 ||
    Boolean(fromDate) ||
    Boolean(toDate) ||
    minAmount.trim().length > 0 ||
    maxAmount.trim().length > 0;

  const handleClearFilters = () => {
    setFilterType('all');
    setSelectedCategory('All Categories');
    setSelectedPaymentModeFilter('All Payment Modes');
    setSearchQuery('');
    setFromDate('');
    setToDate('');
    setMinAmount('');
    setMaxAmount('');
  };

  const handleDeleteTransaction = (id: number | string) => {
    const targetKey = `tx-${id}`;
    if (pendingDeleteKeys.has(targetKey)) return;

    const txObj = rawTransactions.find((t) => String(t.id) === String(id));
    if (!txObj) return;

    setPendingDeletions((current) => [
      ...current,
      {
        id: `tx-${id}-${Date.now()}`,
        targetKey,
        name: `Transaction "${txObj.description || txObj.category || 'Item'}"`,
        secondsLeft: 5,
        executeDelete: async () => {
          try {
            await api.delete(`/transactions/${id}`);
            bankAccountService.applyTransactionImpact(txObj, true, user?.email);
            cardService.applyTransactionImpact(txObj, true, user?.email);
            window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
          } catch (err) {
            console.warn(`Transaction delete note for id ${id}:`, err);
          }
          setRawTransactions((curr) => {
            const next = curr.filter((t) => String(t.id) !== String(id));
            setSections(makeSections(next, apiCategories, apiSubcategories));
            return next;
          });
        },
      },
    ]);
  };

  // Kinetic Year Selector Reel State & Handlers
  const [trackOffset, setTrackOffset] = useState<number>(-54);
  const [isAnimatingYear, setIsAnimatingYear] = useState<boolean>(false);

  const handleNextYear = () => {
    if (isAnimatingYear) return;
    setIsAnimatingYear(true);
    setTrackOffset(-108);
    setTimeout(() => {
      setSelectedYear((y) => {
        const next = y + 1;
        yearService.setSelectedYear(next);
        return next;
      });
      setTrackOffset(-54);
      setIsAnimatingYear(false);
    }, 280);
  };

  const handlePrevYear = () => {
    if (isAnimatingYear) return;
    setIsAnimatingYear(true);
    setTrackOffset(0);
    setTimeout(() => {
      setSelectedYear((y) => {
        const prev = y - 1;
        yearService.setSelectedYear(prev);
        return prev;
      });
      setTrackOffset(-54);
      setIsAnimatingYear(false);
    }, 280);
  };

  // Budget calculations & formatting
  const pickerYears = Array.from(
    { length: 12 },
    (_, index) => selectedYear - 5 + index,
  );

  const currency = (value: number) => {
    return currencyService.format(value);
  };

  const cell = (value: number) => (value ? currency(value) : '—');

  const total = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0);

  // Rebuild sections whenever loans list updates so 'Loan & Emi' subcategories stay synced
  useEffect(() => {
    setSections(makeSections(latestDataRef.current.txs, latestDataRef.current.cats, latestDataRef.current.subcats));
  }, [loans, selectedYear]);

  // Auto-computed expected EMI schedules for active My Loans (grouped by loan title, and 'Credit Bill' for CC loans)
  const autoLoanBudgetTxsMap = useMemo<Record<string, TransactionDetail[]>>(() => {
    const map: Record<string, TransactionDetail[]> = {};
    const myActiveLoans = loans.filter(
      (loan) => loan.status !== 'closed' && !loan.isForSomeoneElse && loan.includeInNetWorth !== false
    );

    myActiveLoans.forEach((loan) => {
      const metrics = calculateLoanEMIs(loan);
      const schedule = generateEmiSchedule(loan, metrics);
      const values = new Array(12).fill(0);
      const monthPaymentModes = new Array(12).fill('');
      const dueDayStr = String(Math.min(31, Math.max(1, Number(loan.dueDay) || 5))).padStart(2, '0');

      let hasAnyInYear = false;
      schedule.forEach((item) => {
        if (item.year === selectedYear && typeof item.month === 'number' && item.month >= 0 && item.month < 12) {
          const amt = Math.round((Number(item.emiAmount) || 0) * 100) / 100;
          if (amt > 0) {
            values[item.month] = amt;
            monthPaymentModes[item.month] = dueDayStr;
            hasAnyInYear = true;
          }
        }
      });

      if (!hasAnyInYear) return;

      const subName = loan.repaymentSource === 'credit_card'
        ? 'Credit Bill'
        : (loan.lender || loan.name || 'Loan EMI').trim();
      const subKey = subName.toLowerCase();
      if (!map[subKey]) map[subKey] = [];

      map[subKey].push({
        id: `auto-loan-emi:${loan.id}`,
        name: loan.name || 'Loan EMI',
        date: `${selectedYear}-01-${dueDayStr}`,
        type: 'expense',
        category: 'Loan & Emi',
        subcategory: subName,
        paymentMode: dueDayStr,
        monthPaymentModes,
        values,
      });
    });

    return map;
  }, [loans, selectedYear]);

  const getLineBudgetTxs = (line: Line): TransactionDetail[] => {
    let manualTxs: TransactionDetail[] = [];
    if (budgetTransactions[line.id]?.length) manualTxs = budgetTransactions[line.id];
    else if (budgetTransactions[`sub:${line.id}`]?.length) manualTxs = budgetTransactions[`sub:${line.id}`];
    else if (budgetTransactions[`sub-${line.id}`]?.length) manualTxs = budgetTransactions[`sub-${line.id}`];
    else if (line.name && budgetTransactions[line.name]?.length) manualTxs = budgetTransactions[line.name];
    else {
      const matchKey = Object.keys(budgetTransactions).find(
        (k) =>
          k.toLowerCase() === line.name.toLowerCase() ||
          k.toLowerCase().endsWith(':' + line.name.toLowerCase()) ||
          k.toLowerCase().startsWith(line.name.toLowerCase() + ':') ||
          k === `sub:${line.id}` ||
          k === `sub-${line.id}` ||
          k === String(line.id)
      );
      if (matchKey && budgetTransactions[matchKey]?.length) manualTxs = budgetTransactions[matchKey];
    }

    const autoTxs = autoLoanBudgetTxsMap[line.name.trim().toLowerCase()] || [];
    if (autoTxs.length === 0) return manualTxs;
    const manualNames = new Set(manualTxs.map((t) => (t.name || '').trim().toLowerCase()));
    const filteredAuto = autoTxs.filter((a) => !manualNames.has((a.name || '').trim().toLowerCase()));
    return [...manualTxs, ...filteredAuto];
  };

  const getLineDirectBudget = (line: Line): number[] | undefined => {
    if (budgetValues[line.id]?.length) return budgetValues[line.id];
    if (line.name && budgetValues[line.name]?.length) return budgetValues[line.name];
    const matchKey = Object.keys(budgetValues).find(
      (k) =>
        k.toLowerCase() === line.name.toLowerCase() ||
        k.toLowerCase().endsWith(':' + line.name.toLowerCase()) ||
        k.toLowerCase().startsWith(line.name.toLowerCase() + ':')
    );
    if (matchKey && budgetValues[matchKey]?.length) return budgetValues[matchKey];
    return undefined;
  };

  const leafValues = (line: Line) => {
    if (mode === 'actual') {
      return line.values;
    }
    const txs = getLineBudgetTxs(line);
    const txTotal = txs.reduce((sum, tx) => sum + total(tx.values), 0);
    if (txs.length > 0 && txTotal > 0) {
      return MONTHS.map((_, month) =>
        txs.reduce((sum, transaction) => sum + (transaction.values[month] || 0), 0)
      );
    }
    const direct = getLineDirectBudget(line);
    if (direct && total(direct) > 0) {
      return direct;
    }
    if (txs.length > 0) {
      return MONTHS.map((_, month) =>
        txs.reduce((sum, transaction) => sum + (transaction.values[month] || 0), 0)
      );
    }
    return direct || zeros();
  };

  const categoryValues = (category: Category) => {
    if (mode === 'actual') {
      return category.values;
    }
    const subTotals = MONTHS.map((_, month) =>
      category.subcategories.reduce(
        (sum, subcategory) => sum + leafValues(subcategory)[month],
        0,
      ),
    );
    if (total(subTotals) === 0) {
      let directCat = budgetValues[category.id] || budgetValues[category.name];
      if (!directCat || total(directCat) === 0) {
        const matchKey = Object.keys(budgetValues).find(
          (k) =>
            k.toLowerCase() === category.name.toLowerCase() ||
            k.toLowerCase().endsWith(':' + category.name.toLowerCase())
        );
        if (matchKey) directCat = budgetValues[matchKey];
      }
      if (directCat && total(directCat) > 0) return directCat;

      let txs = budgetTransactions[category.id] || budgetTransactions[category.name] || [];
      if (txs.length === 0) {
        const matchKey = Object.keys(budgetTransactions).find(
          (k) =>
            k.toLowerCase() === category.name.toLowerCase() ||
            k.toLowerCase().endsWith(':' + category.name.toLowerCase())
        );
        if (matchKey) txs = budgetTransactions[matchKey] || [];
      }
      if (txs.length > 0 && txs.reduce((s, tx) => s + total(tx.values), 0) > 0) {
        return MONTHS.map((_, month) =>
          txs.reduce((sum, tx) => sum + (tx.values[month] || 0), 0)
        );
      }
    }
    return subTotals;
  };

  const sectionTotals = (section: Section) =>
    MONTHS.map((_, month) =>
      sections[section].reduce(
        (sum, category) => sum + categoryValues(category)[month],
        0,
      ),
    );

  // Budget Transaction Drafts
  const beginBudgetTransaction = (subcategory: Line) => {
    if (budgetTransactionDrafts[subcategory.id]) return;

    setBudgetTransactionDrafts((current) => ({
      ...current,
      [subcategory.id]: {
        id: `transaction-draft:${Date.now()}`,
        name: '',
        date: `${selectedYear}-01-01`,
        paymentMode: '01',
        monthPaymentModes: new Array(12).fill(''),
        values: zeros(),
      },
    }));

    setExpandedSubcategories((current) => new Set(current).add(subcategory.id));
  };

  const beginEditExistingTransaction = (
    subcategory: Line,
    transaction: TransactionDetail,
  ) => {
    setBudgetTransactionDrafts((current) => ({
      ...current,
      [subcategory.id]: {
        ...transaction,
        paymentMode: transaction.date?.slice(8, 10) || '01',
        monthPaymentModes: transaction.monthPaymentModes
          ? [...transaction.monthPaymentModes]
          : new Array(12).fill(''),
        values: [...transaction.values],
      },
    }));

    setExpandedSubcategories((current) => new Set(current).add(subcategory.id));
  };

  const editBudgetTransactionDraft = (
    subcategory: Line,
    update: Partial<TransactionDetail>,
  ) => {
    setBudgetTransactionDrafts((current) => {
      const draft = current[subcategory.id];
      if (!draft) return current;
      return {
        ...current,
        [subcategory.id]: {
          ...draft,
          ...update,
        },
      };
    });
  };

  const editBudgetTransactionDraftAmount = (
    subcategory: Line,
    month: number,
    input: string,
  ) => {
    setBudgetTransactionDrafts((current) => {
      const draft = current[subcategory.id];
      if (!draft) return current;

      const values = [...draft.values];
      values[month] = Math.max(0, Number(input) || 0);

      return {
        ...current,
        [subcategory.id]: {
          ...draft,
          values,
        },
      };
    });
  };

  const cancelBudgetTransactionDraft = (subcategory: Line) => {
    setBudgetTransactionDrafts((current) => {
      const next = { ...current };
      delete next[subcategory.id];
      return next;
    });
  };

  const commitBudgetTransactionDraft = async (subcategory: Line) => {
    const draft = budgetTransactionDrafts[subcategory.id];

    if (!draft || total(draft.values) <= 0) {
      window.alert('Enter at least one monthly amount greater than zero.');
      return;
    }

    if (mode === 'actual') {
      const parent = (Object.keys(sections) as Section[])
        .flatMap((section) =>
          sections[section].map((category) => ({
            section,
            category,
          })),
        )
        .find(({ category }) =>
          category.subcategories.some((item) => item.id === subcategory.id),
        );

      if (!parent) {
        window.alert('Could not identify the transaction category.');
        return;
      }

      try {
        for (let month = 0; month < 12; month += 1) {
          const amount = Number(draft.values[month]) || 0;
          if (amount <= 0) continue;

          const day = Math.min(
            Number(draft.date.slice(8, 10)) || 1,
            new Date(selectedYear, month + 1, 0).getDate(),
          );

          const date = `${selectedYear}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

          const commonSelect = typeof document !== 'undefined'
            ? (document.getElementById(`common-paymode-${draft.id}`) as HTMLSelectElement | null)
            : null;
          const selectedCommonMode = commonSelect?.value?.trim();
          const pm =
            draft.monthPaymentModes?.[month]?.trim() ||
            selectedCommonMode ||
            draft.paymentMode?.trim() ||
            defaultPaymentMode;
          const isCredit = pm.toLowerCase() === 'credit' || pm.toLowerCase() === 'credit card';
          const assignedCard = isCredit ? (cardService.getActiveCards()[0]?.name || null) : null;

          const txPayload = {
            date,
            type: parent.section,
            category: parent.category.name,
            subcategory: subcategory.name,
            amount,
            paymentMode: pm,
            card: assignedCard,
            description: draft.name.trim() || 'Transaction',
          };

          await api.post('/transactions', txPayload);
          bankAccountService.applyTransactionImpact(txPayload, false, user?.email);
          cardService.applyTransactionImpact(txPayload, false, user?.email);
        }

        cancelBudgetTransactionDraft(subcategory);
        await loadAllData();
        window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
      } catch (error: any) {
        window.alert(
          error.response?.data?.message ||
            'Transaction could not be saved. Make sure the backend is running.',
        );
      }
      return;
    }

    let foundSection: Section = 'expense';
    let foundCategoryName = '';
    for (const sec of ['income', 'savings', 'expense'] as Section[]) {
      for (const cat of sections[sec]) {
        if (cat.subcategories.some((s) => s.id === subcategory.id)) {
          foundSection = sec;
          foundCategoryName = cat.name;
          break;
        }
      }
    }

    const resolvedDate = draft.date || `${selectedYear}-01-01`;
    const resolvedDayStr = String(parseTransactionDate(resolvedDate)?.day || Number(resolvedDate.slice(8, 10)) || 1).padStart(2, '0');
    const nextTransaction: TransactionDetail = {
      ...draft,
      name: draft.name.trim() || 'Transaction',
      date: resolvedDate,
      type: foundSection,
      category: foundCategoryName,
      subcategory: subcategory.name,
      paymentMode: mode === 'budget' ? resolvedDayStr : draft.paymentMode,
      monthPaymentModes: mode === 'budget' ? new Array(12).fill(resolvedDayStr) : draft.monthPaymentModes,
    };

    const cleanKey = subcategory.id.startsWith('sub:') ? subcategory.id : `sub:${subcategory.id}`;
    const bareKey = subcategory.id.startsWith('sub:')
      ? subcategory.id.replace('sub:', '')
      : subcategory.id;
    const existingList =
      budgetTransactions[subcategory.id] ||
      budgetTransactions[cleanKey] ||
      budgetTransactions[bareKey] ||
      [];
    const existingIndex = existingList.findIndex(
      (transaction) => transaction.id === draft.id,
    );

    let nextList: TransactionDetail[];
    if (existingIndex >= 0) {
      nextList = [...existingList];
      nextList[existingIndex] = nextTransaction;
    } else {
      nextList = [...existingList, nextTransaction];
    }

    const next = {
      ...budgetTransactions,
      [subcategory.id]: nextList,
      [cleanKey]: nextList,
      [bareKey]: nextList,
    };

    setBudgetTransactions(next);
    localStorage.setItem(
      getUserStorageKey(`fintrack-budget-transactions-${selectedYear}`, user?.email),
      JSON.stringify(next),
    );
    budgetService.syncLocalBudgetEntry(
      selectedYear,
      cleanKey,
      [subcategory.id, bareKey],
      nextList,
      user?.email,
    );
    window.dispatchEvent(
      new CustomEvent('fintrack-budget-transactions-changed', {
        detail: { year: selectedYear, source: 'local-tx' },
      }),
    );
    window.dispatchEvent(
      new CustomEvent('fintrack-budget-changed', {
        detail: { year: selectedYear, source: 'local-tx' },
      }),
    );

    // Sync to backend database
    api.post('/budgets', {
      year: selectedYear,
      categoryKey: cleanKey,
      monthlyAmounts: nextList
    }).catch(err => console.debug('Sync budget line item notice:', err?.message));

    cancelBudgetTransactionDraft(subcategory);
  };

  const handleBudgetTransactionDraftKeyDown = (
    event: React.KeyboardEvent,
    subcategory: Line,
  ) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void commitBudgetTransactionDraft(subcategory);
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      cancelBudgetTransactionDraft(subcategory);
    }
  };

  const removeBudgetTransaction = (
    subcategory: Line,
    transactionId: string,
  ) => {
    const targetKey = `btx-${transactionId}`;
    if (pendingDeleteKeys.has(targetKey)) return;

    const resolvedKey = Object.keys(budgetTransactions).find(
      (k) =>
        k === subcategory.id ||
        k === `sub:${subcategory.id}` ||
        k === `sub-${subcategory.id}` ||
        (subcategory.name && k.toLowerCase() === subcategory.name.toLowerCase()) ||
        (subcategory.name && k.toLowerCase().endsWith(':' + subcategory.name.toLowerCase()))
    ) || subcategory.id;

    const currentList = budgetTransactions[resolvedKey] || budgetTransactions[subcategory.id] || getLineBudgetTxs(subcategory) || [];
    const txObj = currentList.find((t) => String(t.id) === String(transactionId));
    if (!txObj) return;

    setPendingDeletions((current) => [
      ...current,
      {
        id: `btx-${transactionId}-${Date.now()}`,
        targetKey,
        name: `Planned transaction "${txObj.name}"`,
        secondsLeft: 5,
        executeDelete: () => {
          setBudgetTransactions((curr) => {
            const cleanKey = subcategory.id.startsWith('sub:') ? subcategory.id : `sub:${subcategory.id}`;
            const bareKey = subcategory.id.startsWith('sub:')
              ? subcategory.id.replace('sub:', '')
              : subcategory.id;
            const listToFilter = curr[resolvedKey] || curr[subcategory.id] || curr[cleanKey] || curr[bareKey] || [];
            const nextList = listToFilter.filter((t) => String(t.id) !== String(transactionId));
            const next = {
              ...curr,
              [resolvedKey]: nextList,
              [subcategory.id]: nextList,
              [cleanKey]: nextList,
              [bareKey]: nextList,
            };
            localStorage.setItem(
              getUserStorageKey(`fintrack-budget-transactions-${selectedYear}`, user?.email),
              JSON.stringify(next),
            );
            budgetService.syncLocalBudgetEntry(
              selectedYear,
              cleanKey,
              [resolvedKey, subcategory.id, bareKey],
              nextList,
              user?.email,
            );
            window.dispatchEvent(
              new CustomEvent('fintrack-budget-transactions-changed', {
                detail: { year: selectedYear, source: 'local-tx' },
              }),
            );
            window.dispatchEvent(
              new CustomEvent('fintrack-budget-changed', {
                detail: { year: selectedYear, source: 'local-tx' },
              }),
            );

            // Sync deletion to MySQL database immediately
            api.post('/budgets', {
              year: selectedYear,
              categoryKey: cleanKey,
              monthlyAmounts: nextList
            }).catch(err => console.debug('Sync budget line item delete notice:', err?.message));

            return next;
          });
        },
      },
    ]);
  };

  const handleOpenEditBudgetPlan = (item: any) => {
    if (!mobileDrilldown) return;
    const mIdx: number = mobileDrilldown.monthIdx !== null
      ? mobileDrilldown.monthIdx
      : (typeof mobileSelectedMonth === 'number' ? mobileSelectedMonth : new Date().getMonth());
    const raw = item.raw;
    if (raw?.isDirect) {
      setEditingBudgetPlan({
        subcategory: mobileDrilldown.subcategory,
        category: mobileDrilldown.category,
        section: mobileDrilldown.section,
        isDirect: true,
        monthIdx: raw.month != null ? Number(raw.month) : mIdx,
        name: item.description || `${mobileDrilldown.subcategory.name} Budget`,
        amount: item.amount != null ? String(item.amount) : '0',
        day: item.day || '01',
        paymentMode: item.paymentMode && item.paymentMode !== 'Planned Allocation' ? item.paymentMode : defaultPaymentMode
      });
    } else {
      const tx = raw as TransactionDetail;
      const dayVal = tx?.monthPaymentModes?.[mIdx] || tx?.paymentMode || item.day || '01';
      const amtVal = tx?.values?.[mIdx] != null ? tx.values[mIdx] : item.amount;
      setEditingBudgetPlan({
        subcategory: mobileDrilldown.subcategory,
        category: mobileDrilldown.category,
        section: mobileDrilldown.section,
        transaction: tx,
        isDirect: false,
        monthIdx: mIdx,
        name: tx?.name || item.description || mobileDrilldown.subcategory.name,
        amount: amtVal != null ? String(amtVal) : '0',
        day: dayVal,
        paymentMode: tx?.paymentMode && tx.paymentMode.length > 2 ? tx.paymentMode : defaultPaymentMode
      });
    }
  };

  const handleOpenAddBudgetPlan = () => {
    if (!mobileDrilldown) return;
    const mIdx: number = mobileDrilldown.monthIdx !== null
      ? mobileDrilldown.monthIdx
      : (typeof mobileSelectedMonth === 'number' ? mobileSelectedMonth : new Date().getMonth());
    setEditingBudgetPlan({
      subcategory: mobileDrilldown.subcategory,
      category: mobileDrilldown.category,
      section: mobileDrilldown.section,
      monthIdx: mIdx,
      name: '',
      amount: '',
      day: '01',
      paymentMode: defaultPaymentMode
    });
  };

  const handleSaveBudgetPlan = (plan: EditingBudgetPlan) => {
    if (!plan) return;
    const numAmt = Math.max(0, Number(plan.amount) || 0);
    const cleanName = plan.name.trim() || plan.subcategory.name;
    const subcatId = plan.subcategory.id;

    const resolvedKey = Object.keys(budgetTransactions).find(
      (k) =>
        k === subcatId ||
        k === `sub:${subcatId}` ||
        k === `sub-${subcatId}` ||
        (plan.subcategory.name && k.toLowerCase() === plan.subcategory.name.toLowerCase()) ||
        (plan.subcategory.name && k.toLowerCase().endsWith(':' + plan.subcategory.name.toLowerCase()))
    ) || (subcatId.startsWith('sub:') ? subcatId : `sub:${subcatId}`);

    let existingList = [...(budgetTransactions[resolvedKey] || budgetTransactions[subcatId] || getLineBudgetTxs(plan.subcategory) || [])];

    if (plan.transaction && plan.transaction.id) {
      const txIdx = existingList.findIndex(t => String(t.id) === String(plan.transaction?.id));
      if (txIdx >= 0) {
        const updatedVals = [...existingList[txIdx].values];
        updatedVals[plan.monthIdx] = numAmt;
        const updatedModes = existingList[txIdx].monthPaymentModes ? [...existingList[txIdx].monthPaymentModes] : new Array(12).fill('');
        updatedModes[plan.monthIdx] = String(plan.day).padStart(2, '0');

        existingList[txIdx] = {
          ...existingList[txIdx],
          name: cleanName,
          paymentMode: plan.paymentMode,
          values: updatedVals,
          monthPaymentModes: updatedModes
        };
      } else {
        const vals = new Array(12).fill(0);
        vals[plan.monthIdx] = numAmt;
        const modes = new Array(12).fill('');
        modes[plan.monthIdx] = String(plan.day).padStart(2, '0');
        existingList.push({
          id: plan.transaction.id,
          name: cleanName,
          date: `${selectedYear}-${String(plan.monthIdx + 1).padStart(2, '0')}-${String(plan.day).padStart(2, '0')}`,
          type: plan.section,
          category: plan.category.name,
          subcategory: plan.subcategory.name,
          paymentMode: plan.paymentMode,
          monthPaymentModes: modes,
          values: vals
        });
      }
    } else if (plan.isDirect) {
      const vals = new Array(12).fill(0);
      const currentLeaf = leafValues(plan.subcategory);
      for (let m = 0; m < 12; m++) {
        vals[m] = currentLeaf[m] || 0;
      }
      vals[plan.monthIdx] = numAmt;
      const modes = new Array(12).fill('');
      modes[plan.monthIdx] = String(plan.day).padStart(2, '0');

      existingList.push({
        id: `btx-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        name: cleanName,
        date: `${selectedYear}-${String(plan.monthIdx + 1).padStart(2, '0')}-${String(plan.day).padStart(2, '0')}`,
        type: plan.section,
        category: plan.category.name,
        subcategory: plan.subcategory.name,
        paymentMode: plan.paymentMode,
        monthPaymentModes: modes,
        values: vals
      });
    } else {
      const vals = new Array(12).fill(0);
      vals[plan.monthIdx] = numAmt;
      const modes = new Array(12).fill('');
      modes[plan.monthIdx] = String(plan.day).padStart(2, '0');

      existingList.push({
        id: `btx-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        name: cleanName,
        date: `${selectedYear}-${String(plan.monthIdx + 1).padStart(2, '0')}-${String(plan.day).padStart(2, '0')}`,
        type: plan.section,
        category: plan.category.name,
        subcategory: plan.subcategory.name,
        paymentMode: plan.paymentMode,
        monthPaymentModes: modes,
        values: vals
      });
    }

    const cleanKey = subcatId.startsWith('sub:') ? subcatId : `sub:${subcatId}`;
    const bareKey = subcatId.startsWith('sub:') ? subcatId.replace('sub:', '') : subcatId;
    const nextTransactions = {
      ...budgetTransactions,
      [resolvedKey]: existingList,
      [subcatId]: existingList,
      [cleanKey]: existingList,
      [bareKey]: existingList,
    };

    setBudgetTransactions(nextTransactions);
    localStorage.setItem(
      getUserStorageKey(`fintrack-budget-transactions-${selectedYear}`, user?.email),
      JSON.stringify(nextTransactions)
    );
    budgetService.syncLocalBudgetEntry(
      selectedYear,
      cleanKey,
      [resolvedKey, subcatId, bareKey],
      existingList,
      user?.email,
    );

    api.post('/budgets', {
      year: selectedYear,
      categoryKey: cleanKey,
      monthlyAmounts: existingList
    }).catch(err => console.debug('Sync budget line item notice:', err?.message));

    window.dispatchEvent(
      new CustomEvent('fintrack-budget-transactions-changed', {
        detail: { year: selectedYear, source: 'local-tx' },
      }),
    );
    window.dispatchEvent(
      new CustomEvent('fintrack-budget-changed', {
        detail: { year: selectedYear, source: 'local-tx' },
      }),
    );
    setEditingBudgetPlan(null);
  };

  const handleDeleteBudgetPlan = (item: any) => {
    if (!mobileDrilldown) return;
    const raw = item.raw;
    if (raw?.isDirect) {
      const targetKey = `plan-direct-${raw.subcategory.id}-${raw.month}`;
      if (pendingDeleteKeys.has(targetKey)) return;

      const subcat = raw.subcategory;
      const mIdx = raw.month;
      const subcatKey = Object.keys(budgetValues).find(
        (k) =>
          k === subcat.id ||
          k === `sub:${subcat.id}` ||
          k === `sub-${subcat.id}` ||
          (subcat.name && k.toLowerCase() === subcat.name.toLowerCase())
      ) || subcat.id;

      setPendingDeletions((current) => [
        ...current,
        {
          id: `plan-direct-${subcat.id}-${mIdx}-${Date.now()}`,
          targetKey,
          name: `Planned budget for ${MONTHS[mIdx]}`,
          secondsLeft: 5,
          executeDelete: () => {
            setBudgetValues((curr) => {
              const currentVals = curr[subcatKey] ? [...curr[subcatKey]] : (curr[subcat.id] ? [...curr[subcat.id]] : new Array(12).fill(0));
              currentVals[mIdx] = 0;
              const next = { ...curr, [subcatKey]: currentVals, [subcat.id]: currentVals };
              budgetService.saveBudgetMap(selectedYear, next, user?.email);
              window.dispatchEvent(new CustomEvent('fintrack-budget-changed', { detail: { budgetMap: next } }));

              const cleanKey = subcat.id.startsWith('sub:') ? subcat.id : `sub:${subcat.id}`;
              api.post('/budgets', {
                year: selectedYear,
                categoryKey: cleanKey,
                monthlyAmounts: currentVals
              }).catch(err => console.debug('Sync direct budget delete notice:', err?.message));

              return next;
            });
          }
        }
      ]);
      return;
    }

    if (raw?.id) {
      removeBudgetTransaction(mobileDrilldown.subcategory, String(raw.id));
    }
  };

  const drawBudgetTransactionDraft = (
    subcategory: Line,
    draft: TransactionDetail,
    section: Section = 'savings',
  ) => {
    const dayValue =
      draft.paymentMode !== undefined
        ? draft.paymentMode
        : draft.date?.slice(8, 10) || '01';

    const monthModes = draft.monthPaymentModes || new Array(12).fill('');
    const commonModeValue = monthModes.find((m) => Boolean(m && m.trim())) || defaultPaymentMode;

    const getMonthModeLabel = (pm: string) => {
      if (!pm) return paymentModeOptions.find((p) => p.value === defaultPaymentMode)?.label || 'UPI';
      return paymentModeOptions.find((p) => p.value === pm)?.label || pm;
    };

    return (
      <React.Fragment key={`${draft.id}:draft`}>
        <tr className={`budget-transaction-row budget-transaction-edit-row budget-transaction-row-${section}`}>
          <td className="sticky-col budget-transaction-label budget-transaction-edit-label">
            <input
              className="budget-transaction-day-input"
              type="text"
              value={dayValue}
              onChange={(event) => {
                const raw = event.target.value.replace(/\D/g, '').slice(0, 2);
                const num = raw ? Math.min(31, Math.max(1, Number(raw))) : '';
                const padded = num ? String(num).padStart(2, '0') : '';
                const newDate = `${selectedYear}-01-${padded || '01'}`;
                editBudgetTransactionDraft(subcategory, {
                  paymentMode: raw,
                  date: newDate,
                });
              }}
              onKeyDown={(event) => handleBudgetTransactionDraftKeyDown(event, subcategory)}
              placeholder="Day"
              aria-label="Day"
              maxLength={2}
              autoFocus
            />

            <input
              className="budget-transaction-description-input"
              type="text"
              value={draft.name}
              onChange={(event) =>
                editBudgetTransactionDraft(subcategory, { name: event.target.value })
              }
              onKeyDown={(event) => handleBudgetTransactionDraftKeyDown(event, subcategory)}
              placeholder="Description"
              aria-label="Transaction description"
            />

            {mode === 'budget' && (
              <button
                type="button"
                className="budget-set-all-btn"
                title="Apply entered amount to all 12 months"
                disabled={!draft.values.some((v) => Number(v) > 0)}
                onClick={() => {
                  const firstAmt = Number(draft.values.find((v) => Number(v) > 0)) || 0;
                  if (firstAmt <= 0) return;
                  editBudgetTransactionDraft(subcategory, {
                    values: new Array(12).fill(firstAmt),
                  });
                }}
              >
                Set All
              </button>
            )}
          </td>

          {MONTHS.map((_, month) => (
            <td key={month} className="budget-transaction-amount-cell">
              <input
                className="budget-transaction-amount-input"
                aria-label={`${subcategory.name} ${MONTHS[month]} ${
                  mode === 'actual' ? 'actual transaction' : 'estimate amount'
                }`}
                value={draft.values[month] || ''}
                onChange={(event) =>
                  editBudgetTransactionDraftAmount(subcategory, month, event.target.value)
                }
                onKeyDown={(event) => handleBudgetTransactionDraftKeyDown(event, subcategory)}
                placeholder={activeCurSym || currencyService.getActiveCurrencyConfig().symbol}
                inputMode="decimal"
              />
            </td>
          ))}

          <td
            className="col-year-total budget-transaction-actions-cell"
            rowSpan={mode === 'actual' ? 2 : 1}
            style={{ textAlign: 'center', verticalAlign: 'middle' }}
          >
            <div
              className="budget-transaction-actions-inner"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                height: '100%',
                width: '100%',
                margin: '0 auto',
              }}
            >
              <button
                type="button"
                className="budget-inline-save"
                onClick={() => void commitBudgetTransactionDraft(subcategory)}
                disabled={total(draft.values) <= 0}
              >
                Add
              </button>

              <button
                type="button"
                className="budget-inline-cancel"
                onClick={() => cancelBudgetTransactionDraft(subcategory)}
                aria-label="Cancel transaction"
              >
                ×
              </button>
            </div>
          </td>
        </tr>

        {mode === 'actual' && (
          <tr className={`budget-transaction-row budget-transaction-paymode-row budget-transaction-row-${section}`}>
            <td className="sticky-col budget-transaction-label budget-transaction-paymode-label">
              <button
                type="button"
                className="budget-set-all-btn"
                title="Apply selected payment mode to all 12 months"
                onClick={() => {
                  const commonSelect = document.getElementById(
                    `common-paymode-${draft.id}`,
                  ) as HTMLSelectElement | null;
                  const commonValue = commonSelect?.value || commonModeValue || defaultPaymentMode;
                  editBudgetTransactionDraft(subcategory, {
                    monthPaymentModes: new Array(12).fill(commonValue),
                  });
                }}
              >
                Set All
              </button>
              <select
                id={`common-paymode-${draft.id}`}
                className="budget-paymode-select budget-paymode-common"
                value={commonModeValue}
                onChange={(event) => {
                  const val = event.target.value;
                  editBudgetTransactionDraft(subcategory, {
                    monthPaymentModes: new Array(12).fill(val),
                  });
                }}
              >
                {paymentModeOptions.map((pm) => (
                  <option key={pm.value} value={pm.value}>
                    {pm.label}
                  </option>
                ))}
              </select>
            </td>

            {MONTHS.map((_, month) => (
              <td key={month} className="budget-transaction-paymode-cell">
                <select
                  className="budget-paymode-select"
                  value={monthModes[month] || commonModeValue}
                  onChange={(event) => {
                    const updated = [...monthModes];
                    for (let i = 0; i < 12; i++) {
                      if (!updated[i]) updated[i] = commonModeValue;
                    }
                    updated[month] = event.target.value;
                    editBudgetTransactionDraft(subcategory, {
                      monthPaymentModes: updated,
                    });
                  }}
                  title={`${MONTHS[month]} payment mode: ${getMonthModeLabel(monthModes[month] || commonModeValue)}`}
                >
                  {paymentModeOptions.map((pm) => (
                    <option key={pm.value} value={pm.value}>
                      {pm.label}
                    </option>
                  ))}
                </select>
              </td>
            ))}
          </tr>
        )}
      </React.Fragment>
    );
  };

  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
        // Clear drafts for all subcategories belonging to this category
        setBudgetTransactionDrafts((drafts) => {
          const updated = { ...drafts };
          let changed = false;
          Object.keys(updated).forEach((subId) => {
            if (subId.startsWith(id + ':') || subId.includes(id)) {
              delete updated[subId];
              changed = true;
            }
          });
          return changed ? updated : drafts;
        });
      } else {
        next.add(id);
      }
      return next;
    });

  const toggleSubcategory = (id: string) =>
    setExpandedSubcategories((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
        // Automatically remove un-added transaction draft when subcategory is closed
        setBudgetTransactionDrafts((drafts) => {
          if (!drafts[id]) return drafts;
          const updated = { ...drafts };
          delete updated[id];
          return updated;
        });
      } else {
        next.add(id);
      }
      return next;
    });

  const removeCategory = (section: Section, categoryId: string) => {
    const targetKey = `cat-${categoryId}`;
    if (pendingDeleteKeys.has(targetKey)) return;

    const catObj = sections[section].find((c) => c.id === categoryId);
    if (!catObj) return;

    setPendingDeletions((current) => [
      ...current,
      {
        id: `cat-${categoryId}-${Date.now()}`,
        targetKey,
        name: `Category "${catObj.name}"`,
        secondsLeft: 5,
        executeDelete: async () => {
          // 1. Persist to deleted categories so it never returns on refresh
          addDeletedCategory(user?.email, [catObj.name, `${section}:${catObj.name}`, categoryId]);

          // 2. Call backend delete API
          try {
            if (catObj.categoryId) {
              await api.delete(`/categories/${catObj.categoryId}`).catch(() => {});
            }
            await api.delete('/categories', { params: { type: section, name: catObj.name } }).catch(() => {});
          } catch {}

          // 3. Clean up stored budget values & planned transactions for this category
          budgetService.deleteBudgetCategory(selectedYear, categoryId, user?.email).catch(() => {});
          budgetService.deleteBudgetCategory(selectedYear, catObj.name, user?.email).catch(() => {});
          catObj.subcategories.forEach(s => {
            const cleanSubKey = s.id.startsWith('sub:') ? s.id : `sub:${s.id}`;
            budgetService.deleteBudgetCategory(selectedYear, s.id, user?.email).catch(() => {});
            if (cleanSubKey !== s.id) {
              budgetService.deleteBudgetCategory(selectedYear, cleanSubKey, user?.email).catch(() => {});
            }
          });
          try {
            const budgetKey = getUserStorageKey(`fintrack-budget-${selectedYear}`, user?.email);
            const storedB = localStorage.getItem(budgetKey);
            if (storedB) {
              const bMap = JSON.parse(storedB);
              delete bMap[categoryId];
              delete bMap[catObj.name];
              delete bMap[`${section}:${catObj.name}`];
              catObj.subcategories.forEach(s => {
                delete bMap[s.id];
                delete bMap[s.name];
              });
              localStorage.setItem(budgetKey, JSON.stringify(bMap));
              setBudgetValues(bMap);
            }

            const txKey = getUserStorageKey(`fintrack-budget-transactions-${selectedYear}`, user?.email);
            const storedTx = localStorage.getItem(txKey);
            if (storedTx) {
              const txMap = JSON.parse(storedTx);
              delete txMap[categoryId];
              catObj.subcategories.forEach(s => {
                delete txMap[s.id];
              });
              localStorage.setItem(txKey, JSON.stringify(txMap));
              setBudgetTransactions(txMap);
            }
          } catch {}

          // 4. Update memory state
          setSections((current) => ({
            ...current,
            [section]: current[section].filter((c) => c.id !== categoryId && c.name !== catObj.name),
          }));
        },
      },
    ]);
  };

  const removeSubcategory = (
    section: Section,
    categoryId: string,
    subcategoryId: string,
  ) => {
    const targetKey = `sub-${subcategoryId}`;
    if (pendingDeleteKeys.has(targetKey)) return;

    const category = sections[section].find((c) => c.id === categoryId);
    if (!category) return;
    const subObj = category.subcategories.find((s) => s.id === subcategoryId);
    if (!subObj) return;

    setPendingDeletions((current) => [
      ...current,
      {
        id: `sub-${subcategoryId}-${Date.now()}`,
        targetKey,
        name: `Subcategory "${subObj.name}"`,
        secondsLeft: 5,
        executeDelete: async () => {
          // 1. Delete from backend MySQL if it has a database ID
          const rawSubId = subcategoryId.replace(/^sub:?/, '');
          if (!isNaN(Number(rawSubId)) && Number(rawSubId) > 0) {
            try {
              await api.delete(`/subcategories/${rawSubId}`).catch(() => {});
            } catch {}
          }

          // 2. Clear out any associated budget for this subcategory from MySQL database
          const cleanKey = subcategoryId.startsWith('sub:') ? subcategoryId : `sub:${subcategoryId}`;
          budgetService.deleteBudgetCategory(selectedYear, cleanKey, user?.email).catch(() => {});

          // 3. Clear from local state
          setBudgetTransactions((curr) => {
            const next = { ...curr };
            delete next[subcategoryId];
            delete next[cleanKey];
            delete next[subObj.name];
            return next;
          });

          // 4. Update memory sections
          setSections((current) => ({
            ...current,
            [section]: current[section].map((cat) =>
              cat.id === categoryId
                ? {
                    ...cat,
                    subcategories: cat.subcategories.filter((s) => s.id !== subcategoryId),
                  }
                : cat,
            ),
          }));
        },
      },
    ]);
  };

  const openAddCategoryModal = (
    section: Section = 'expense',
    mode: 'category' | 'subcategory' = 'category',
    categoryName: string = '',
  ) => {
    setCategoryModalInitialMode(mode);
    setCategoryModalInitialSection(section);
    setCategoryModalInitialCategoryName(categoryName);
    setIsCategoryModalOpen(true);
  };

  const handleOpenEditCategory = (section: Section, category: Category) => {
    setEditingCategoryTarget({
      type: 'category',
      section,
      categoryId: category.id,
      currentName: category.name,
    });
    setIsEditCategoryModalOpen(true);
  };

  const handleOpenEditSubcategory = (section: Section, category: Category, subcategory: Line) => {
    setEditingCategoryTarget({
      type: 'subcategory',
      section,
      categoryId: category.id,
      subcategoryId: subcategory.id,
      currentName: subcategory.name,
      parentCategoryName: category.name,
    });
    setIsEditCategoryModalOpen(true);
  };

  const handleSaveCategoryRename = async (target: EditCategoryTarget, newName: string) => {
    const oldName = target.currentName.trim();
    const cleanNewName = newName.trim();
    if (!cleanNewName || oldName.toLowerCase() === cleanNewName.toLowerCase()) {
      return;
    }

    if (target.type === 'category') {
      const section = target.section;
      const catObj = sections[section]?.find((c) => c.id === target.categoryId || c.name === oldName);

      // 1. Update memory state immediately
      setSections((curr) => ({
        ...curr,
        [section]: curr[section].map((c) =>
          c.id === target.categoryId || c.name === oldName
            ? { ...c, name: cleanNewName }
            : c
        ),
      }));

      // 2. Persist rename mapping locally
      const catMap = getRenamedCategoryMap(user?.email);
      catMap[`${section}:${oldName.toLowerCase()}`] = cleanNewName;
      catMap[oldName.toLowerCase()] = cleanNewName;
      setRenamedCategoryMap(user?.email, catMap);

      // 3. Mark old default category as deleted so it does not resurrect, and unmark new name
      addDeletedCategory(user?.email, [oldName, `${section}:${oldName}`]);
      unmarkDeletedCategory(user?.email, cleanNewName);

      // 4. Update budget values map
      try {
        const budgetMap = budgetService.getBudgetMap(selectedYear, user?.email);
        let budgetChanged = false;
        if (budgetMap[oldName]) {
          budgetMap[cleanNewName] = budgetMap[oldName];
          delete budgetMap[oldName];
          budgetChanged = true;
        }
        if (budgetMap[`${section}:${oldName}`]) {
          budgetMap[`${section}:${cleanNewName}`] = budgetMap[`${section}:${oldName}`];
          delete budgetMap[`${section}:${oldName}`];
          budgetChanged = true;
        }
        if (budgetChanged) {
          budgetService.saveBudgetMap(selectedYear, budgetMap, user?.email);
          setBudgetValues(budgetMap);
        }
      } catch {}

      // 5. Update planned transactions for this category
      try {
        const txKey = getUserStorageKey(`fintrack-budget-transactions-${selectedYear}`, user?.email);
        const storedTx = localStorage.getItem(txKey);
        if (storedTx) {
          const txMap = JSON.parse(storedTx);
          let txChanged = false;
          Object.keys(txMap).forEach((k) => {
            if (Array.isArray(txMap[k])) {
              txMap[k].forEach((t: any) => {
                if (t.category === oldName) {
                  t.category = cleanNewName;
                  txChanged = true;
                }
              });
            }
          });
          if (txChanged) {
            localStorage.setItem(txKey, JSON.stringify(txMap));
            setBudgetTransactions(txMap);
          }
        }
      } catch {}

      // 6. Update rawTransactions (actual transactions) in memory
      setRawTransactions((curr) =>
        curr.map((t) =>
          t.category === oldName && (t.type === section || !t.type)
            ? { ...t, category: cleanNewName }
            : t
        )
      );

      // 7. Backend sync (resilient to offline / un-restarted backend)
      try {
        if (catObj?.categoryId) {
          await api.put(`/categories/${catObj.categoryId}`, { name: cleanNewName }).catch(() => {});
        }
        await api.put('/categories', { oldName, newName: cleanNewName, type: section }).catch(() => {});
        if (!catObj?.categoryId) {
          await api.post('/categories', { name: cleanNewName, type: section }).catch(() => {});
        }
      } catch {}

      // 8. Global notification
      window.dispatchEvent(new CustomEvent('fintrack-category-updated', { detail: { oldName, newName: cleanNewName, section } }));
      window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
    } else {
      // Subcategory rename
      const section = target.section;
      const categoryId = target.categoryId;
      const subcategoryId = target.subcategoryId!;
      const parentName = target.parentCategoryName || '';

      // 1. Update memory state immediately
      setSections((curr) => ({
        ...curr,
        [section]: curr[section].map((cat) =>
          cat.id === categoryId
            ? {
                ...cat,
                subcategories: cat.subcategories.map((sub) =>
                  sub.id === subcategoryId || sub.name === oldName
                    ? { ...sub, name: cleanNewName }
                    : sub
                ),
              }
            : cat
        ),
      }));

      // 2. Persist rename mapping locally
      const subMap = getRenamedSubcategoryMap(user?.email);
      if (parentName) {
        subMap[`${parentName.toLowerCase()}:${oldName.toLowerCase()}`] = cleanNewName;
      }
      subMap[oldName.toLowerCase()] = cleanNewName;
      setRenamedSubcategoryMap(user?.email, subMap);

      // 3. Update budget values map
      try {
        const budgetMap = budgetService.getBudgetMap(selectedYear, user?.email);
        let bChanged = false;
        if (budgetMap[oldName]) {
          budgetMap[cleanNewName] = budgetMap[oldName];
          delete budgetMap[oldName];
          bChanged = true;
        }
        if (budgetMap[`sub:${oldName}`]) {
          budgetMap[`sub:${cleanNewName}`] = budgetMap[`sub:${oldName}`];
          delete budgetMap[`sub:${oldName}`];
          bChanged = true;
        }
        if (bChanged) {
          budgetService.saveBudgetMap(selectedYear, budgetMap, user?.email);
          setBudgetValues(budgetMap);
        }
      } catch {}

      // 4. Update planned transactions
      setBudgetTransactions((curr) => {
        const next = { ...curr };
        let txChanged = false;
        if (next[subcategoryId]) {
          next[subcategoryId] = next[subcategoryId].map((t) => ({ ...t, subcategory: cleanNewName }));
          txChanged = true;
        }
        if (oldName !== subcategoryId && next[oldName]) {
          next[cleanNewName] = next[oldName].map((t) => ({ ...t, subcategory: cleanNewName }));
          delete next[oldName];
          txChanged = true;
        }
        if (txChanged) {
          localStorage.setItem(
            getUserStorageKey(`fintrack-budget-transactions-${selectedYear}`, user?.email),
            JSON.stringify(next)
          );
        }
        return next;
      });

      // 5. Update rawTransactions (actual transactions)
      setRawTransactions((curr) =>
        curr.map((t) =>
          t.subcategory === oldName && (!parentName || t.category === parentName)
            ? { ...t, subcategory: cleanNewName }
            : t
        )
      );

      // 6. Backend sync
      try {
        const rawSubId = subcategoryId.replace(/^sub:?/, '');
        if (!isNaN(Number(rawSubId)) && Number(rawSubId) > 0) {
          await api.put(`/subcategories/${rawSubId}`, { name: cleanNewName }).catch(() => {});
        } else {
          const parentCat = sections[section]?.find((c) => c.id === categoryId);
          if (parentCat?.categoryId) {
            await api.post('/subcategories', { categoryId: parentCat.categoryId, name: cleanNewName }).catch(() => {});
          }
        }
      } catch {}

      // 7. Global notification
      window.dispatchEvent(new CustomEvent('fintrack-category-updated', { detail: { oldName, newName: cleanNewName, section } }));
      window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
    }
  };

  const handleStartAddCategory = (section: Section) => {
    setActiveAddCategorySection(section);
    setCategoryInputName('');
    setCategoryInlineError(null);
    setActiveAddSubcategoryId(null);
    setSectionOpen((cur) => ({ ...cur, [section]: true }));
    setTimeout(() => {
      categoryInputRef.current?.focus();
    }, 50);
  };

  const handleCancelAddCategory = () => {
    setActiveAddCategorySection(null);
    setCategoryInputName('');
    setCategoryInlineError(null);
  };

  const handleConfirmAddCategory = async (section: Section) => {
    const name = categoryInputName.trim();
    if (!name) {
      setCategoryInlineError('Category name cannot be empty');
      return;
    }

    setIsCategorySubmitting(true);
    setCategoryInlineError(null);
    try {
      unmarkDeletedCategory(user?.email, name);
      await api.post('/categories', {
        name,
        type: section,
      });
      await loadAllData();
      await categoryService.fetchCategoriesFromDb(user?.email).catch(() => {});
      window.dispatchEvent(new CustomEvent('fintrack-categories-changed'));
      setActiveAddCategorySection(null);
      setCategoryInputName('');
    } catch (error: any) {
      setCategoryInlineError(
        error.response?.data?.message || 'Category could not be saved. It may already exist.',
      );
    } finally {
      setIsCategorySubmitting(false);
    }
  };

  const handleStartAddSubcategory = (category: Category) => {
    setActiveAddSubcategoryId(category.id);
    setSubcategoryInputName('');
    setSubcategoryInlineError(null);
    setActiveAddCategorySection(null);
    setExpanded((cur) => new Set(cur).add(category.id));
    setTimeout(() => {
      subcategoryInputRef.current?.focus();
    }, 50);
  };

  const handleCancelAddSubcategory = () => {
    setActiveAddSubcategoryId(null);
    setSubcategoryInputName('');
    setSubcategoryInlineError(null);
  };

  const handleConfirmAddSubcategory = async (section: Section, category: Category) => {
    const name = subcategoryInputName.trim();
    if (!name) {
      setSubcategoryInlineError('Subcategory name cannot be empty');
      return;
    }

    setIsSubcategorySubmitting(true);
    setSubcategoryInlineError(null);
    try {
      let categoryId = category.categoryId;

      if (!categoryId) {
        try {
          const result = await api.post('/categories', {
            name: category.name,
            type: section,
          });
          categoryId = result.data.data.id;
        } catch (error: any) {
          if (error.response?.status !== 409) throw error;
          const existing = await api.get('/categories', {
            params: { type: section },
          });
          categoryId = existing.data?.data?.find(
            (item: ApiCategory) => item.name === category.name,
          )?.id;
          if (!categoryId) throw error;
        }
      }

      await api.post('/subcategories', {
        categoryId,
        name,
      });

      await loadAllData();
      await categoryService.fetchCategoriesFromDb(user?.email).catch(() => {});
      window.dispatchEvent(new CustomEvent('fintrack-categories-changed'));
      setExpanded((current) => new Set(current).add(category.id));
      setActiveAddSubcategoryId(null);
      setSubcategoryInputName('');
    } catch (error: any) {
      setSubcategoryInlineError(
        error.response?.data?.message ||
          'Subcategory could not be saved. Make sure the backend is running.',
      );
    } finally {
      setIsSubcategorySubmitting(false);
    }
  };

  const drawSection = (
    section: Section,
    title: string,
    icon: React.ReactNode,
  ) => {
    const totals = sectionTotals(section);
    const open = sectionOpen[section];

    return (
      <React.Fragment key={section}>
        <tr
          className={`budget-section-row budget-section-${section}`}
          onClick={() =>
            setSectionOpen((current) => ({
              ...current,
              [section]: !current[section],
            }))
          }
        >
          <td className="sticky-col budget-section-label">
            {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            {icon}
            <span>{title}</span>
          </td>

          {MONTHS.map((_, month) => (
            <td key={month}>{cell(totals[month])}</td>
          ))}

          <td className="col-year-total">{currency(total(totals))}</td>
        </tr>

        {open &&
          sections[section].map((category) => {
            const isOpen = expanded.has(category.id);
            const values = categoryValues(category);

            const isCategoryPending = pendingDeleteKeys.has(`cat-${category.id}`);
            const pendingCatItem = isCategoryPending
              ? pendingDeletions.find((p) => p.targetKey === `cat-${category.id}`)
              : null;

            return (
              <React.Fragment key={category.id}>
                <tr
                  className={`budget-category-row budget-category-row-${section}`}
                  onClick={isCategoryPending ? undefined : () => toggle(category.id)}
                  style={isCategoryPending ? { opacity: 0.5, filter: 'grayscale(0.6)', cursor: 'not-allowed' } : undefined}
                >
                  <td className="sticky-col budget-category-label">
                    {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                    <span>{category.name}</span>

                    <div className="budget-row-actions">
                      <button
                        className="budget-edit-button"
                        type="button"
                        disabled={isCategoryPending}
                        title={`Edit category ${category.name}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (!isCategoryPending) {
                            handleOpenEditCategory(section, category);
                          }
                        }}
                      >
                        <Pencil size={13} />
                      </button>

                      <button
                        className="budget-delete-button"
                        type="button"
                        disabled={isCategoryPending}
                        title={isCategoryPending ? 'Deletion pending (Click Undo in toast to cancel)' : 'Remove category'}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (!isCategoryPending) {
                            removeCategory(section, category.id);
                          }
                        }}
                      >
                        {isCategoryPending ? (
                          <span style={{ fontSize: 10, fontWeight: 700, color: '#ef4444' }}>
                            {pendingCatItem?.secondsLeft}s
                          </span>
                        ) : (
                          <Trash2 size={14} />
                        )}
                      </button>
                    </div>
                  </td>

                  {MONTHS.map((_, month) => (
                    <td key={month}>{cell(values[month])}</td>
                  ))}

                  <td className="col-year-total">{currency(total(values))}</td>
                </tr>

                {isOpen &&
                  category.subcategories.map((subcategory) => {
                    const subcategoryValues = leafValues(subcategory);
                    const detailsOpen = expandedSubcategories.has(subcategory.id);

                    const details =
                      mode === 'actual'
                        ? subcategory.transactions || []
                        : getLineBudgetTxs(subcategory);

                    const isSubcategoryPending = pendingDeleteKeys.has(`sub-${subcategory.id}`);
                    const pendingSubItem = isSubcategoryPending
                      ? pendingDeletions.find((p) => p.targetKey === `sub-${subcategory.id}`)
                      : null;

                    return (
                      <React.Fragment key={subcategory.id}>
                        <tr
                          className={`budget-subcategory-row budget-subcategory-row-${section} has-transaction-details`}
                          onClick={isSubcategoryPending ? undefined : () => toggleSubcategory(subcategory.id)}
                          style={isSubcategoryPending ? { opacity: 0.5, filter: 'grayscale(0.6)', cursor: 'not-allowed' } : undefined}
                        >
                          <td className="sticky-col budget-subcategory-label">
                            {detailsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                            <span>{subcategory.name}</span>

                            <div className="budget-row-actions">
                              {mode === 'budget' && (
                                <button
                                  className="budget-inline-add-btn"
                                  type="button"
                                  title="Add transaction"
                                  disabled={isSubcategoryPending}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    beginBudgetTransaction(subcategory);
                                  }}
                                >
                                  <Plus size={13} />
                                </button>
                              )}
                              <button
                                className="budget-edit-button"
                                type="button"
                                disabled={isSubcategoryPending}
                                title={`Edit subcategory ${subcategory.name}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  if (!isSubcategoryPending) {
                                    handleOpenEditSubcategory(section, category, subcategory);
                                  }
                                }}
                              >
                                <Pencil size={12} />
                              </button>
                              <button
                                className="budget-delete-button"
                                type="button"
                                disabled={isSubcategoryPending}
                                title={isSubcategoryPending ? 'Deletion pending (Click Undo in toast to cancel)' : 'Remove subcategory'}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  if (!isSubcategoryPending) {
                                    removeSubcategory(section, category.id, subcategory.id);
                                  }
                                }}
                              >
                                {isSubcategoryPending ? (
                                  <span style={{ fontSize: 10, fontWeight: 700, color: '#ef4444' }}>
                                    {pendingSubItem?.secondsLeft}s
                                  </span>
                                ) : (
                                  <Trash2 size={13} />
                                )}
                              </button>
                            </div>
                          </td>

                          {MONTHS.map((monthName, month) => {
                            const subVal = subcategoryValues[month];
                            const isCellActive =
                              mode === 'actual' &&
                              monthDrawer?.isOpen &&
                              monthDrawer.categoryName === category.name &&
                              monthDrawer.subcategoryName === subcategory.name &&
                              monthDrawer.monthIndex === month;

                            return (
                              <td
                                key={month}
                                onClick={
                                  mode === 'actual'
                                    ? (e) => {
                                        e.stopPropagation();
                                        handleOpenMonthDrawer(
                                          section,
                                          category.name,
                                          subcategory.name,
                                          month,
                                          monthName,
                                          subVal,
                                          subcategory.id,
                                        );
                                      }
                                    : undefined
                                }
                                style={{ cursor: mode === 'actual' ? 'pointer' : 'default' }}
                                title={mode === 'actual' ? `Click to view ${monthName} transactions` : undefined}
                              >
                                <span
                                  className={
                                    mode === 'actual'
                                      ? `budget-amount-clickable ${isCellActive ? 'active-cell-highlight' : ''}`
                                      : ''
                                  }
                                >
                                  {cell(subVal)}
                                </span>
                              </td>
                            );
                          })}

                          <td className="col-year-total">
                            {currency(total(subcategoryValues))}
                          </td>
                        </tr>

                        {detailsOpen &&
                          [...details]
                            .filter(
                              (detail) =>
                                detail.id !== budgetTransactionDrafts[subcategory.id]?.id,
                            )
                            .sort((a, b) => {
                              const dayA = parseTransactionDate(a.date)?.day || Number(String(a.date || '').slice(8, 10)) || 1;
                              const dayB = parseTransactionDate(b.date)?.day || Number(String(b.date || '').slice(8, 10)) || 1;
                              if (dayA !== dayB) return dayA - dayB;
                              const cmpDate = (a.date || '').localeCompare(b.date || '');
                              if (cmpDate !== 0) return cmpDate;
                              return (a.name || '').localeCompare(b.name || '');
                            })
                            .map((detail) => {
                              const parsedDay = parseTransactionDate(detail.date)?.day;
                              const displayDay = parsedDay != null ? String(parsedDay).padStart(2, '0') : (detail.date.slice(8, 10) || '01');

                              const isBtxPending = pendingDeleteKeys.has(`btx-${detail.id}`);
                              const pendingBtxItem = isBtxPending
                                ? pendingDeletions.find((p) => p.targetKey === `btx-${detail.id}`)
                                : null;

                              return (
                                <tr
                                  className={`budget-transaction-row budget-transaction-row-${section}`}
                                  key={detail.id}
                                  style={isBtxPending ? { opacity: 0.5, filter: 'grayscale(0.6)', cursor: 'not-allowed' } : undefined}
                                >
                                  <td className="sticky-col budget-transaction-label">
                                    <span title={detail.name}>{detail.name}</span>
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                                      <small>{displayDay}</small>
                                      {!isViewOnly && (
                                        <div className="budget-row-actions">
                                          {mode === 'budget' && String(detail.id).startsWith('auto-loan-emi:') ? (
                                            <span
                                              title="Auto-synced from Loans & EMI (My Loan)"
                                              style={{
                                                fontSize: 9.5,
                                                fontWeight: 700,
                                                padding: '1px 6px',
                                                borderRadius: 4,
                                                background: 'rgba(16, 185, 129, 0.14)',
                                                color: '#10B981',
                                                whiteSpace: 'nowrap'
                                              }}
                                            >
                                              My Loan
                                            </span>
                                          ) : mode === 'budget' ? (
                                            <>
                                              <button
                                                className="budget-edit-button"
                                                type="button"
                                                disabled={isBtxPending}
                                                title="Edit planned transaction"
                                                onClick={() =>
                                                  beginEditExistingTransaction(subcategory, detail)
                                                }
                                              >
                                                <Pencil size={12} />
                                              </button>
                                              <button
                                                className="budget-delete-button"
                                                type="button"
                                                disabled={isBtxPending}
                                                title={isBtxPending ? 'Deletion pending (Click Undo in toast to cancel)' : 'Delete planned transaction'}
                                                onClick={() => {
                                                  if (!isBtxPending) {
                                                    removeBudgetTransaction(subcategory, detail.id);
                                                  }
                                                }}
                                              >
                                                {isBtxPending ? (
                                                  <span style={{ fontSize: 9, fontWeight: 700, color: '#ef4444' }}>
                                                    {pendingBtxItem?.secondsLeft}s
                                                  </span>
                                                ) : (
                                                  <Trash2 size={12} />
                                                )}
                                              </button>
                                            </>
                                          ) : (
                                            <>
                                              <button
                                                className="budget-edit-button"
                                                type="button"
                                                disabled={pendingDeleteKeys.has(`tx-${detail.id}`)}
                                                title="Edit transaction"
                                                onClick={() => {
                                                  const exactRaw = rawTransactions.find(
                                                    (rt) => String(rt.id) === String(detail.id)
                                                  );
                                                  if (exactRaw) {
                                                    handleEditTransaction(exactRaw);
                                                  } else {
                                                    const firstVal = Array.isArray(detail.values)
                                                      ? (detail.values.find((v: number) => Number(v) !== 0) ?? 0)
                                                      : 0;
                                                    handleEditTransaction({
                                                      id: detail.id,
                                                      type: section,
                                                      date: detail.date,
                                                      amount: Math.abs(Number(firstVal) || 0),
                                                      category: category.name,
                                                      subcategory: subcategory.name,
                                                      description: detail.name || '',
                                                      paymentMode: (detail as any).paymentMode || 'upi',
                                                      card: (detail as any).card
                                                    });
                                                  }
                                                }}
                                              >
                                                <Pencil size={12} />
                                              </button>
                                              <button
                                                className="budget-delete-button"
                                                type="button"
                                                disabled={pendingDeleteKeys.has(`tx-${detail.id}`)}
                                                title="Delete transaction"
                                                onClick={() => handleDeleteTransaction(detail.id)}
                                              >
                                                <Trash2 size={12} />
                                              </button>
                                            </>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  </td>

                                  {MONTHS.map((monthName, month) => {
                                    const val = detail.values[month] || 0;
                                    return (
                                      <td
                                        key={month}
                                        onClick={
                                          mode === 'actual'
                                            ? (e) => {
                                                e.stopPropagation();
                                                handleOpenMonthDrawer(
                                                  section,
                                                  category.name,
                                                  subcategory.name,
                                                  month,
                                                  monthName,
                                                  val,
                                                  subcategory.id,
                                                );
                                              }
                                            : undefined
                                        }
                                        style={{ cursor: mode === 'actual' ? 'pointer' : 'default' }}
                                        title={mode === 'actual' ? `Click to view ${monthName} transactions` : undefined}
                                      >
                                        <span className={mode === 'actual' ? "budget-amount-clickable" : ""}>
                                          {cell(val)}
                                        </span>
                                      </td>
                                    );
                                  })}

                                  <td className="col-year-total">
                                    {currency(total(detail.values))}
                                  </td>
                                </tr>
                              );
                            })}

                        {detailsOpen &&
                          budgetTransactionDrafts[subcategory.id] &&
                          drawBudgetTransactionDraft(
                            subcategory,
                            budgetTransactionDrafts[subcategory.id],
                            section,
                          )}

                        {detailsOpen && !isViewOnly && !budgetTransactionDrafts[subcategory.id] && (
                          <tr
                            className={`budget-add-row budget-add-transaction-row budget-add-transaction-${section}`}
                          >
                            <td className="sticky-col">
                              <button
                                type="button"
                                onClick={() => beginBudgetTransaction(subcategory)}
                              >
                                <Plus size={14} />
                                Add transaction
                              </button>
                            </td>
                            <td colSpan={13} />
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}

                {isOpen && !isViewOnly && (
                  activeAddSubcategoryId === category.id ? (
                    <tr
                      className={`budget-add-row budget-inline-add-row budget-inline-add-sub budget-inline-add-${section}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <td className="sticky-col budget-inline-add-cell budget-inline-add-subcategory-cell">
                        <form
                          className="budget-inline-unified-bar"
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleConfirmAddSubcategory(section, category);
                          }}
                        >
                          <div className="budget-inline-bar-icon">
                            <Layers size={13} />
                          </div>
                          <input
                            ref={subcategoryInputRef}
                            type="text"
                            className="budget-inline-bar-input"
                            placeholder="Subcategory name..."
                            value={subcategoryInputName}
                            onChange={(e) => {
                              setSubcategoryInputName(e.target.value);
                              setSubcategoryInlineError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.preventDefault();
                                handleCancelAddSubcategory();
                              }
                            }}
                            autoFocus
                            disabled={isSubcategorySubmitting}
                          />
                          <div className="budget-inline-bar-actions">
                            <button
                              type="submit"
                              className="budget-inline-action-btn budget-inline-btn-save"
                              title="Save subcategory (Enter)"
                              disabled={isSubcategorySubmitting || !subcategoryInputName.trim()}
                            >
                              {isSubcategorySubmitting ? (
                                <Loader2 size={13} className="spin" />
                              ) : (
                                <Check size={14} strokeWidth={2.6} />
                              )}
                            </button>
                            <button
                              type="button"
                              className="budget-inline-action-btn budget-inline-btn-cancel"
                              title="Cancel (Esc)"
                              onClick={handleCancelAddSubcategory}
                              disabled={isSubcategorySubmitting}
                            >
                              <X size={13} strokeWidth={2.4} />
                            </button>
                            <button
                              type="button"
                              className="budget-inline-action-btn budget-inline-btn-modal"
                              title="Open in modal dialog"
                              onClick={() => openAddCategoryModal(section, 'subcategory', category.name)}
                              disabled={isSubcategorySubmitting}
                            >
                              <ExternalLink size={12} strokeWidth={2.2} />
                            </button>
                          </div>
                        </form>
                        {subcategoryInlineError && (
                          <div className="budget-inline-add-error">
                            <AlertCircle size={11} />
                            <span>{subcategoryInlineError}</span>
                          </div>
                        )}
                      </td>
                      <td colSpan={13} className="budget-inline-add-empty-cols" />
                    </tr>
                  ) : (
                    <tr className="budget-add-row budget-add-subcategory-row">
                      <td className="sticky-col">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            handleStartAddSubcategory(category);
                          }}
                        >
                          <Plus size={14} />
                          Add subcategory
                        </button>
                      </td>
                      <td colSpan={13} />
                    </tr>
                  )
                )}
              </React.Fragment>
            );
          })}

        {open && (
          activeAddCategorySection === section ? (
            <tr
              className={`budget-add-row budget-inline-add-row budget-inline-add-cat budget-inline-add-${section}`}
              onClick={(e) => e.stopPropagation()}
            >
              <td className="sticky-col budget-inline-add-cell budget-inline-add-category-cell">
                <form
                  className="budget-inline-unified-bar"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleConfirmAddCategory(section);
                  }}
                >
                  <div className="budget-inline-bar-icon">
                    <FolderPlus size={14} />
                  </div>
                  <input
                    ref={categoryInputRef}
                    type="text"
                    className="budget-inline-bar-input"
                    placeholder="Category name..."
                    value={categoryInputName}
                    onChange={(e) => {
                      setCategoryInputName(e.target.value);
                      setCategoryInlineError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        handleCancelAddCategory();
                      }
                    }}
                    autoFocus
                    disabled={isCategorySubmitting}
                  />
                  <div className="budget-inline-bar-actions">
                    <button
                      type="submit"
                      className="budget-inline-action-btn budget-inline-btn-save"
                      title="Save category (Enter)"
                      disabled={isCategorySubmitting || !categoryInputName.trim()}
                    >
                      {isCategorySubmitting ? (
                        <Loader2 size={13} className="spin" />
                      ) : (
                        <Check size={14} strokeWidth={2.6} />
                      )}
                    </button>
                    <button
                      type="button"
                      className="budget-inline-action-btn budget-inline-btn-cancel"
                      title="Cancel (Esc)"
                      onClick={handleCancelAddCategory}
                      disabled={isCategorySubmitting}
                    >
                      <X size={13} strokeWidth={2.4} />
                    </button>
                    <button
                      type="button"
                      className="budget-inline-action-btn budget-inline-btn-modal"
                      title="Open in modal dialog"
                      onClick={() => openAddCategoryModal(section, 'category')}
                      disabled={isCategorySubmitting}
                    >
                      <ExternalLink size={12} strokeWidth={2.2} />
                    </button>
                  </div>
                </form>
                {categoryInlineError && (
                  <div className="budget-inline-add-error">
                    <AlertCircle size={11} />
                    <span>{categoryInlineError}</span>
                  </div>
                )}
              </td>
              <td colSpan={13} className="budget-inline-add-empty-cols" />
            </tr>
          ) : (
            <tr className="budget-add-row budget-add-category-row">
              <td className="sticky-col">
                <button type="button" onClick={() => handleStartAddCategory(section)}>
                  <CirclePlus size={14} />
                  Add category
                </button>
              </td>
              <td colSpan={13} />
            </tr>
          )
        )}
      </React.Fragment>
    );
  };

  const incomeTotals = sectionTotals('income');
  const expenseTotals = sectionTotals('expense');
  const savingsTotals = sectionTotals('savings');

  // Mobile Drilldown Items & Calculations
  const drilldownActualTransactions = useMemo(() => {
    if (!mobileDrilldown) return [];
    const catName = mobileDrilldown.category.name.trim().toLowerCase();
    const subName = mobileDrilldown.subcategory.name.trim().toLowerCase();
    const mIdx = mobileDrilldown.monthIdx;

    return rawTransactions
      .filter(t => {
        if (!t.date) return false;
        const d = String(t.date).slice(0, 10);
        const [y, m] = d.split('-').map(Number);
        if (y !== selectedYear) return false;
        if (mIdx !== null && m !== (mIdx + 1)) return false;
        const tCat = String(t.category || '').trim().toLowerCase();
        const tSub = String(t.subcategory || '').trim().toLowerCase();
        const matchCat = tCat === catName;
        const matchSub = !subName || tSub === subName || tSub === '' || (subName === 'general' && (tSub === '' || tSub === 'general' || tSub === 'uncategorized'));
        if (!matchCat || !matchSub) return false;
        if (mobileSearchQuery.trim()) {
          const q = mobileSearchQuery.toLowerCase();
          const desc = String(t.description || t.subcategory || t.category || '').toLowerCase();
          return desc.includes(q);
        }
        return true;
      })
      .map((t, idx) => {
        const dStr = String(t.date).slice(0, 10);
        const dayPart = dStr.split('-')[2] || String(idx + 1).padStart(2, '0');
        return {
          id: t.id || `act-${idx}`,
          date: dStr,
          day: dayPart,
          description: t.description || t.subcategory || t.category || 'Transaction',
          paymentMode: t.paymentMode || 'Bank Transfer',
          amount: Number(t.amount) || 0,
          raw: {
            ...t,
            id: t.id,
            category: t.category || mobileDrilldown.category.name,
            subcategory: t.subcategory || mobileDrilldown.subcategory.name,
            type: t.type || mobileDrilldown.section,
            date: dStr,
            amount: t.amount,
            paymentMode: t.paymentMode || defaultPaymentMode,
            description: t.description || ''
          }
        };
      });
  }, [mobileDrilldown, rawTransactions, selectedYear, mobileSearchQuery, defaultPaymentMode]);

  const drilldownPlannedItems = useMemo(() => {
    if (!mobileDrilldown) return [];
    const mIdx = mobileDrilldown.monthIdx;
    const txs = getLineBudgetTxs(mobileDrilldown.subcategory);
    const subcatVals = leafValues(mobileDrilldown.subcategory);

    let items: any[] = [];

    if (txs.length > 0) {
      items = txs
        .filter(tx => {
          if (mIdx !== null) {
            return (tx.values[mIdx] || 0) > 0;
          }
          return total(tx.values) > 0;
        })
        .map((tx, idx) => {
          const effectiveMonth = mIdx !== null ? mIdx : (tx.values.findIndex(v => v > 0) >= 0 ? tx.values.findIndex(v => v > 0) : 0);
          const dayStr = tx.monthPaymentModes?.[effectiveMonth] || tx.paymentMode || String(idx + 1).padStart(2, '0');
          const dayNum = parseInt(dayStr, 10) || (idx + 1);
          const amt = mIdx !== null ? (tx.values[mIdx] || 0) : total(tx.values);
          return {
            id: tx.id || `plan-${idx}`,
            date: `${selectedYear}-${String(effectiveMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`,
            day: String(dayNum).padStart(2, '0'),
            description: tx.name || mobileDrilldown.subcategory.name,
            paymentMode: tx.paymentMode && tx.paymentMode.length > 2 ? tx.paymentMode : 'Planned Allocation',
            amount: amt,
            raw: tx
          };
        });
    }

    // Fallback: If no nested transaction items exist, but direct budget is set for this month / year:
    if (items.length === 0) {
      if (mIdx !== null) {
        const monthBudget = subcatVals[mIdx] || 0;
        if (monthBudget > 0) {
          items.push({
            id: `plan-direct-${mobileDrilldown.subcategory.id}-${mIdx}`,
            date: `${selectedYear}-${String(mIdx + 1).padStart(2, '0')}-01`,
            day: '01',
            description: `${mobileDrilldown.subcategory.name} (${MONTHS[mIdx]} Planned Budget)`,
            paymentMode: 'Planned Allocation',
            amount: monthBudget,
            raw: { isDirect: true, subcategory: mobileDrilldown.subcategory, month: mIdx, amount: monthBudget }
          });
        }
      } else {
        subcatVals.forEach((val, monthIndex) => {
          if (val > 0) {
            items.push({
              id: `plan-direct-${mobileDrilldown.subcategory.id}-${monthIndex}`,
              date: `${selectedYear}-${String(monthIndex + 1).padStart(2, '0')}-01`,
              day: '01',
              description: `${mobileDrilldown.subcategory.name} (${MONTHS[monthIndex]} Planned Budget)`,
              paymentMode: 'Planned Allocation',
              amount: val,
              raw: { isDirect: true, subcategory: mobileDrilldown.subcategory, month: monthIndex, amount: val }
            });
          }
        });
      }
    }

    return items.filter(item => {
      if (!mobileSearchQuery.trim()) return true;
      return item.description.toLowerCase().includes(mobileSearchQuery.toLowerCase());
    });
  }, [mobileDrilldown, getLineBudgetTxs, leafValues, selectedYear, mobileSearchQuery]);

  const drilldownItems = mode === 'actual' ? drilldownActualTransactions : drilldownPlannedItems;
  const drilldownTotal = drilldownItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

  // Figma Mobile View: Budget & transactions (Image 1)
  const renderMobileView = () => {
    const sectionList: Section[] = ['income', 'expense', 'savings'];

    return (
      <div style={{ maxWidth: 480, margin: '0 auto', padding: '16px 14px 60px', boxSizing: 'border-box' }}>
        {/* Top Header: App Icon, Title, Subtitle, Currency symbol button */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: 'linear-gradient(135deg, #1E3A8A 0%, #2563EB 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#FFFFFF',
                boxShadow: '0 4px 12px rgba(37, 99, 235, 0.3)'
              }}
            >
              <CalendarDays size={18} />
            </div>
            <div>
              <h1 style={{ fontSize: 16, fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                Budget & transactions
              </h1>
              <p style={{ fontSize: 10.5, color: '#94A3B8', margin: '2px 0 0' }}>
                Expected and actual monthly breakdown
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {forceMobileView && (
              <button
                type="button"
                onClick={() => setForceMobileView(false)}
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#94A3B8',
                  borderRadius: 8,
                  padding: '4px 8px',
                  fontSize: 10.5,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4
                }}
                title="Switch back to desktop view"
              >
                <Monitor size={12} />
                <span>Desktop</span>
              </button>
            )}
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#94A3B8',
                fontSize: 13,
                fontWeight: 700
              }}
            >
              ₹
            </div>
          </div>
        </div>

        {/* Mobile Section Nav Switcher: [ ▦ Budget Planner ] vs [ 📄 Transactions ] */}
        <div
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            borderRadius: 12,
            padding: 4,
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 4,
            marginBottom: 14
          }}
        >
          <button
            type="button"
            onClick={() => setMobileTab('budget')}
            style={{
              background: mobileTab === 'budget' ? '#3B82F6' : 'transparent',
              color: mobileTab === 'budget' ? '#FFFFFF' : '#94A3B8',
              border: 'none',
              borderRadius: 8,
              padding: '8px 0',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              boxShadow: mobileTab === 'budget' ? '0 2px 8px rgba(59, 130, 246, 0.4)' : 'none',
              transition: 'all 0.15s ease'
            }}
          >
            <TableIcon size={14} />
            <span>Budget Planner</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('transactions')}
            style={{
              background: mobileTab === 'transactions' ? '#3B82F6' : 'transparent',
              color: mobileTab === 'transactions' ? '#FFFFFF' : '#94A3B8',
              border: 'none',
              borderRadius: 8,
              padding: '8px 0',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              boxShadow: mobileTab === 'transactions' ? '0 2px 8px rgba(59, 130, 246, 0.4)' : 'none',
              transition: 'all 0.15s ease'
            }}
          >
            <ReceiptText size={14} />
            <span>Transactions ({filteredTransactions.length})</span>
          </button>
        </div>

        {mobileTab === 'budget' ? (
          <>
            {/* Segmented Mode Switcher: [ Expected ] vs [ Actual ] */}
            <div
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                borderRadius: 12,
                padding: 4,
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 4,
                marginBottom: 14
              }}
            >
              <button
                type="button"
                onClick={() => setMode('budget')}
                style={{
                  background: mode === 'budget' ? '#3B82F6' : 'transparent',
                  color: mode === 'budget' ? '#FFFFFF' : '#94A3B8',
                  border: 'none',
                  borderRadius: 8,
                  padding: '7px 0',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: mode === 'budget' ? '0 2px 8px rgba(59, 130, 246, 0.4)' : 'none',
                  transition: 'all 0.15s ease'
                }}
              >
                Expected
              </button>
              <button
                type="button"
                onClick={() => setMode('actual')}
                style={{
                  background: mode === 'actual' ? '#3B82F6' : 'transparent',
                  color: mode === 'actual' ? '#FFFFFF' : '#94A3B8',
                  border: 'none',
                  borderRadius: 8,
                  padding: '7px 0',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: mode === 'actual' ? '0 2px 8px rgba(59, 130, 246, 0.4)' : 'none',
                  transition: 'all 0.15s ease'
                }}
              >
                Actual
              </button>
            </div>

        {/* Year & Month Selection: Left Vertical Year Wheel Picker + Right Month Selector Grid */}
        <div className="credit-cards-year-month-row budget-year-month-row" style={{ display: 'flex', gap: 8, alignItems: 'stretch', marginBottom: 14 }}>
          {/* Left: Smooth Scrolling Wheel Year Picker */}
          <YearWheelPicker
            selectedYear={selectedYear}
            onYearChange={(yr) => {
              setSelectedYear(yr);
              yearService.setSelectedYear(yr);
            }}
          />

          {/* Right: Month Selector Grid (6x2 with Active Status and Full Year) */}
          <div className="dashboard-month-selector-bar credit-cards-month-bar" style={{ flex: 1, margin: 0 }}>
            <div className="dashboard-month-bar-header cc-month-bar-header">
              <div className="cc-month-active-group" style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                {/* Clickable Calendar Icon for Current Year */}
                <button
                  type="button"
                  onClick={() => {
                    const curYr = new Date().getFullYear();
                    setSelectedYear(curYr);
                    yearService.setSelectedYear(curYr);
                  }}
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
                <span className="hide-on-mobile" style={{ fontSize: 10, fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Month:
                </span>
                <span className="cc-month-active-text" style={{ fontSize: 10, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                  Active: <strong style={{ color: 'var(--text-primary)' }}>{mobileSelectedMonth === 'all' ? 'All Year' : `${MONTHS[mobileSelectedMonth]} ${selectedYear}`}</strong>
                </span>
              </div>

              {/* Full Year Option */}
              {(() => {
                const isFullYear = mobileSelectedMonth === 'all';
                const incTotals = sectionTotals('income');
                const expTotals = sectionTotals('expense');
                const annualInc = total(incTotals);
                const annualExp = total(expTotals);
                const annualNet = annualInc - annualExp;
                const isProfit = annualNet >= 0;
                const compactNet = Math.abs(annualNet) > 0 ? `${currencyService.getActiveCurrencyConfig().symbol}${Math.round(Math.abs(annualNet) / 1000)}k` : '0';

                return (
                  <button
                    type="button"
                    onClick={() => setMobileSelectedMonth('all')}
                    className="dashboard-full-year-btn cc-full-year-btn"
                    style={{
                      background: isFullYear ? 'rgba(99, 102, 241, 0.18)' : 'rgba(255, 255, 255, 0.02)',
                      border: isFullYear ? '1px solid rgba(99, 102, 241, 0.5)' : '1px solid var(--border-color)',
                      color: isFullYear ? 'var(--accent-indigo)' : 'var(--text-secondary)',
                      fontWeight: isFullYear ? 700 : 500,
                      padding: '2px 6px',
                      borderRadius: 5,
                      cursor: 'pointer',
                      fontSize: 10,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3
                    }}
                    title={`Full Year ${selectedYear}: ${currencyService.format(annualNet)}`}
                  >
                    <span>Full Year</span>
                    {isFullYear && <span style={{ color: 'var(--accent-indigo)', fontWeight: 800 }}>✓</span>}
                    <span style={{ fontSize: 8.5, color: isProfit ? '#10B981' : '#EF4444', fontWeight: 700 }}>
                      {annualNet !== 0 ? (isProfit ? `▲${compactNet}` : `▼${compactNet}`) : '0'}
                    </span>
                  </button>
                );
              })()}
            </div>

            <div className="dashboard-months-grid no-scrollbar">
              {MONTHS.map((mName, idx) => {
                const isSelected = mobileSelectedMonth === idx;
                const inc = (sectionTotals('income')[idx] || 0);
                const exp = (sectionTotals('expense')[idx] || 0);
                const net = inc - exp;
                                const compactNet = Math.abs(net) > 0 ? `${currencyService.getActiveCurrencyConfig().symbol}${Math.round(Math.abs(net) / 1000)}k` : '—';
                const tradeColor = net > 0 ? '#10B981' : net < 0 ? '#EF4444' : 'var(--text-muted)';
                const tradeIcon = net > 0 ? '▲' : net < 0 ? '▼' : '';

                return (
                  <button
                    key={mName}
                    type="button"
                    className="dashboard-month-btn"
                    onClick={() => setMobileSelectedMonth(idx)}
                    style={{
                      background: isSelected ? 'rgba(99, 102, 241, 0.18)' : 'rgba(255, 255, 255, 0.02)',
                      border: isSelected ? '1px solid rgba(99, 102, 241, 0.5)' : '1px solid var(--border-color)',
                      color: isSelected ? 'var(--accent-indigo)' : 'var(--text-secondary)',
                      fontWeight: isSelected ? 700 : 500,
                      padding: '2px 1px',
                      borderRadius: 5,
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      minHeight: 24,
                      boxSizing: 'border-box'
                    }}
                    title={`${mName} ${selectedYear}: ${currencyService.format(net)}`}
                  >
                    <div className="month-name-row" style={{ display: 'flex', alignItems: 'center', gap: 2, fontSize: 8.5, lineHeight: 1 }}>
                      <span>{mName}</span>
                      {isSelected && <span style={{ color: 'var(--accent-indigo)', fontWeight: 800 }}>✓</span>}
                    </div>
                    <div className="month-net-row" style={{ fontSize: 7, color: tradeColor, lineHeight: 1, marginTop: 1 }}>
                      {tradeIcon}{compactNet}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Quick Expand / Collapse All Controls */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 2px',
            marginBottom: -2
          }}
        >
          <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', letterSpacing: '0.04em' }}>
            SECTIONS
          </span>
          {(() => {
            const isAllSectionsOpen = mobileSectionOpen.income && mobileSectionOpen.expense && mobileSectionOpen.savings;
            return (
              <button
                type="button"
                onClick={() => {
                  if (isAllSectionsOpen) {
                    setMobileSectionOpen({ income: false, expense: false, savings: false });
                  } else {
                    setMobileSectionOpen({ income: true, expense: true, savings: true });
                  }
                }}
                style={{
                  background: isAllSectionsOpen ? 'rgba(99, 102, 241, 0.16)' : 'rgba(255, 255, 255, 0.04)',
                  border: isAllSectionsOpen ? '1px solid rgba(99, 102, 241, 0.35)' : '1px solid var(--border-color)',
                  color: isAllSectionsOpen ? 'var(--accent-indigo, #818CF8)' : 'var(--text-secondary, #94A3B8)',
                  borderRadius: 7,
                  padding: '4px 9px',
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  transition: 'all 0.2s ease'
                }}
                title={isAllSectionsOpen ? 'Close all sections' : 'Expand all sections'}
              >
                <span>Expand / Close</span>
                <ChevronDown
                  size={13}
                  style={{
                    transform: isAllSectionsOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                    transition: 'transform 0.25s ease'
                  }}
                />
              </button>
            );
          })()}
        </div>

        {/* Mobile: Account Balance Quick View */}
        <div style={{ marginBottom: 12 }}>
          <button
            type="button"
            onClick={() => setShowMobileAccountSummary(prev => !prev)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'rgba(59, 130, 246, 0.08)',
              border: '1px solid rgba(59, 130, 246, 0.2)',
              borderRadius: 10,
              padding: '10px 14px',
              color: '#60A5FA',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Building2 size={13} />
              <span>Account Balances</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11, color: '#94A3B8', fontWeight: 500 }}>
                Total: {currencyService.format(accounts.reduce((s, a) => s + (a.balance || 0), 0) + (cashWallet.balance || 0))}
              </span>
              <ChevronDown size={12} style={{ transform: showMobileAccountSummary ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s ease' }} />
            </div>
          </button>

          {showMobileAccountSummary && (
            <div style={{
              background: 'var(--bg-card)',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: 10,
              marginTop: 6,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8
            }}>
              {accounts.map(acc => {
                const curDate = new Date();
                const curYear = curDate.getFullYear();
                const curMonth = curDate.getMonth();
                const isMonthSelected = typeof mobileSelectedMonth === 'number';
                const isLive = selectedYear > curYear || (selectedYear === curYear && (!isMonthSelected || mobileSelectedMonth >= curMonth));
                const balanceVal = isLive ? (acc.balance || 0) : 0;

                return (
                  <div key={acc.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 8px', background: 'rgba(59, 130, 246, 0.07)', borderRadius: 8, border: '1px solid rgba(59, 130, 246, 0.12)' }}>
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>🏦 {acc.bankName}</div>
                      <div style={{ fontSize: 10, color: '#64748B' }}>{acc.accountType} •••• {acc.accountNumberLast4}</div>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 800, color: isLive ? '#60A5FA' : 'var(--text-muted)' }}>
                      {isLive ? currencyService.format(balanceVal) : '—'}
                    </div>
                  </div>
                );
              })}
              {(() => {
                const curDate = new Date();
                const curYear = curDate.getFullYear();
                const curMonth = curDate.getMonth();
                const isMonthSelected = typeof mobileSelectedMonth === 'number';
                const isLive = selectedYear > curYear || (selectedYear === curYear && (!isMonthSelected || mobileSelectedMonth >= curMonth));
                const cashVal = isLive ? (cashWallet.balance || 0) : 0;

                return (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 8px', background: 'rgba(16, 185, 129, 0.07)', borderRadius: 8, border: '1px solid rgba(16, 185, 129, 0.12)' }}>
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>💵 Cash in Hand</div>
                      <div style={{ fontSize: 10, color: '#64748B' }}>Wallet / Physical Cash</div>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 800, color: isLive ? '#10B981' : 'var(--text-muted)' }}>
                      {isLive ? currencyService.format(cashVal) : '—'}
                    </div>
                  </div>
                );
              })()}
              {/* Net cashflow & Total Available calculation */}
              {(() => {
                const inc = typeof mobileSelectedMonth === 'number' ? (sectionTotals('income')[mobileSelectedMonth] || 0) : total(sectionTotals('income'));
                const exp = typeof mobileSelectedMonth === 'number' ? (sectionTotals('expense')[mobileSelectedMonth] || 0) : total(sectionTotals('expense'));
                const sav = typeof mobileSelectedMonth === 'number' ? (sectionTotals('savings')[mobileSelectedMonth] || 0) : total(sectionTotals('savings'));
                const net = inc - exp;
                const netAfterSavings = inc - exp - sav;
                const curDate = new Date();
                const curYear = curDate.getFullYear();
                const curMonth = curDate.getMonth();
                const isMonthSelected = typeof mobileSelectedMonth === 'number';
                const isLive = selectedYear > curYear || (selectedYear === curYear && (!isMonthSelected || mobileSelectedMonth >= curMonth));
                const totalBankCash = accounts.reduce((s, a) => s + (a.balance || 0), 0) + (cashWallet.balance || 0);
                const finalAvailable = isLive ? (totalBankCash + netAfterSavings) : netAfterSavings;

                return (
                  <div style={{ padding: '8px 10px', background: 'rgba(255,255,255,0.03)', borderRadius: 8, borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#94A3B8', marginBottom: 3 }}>
                      <span>Net {typeof mobileSelectedMonth === 'number' ? MONTHS[mobileSelectedMonth] : 'Annual'} (Income – Expense)</span>
                      <span style={{ color: net >= 0 ? '#10B981' : '#EF4444', fontWeight: 700 }}>{currencyService.format(net)}</span>
                    </div>
                    {sav > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#A78BFA', marginBottom: 3 }}>
                        <span>Allocated to Savings</span>
                        <span style={{ fontWeight: 700 }}>-{currencyService.format(sav)}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700, marginTop: 4, paddingTop: 4, borderTop: '1px dashed rgba(255,255,255,0.08)' }}>
                      <span style={{ color: 'var(--text-primary)' }}>Total Available (Reserves + Net - Savings)</span>
                      <span style={{ color: finalAvailable >= 0 ? '#10B981' : '#EF4444' }}>{currencyService.format(finalAvailable)}</span>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Category Cards: Income, Expense, Savings */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {sectionList.map(sec => {
            const isInc = sec === 'income';
            const isSav = sec === 'savings';
            const secColor = isInc ? '#10B981' : isSav ? '#8B5CF6' : '#EF4444';
            const secBg = isInc ? 'rgba(16, 185, 129, 0.15)' : isSav ? 'rgba(139, 92, 246, 0.15)' : 'rgba(239, 68, 68, 0.15)';
            const secIcon = isInc ? <ArrowUpRight size={18} /> : isSav ? <TrendingUp size={18} /> : <ArrowDownRight size={18} />;
            const secTitle = isInc ? 'Income' : isSav ? 'Savings' : 'Expense';
            const isMonthFiltered = mobileSelectedMonth !== 'all';
            const secSubtitle = `${mode === 'budget' ? 'Expected' : 'Actual'} ${secTitle} ${isMonthFiltered ? `(${MONTHS[mobileSelectedMonth]})` : '(Full Year)'}`;
            const secTotals = sectionTotals(sec);
            const secTotalAnnual = total(secTotals);
            const secDisplayTotal = isMonthFiltered ? (secTotals[mobileSelectedMonth] || 0) : secTotalAnnual;
            const catList = sections[sec] || [];
            const isSecOpen = mobileSectionOpen[sec] ?? false;

            return (
              <div
                key={sec}
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  borderRadius: 14,
                  padding: 14,
                  boxShadow: '0 4px 16px rgba(0, 0, 0, 0.2)'
                }}
              >
                {/* Section Card Top Header */}
                <div
                  onClick={() => toggleMobileSection(sec)}
                  role="button"
                  tabIndex={0}
                  aria-expanded={isSecOpen}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    userSelect: 'none'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 8,
                        background: secBg,
                        color: secColor,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0
                      }}
                    >
                      {secIcon}
                    </div>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-primary)' }}>{secTitle}</div>
                      <div style={{ fontSize: 10.5, color: '#94A3B8' }}>{secSubtitle}</div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 15, fontWeight: 900, color: secColor }}>
                        {currencyService.format(secDisplayTotal)}
                      </div>
                      <div style={{ fontSize: 10, color: '#64748B' }}>
                        {catList.length} categories
                      </div>
                    </div>
                    <div
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 6,
                        background: isSecOpen ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.03)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        transition: 'background 0.2s ease'
                      }}
                    >
                      <ChevronDown
                        size={15}
                        style={{
                          color: isSecOpen ? '#F1F5F9' : '#94A3B8',
                          transform: isSecOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                          transition: 'transform 0.2s ease'
                        }}
                      />
                    </div>
                  </div>
                </div>

                {isSecOpen && (
                  <>

                {/* Section Month Horizontal Scrollbar */}
                <div
                  style={{
                    display: 'flex',
                    gap: 6,
                    overflowX: 'auto',
                    margin: '12px 0 14px',
                    paddingBottom: 4
                  }}
                >
                  <div
                    onClick={() => setMobileSelectedMonth('all')}
                    style={{
                      background: mobileSelectedMonth === 'all' ? 'rgba(59, 130, 246, 0.2)' : 'var(--bg-secondary)',
                      border: mobileSelectedMonth === 'all' ? '1.5px solid #3B82F6' : '1px solid var(--border-color)',
                      borderRadius: 8,
                      padding: '4px 8px',
                      textAlign: 'center',
                      minWidth: 54,
                      cursor: 'pointer',
                      flexShrink: 0,
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <div style={{ fontSize: 9.5, fontWeight: 700, color: mobileSelectedMonth === 'all' ? '#93C5FD' : '#94A3B8' }}>
                      All Year
                    </div>
                    <div style={{ fontSize: 10, fontWeight: 800, color: secTotalAnnual > 0 ? secColor : '#64748B', marginTop: 1 }}>
                      {secTotalAnnual > 0 ? currencyService.format(secTotalAnnual) : '---'}
                    </div>
                  </div>
                  {MONTHS.map((mName, mIdx) => {
                    const mAmt = secTotals[mIdx] || 0;
                    const isMActive = mIdx === mobileSelectedMonth;

                    return (
                      <div
                        key={mName}
                        onClick={() => setMobileSelectedMonth(mIdx)}
                        style={{
                          background: isMActive ? 'rgba(59, 130, 246, 0.2)' : 'var(--bg-secondary)',
                          border: isMActive ? '1.5px solid #3B82F6' : '1px solid var(--border-color)',
                          borderRadius: 8,
                          padding: '4px 8px',
                          textAlign: 'center',
                          minWidth: 54,
                          cursor: 'pointer',
                          flexShrink: 0,
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <div style={{ fontSize: 9.5, fontWeight: 700, color: isMActive ? '#93C5FD' : '#94A3B8' }}>
                          {mName}
                        </div>
                        <div style={{ fontSize: 10, fontWeight: 800, color: mAmt > 0 ? secColor : '#64748B', marginTop: 1 }}>
                          {mAmt > 0 ? currencyService.format(mAmt) : '---'}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Category Accordion Items */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {catList.length === 0 ? (
                    <div style={{ fontSize: 11, color: '#64748B', padding: '6px 0', textAlign: 'center' }}>
                      No categories in {secTitle.toLowerCase()}
                    </div>
                  ) : (
                    catList.map(cat => {
                      const catKey = `${sec}:${cat.id || cat.name}`;
                      const isCatExpanded = mobileExpandedCategories.has(catKey);
                      const catVals = categoryValues(cat);
                      const catDisplayTotal = isMonthFiltered ? (catVals[mobileSelectedMonth] || 0) : total(catVals);
                      const isCatPending = pendingDeleteKeys.has(`cat-${cat.id}`);
                      const pendingCatItem = isCatPending ? pendingDeletions.find((p) => p.targetKey === `cat-${cat.id}`) : null;

                      return (
                        <div
                          key={catKey}
                          style={{
                            background: 'var(--bg-card)',
                            border: '1px solid var(--border-color)',
                            borderRadius: 10,
                            overflow: 'hidden'
                          }}
                        >
                          {/* Category Header Row */}
                          <div
                            onClick={() => toggleMobileCategoryExpanded(catKey)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '10px 12px',
                              cursor: 'pointer',
                              userSelect: 'none'
                            }}
                          >
                            <div style={{ minWidth: 0, flex: 1, paddingRight: 6 }}>
                              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {cat.name}
                              </div>
                              <div style={{ fontSize: 10, color: '#64748B' }}>
                                {cat.subcategories.length} subcategories
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                              <div style={{ fontSize: 13, fontWeight: 800, color: '#E2E8F0', marginRight: 2 }}>
                                {currencyService.format(catDisplayTotal)}
                              </div>

                              {!isViewOnly && (
                                <>
                                  {/* Add Subcategory (+) button */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openAddCategoryModal(sec, 'subcategory', cat.name);
                                    }}
                                    title={`Add subcategory to ${cat.name}`}
                                    style={{
                                      width: 24,
                                      height: 24,
                                      borderRadius: 6,
                                      background: 'rgba(59, 130, 246, 0.15)',
                                      border: '1px solid rgba(59, 130, 246, 0.25)',
                                      color: '#93C5FD',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      cursor: 'pointer',
                                      padding: 0
                                    }}
                                  >
                                    <Plus size={13} />
                                  </button>

                                  {/* Edit Category button */}
                                  <button
                                    type="button"
                                    disabled={isCatPending}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (!isCatPending) {
                                        handleOpenEditCategory(sec, cat);
                                      }
                                    }}
                                    title={`Edit category ${cat.name}`}
                                    style={{
                                      minWidth: 24,
                                      height: 24,
                                      padding: 0,
                                      borderRadius: 6,
                                      background: 'rgba(56, 189, 248, 0.1)',
                                      border: '1px solid rgba(56, 189, 248, 0.25)',
                                      color: '#38BDF8',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      cursor: 'pointer'
                                    }}
                                  >
                                    <Pencil size={12} />
                                  </button>

                                  {/* Delete Category button */}
                                  <button
                                    type="button"
                                    disabled={isCatPending}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (!isCatPending) {
                                        removeCategory(sec, cat.id);
                                      }
                                    }}
                                    title={`Delete category ${cat.name}`}
                                    style={{
                                      minWidth: 24,
                                      height: 24,
                                      padding: isCatPending ? '0 5px' : 0,
                                      borderRadius: 6,
                                      background: isCatPending ? 'rgba(239, 68, 68, 0.25)' : 'rgba(239, 68, 68, 0.1)',
                                      border: isCatPending ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid rgba(239, 68, 68, 0.2)',
                                      color: isCatPending ? '#EF4444' : '#F87171',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      cursor: 'pointer'
                                    }}
                                  >
                                    {isCatPending ? (
                                      <span style={{ fontSize: 9.5, fontWeight: 700, color: '#EF4444' }}>
                                        {pendingCatItem?.secondsLeft}s
                                      </span>
                                    ) : (
                                      <Trash2 size={12} />
                                    )}
                                  </button>
                                </>
                              )}

                              <ChevronDown
                                size={14}
                                style={{
                                  color: '#64748B',
                                  transform: isCatExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                                  transition: 'transform 0.15s ease'
                                }}
                              />
                            </div>
                          </div>

                          {/* Subcategories Accordion Content */}
                          {isCatExpanded && (
                            <div
                              style={{
                                borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                                padding: '8px 12px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 10,
                                background: 'rgba(11, 15, 25, 0.4)'
                              }}
                            >
                              {cat.subcategories.map(subcat => {
                                const subcatVals = leafValues(subcat);
                                const subcatDisplayTotal = isMonthFiltered ? (subcatVals[mobileSelectedMonth] || 0) : total(subcatVals);
                                const isSubPending = pendingDeleteKeys.has(`sub-${subcat.id}`);
                                const pendingSubItem = isSubPending ? pendingDeletions.find((p) => p.targetKey === `sub-${subcat.id}`) : null;

                                return (
                                  <div
                                    key={subcat.id}
                                    style={{
                                      background: 'rgba(15, 23, 42, 0.6)',
                                      border: '1px solid rgba(255, 255, 255, 0.05)',
                                      borderRadius: 8,
                                      padding: '8px 10px'
                                    }}
                                  >
                                    <div
                                      onClick={() => setMobileDrilldown({
                                        section: sec,
                                        category: cat,
                                        subcategory: subcat,
                                        monthIdx: typeof mobileSelectedMonth === 'number' ? mobileSelectedMonth : null
                                      })}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        cursor: 'pointer',
                                        marginBottom: 6
                                      }}
                                    >
                                      <div style={{ fontSize: 12, fontWeight: 700, color: '#93C5FD', minWidth: 0, flex: 1, paddingRight: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {subcat.name}
                                      </div>

                                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                                        <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--text-primary)' }}>
                                          {currencyService.format(subcatDisplayTotal)}
                                        </div>

                                        {!isViewOnly && (
                                          <>
                                            <button
                                              type="button"
                                              disabled={isSubPending}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                if (!isSubPending) {
                                                  handleOpenEditSubcategory(sec, cat, subcat);
                                                }
                                              }}
                                              title={`Edit subcategory ${subcat.name}`}
                                              style={{
                                                minWidth: 22,
                                                height: 22,
                                                padding: 0,
                                                borderRadius: 5,
                                                background: 'rgba(56, 189, 248, 0.1)',
                                                border: '1px solid rgba(56, 189, 248, 0.2)',
                                                color: '#38BDF8',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                cursor: 'pointer'
                                              }}
                                            >
                                              <Pencil size={11} />
                                            </button>

                                            <button
                                              type="button"
                                              disabled={isSubPending}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                if (!isSubPending) {
                                                  removeSubcategory(sec, cat.id, subcat.id);
                                                }
                                              }}
                                              title={`Delete subcategory ${subcat.name}`}
                                              style={{
                                                minWidth: 22,
                                                height: 22,
                                                padding: isSubPending ? '0 4px' : 0,
                                                borderRadius: 5,
                                                background: isSubPending ? 'rgba(239, 68, 68, 0.2)' : 'rgba(239, 68, 68, 0.08)',
                                                border: isSubPending ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid rgba(239, 68, 68, 0.15)',
                                                color: isSubPending ? '#EF4444' : '#F87171',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                cursor: 'pointer'
                                              }}
                                            >
                                              {isSubPending ? (
                                                <span style={{ fontSize: 9, fontWeight: 700, color: '#EF4444' }}>
                                                  {pendingSubItem?.secondsLeft}s
                                                </span>
                                              ) : (
                                                <Trash2 size={11} />
                                              )}
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    </div>

                                    {/* Subcategory Mini Monthly Pills */}
                                    <div
                                      style={{
                                        display: 'flex',
                                        gap: 5,
                                        overflowX: 'auto',
                                        paddingBottom: 2
                                      }}
                                    >
                                      {MONTHS.map((mName, mIdx) => {
                                        const val = subcatVals[mIdx] || 0;
                                        const isMActive = mIdx === mobileSelectedMonth;

                                        return (
                                          <button
                                            key={mName}
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setMobileSelectedMonth(mIdx);
                                              setMobileDrilldown({
                                                section: sec,
                                                category: cat,
                                                subcategory: subcat,
                                                monthIdx: mIdx
                                              });
                                            }}
                                            style={{
                                              background: isMActive ? 'rgba(37, 99, 235, 0.25)' : 'rgba(255, 255, 255, 0.04)',
                                              border: isMActive ? '1px solid #3B82F6' : '1px solid rgba(255, 255, 255, 0.06)',
                                              color: isMActive ? '#FFFFFF' : '#94A3B8',
                                              borderRadius: 6,
                                              padding: '3px 6px',
                                              fontSize: 9.5,
                                              fontWeight: 600,
                                              cursor: 'pointer',
                                              flexShrink: 0,
                                              whiteSpace: 'nowrap'
                                            }}
                                          >
                                            <span style={{ color: isMActive ? '#93C5FD' : '#64748B', marginRight: 3 }}>{mName}</span>
                                            <span style={{ color: val > 0 ? secColor : '#64748B' }}>
                                              {val > 0 ? currencyService.format(val) : '---'}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              })}

                              {!isViewOnly && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openAddCategoryModal(sec, 'subcategory', cat.name);
                                  }}
                                  style={{
                                    width: '100%',
                                    padding: '6px 10px',
                                    background: 'rgba(255, 255, 255, 0.02)',
                                    border: '1px dashed rgba(255, 255, 255, 0.12)',
                                    borderRadius: 7,
                                    color: '#93C5FD',
                                    fontSize: 11,
                                    fontWeight: 600,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: 5,
                                    cursor: 'pointer',
                                    marginTop: 4
                                  }}
                                >
                                  <Plus size={12} />
                                  <span>Add Subcategory to {cat.name}</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}

                  {!isViewOnly && (
                    <button
                      type="button"
                      onClick={() => openAddCategoryModal(sec, 'category')}
                      style={{
                        marginTop: 6,
                        width: '100%',
                        padding: '8px 12px',
                        background: secBg,
                        border: `1px dashed ${secColor}50`,
                        borderRadius: 10,
                        color: secColor,
                        fontSize: 11.5,
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        cursor: 'pointer'
                      }}
                    >
                      <Plus size={13} />
                      <span>Add {secTitle} Category</span>
                    </button>
                  )}
                </div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Quick Jump Button to Transactions Ledger */}
        <button
          type="button"
          onClick={() => setMobileTab('transactions')}
          style={{
            marginTop: 14,
            width: '100%',
            padding: '11px 14px',
            background: 'rgba(59, 130, 246, 0.12)',
            border: '1px solid rgba(59, 130, 246, 0.3)',
            borderRadius: 12,
            color: '#93C5FD',
            fontSize: 12.5,
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            cursor: 'pointer',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)'
          }}
        >
          <ReceiptText size={15} />
          <span>View Transactions Ledger ({filteredTransactions.length})</span>
          <ChevronRight size={15} />
        </button>
      </>
    ) : (
      /* Mobile Transactions Ledger View & Full Transaction Table */
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Sticky/Top Header for Transactions */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            background: 'var(--bg-card)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            borderRadius: 14,
            padding: '12px 14px',
            boxShadow: '0 4px 16px rgba(0, 0, 0, 0.2)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                background: 'rgba(16, 185, 129, 0.15)',
                color: '#10B981',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <ReceiptText size={16} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-primary)' }}>
                Transactions Ledger
              </div>
              <div style={{ fontSize: 10.5, color: '#94A3B8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Search, filter, and track items
              </div>
            </div>
          </div>

          {!isViewOnly && (
            <button
              type="button"
              onClick={() => onOpenNewTransaction()}
              style={{
                background: '#3B82F6',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: 8,
                padding: '7px 12px',
                fontSize: 11.5,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                cursor: 'pointer',
                flexShrink: 0,
                boxShadow: '0 2px 8px rgba(59, 130, 246, 0.4)'
              }}
            >
              <Plus size={14} />
              <span>Add</span>
            </button>
          )}
        </div>

        {/* Mobile Ledger Scope Sub-Tabs: [ Overall ] [ Credit Cards ] [ Loans & EMI ] */}
        <div
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            borderRadius: 10,
            padding: 3,
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 4
          }}
        >
          {[
            { id: 'overall', label: `Overall (${scopeCounts.overall})` },
            { id: 'credit_card', label: `Credit Cards (${scopeCounts.credit_card})` },
            { id: 'loans', label: `Loans & EMI (${scopeCounts.loans})` },
          ].map((sc) => {
            const active = ledgerScope === sc.id;
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => {
                  setLedgerScope(sc.id as any);
                  if (sc.id !== 'credit_card') setLedgerCardFilter('all');
                }}
                style={{
                  background: active ? '#6366F1' : 'transparent',
                  color: active ? '#FFFFFF' : 'var(--text-secondary)',
                  border: 'none',
                  borderRadius: 7,
                  padding: '6px 4px',
                  fontSize: 10.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  transition: 'all 0.15s ease'
                }}
              >
                {sc.label}
              </button>
            );
          })}
        </div>

        {/* Type Segmented Control: [ All ] [ Income ] [ Expenses ] [ Savings ] */}
        <div
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            borderRadius: 10,
            padding: 3,
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: 4
          }}
        >
          {[
            { id: 'all', label: 'All' },
            { id: 'income', label: 'Income' },
            { id: 'expense', label: 'Expense' },
            { id: 'savings', label: 'Savings' }
          ].map(tab => {
            const isActive = filterType === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterType(tab.id)}
                style={{
                  background: isActive ? '#3B82F6' : 'transparent',
                  color: isActive ? '#FFFFFF' : '#94A3B8',
                  border: 'none',
                  borderRadius: 7,
                  padding: '6px 0',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  textAlign: 'center',
                  transition: 'all 0.15s ease'
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Search Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            background: 'var(--bg-input)',
            border: '1px solid var(--border-color)',
            borderRadius: 10,
            padding: '8px 12px',
            gap: 8
          }}
        >
          <Search size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
          <input
            type="text"
            placeholder="Search transactions..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: 'var(--text-primary)',
              fontSize: 12.5,
              width: '100%'
            }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#94A3B8',
                cursor: 'pointer',
                padding: 0,
                display: 'flex',
                alignItems: 'center'
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Filters Row: Category Multi-Select + Date Popover + Amount Popover */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'nowrap' }}>
          {/* Category Multi-Select Button */}
          <button
            type="button"
            onClick={() => {
              setShowMobileCategoryModal(true);
              setShowDateFilterPopover(false);
              setShowAmountFilterPopover(false);
            }}
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 4,
              background: selectedCategories.length > 0 ? 'rgba(99, 102, 241, 0.15)' : 'var(--bg-input)',
              border: selectedCategories.length > 0 ? '1px solid #6366F1' : '1px solid var(--border-color)',
              color: selectedCategories.length > 0 ? '#6366F1' : 'var(--text-primary)',
              padding: '6px 8px',
              borderRadius: 8,
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              overflow: 'hidden'
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {selectedCategories.length === 0
                ? 'All Categories'
                : selectedCategories.length === 1
                  ? selectedCategories[0]
                  : `${selectedCategories.length} Categories`}
            </span>
            <ChevronDown size={12} style={{ flexShrink: 0 }} />
          </button>

          {showMobileCategoryModal && (
            <div
              onClick={() => setShowMobileCategoryModal(false)}
              style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(0, 0, 0, 0.5)',
                zIndex: 1200,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 16
              }}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  width: '100%',
                  maxWidth: 340,
                  maxHeight: '70vh',
                  background: document.documentElement.getAttribute('data-theme') === 'light' ? '#FFFFFF' : '#1E293B',
                  border: '1px solid var(--border-color)',
                  borderRadius: 14,
                  padding: 16,
                  boxShadow: '0 20px 40px rgba(0, 0, 0, 0.45)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-primary)' }}>
                    Select Categories ({selectedCategories.length || 'All'})
                  </span>
                  {selectedCategories.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedCategories([])}
                      style={{ background: 'none', border: 'none', color: '#EF4444', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                    >
                      Clear All
                    </button>
                  )}
                </div>
                <div style={{ overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 6, paddingRight: 4 }}>
                  {categoryFilterOptions.filter((c) => c !== 'All Categories').map((cat) => {
                    const checked = selectedCategories.includes(cat);
                    return (
                      <label
                        key={cat}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          padding: '8px 10px',
                          borderRadius: 8,
                          background: checked ? 'rgba(99, 102, 241, 0.12)' : 'var(--bg-input)',
                          border: `1px solid ${checked ? '#6366F1' : 'var(--border-color)'}`,
                          cursor: 'pointer',
                          fontSize: 12.5,
                          fontWeight: checked ? 700 : 500,
                          color: 'var(--text-primary)'
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedCategories((prev) =>
                              prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat]
                            )
                          }
                          style={{ accentColor: '#6366F1', width: 15, height: 15 }}
                        />
                        <span>{cat}</span>
                      </label>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => setShowMobileCategoryModal(false)}
                  style={{
                    width: '100%',
                    background: '#3B82F6',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: 8,
                    padding: '9px 12px',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Close
                </button>
              </div>
            </div>
          )}

          {/* Date Filter */}
          <div style={{ position: 'relative', flexShrink: 0 }} ref={dateFilterRef}>
            <button
              type="button"
              onClick={() => {
                setShowDateFilterPopover(open => !open);
                setShowAmountFilterPopover(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                background: fromDate || toDate ? 'rgba(99, 102, 241, 0.15)' : 'var(--bg-input)',
                border: fromDate || toDate ? '1px solid #6366F1' : '1px solid var(--border-color)',
                color: fromDate || toDate ? '#6366F1' : 'var(--text-primary)',
                padding: '6px 8px',
                borderRadius: 8,
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              <Calendar size={12} />
              <span>{getDateFilterLabel()}</span>
              {(fromDate || toDate) && (
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    setFromDate('');
                    setToDate('');
                  }}
                  style={{ display: 'flex', alignItems: 'center', marginLeft: 2 }}
                >
                  <X size={11} />
                </span>
              )}
            </button>

            {showDateFilterPopover && (
              <div
                style={{
                  position: 'fixed',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: 'calc(100vw - 32px)',
                  maxWidth: 350,
                  background: document.documentElement.getAttribute('data-theme') === 'light' ? '#FFFFFF' : '#1E293B',
                  border: '1px solid var(--border-color)',
                  borderRadius: 14,
                  padding: 16,
                  boxShadow: '0 20px 44px rgba(0, 0, 0, 0.45)',
                  zIndex: 1200,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--text-primary)' }}>
                  FILTER BY DATE
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: 3 }}>From:</span>
                    <input
                      type="date"
                      value={fromDate}
                      onChange={(e) => setFromDate(e.target.value)}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                        borderRadius: 6,
                        padding: '6px 6px',
                        fontSize: 11
                      }}
                    />
                  </div>
                  <div>
                    <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: 3 }}>To:</span>
                    <input
                      type="date"
                      value={toDate}
                      onChange={(e) => setToDate(e.target.value)}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                        borderRadius: 6,
                        padding: '6px 6px',
                        fontSize: 11
                      }}
                    />
                  </div>
                </div>
                {/* Single Unified Dual-Thumb Day Range Slider */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
                    <span>From: Day {fromDate ? Number(fromDate.split('-')[2]) || 1 : 1}</span>
                    <span>To: Day {toDate ? Number(toDate.split('-')[2]) || 31 : 31}</span>
                  </div>
                  {(() => {
                    const fromDay = fromDate ? Number(fromDate.split('-')[2]) || 1 : 1;
                    const toDay = toDate ? Number(toDate.split('-')[2]) || 31 : 31;
                    const leftPct = ((fromDay - 1) / 30) * 100;
                    const rightPct = ((toDay - 1) / 30) * 100;
                    return (
                      <div style={{ position: 'relative', height: 24, display: 'flex', alignItems: 'center' }}>
                        <style>{`
                          .ft-dual-range {
                            position: absolute;
                            left: 0;
                            top: 0;
                            width: 100% !important;
                            pointer-events: none;
                            -webkit-appearance: none !important;
                            appearance: none !important;
                            background: transparent !important;
                            border: none !important;
                            box-shadow: none !important;
                            padding: 0 !important;
                            margin: 0 !important;
                            height: 24px;
                            outline: none !important;
                          }
                          .ft-dual-range::-webkit-slider-thumb {
                            pointer-events: auto;
                            -webkit-appearance: none;
                            appearance: none;
                            width: 16px;
                            height: 16px;
                            border-radius: 50%;
                            background: #3B82F6;
                            border: 2px solid #FFFFFF;
                            box-shadow: 0 1px 4px rgba(0,0,0,0.3);
                            cursor: pointer;
                          }
                        `}</style>
                        <div style={{ position: 'absolute', left: 0, right: 0, height: 5, borderRadius: 999, background: 'var(--border-color)' }} />
                        <div
                          style={{
                            position: 'absolute',
                            left: `${leftPct}%`,
                            width: `${Math.max(0, rightPct - leftPct)}%`,
                            height: 5,
                            borderRadius: 999,
                            background: '#3B82F6'
                          }}
                        />
                        <input
                          type="range"
                          className="ft-dual-range"
                          min={1}
                          max={31}
                          value={fromDay}
                          onChange={(e) => {
                            const d = Math.min(Number(e.target.value), toDay);
                            const base = (fromDate || toDate || `${selectedYear}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`).slice(0, 7);
                            setFromDate(`${base}-${String(d).padStart(2, '0')}`);
                          }}
                        />
                        <input
                          type="range"
                          className="ft-dual-range"
                          min={1}
                          max={31}
                          value={toDay}
                          onChange={(e) => {
                            const d = Math.max(Number(e.target.value), fromDay);
                            const base = (toDate || fromDate || `${selectedYear}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`).slice(0, 7);
                            setToDate(`${base}-${String(d).padStart(2, '0')}`);
                          }}
                        />
                      </div>
                    );
                  })()}
                </div>

                {/* Quick Pick Presets */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                    Quick Pick
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {[
                      {
                        label: '1 Day',
                        onClick: () => {
                          const d = new Date().toISOString().slice(0, 10);
                          setFromDate(d);
                          setToDate(d);
                        }
                      },
                      {
                        label: '1 Week',
                        onClick: () => {
                          const now = new Date();
                          const prev = new Date(now);
                          prev.setDate(now.getDate() - 6);
                          setFromDate(prev.toISOString().slice(0, 10));
                          setToDate(now.toISOString().slice(0, 10));
                        }
                      },
                      {
                        label: '1 Month',
                        onClick: () => {
                          const now = new Date();
                          const start = new Date(now.getFullYear(), now.getMonth(), 1);
                          setFromDate(start.toISOString().slice(0, 10));
                          setToDate(now.toISOString().slice(0, 10));
                        }
                      },
                      {
                        label: '6 Months',
                        onClick: () => {
                          const now = new Date();
                          const start = new Date(now);
                          start.setMonth(now.getMonth() - 6);
                          setFromDate(start.toISOString().slice(0, 10));
                          setToDate(now.toISOString().slice(0, 10));
                        }
                      },
                      {
                        label: 'All',
                        onClick: () => {
                          setFromDate('');
                          setToDate('');
                        }
                      }
                    ].map((q) => (
                      <button
                        key={q.label}
                        type="button"
                        onClick={q.onClick}
                        style={{
                          padding: '4px 8px',
                          borderRadius: 6,
                          border: '1px solid var(--border-color)',
                          background: 'var(--bg-input)',
                          color: 'var(--text-primary)',
                          fontSize: 10.5,
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={() => { setFromDate(''); setToDate(''); setShowDateFilterPopover(false); }}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#94A3B8',
                      fontSize: 11,
                      cursor: 'pointer'
                    }}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDateFilterPopover(false)}
                    style={{
                      background: '#3B82F6',
                      color: '#fff',
                      border: 'none',
                      borderRadius: 6,
                      padding: '4px 10px',
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Amount Filter */}
          <div style={{ position: 'relative', flexShrink: 0 }} ref={amountFilterRef}>
            <button
              type="button"
              onClick={() => {
                setShowAmountFilterPopover(open => !open);
                setShowDateFilterPopover(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                background: minAmount || maxAmount ? 'rgba(99, 102, 241, 0.15)' : 'var(--bg-input)',
                border: minAmount || maxAmount ? '1px solid #6366F1' : '1px solid var(--border-color)',
                color: minAmount || maxAmount ? '#6366F1' : 'var(--text-primary)',
                padding: '6px 8px',
                borderRadius: 8,
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              <SlidersHorizontal size={12} />
              <span>{getAmountFilterLabel()}</span>
              {(minAmount || maxAmount) && (
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    setMinAmount('');
                    setMaxAmount('');
                  }}
                  style={{ display: 'flex', alignItems: 'center', marginLeft: 2 }}
                >
                  <X size={11} />
                </span>
              )}
            </button>

            {showAmountFilterPopover && (
              <div
                style={{
                  position: 'fixed',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: 'calc(100vw - 32px)',
                  maxWidth: 350,
                  background: document.documentElement.getAttribute('data-theme') === 'light' ? '#FFFFFF' : '#1E293B',
                  border: '1px solid var(--border-color)',
                  borderRadius: 14,
                  padding: 16,
                  boxShadow: '0 20px 44px rgba(0, 0, 0, 0.45)',
                  zIndex: 1200,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10
                }}
              >
                <div style={{ fontSize: 11.5, fontWeight: 700, color: '#94A3B8' }}>
                  QUICK PRESETS
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {[
                    { key: 'all', label: 'All' },
                    { key: 'under_1k', label: `< ${activeCurSym}1k` },
                    { key: '1k_5k', label: `${activeCurSym}1k-5k` },
                    { key: '5k_20k', label: `${activeCurSym}5k-20k` },
                    { key: 'above_20k', label: `> ${activeCurSym}20k` },
                  ].map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyAmountPreset(p.key as any)}
                      style={{
                        padding: '4px 8px',
                        borderRadius: 6,
                        border: '1px solid rgba(255, 255, 255, 0.08)',
                        background: 'rgba(255, 255, 255, 0.04)',
                        color: 'var(--text-primary)',
                        fontSize: 11,
                        cursor: 'pointer'
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    type="number"
                    placeholder="Min"
                    value={minAmount}
                    onChange={(e) => setMinAmount(e.target.value)}
                    style={{
                      flex: 1,
                      background: 'rgba(15, 23, 42, 0.9)',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      color: 'var(--text-primary)',
                      borderRadius: 6,
                      padding: '5px 8px',
                      fontSize: 11.5
                    }}
                  />
                  <span style={{ color: '#64748B' }}>-</span>
                  <input
                    type="number"
                    placeholder="Max"
                    value={maxAmount}
                    onChange={(e) => setMaxAmount(e.target.value)}
                    style={{
                      flex: 1,
                      background: 'rgba(15, 23, 42, 0.9)',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      color: 'var(--text-primary)',
                      borderRadius: 6,
                      padding: '5px 8px',
                      fontSize: 11.5
                    }}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => { setMinAmount(''); setMaxAmount(''); setShowAmountFilterPopover(false); }}
                    style={{ background: 'transparent', border: 'none', color: '#94A3B8', fontSize: 11, cursor: 'pointer' }}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAmountFilterPopover(false)}
                    style={{ background: '#3B82F6', color: '#fff', border: 'none', borderRadius: 6, padding: '4px 10px', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Status bar: clear filters & count */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>
            Showing {filteredTransactions.length} of {rawTransactions.length} transactions
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              style={{
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#EF4444',
                padding: '4px 8px',
                borderRadius: 6,
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 4
              }}
            >
              <RotateCcw size={11} />
              <span>Clear</span>
            </button>
          )}
        </div>

        {/* Transactions Table */}
        <div
          style={{
            background: 'var(--bg-card)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            borderRadius: 14,
            overflow: 'hidden',
            boxShadow: '0 4px 16px rgba(0, 0, 0, 0.2)'
          }}
        >
          <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
            <table className="transactions-table" style={{ width: '100%', minWidth: 780, textAlign: 'left', tableLayout: 'fixed' }}>
              <colgroup>
                <col style={{ width: '12%' }} />
                <col style={{ width: '11%' }} />
                <col style={{ width: '18%' }} />
                <col style={{ width: '18%' }} />
                <col style={{ width: '23%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '5%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th style={{ textAlign: 'center', verticalAlign: 'middle' }}>Date</th>
                  <th style={{ textAlign: 'center', verticalAlign: 'middle' }}>Type</th>
                  <th style={{ textAlign: 'center', verticalAlign: 'middle' }}>Category</th>
                  <th style={{ textAlign: 'center', verticalAlign: 'middle' }}>Description</th>
                  <th style={{ textAlign: 'center', verticalAlign: 'middle' }}>Payment Mode</th>
                  <th style={{ textAlign: 'center', verticalAlign: 'middle' }}>Amount</th>
                  <th style={{ textAlign: 'center', verticalAlign: 'middle', minWidth: 78, whiteSpace: 'nowrap', padding: '10px 10px' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {loadingTransactions && rawTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: '30px', color: '#64748B' }}>
                      Loading transactions...
                    </td>
                  </tr>
                ) : filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: '30px', color: '#64748B' }}>
                      No transactions found matching your criteria.
                    </td>
                  </tr>
                ) : (
                  <>
                    {paginatedTransactions.map((t, idx) => {
                      const isTxPending = pendingDeleteKeys.has(`tx-${t.id}`);
                      const pendingTxItem = isTxPending
                        ? pendingDeletions.find((p) => p.targetKey === `tx-${t.id}`)
                        : null;
                      const section = getSection(t);

                      return (
                        <tr
                          key={t.id || idx}
                          style={isTxPending ? { opacity: 0.45, filter: 'grayscale(0.6)', textDecoration: 'line-through' } : undefined}
                        >
                          <td style={{ textAlign: 'center', color: '#94A3B8', whiteSpace: 'nowrap' }}>
                            {formatDate(t.date)}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                                padding: '3px 6px',
                                borderRadius: 5,
                                fontSize: 10.5,
                                fontWeight: 700,
                                background:
                                  section === 'income'
                                    ? 'rgba(16, 185, 129, 0.15)'
                                    : section === 'savings'
                                    ? 'rgba(59, 130, 246, 0.15)'
                                    : 'rgba(239, 68, 68, 0.15)',
                                color:
                                  section === 'income'
                                    ? '#10B981'
                                    : section === 'savings'
                                    ? '#60A5FA'
                                    : '#EF4444',
                              }}
                            >
                              {section === 'income' ? (
                                <ArrowUpRight size={12} />
                              ) : section === 'savings' ? (
                                <PiggyBank size={12} />
                              ) : (
                                <ArrowDownRight size={12} />
                              )}
                              {section.toUpperCase()}
                            </span>
                          </td>
                          <td style={{ fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 0, padding: '10px 8px' }}>
                            <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.category}</div>
                            {t.subcategory ? (
                              <div style={{ fontSize: 10, color: '#64748B', fontWeight: 400, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {t.subcategory}
                              </div>
                            ) : null}
                          </td>
                          <td style={{ textAlign: 'center', color: '#94A3B8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 0, padding: '10px 8px' }} title={t.description || ''}>
                            {t.description || '—'}
                          </td>
                          <td
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              maxWidth: 0,
                              padding: '10px 8px'
                            }}
                            title={`${formatPaymentModeName(t.paymentMode)}${t.card ? ` (${t.card})` : ''}`}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', color: '#94A3B8', fontSize: 11.5, maxWidth: '100%', overflow: 'hidden' }}>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {formatPaymentModeName(t.paymentMode)}
                                {t.card ? ` (${t.card})` : ''}
                              </span>
                            </span>
                          </td>
                          <td
                            style={{
                              textAlign: 'right',
                              fontWeight: 700,
                              whiteSpace: 'nowrap',
                              padding: '10px 12px 10px 6px',
                              color:
                                t.type === 'income'
                                  ? '#10B981'
                                  : t.type === 'savings'
                                  ? '#60A5FA'
                                  : '#EF4444',
                            }}
                          >
                            {t.type === 'income' ? '+' : '-'}
                            {currency(t.amount)}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            {!isViewOnly ? (
                              <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                                <button
                                  type="button"
                                  disabled={isTxPending}
                                  onClick={() => handleEditTransaction(t)}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: isTxPending ? 'rgba(255, 255, 255, 0.2)' : '#94A3B8',
                                    cursor: isTxPending ? 'not-allowed' : 'pointer',
                                    padding: 3,
                                    borderRadius: 4,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                  }}
                                  title="Update transaction"
                                >
                                  <Pencil size={13} />
                                </button>
                                {isTxPending ? (
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                    <span style={{ fontSize: 9.5, fontWeight: 700, color: '#EF4444' }}>
                                      {pendingTxItem?.secondsLeft}s
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => pendingTxItem && handleUndoDeletionItem(pendingTxItem.id)}
                                      style={{
                                        background: 'rgba(59, 130, 246, 0.2)',
                                        border: '1px solid rgba(59, 130, 246, 0.4)',
                                        borderRadius: 4,
                                        color: '#60A5FA',
                                        fontSize: 9.5,
                                        fontWeight: 700,
                                        padding: '1px 5px',
                                        cursor: 'pointer'
                                      }}
                                      title="Undo delete"
                                    >
                                      Undo
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTransaction(t.id)}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      color: '#94A3B8',
                                      cursor: 'pointer',
                                      padding: 3,
                                      borderRadius: 4,
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center'
                                    }}
                                    title="Delete transaction"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span style={{ fontSize: 10, color: '#64748B' }}>View</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {paginatedTransactions.length < 5 &&
                      Array.from({ length: 5 - paginatedTransactions.length }).map((_, emptyIdx) => (
                        <tr key={`empty-row-${emptyIdx}`} className="empty-placeholder-row">
                          <td style={{ height: 44 }}>&nbsp;</td>
                          <td>&nbsp;</td>
                          <td>&nbsp;</td>
                          <td>&nbsp;</td>
                          <td>&nbsp;</td>
                          <td>&nbsp;</td>
                          <td>&nbsp;</td>
                        </tr>
                      ))}
                  </>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          {filteredTransactions.length > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                padding: '10px 14px',
                borderTop: '1px solid var(--border-color)',
                background: 'var(--bg-secondary)',
                fontSize: 11.5,
                color: 'var(--text-secondary)'
              }}
            >
              <span>
                <strong>{(safeCurrentPage - 1) * pageSize + 1}</strong>-<strong>{Math.min(safeCurrentPage * pageSize, filteredTransactions.length)}</strong> of <strong>{filteredTransactions.length}</strong>
              </span>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  style={{
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-color)',
                    color: 'var(--text-primary)',
                    borderRadius: 6,
                    padding: '3px 6px',
                    fontSize: 11,
                    cursor: 'pointer'
                  }}
                >
                  <option value={10}>10 / page</option>
                  <option value={20}>20 / page</option>
                  <option value={50}>50 / page</option>
                </select>

                {totalPages > 1 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <button
                      type="button"
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={safeCurrentPage === 1}
                      style={{
                        padding: '3px 8px',
                        borderRadius: 5,
                        border: '1px solid var(--border-color)',
                        background: safeCurrentPage === 1 ? 'transparent' : 'var(--bg-input)',
                        color: safeCurrentPage === 1 ? 'var(--text-muted)' : 'var(--text-primary)',
                        cursor: safeCurrentPage === 1 ? 'not-allowed' : 'pointer',
                        fontSize: 11
                      }}
                    >
                      Prev
                    </button>
                    <span style={{ fontSize: 11, color: 'var(--text-primary)' }}>
                      {safeCurrentPage}/{totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                      disabled={safeCurrentPage === totalPages}
                      style={{
                        padding: '3px 8px',
                        borderRadius: 5,
                        border: '1px solid var(--border-color)',
                        background: safeCurrentPage === totalPages ? 'transparent' : 'var(--bg-input)',
                        color: safeCurrentPage === totalPages ? 'var(--text-muted)' : 'var(--text-primary)',
                        cursor: safeCurrentPage === totalPages ? 'not-allowed' : 'pointer',
                        fontSize: 11
                      }}
                    >
                      Next
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Back to Budget Planner button */}
        <button
          type="button"
          onClick={() => setMobileTab('budget')}
          style={{
            marginTop: 6,
            width: '100%',
            padding: '10px 14px',
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 10,
            color: 'var(--text-primary)',
            fontSize: 12,
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            cursor: 'pointer'
          }}
        >
          <ChevronLeft size={14} />
          <span>Back to Budget Planner</span>
        </button>
      </div>
    )}
      </div>
    );
  };

  // Figma Mobile Drilldown Sheet: Month Transactions (Image 2)
  const renderMobileDrilldownSheet = () => {
    if (!mobileDrilldown) return null;
    const isInc = mobileDrilldown.section === 'income';
    const isSav = mobileDrilldown.section === 'savings';
    const secColor = isInc ? '#10B981' : isSav ? '#8B5CF6' : '#EF4444';

    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(3px)',
          zIndex: 9000,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-end',
          boxSizing: 'border-box'
        }}
        onClick={() => setMobileDrilldown(null)}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            background: 'var(--bg-card)',
            borderTop: '1px solid rgba(255, 255, 255, 0.15)',
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            height: '86vh',
            maxHeight: '86vh',
            display: 'flex',
            flexDirection: 'column',
            padding: '16px 16px 20px',
            boxSizing: 'border-box',
            boxShadow: '0 -8px 32px rgba(0, 0, 0, 0.5)',
            position: 'relative'
          }}
        >
          {/* Sheet Handle */}
          <div
            style={{
              width: 36,
              height: 4,
              borderRadius: 2,
              background: 'rgba(255, 255, 255, 0.2)',
              margin: '0 auto 12px'
            }}
          />

          {/* Top Breadcrumb & Close */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#38BDF8' }}>
              {mobileDrilldown.category.name} / {mobileDrilldown.subcategory.name}
            </div>
            <button
              type="button"
              onClick={() => setMobileDrilldown(null)}
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                color: '#94A3B8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer'
              }}
            >
              <X size={14} />
            </button>
          </div>

          {/* Header Title: Dec Transactions */}
          <h2 style={{ fontSize: 18, fontWeight: 900, color: 'var(--text-primary)', margin: '2px 0 6px' }}>
            {mobileDrilldown.monthIdx !== null ? `${MONTHS[mobileDrilldown.monthIdx]} Transactions` : `${selectedYear} Transactions`}
          </h2>

          {/* Subtitle row: 2 transactions • ₹60,000 */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <span style={{ fontSize: 12, color: '#94A3B8' }}>
              {drilldownItems.length} {drilldownItems.length === 1 ? 'transaction' : 'transactions'}
            </span>
            <span style={{ fontSize: 16, fontWeight: 900, color: secColor }}>
              {currencyService.format(drilldownTotal)}
            </span>
          </div>

          {/* Transactions List */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              minHeight: 0,
              paddingRight: 2
            }}
          >
            {drilldownItems.length === 0 ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '36px 12px',
                  textAlign: 'center',
                  color: '#64748B'
                }}
              >
                <ReceiptText size={28} style={{ color: '#334155', marginBottom: 8 }} />
                <div style={{ fontSize: 13, fontWeight: 700, color: '#94A3B8' }}>
                  No transactions found
                </div>
                <div style={{ fontSize: 11, marginTop: 4 }}>
                  Tap below to add a transaction {mobileDrilldown.monthIdx !== null ? `in ${MONTHS[mobileDrilldown.monthIdx]}` : `in ${selectedYear}`}
                </div>
              </div>
            ) : (
              drilldownItems.map(item => {
                const targetDeleteKey = mode === 'actual'
                  ? `tx-${item.raw?.id}`
                  : (item.raw?.isDirect ? `plan-direct-${item.raw.subcategory?.id}-${item.raw.month}` : `btx-${item.raw?.id}`);
                const isItemPending = item.raw ? pendingDeleteKeys.has(targetDeleteKey) : false;
                const pendingItem = isItemPending ? pendingDeletions.find((p) => p.targetKey === targetDeleteKey) : null;

                return (
                  <div
                    key={item.id}
                    style={{
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 10,
                      padding: '10px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      opacity: isItemPending ? 0.45 : 1
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      {/* Day Badge */}
                      <div
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 6,
                          background: 'rgba(30, 41, 59, 0.8)',
                          border: '1px solid rgba(255, 255, 255, 0.1)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#38BDF8',
                          fontSize: 12,
                          fontWeight: 800,
                          flexShrink: 0
                        }}
                      >
                        {item.day}
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 700,
                            color: 'var(--text-primary)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                        >
                          {item.description}
                        </div>
                        <div style={{ fontSize: 10.5, color: '#94A3B8', marginTop: 1 }}>
                          {item.paymentMode}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: secColor }}>
                        {currencyService.format(item.amount)}
                      </div>

                      {!isViewOnly && item.raw && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          {isItemPending ? (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                              <span style={{ fontSize: 10, fontWeight: 800, color: '#EF4444' }}>
                                {pendingItem?.secondsLeft}s
                              </span>
                              <button
                                type="button"
                                onClick={() => pendingItem && handleUndoDeletionItem(pendingItem.id)}
                                style={{
                                  padding: '2px 7px',
                                  borderRadius: 5,
                                  background: 'rgba(59, 130, 246, 0.2)',
                                  border: '1px solid rgba(59, 130, 246, 0.4)',
                                  color: '#93C5FD',
                                  fontSize: 10,
                                  fontWeight: 700,
                                  cursor: 'pointer'
                                }}
                                title="Undo delete"
                              >
                                Undo
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  if (mode === 'actual') {
                                    handleEditTransaction(item.raw);
                                  } else {
                                    handleOpenEditBudgetPlan(item);
                                  }
                                }}
                                style={{
                                  width: 28,
                                  height: 28,
                                  borderRadius: 6,
                                  background: 'rgba(59, 130, 246, 0.15)',
                                  border: '1px solid rgba(59, 130, 246, 0.25)',
                                  color: '#93C5FD',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer'
                                }}
                                title={mode === 'actual' ? 'Edit transaction' : 'Edit planned transaction'}
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (mode === 'actual') {
                                    handleDeleteTransaction(item.raw.id);
                                  } else {
                                    handleDeleteBudgetPlan(item);
                                  }
                                }}
                                style={{
                                  width: 28,
                                  height: 28,
                                  borderRadius: 6,
                                  background: 'rgba(239, 68, 68, 0.12)',
                                  border: '1px solid rgba(239, 68, 68, 0.25)',
                                  color: '#EF4444',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer'
                                }}
                                title={mode === 'actual' ? 'Delete transaction' : 'Delete planned transaction'}
                              >
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Bottom Floating Action Button: + Add Transaction */}
          <div style={{ marginTop: 14, paddingTop: 10, borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
            <button
              type="button"
              onClick={() => {
                if (mode === 'actual') {
                  onOpenNewTransaction(
                    mobileDrilldown.category.name,
                    mobileDrilldown.subcategory.name,
                    mobileDrilldown.section
                  );
                  setMobileDrilldown(null);
                } else {
                  handleOpenAddBudgetPlan();
                }
              }}
              style={{
                width: '100%',
                background: mode === 'actual' ? '#0D9488' : '#2563EB',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: 12,
                padding: '12px 16px',
                fontSize: 13.5,
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
                cursor: 'pointer',
                boxShadow: mode === 'actual' ? '0 4px 16px rgba(13, 148, 136, 0.35)' : '0 4px 16px rgba(37, 99, 235, 0.35)',
                transition: 'all 0.15s ease'
              }}
            >
              <Plus size={16} />
              <span>{mode === 'actual' ? 'Add Transaction' : 'Add Planned Transaction'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Figma Mobile Planned Budget Transaction Modal
  const renderEditingBudgetPlanModal = () => {
    if (!editingBudgetPlan) return null;

    const isNew = !editingBudgetPlan.transaction && !editingBudgetPlan.isDirect;
    const effectiveMonthName = MONTHS[editingBudgetPlan.monthIdx] || MONTHS[0];

    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.8)',
          backdropFilter: 'blur(4px)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
          boxSizing: 'border-box'
        }}
        onClick={() => setEditingBudgetPlan(null)}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            background: '#0F172A',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            borderRadius: 16,
            width: '100%',
            maxWidth: 420,
            boxShadow: '0 20px 48px rgba(0, 0, 0, 0.7)',
            padding: '20px 18px',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            gap: 14
          }}
        >
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  background: 'rgba(59, 130, 246, 0.15)',
                  border: '1px solid rgba(59, 130, 246, 0.3)',
                  color: '#60A5FA',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                {isNew ? <Plus size={16} /> : <Pencil size={15} />}
              </div>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-primary)' }}>
                  {isNew ? 'Add Planned Budget' : 'Edit Planned Budget'}
                </div>
                <div style={{ fontSize: 11, color: '#94A3B8' }}>
                  {editingBudgetPlan.subcategory.name} • {effectiveMonthName} {selectedYear}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setEditingBudgetPlan(null)}
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                color: '#94A3B8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer'
              }}
            >
              <X size={14} />
            </button>
          </div>

          {/* Form fields */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveBudgetPlan(editingBudgetPlan);
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 12, margin: 0 }}
          >
            {/* Description / Name */}
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#94A3B8', marginBottom: 5 }}>
                Description / Title
              </label>
              <input
                type="text"
                value={editingBudgetPlan.name}
                onChange={(e) =>
                  setEditingBudgetPlan(prev => prev ? { ...prev, name: e.target.value } : null)
                }
                placeholder="e.g. Rent, Grocery allowance, Bill"
                required
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  background: 'rgba(30, 41, 59, 0.7)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: 8,
                  padding: '9px 12px',
                  color: 'var(--text-primary)',
                  fontSize: 13,
                  outline: 'none'
                }}
              />
            </div>

            {/* Planned Amount */}
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#94A3B8', marginBottom: 5 }}>
                Planned Amount (₹)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={editingBudgetPlan.amount}
                onChange={(e) =>
                  setEditingBudgetPlan(prev => prev ? { ...prev, amount: e.target.value } : null)
                }
                placeholder="0.00"
                required
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  background: 'rgba(30, 41, 59, 0.7)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: 8,
                  padding: '9px 12px',
                  color: '#10B981',
                  fontSize: 15,
                  fontWeight: 700,
                  outline: 'none'
                }}
              />
            </div>

            {/* Month & Day row */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {/* Month Selector */}
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#94A3B8', marginBottom: 5 }}>
                  Month
                </label>
                <select
                  value={editingBudgetPlan.monthIdx}
                  onChange={(e) =>
                    setEditingBudgetPlan(prev => prev ? { ...prev, monthIdx: Number(e.target.value) } : null)
                  }
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    background: 'rgba(30, 41, 59, 0.7)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    borderRadius: 8,
                    padding: '9px 10px',
                    color: 'var(--text-primary)',
                    fontSize: 12.5,
                    outline: 'none',
                    cursor: 'pointer'
                  }}
                >
                  {MONTHS.map((m, idx) => (
                    <option key={m} value={idx}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              {/* Day of Month */}
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#94A3B8', marginBottom: 5 }}>
                  Day of Month (Due Day)
                </label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={editingBudgetPlan.day}
                  onChange={(e) =>
                    setEditingBudgetPlan(prev => prev ? { ...prev, day: e.target.value } : null)
                  }
                  placeholder="01"
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    background: 'rgba(30, 41, 59, 0.7)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    borderRadius: 8,
                    padding: '9px 12px',
                    color: 'var(--text-primary)',
                    fontSize: 13,
                    outline: 'none'
                  }}
                />
              </div>
            </div>

            {/* Payment Mode */}
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#94A3B8', marginBottom: 5 }}>
                Payment Method / Mode
              </label>
              <select
                value={editingBudgetPlan.paymentMode}
                onChange={(e) =>
                  setEditingBudgetPlan(prev => prev ? { ...prev, paymentMode: e.target.value } : null)
                }
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  background: 'rgba(30, 41, 59, 0.7)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: 8,
                  padding: '9px 10px',
                  color: 'var(--text-primary)',
                  fontSize: 12.5,
                  outline: 'none',
                  cursor: 'pointer'
                }}
              >
                {paymentModeOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Actions */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <button
                type="button"
                onClick={() => setEditingBudgetPlan(null)}
                style={{
                  padding: '8px 14px',
                  borderRadius: 8,
                  background: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  color: '#94A3B8',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{
                  padding: '8px 18px',
                  borderRadius: 8,
                  background: '#2563EB',
                  border: 'none',
                  color: '#FFFFFF',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: '0 2px 10px rgba(37, 99, 235, 0.4)'
                }}
              >
                {isNew ? 'Add Budget Plan' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  };

  // Conditional Rendering: Figma Mobile View when on mobile or when toggled
  if (isMobileEffective) {
    return (
      <main className="budget-planning-page" style={{ paddingBottom: 60, minHeight: '100vh', background: 'var(--bg-primary)' }}>
        {renderMobileView()}
        {renderMobileDrilldownSheet()}
        {renderEditingBudgetPlanModal()}

        {/* Undo Delete 5-Second Countdown Toasts in Mobile View */}
        {pendingDeletions.length > 0 && (
          <div className="undo-toast-container">
            {pendingDeletions.map((item) => (
              <div key={item.id} className="undo-delete-toast" role="status" aria-live="polite">
                <div className="undo-countdown-badge">{item.secondsLeft}s</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.name}
                  </span>
                  <span style={{ fontSize: 10.5, color: '#94a3b8' }}>Tap undo to restore</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleUndoDeletionItem(item.id)}
                  className="undo-button-action"
                  title="Cancel deletion (Undo)"
                >
                  <RotateCcw size={12} />
                  <span>Undo</span>
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Edit Transaction Modal */}
        <TransactionModal
          isOpen={isEditModalOpen}
          onClose={() => {
            setIsEditModalOpen(false);
            setEditingTransaction(null);
          }}
          onSuccess={() => {
            loadAllData(true);
            setIsEditModalOpen(false);
            setEditingTransaction(null);
          }}
          transactionToEdit={editingTransaction}
        />

        {/* Category & Subcategory Modal */}
        <CategoryModal
          isOpen={isCategoryModalOpen}
          onClose={() => setIsCategoryModalOpen(false)}
          onSuccess={() => {
            loadAllData();
            setIsCategoryModalOpen(false);
          }}
          initialMode={categoryModalInitialMode}
          initialSection={categoryModalInitialSection}
          initialCategoryName={categoryModalInitialCategoryName}
          categoriesBySection={modalCategoriesBySection}
        />

        {/* Edit Category / Subcategory Modal */}
        <EditCategoryModal
          isOpen={isEditCategoryModalOpen}
          onClose={() => {
            setIsEditCategoryModalOpen(false);
            setEditingCategoryTarget(null);
          }}
          onSave={handleSaveCategoryRename}
          target={editingCategoryTarget}
          existingNames={
            editingCategoryTarget
              ? editingCategoryTarget.type === 'category'
                ? (sections[editingCategoryTarget.section] || []).map((c) => c.name)
                : (sections[editingCategoryTarget.section] || [])
                    .find((c) => c.id === editingCategoryTarget.categoryId)
                    ?.subcategories.map((s) => s.name) || []
              : []
          }
        />
      </main>
    );
  }

  return (
    <main className="budget-planning-page" style={{ paddingTop: 14, paddingBottom: 60 }}>
      {/* SECTION 2: TRANSACTIONS LEDGER */}
      {(viewMode === 'combined' || viewMode === 'transactions') && (
        <section
          ref={transactionsSectionRef}
          id="transactions-ledger-section"
        >
          {/* Sticky Header for Transactions controls */}
          <div className="sticky-section-header transactions-section-sticky-bar" style={{ alignItems: 'center', justifyContent: 'space-between', padding: '10px 24px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 5 }}>
              {/* Row 1: Transactions Title */}
              <div
                className="section-title-clickable"
                onClick={() => scrollToSection('transactions')}
                title="Click to scroll to start of Transactions"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: 'pointer',
                  userSelect: 'none',
                  padding: '1px 2px',
                  borderRadius: 6,
                }}
              >
                <div
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    background: 'rgba(16, 185, 129, 0.15)',
                    color: 'var(--accent-green)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ReceiptText size={13} />
                </div>
                <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.2 }}>
                  Transactions
                </span>
              </div>

              {/* Row 2: Overall / Credit Card / Loan & EMI Toggle */}
              <div className="segmented-control" style={{ padding: 2, display: 'inline-flex', gap: 2 }}>
                {[
                  { id: 'overall', label: 'Overall Transactions', count: scopeCounts.overall },
                  { id: 'credit_card', label: 'Credit Card Transactions', count: scopeCounts.credit_card },
                  { id: 'loans', label: 'Loan & EMI Transactions', count: scopeCounts.loans },
                ].map((sc) => {
                  const isActive = ledgerScope === sc.id;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      className={`segmented-btn ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        setLedgerScope(sc.id as any);
                        if (sc.id !== 'credit_card') setLedgerCardFilter('all');
                      }}
                      style={{
                        padding: '3px 9px',
                        fontSize: 11.5,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      <span>{sc.label}</span>
                      <span
                        style={{
                          fontSize: 10,
                          padding: '1px 6px',
                          borderRadius: 999,
                          background: isActive ? 'rgba(255,255,255,0.2)' : 'var(--bg-secondary)',
                          color: isActive ? '#FFFFFF' : 'var(--text-secondary)',
                        }}
                      >
                        {sc.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div className="segmented-control">
                <button
                  className={`segmented-btn ${filterType === 'all' ? 'active' : ''}`}
                  onClick={() => setFilterType('all')}
                >
                  All
                </button>
                <button
                  className={`segmented-btn ${filterType === 'income' ? 'active' : ''}`}
                  onClick={() => setFilterType('income')}
                >
                  Income
                </button>
                <button
                  className={`segmented-btn ${filterType === 'expense' ? 'active' : ''}`}
                  onClick={() => setFilterType('expense')}
                >
                  Expenses
                </button>
                <button
                  className={`segmented-btn ${filterType === 'savings' ? 'active' : ''}`}
                  onClick={() => setFilterType('savings')}
                >
                  Savings
                </button>
              </div>

              <button
                className="btn-primary"
                onClick={() => onOpenNewTransaction()}
                style={{ padding: '6px 14px', fontSize: 12 }}
              >
                <Plus size={15} />
                <span>Add Transaction</span>
              </button>
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div
            className="transactions-filter-toolbar"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              padding: '10px 24px',
            }}
          >
            {/* Left: Compact Search Input */}
            <div
              style={{
                width: 210,
                height: 32,
                boxSizing: 'border-box',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                background: 'var(--bg-input)',
                border: '1px solid var(--border-color)',
                borderRadius: 8,
                padding: '0 10px',
                gap: 6,
              }}
            >
              <Search size={13} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
              <input
                type="text"
                className="transactions-search-input"
                placeholder="Search transactions..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  border: 'none',
                  boxShadow: 'none',
                  background: 'transparent',
                  outline: 'none',
                  color: 'var(--text-primary)',
                  width: '100%',
                  padding: 0,
                  margin: 0,
                  height: '100%',
                  fontSize: 12,
                }}
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    padding: 2,
                  }}
                  title="Clear search"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {/* Right: Compact Filter Controls */}
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Filter size={13} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as any)}
              style={{
                width: 'auto',
                height: 32,
                boxSizing: 'border-box',
                background: 'var(--bg-input)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
                padding: '0 10px',
                borderRadius: 8,
                fontSize: 12,
                outline: 'none',
                cursor: 'pointer',
                flexShrink: 0,
              }}
              title="Filter by Type"
            >
              {typeFilterOptions.map((tp) => (
                <option key={tp} value={tp}>
                  {tp === 'all' ? 'All Types' : tp.charAt(0).toUpperCase() + tp.slice(1)}
                </option>
              ))}
            </select>

            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              style={{
                width: 'auto',
                height: 32,
                boxSizing: 'border-box',
                background: 'var(--bg-input)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
                padding: '0 10px',
                borderRadius: 8,
                fontSize: 12,
                outline: 'none',
                cursor: 'pointer',
                maxWidth: 170,
                flexShrink: 0,
              }}
              title="Filter by Category"
            >
              {dynamicCategoryFilterOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={selectedPaymentModeFilter}
              onChange={(e) => setSelectedPaymentModeFilter(e.target.value)}
              style={{
                width: 'auto',
                height: 32,
                boxSizing: 'border-box',
                background: 'var(--bg-input)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
                padding: '0 10px',
                borderRadius: 8,
                fontSize: 12,
                outline: 'none',
                cursor: 'pointer',
                maxWidth: 185,
                flexShrink: 0,
              }}
              title="Filter by Payment Mode"
            >
              {paymentModeFilterOptions.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </select>

            {ledgerScope === 'credit_card' && availableCreditCards.length > 0 && (
              <select
                value={ledgerCardFilter}
                onChange={(e) => setLedgerCardFilter(e.target.value)}
                style={{
                  width: 'auto',
                  height: 32,
                  boxSizing: 'border-box',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                  borderRadius: 8,
                  padding: '0 10px',
                  fontSize: 12,
                  fontWeight: 600,
                  outline: 'none',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
                title="Filter by Credit Card"
              >
                <option value="all">All Credit Cards</option>
                {availableCreditCards.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name} (•• {c.last4})
                  </option>
                ))}
              </select>
            )}

            {/* Modern Date Filter Popover */}
            <div style={{ position: 'relative', flexShrink: 0 }} ref={dateFilterRef}>
              <button
                type="button"
                onClick={() => {
                  setShowDateFilterPopover((open) => !open);
                  setShowAmountFilterPopover(false);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  height: 32,
                  boxSizing: 'border-box',
                  background: fromDate || toDate ? 'rgba(99, 102, 241, 0.15)' : 'var(--bg-input)',
                  border: fromDate || toDate ? '1px solid var(--accent-indigo)' : '1px solid var(--border-color)',
                  color: fromDate || toDate ? 'var(--accent-indigo)' : 'var(--text-primary)',
                  padding: '0 10px',
                  borderRadius: 8,
                  fontSize: 12,
                  fontWeight: fromDate || toDate ? 600 : 500,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  whiteSpace: 'nowrap',
                }}
                title="Filter by date range"
              >
                <Calendar size={13} />
                <span>{getDateFilterLabel()}</span>
                {(fromDate || toDate) && (
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      setFromDate('');
                      setToDate('');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginLeft: 2,
                      padding: 2,
                      borderRadius: 4,
                    }}
                    title="Clear date filter"
                  >
                    <X size={13} />
                  </span>
                )}
              </button>

              {showDateFilterPopover && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 8px)',
                    left: 0,
                    width: 310,
                    background: 'var(--bg-card, #0d1527)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    borderRadius: 14,
                    padding: 16,
                    boxShadow: '0 16px 36px rgba(0, 0, 0, 0.65)',
                    zIndex: 100,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                    QUICK PRESETS
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {[
                      { key: 'all', label: 'All Time' },
                      { key: 'this_month', label: 'This Month' },
                      { key: 'last_month', label: 'Last Month' },
                      { key: 'last_30', label: 'Last 30 Days' },
                      { key: 'this_year', label: `${selectedYear}` },
                    ].map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => applyDatePreset(p.key as any)}
                        style={{
                          padding: '5px 10px',
                          borderRadius: 8,
                          border: '1px solid rgba(255, 255, 255, 0.08)',
                          background: 'rgba(255, 255, 255, 0.04)',
                          color: 'var(--text-primary)',
                          fontSize: 12,
                          cursor: 'pointer',
                        }}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div style={{ height: 1, background: 'rgba(255, 255, 255, 0.08)', margin: '4px 0' }} />

                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                    CUSTOM DATE RANGE
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>From:</span>
                      <input
                        type="date"
                        value={fromDate}
                        onChange={(e) => setFromDate(e.target.value)}
                        style={{
                          flex: 1,
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border-color)',
                          borderRadius: 8,
                          padding: '6px 10px',
                          color: 'var(--text-primary)',
                          fontSize: 12,
                          outline: 'none',
                          colorScheme: 'dark',
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>To:</span>
                      <input
                        type="date"
                        value={toDate}
                        onChange={(e) => setToDate(e.target.value)}
                        style={{
                          flex: 1,
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border-color)',
                          borderRadius: 8,
                          padding: '6px 10px',
                          color: 'var(--text-primary)',
                          fontSize: 12,
                          outline: 'none',
                          colorScheme: 'dark',
                        }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                    <button
                      type="button"
                      onClick={() => {
                        setFromDate('');
                        setToDate('');
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-muted)',
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowDateFilterPopover(false)}
                      style={{
                        background: 'var(--accent-indigo)',
                        color: '#fff',
                        border: 'none',
                        borderRadius: 6,
                        padding: '5px 12px',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Modern Amount Range Filter Popover with Min & Max Sliders */}
            <div style={{ position: 'relative', flexShrink: 0 }} ref={amountFilterRef}>
              <button
                type="button"
                onClick={() => {
                  setShowAmountFilterPopover((open) => !open);
                  setShowDateFilterPopover(false);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  height: 32,
                  boxSizing: 'border-box',
                  background: minAmount || maxAmount ? 'rgba(99, 102, 241, 0.15)' : 'var(--bg-input)',
                  border: minAmount || maxAmount ? '1px solid var(--accent-indigo)' : '1px solid var(--border-color)',
                  color: minAmount || maxAmount ? 'var(--accent-indigo)' : 'var(--text-primary)',
                  padding: '0 10px',
                  borderRadius: 8,
                  fontSize: 12,
                  fontWeight: minAmount || maxAmount ? 600 : 500,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  whiteSpace: 'nowrap',
                }}
                title="Filter by amount range"
              >
                <SlidersHorizontal size={14} />
                <span>{getAmountFilterLabel()}</span>
                {(minAmount || maxAmount) && (
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      setMinAmount('');
                      setMaxAmount('');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginLeft: 2,
                      padding: 2,
                      borderRadius: 4,
                    }}
                    title="Clear amount filter"
                  >
                    <X size={13} />
                  </span>
                )}
              </button>

              {showAmountFilterPopover && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 8px)',
                    left: 0,
                    width: 320,
                    background: 'var(--bg-card, #0d1527)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    borderRadius: 14,
                    padding: 16,
                    boxShadow: '0 16px 36px rgba(0, 0, 0, 0.65)',
                    zIndex: 100,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                    QUICK PRESETS
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {[
                      { key: 'all', label: 'All' },
                      { key: 'under_1k', label: `< ${activeCurSym}1,000` },
                      { key: '1k_5k', label: `${activeCurSym}1k - ${activeCurSym}5k` },
                      { key: '5k_20k', label: `${activeCurSym}5k - ${activeCurSym}20k` },
                      { key: 'above_20k', label: `> ${activeCurSym}20,000` },
                    ].map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => applyAmountPreset(p.key as any)}
                        style={{
                          padding: '5px 10px',
                          borderRadius: 8,
                          border: '1px solid rgba(255, 255, 255, 0.08)',
                          background: 'rgba(255, 255, 255, 0.04)',
                          color: 'var(--text-primary)',
                          fontSize: 12,
                          cursor: 'pointer',
                        }}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div style={{ height: 1, background: 'rgba(255, 255, 255, 0.08)', margin: '4px 0' }} />

                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                    AMOUNT RANGE ({activeCurSym})
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ flex: 1 }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Min {activeCurSym}</span>
                      <input
                        type="number"
                        placeholder="0"
                        value={minAmount}
                        onChange={(e) => setMinAmount(e.target.value)}
                        style={{
                          width: '100%',
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border-color)',
                          borderRadius: 8,
                          padding: '6px 10px',
                          color: 'var(--text-primary)',
                          fontSize: 13,
                          outline: 'none',
                          marginTop: 3,
                        }}
                      />
                    </div>
                    <span style={{ color: 'var(--text-muted)', paddingTop: 16 }}>—</span>
                    <div style={{ flex: 1 }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Max {activeCurSym}</span>
                      <input
                        type="number"
                        placeholder="Any"
                        value={maxAmount}
                        onChange={(e) => setMaxAmount(e.target.value)}
                        style={{
                          width: '100%',
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border-color)',
                          borderRadius: 8,
                          padding: '6px 10px',
                          color: 'var(--text-primary)',
                          fontSize: 13,
                          outline: 'none',
                          marginTop: 3,
                        }}
                      />
                    </div>
                  </div>

                  {/* Min Amount Slider */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-secondary)' }}>
                      <span>Min: {activeCurSym}{minAmount || '0'}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={50000}
                      step={500}
                      value={Number(minAmount) || 0}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMinAmount(val === '0' ? '' : val);
                        if (maxAmount && Number(val) > Number(maxAmount)) {
                          setMaxAmount(val);
                        }
                      }}
                      style={{ width: '100%', cursor: 'pointer', accentColor: 'var(--accent-indigo)' }}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-muted)' }}>
                      <span>{activeCurSym}0</span>
                      <span>{activeCurSym}25k</span>
                      <span>{activeCurSym}50k</span>
                    </div>
                  </div>

                  {/* Max Amount Slider */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-secondary)' }}>
                      <span>Max: {maxAmount ? `${activeCurSym}${maxAmount}` : `Any (${activeCurSym}50k+)`}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={50000}
                      step={500}
                      value={Number(maxAmount) || 50000}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMaxAmount(val === '50000' ? '' : val);
                        if (minAmount && Number(val) < Number(minAmount)) {
                          setMinAmount(val);
                        }
                      }}
                      style={{ width: '100%', cursor: 'pointer', accentColor: 'var(--accent-indigo)' }}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-muted)' }}>
                      <span>{activeCurSym}0</span>
                      <span>{activeCurSym}25k</span>
                      <span>{activeCurSym}50k+</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                    <button
                      type="button"
                      onClick={() => {
                        setMinAmount('');
                        setMaxAmount('');
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-muted)',
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAmountFilterPopover(false)}
                      style={{
                        background: 'var(--accent-indigo)',
                        color: '#fff',
                        border: 'none',
                        borderRadius: 6,
                        padding: '5px 12px',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  style={{
                    height: 32,
                    boxSizing: 'border-box',
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    color: '#EF4444',
                    padding: '0 10px',
                    borderRadius: 8,
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    whiteSpace: 'nowrap',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                  title="Clear all active filters"
                >
                  <RotateCcw size={11} />
                  <span>Clear</span>
                </button>
              )}
            </div>
          </div>

          {/* Transactions Table */}
          <div style={{ padding: '0 28px 20px' }}>
            <div className="glass-card table-card" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ overflowX: 'auto' }}>
                <table className="transactions-table" style={{ width: '100%', textAlign: 'left', tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '9.5%' }} />
                    <col style={{ width: '10.5%' }} />
                    <col style={{ width: '21%' }} />
                    <col style={{ width: '26%' }} />
                    <col style={{ width: '18%' }} />
                    <col style={{ width: '15%' }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'center', verticalAlign: 'middle' }}>Date</th>
                      <th style={{ textAlign: 'center', verticalAlign: 'middle' }}>Type</th>
                      <th style={{ textAlign: 'center', verticalAlign: 'middle' }}>Category</th>
                      <th style={{ textAlign: 'center', verticalAlign: 'middle' }}>Description</th>
                      <th style={{ textAlign: 'center', verticalAlign: 'middle' }}>Payment Mode</th>
                      <th style={{ textAlign: 'right', verticalAlign: 'middle', paddingRight: 16 }}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingTransactions && rawTransactions.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          style={{
                            textAlign: 'center',
                            padding: '40px',
                            height: 265,
                            color: 'var(--text-secondary)',
                          }}
                        >
                          Loading transactions...
                        </td>
                      </tr>
                    ) : filteredTransactions.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          style={{
                            textAlign: 'center',
                            padding: '40px',
                            height: 265,
                            color: 'var(--text-secondary)',
                          }}
                        >
                          No transactions found matching your criteria.
                        </td>
                      </tr>
                    ) : (
                      <>
                        {paginatedTransactions.map((t, idx) => {
                        const isTxPending = pendingDeleteKeys.has(`tx-${t.id}`);
                        const pendingTxItem = isTxPending
                          ? pendingDeletions.find((p) => p.targetKey === `tx-${t.id}`)
                          : null;

                        return (
                        <tr
                          key={t.id || idx}
                          style={isTxPending ? { opacity: 0.45, filter: 'grayscale(0.6)', textDecoration: 'line-through' } : undefined}
                        >
                          <td style={{ textAlign: 'center', color: 'var(--text-secondary)', whiteSpace: 'nowrap', padding: '10px 6px' }}>
                            {formatDate(t.date)}
                          </td>
                          <td style={{ textAlign: 'center', verticalAlign: 'middle' }}>
                            {(() => {
                              const section = getSection(t);
                              return (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    padding: '4px 8px',
                                    borderRadius: 6,
                                    fontSize: 12,
                                    fontWeight: 700,
                                    background:
                                      section === 'income'
                                        ? 'rgba(16, 185, 129, 0.15)'
                                        : section === 'savings'
                                        ? 'rgba(59, 130, 246, 0.15)'
                                        : 'rgba(239, 68, 68, 0.15)',
                                    color:
                                      section === 'income'
                                        ? '#10B981'
                                        : section === 'savings'
                                        ? '#60A5FA'
                                        : '#EF4444',
                                  }}
                                >
                                  {section === 'income' ? (
                                    <ArrowUpRight size={14} />
                                  ) : section === 'savings' ? (
                                    <PiggyBank size={14} />
                                  ) : (
                                    <ArrowDownRight size={14} />
                                  )}
                                  {section.toUpperCase()}
                                </span>
                              );
                            })()}
                          </td>
                          <td style={{ fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.category}</div>
                            {t.subcategory ? (
                              <div
                                style={{
                                  fontSize: 11,
                                  color: 'var(--text-secondary)',
                                  fontWeight: 400,
                                  marginTop: 2,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {t.subcategory}
                              </div>
                            ) : null}
                          </td>
                          <td
                            style={{
                              textAlign: 'center',
                              color: 'var(--text-secondary)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={t.description || ''}
                          >
                            {t.description || '—'}
                          </td>
                          <td
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              maxWidth: 0,
                              padding: '10px 8px'
                            }}
                            title={`${formatPaymentModeName(t.paymentMode)}${t.card ? ` (${t.card})` : ''}`}
                          >
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                color: 'var(--text-secondary)',
                                fontSize: 12,
                                maxWidth: '100%',
                                overflow: 'hidden'
                              }}
                            >
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {formatPaymentModeName(t.paymentMode)}
                                {t.card ? ` (${t.card})` : ''}
                              </span>
                            </span>
                          </td>
                          <td
                            style={{
                              textAlign: 'right',
                              fontWeight: 700,
                              position: 'relative',
                              paddingRight: 16,
                              whiteSpace: 'nowrap',
                              color:
                                t.type === 'income'
                                  ? '#10B981'
                                  : t.type === 'savings'
                                  ? '#60A5FA'
                                  : '#EF4444',
                            }}
                          >
                            <span className={!isViewOnly ? 'tx-amount-text' : undefined}>
                              {t.type === 'income' ? '+' : '-'}
                              {currency(t.amount)}
                            </span>
                            {!isViewOnly && (
                              <div className="tx-row-actions" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                                <button
                                  type="button"
                                  disabled={isTxPending}
                                  onClick={() => handleEditTransaction(t)}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: isTxPending ? 'rgba(255, 255, 255, 0.2)' : 'var(--text-muted)',
                                    cursor: isTxPending ? 'not-allowed' : 'pointer',
                                    padding: 4,
                                    borderRadius: 4,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    transition: 'color 0.2s',
                                  }}
                                  title="Update transaction"
                                  onMouseEnter={(e) => (!isTxPending ? (e.currentTarget.style.color = 'var(--accent-indigo)') : null)}
                                  onMouseLeave={(e) => (!isTxPending ? (e.currentTarget.style.color = 'var(--text-muted)') : null)}
                                >
                                  <Pencil size={14} />
                                </button>
                                <button
                                  type="button"
                                  disabled={isTxPending}
                                  onClick={() => handleDeleteTransaction(t.id)}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: isTxPending ? '#EF4444' : 'var(--text-muted)',
                                    cursor: isTxPending ? 'not-allowed' : 'pointer',
                                    padding: 4,
                                    borderRadius: 4,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    transition: 'color 0.2s',
                                  }}
                                  title={isTxPending ? 'Deletion pending (Click Undo in toast to cancel)' : 'Delete transaction'}
                                  onMouseEnter={(e) => (!isTxPending ? (e.currentTarget.style.color = '#EF4444') : null)}
                                  onMouseLeave={(e) => (!isTxPending ? (e.currentTarget.style.color = 'var(--text-muted)') : null)}
                                >
                                  {isTxPending ? (
                                    <span style={{ fontSize: 11, fontWeight: 700 }}>
                                      {pendingTxItem?.secondsLeft}s
                                    </span>
                                  ) : (
                                    <Trash2 size={14} />
                                  )}
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {/* Maintain minimum 5 rows space so table never reduces or collapses */}
                    {paginatedTransactions.length < 5 &&
                      Array.from({ length: 5 - paginatedTransactions.length }).map((_, emptyIdx) => (
                        <tr key={`empty-row-${emptyIdx}`} className="empty-placeholder-row">
                          <td style={{ height: 53 }}>&nbsp;</td>
                          <td>&nbsp;</td>
                          <td>&nbsp;</td>
                          <td>&nbsp;</td>
                          <td>&nbsp;</td>
                          <td>&nbsp;</td>
                        </tr>
                      ))}
                  </>
                )}
                  </tbody>
                </table>
              </div>

              {/* Pagination Controls */}
              {filteredTransactions.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 12,
                    padding: '12px 20px',
                    borderTop: '1px solid var(--border-color)',
                    background: 'var(--bg-card, rgba(11, 14, 20, 0.45))',
                    fontSize: 13,
                    color: 'var(--text-secondary)',
                  }}
                >
                  {/* Left: Showing count & Rows per page */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                    <span>
                      Showing{' '}
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {(safeCurrentPage - 1) * pageSize + 1}
                      </strong>{' '}
                      to{' '}
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {Math.min(safeCurrentPage * pageSize, filteredTransactions.length)}
                      </strong>{' '}
                      of{' '}
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {filteredTransactions.length}
                      </strong>{' '}
                      transactions
                    </span>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
                      <span style={{ whiteSpace: 'nowrap' }}>Rows per page:</span>
                      <select
                        value={pageSize}
                        onChange={(e) => {
                          setPageSize(Number(e.target.value));
                          setCurrentPage(1);
                        }}
                        style={{
                          width: 'auto',
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          borderRadius: 6,
                          padding: '4px 8px',
                          fontSize: 12,
                          cursor: 'pointer',
                          outline: 'none',
                        }}
                      >
                        <option value={10}>10</option>
                        <option value={20}>20</option>
                        <option value={50}>50</option>
                      </select>
                    </div>
                  </div>

                  {/* Right: Page navigation */}
                  {totalPages > 1 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={safeCurrentPage === 1}
                        style={{
                          padding: '5px 10px',
                          borderRadius: 6,
                          border: '1px solid var(--border-color)',
                          background: safeCurrentPage === 1 ? 'transparent' : 'var(--bg-input)',
                          color: safeCurrentPage === 1 ? 'var(--text-muted)' : 'var(--text-primary)',
                          cursor: safeCurrentPage === 1 ? 'not-allowed' : 'pointer',
                          fontSize: 12,
                          fontWeight: 600,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          transition: 'all 0.2s',
                        }}
                      >
                        <ChevronLeft size={14} />
                        <span>Previous</span>
                      </button>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        {Array.from({ length: totalPages }, (_, i) => i + 1)
                          .filter((page) => {
                            if (page === 1 || page === totalPages) return true;
                            if (Math.abs(page - safeCurrentPage) <= 1) return true;
                            return false;
                          })
                          .map((page, idx, arr) => {
                            const prev = arr[idx - 1];
                            const showEllipsis = prev && page - prev > 1;

                            return (
                              <React.Fragment key={page}>
                                {showEllipsis && (
                                  <span style={{ padding: '0 4px', color: 'var(--text-muted)' }}>...</span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setCurrentPage(page)}
                                  style={{
                                    width: 30,
                                    height: 30,
                                    borderRadius: 6,
                                    border: '1px solid',
                                    borderColor:
                                      page === safeCurrentPage
                                        ? 'var(--accent-indigo)'
                                        : 'var(--border-color)',
                                    background:
                                      page === safeCurrentPage
                                        ? 'var(--accent-indigo)'
                                        : 'var(--bg-input)',
                                    color: page === safeCurrentPage ? '#fff' : 'var(--text-primary)',
                                    fontWeight: page === safeCurrentPage ? 700 : 500,
                                    fontSize: 12,
                                    cursor: 'pointer',
                                    transition: 'all 0.2s',
                                  }}
                                >
                                  {page}
                                </button>
                              </React.Fragment>
                            );
                          })}
                      </div>

                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        disabled={safeCurrentPage === totalPages}
                        style={{
                          padding: '5px 10px',
                          borderRadius: 6,
                          border: '1px solid var(--border-color)',
                          background: safeCurrentPage === totalPages ? 'transparent' : 'var(--bg-input)',
                          color: safeCurrentPage === totalPages ? 'var(--text-muted)' : 'var(--text-primary)',
                          cursor: safeCurrentPage === totalPages ? 'not-allowed' : 'pointer',
                          fontSize: 12,
                          fontWeight: 600,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          transition: 'all 0.2s',
                        }}
                      >
                        <span>Next</span>
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* SECTION 1: BUDGET PLANNER */}
      {(viewMode === 'combined' || viewMode === 'budget') && (
        <section
          ref={budgetSectionRef}
          id="budget-planner-section"
          style={{ marginBottom: viewMode === 'combined' ? 24 : 0 }}
        >
          {/* Sticky Header for Planner controls */}
          <div className="sticky-section-header budget-section-sticky-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              {viewMode === 'combined' && (
                <div className="segmented-control section-nav-pills" style={{ padding: 2 }}>
                  <button
                    type="button"
                    className={`segmented-btn ${activeSection === 'transactions' ? 'active' : ''}`}
                    onClick={() => scrollToSection('transactions')}
                    style={{ padding: '4px 10px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}
                    title="Move to Transactions"
                  >
                    <ReceiptText size={13} />
                    <span>Transactions</span>
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${activeSection === 'budget' ? 'active' : ''}`}
                    onClick={() => scrollToSection('budget')}
                    style={{ padding: '4px 10px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}
                    title="Move to Budget Planner"
                  >
                    <TableIcon size={13} />
                    <span>Estimate & Budget Planner</span>
                  </button>
                </div>
              )}

              <div
                className="section-title-clickable"
                onClick={() => setIsBudgetPlannerExpanded(prev => !prev)}
                title={isBudgetPlannerExpanded ? 'Click to collapse Budget Planner' : 'Click to expand Budget Planner'}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  cursor: 'pointer',
                  userSelect: 'none',
                  padding: '4px 8px',
                  borderRadius: 8,
                }}
              >
                <div
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 6,
                    background: 'rgba(99, 102, 241, 0.15)',
                    color: 'var(--accent-indigo)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <TableIcon size={16} />
                </div>
                <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                  Annual Estimate & Budget Planner
                </span>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  ({selectedYear})
                </span>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    marginLeft: 6,
                    padding: '3px 9px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 700,
                    background: isBudgetPlannerExpanded ? 'rgba(99, 102, 241, 0.15)' : 'var(--bg-secondary)',
                    color: isBudgetPlannerExpanded ? '#6366F1' : 'var(--text-secondary)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <span>{isBudgetPlannerExpanded ? 'Collapse' : 'Expand'}</span>
                  <ChevronDown
                    size={13}
                    style={{
                      transform: isBudgetPlannerExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                      transition: 'transform 0.2s ease',
                    }}
                  />
                </span>
              </div>
            </div>

            {isBudgetPlannerExpanded && (
              <div className="budget-toolbar-actions" style={{ gap: 10 }}>
              {/* Year controls with physical sliding carousel motion */}
              <div className="budget-year-control">
                <button
                  className="year-arrow year-arrow-prev"
                  type="button"
                  onClick={handlePrevYear}
                  disabled={isAnimatingYear}
                  aria-label="Previous year"
                  title="Previous year"
                >
                  <ChevronLeft size={16} />
                </button>

                <div className="budget-year-carousel-window">
                  {/* Glowing physical glider pill */}
                  <div className={`budget-year-glider ${isAnimatingYear ? 'glider-animating' : ''}`} />

                  {/* Physical moving reel track */}
                  <div
                    className="budget-year-carousel-track"
                    style={{
                      transform: `translateX(${trackOffset}px)`,
                      transition: isAnimatingYear
                        ? 'transform 0.28s cubic-bezier(0.25, 1, 0.5, 1)'
                        : 'none',
                    }}
                  >
                    {[
                      selectedYear - 2,
                      selectedYear - 1,
                      selectedYear,
                      selectedYear + 1,
                      selectedYear + 2,
                    ].map((year, idx) => {
                      const isCenter = idx === 2;
                      return (
                        <button
                          key={`${year}-${idx}`}
                          type="button"
                          className={`budget-year-slot-btn ${isCenter ? 'active' : ''}`}
                          onClick={() => {
                            if (idx === 1) handlePrevYear();
                            else if (idx === 3) handleNextYear();
                          }}
                          disabled={isAnimatingYear}
                          title={idx === 1 ? `Go to ${year}` : idx === 3 ? `Go to ${year}` : `${year}`}
                        >
                          {year}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  className="year-arrow year-arrow-next"
                  type="button"
                  onClick={handleNextYear}
                  disabled={isAnimatingYear}
                  aria-label="Next year"
                  title="Next year"
                >
                  <ChevronRight size={16} />
                </button>

                <div className="year-picker-wrap" ref={yearPickerRef}>
                  <button
                    className="year-picker-button"
                    type="button"
                    onClick={() => setShowYearPicker((open) => !open)}
                    aria-label="Choose year"
                  >
                    <CalendarDays size={16} />
                  </button>

                  {showYearPicker && (
                    <div className="year-picker-popover">
                      <div className="year-picker-header">
                        <span>Choose year</span>
                        <button
                          type="button"
                          className="year-picker-current-btn"
                          onClick={() => {
                            const current = new Date().getFullYear();
                            setSelectedYear(current);
                            yearService.setSelectedYear(current);
                            setShowYearPicker(false);
                          }}
                          title={`Go to current year (${new Date().getFullYear()})`}
                        >
                          Current
                        </button>
                      </div>
                      <div>
                        {pickerYears.map((year) => (
                          <button
                            key={year}
                            type="button"
                            className={year === selectedYear ? 'active' : ''}
                            onClick={() => {
                              setSelectedYear(year);
                              yearService.setSelectedYear(year);
                              setShowYearPicker(false);
                            }}
                          >
                            {year}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Mode Toggle: Estimate Budget vs Actual */}
              <div className="budget-mode-toggle">
                <button
                  type="button"
                  className={mode === 'budget' ? 'active' : ''}
                  onClick={() => setMode('budget')}
                >
                  Estimate Budget
                </button>
                <button
                  type="button"
                  className={mode === 'actual' ? 'active' : ''}
                  onClick={() => setMode('actual')}
                >
                  Actual
                </button>
              </div>

              {!isViewOnly && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => openAddCategoryModal()}
                  style={{ padding: '6px 14px', fontSize: 12 }}
                  title="Add Category or Subcategory"
                >
                  <FolderPlus size={14} />
                  <span>Add Category</span>
                </button>
              )}
            </div>
            )}
          </div>

          {isBudgetPlannerExpanded && (
            <>
              {/* Account Balance Summary Dropdown Toggle Bar */}
          <div style={{ margin: '0 28px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <button
              type="button"
              onClick={() => setShowAccountSummary(prev => !prev)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                background: showAccountSummary ? 'rgba(59, 130, 246, 0.18)' : 'rgba(59, 130, 246, 0.08)',
                border: '1px solid rgba(59, 130, 246, 0.3)',
                borderRadius: 8,
                padding: '6px 14px',
                color: '#60A5FA',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                transition: 'all 0.2s ease'
              }}
            >
              <Building2 size={14} />
              <span>Bank & Cash Balances</span>
              <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 999, background: 'rgba(59, 130, 246, 0.2)', color: '#93C5FD', fontWeight: 600 }}>
                {accounts.length + 1}
              </span>
              <ChevronDown size={13} style={{ transform: showAccountSummary ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s ease' }} />
            </button>

            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              <span>Live Available Reserves: </span>
              <strong style={{ color: '#10B981', fontWeight: 800 }}>
                {currencyService.format(accounts.reduce((sum, a) => sum + (a.balance || 0), 0) + (cashWallet.balance || 0))}
              </strong>
            </div>
          </div>

          <div className="spreadsheet-container">
            <table className="spreadsheet-table budget-table-fit">
              <colgroup>
                <col style={{ width: '18%' }} />
                {MONTHS.map((month) => (
                  <col key={month} style={{ width: '6.25%' }} />
                ))}
                <col style={{ width: '7%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th className="sticky-col budget-category-head" style={{ textAlign: 'center', verticalAlign: 'middle' }}>
                    <CalendarDays size={14} />
                    <span>Category</span>
                  </th>
                  {MONTHS.map((month) => (
                    <th key={month} style={{ textAlign: 'center', verticalAlign: 'middle' }}>{month}</th>
                  ))}
                  <th className="col-year-total" style={{ textAlign: 'center', verticalAlign: 'middle' }}>{selectedYear}</th>
                </tr>
              </thead>

              <tbody>
                {/* Detailed Bank and Cash Accounts Breakdown (Toggled by Button) */}
                {showAccountSummary && (
                  <React.Fragment>
                    <tr style={{ background: 'rgba(59, 130, 246, 0.12)', borderTop: '2px solid rgba(59, 130, 246, 0.4)', borderBottom: '1px solid rgba(59, 130, 246, 0.25)' }}>
                      <td className="sticky-col" colSpan={14} style={{ padding: '6px 12px', textAlign: 'left', fontWeight: 800, color: '#93C5FD', fontSize: 11.5, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                        🏦 Live Bank & Cash Breakdown (Starting from {MONTHS[new Date().getMonth()]} {new Date().getFullYear()})
                      </td>
                    </tr>

                    {accounts.map(acc => {
                      const curDate = new Date();
                      const curYear = curDate.getFullYear();
                      const curMonth = curDate.getMonth();
                      const isFutureYear = selectedYear > curYear;

                      return (
                        <tr key={acc.id} style={{ background: 'rgba(59, 130, 246, 0.04)', borderBottom: '1px solid rgba(47, 57, 81, 0.35)' }}>
                          <td className="sticky-col" style={{ textAlign: 'left', padding: '6px 12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                            <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>🏦</span>
                              <span style={{ fontWeight: 700 }}>{acc.bankName}</span>
                              <span style={{ fontSize: 10, color: 'var(--text-secondary)' }}>({acc.accountType} •••• {acc.accountNumberLast4})</span>
                            </div>
                          </td>
                          {MONTHS.map((_, mIdx) => {
                            const isLive = isFutureYear || (selectedYear === curYear && mIdx >= curMonth);
                            const val = isLive ? (acc.balance || 0) : 0;
                            return (
                              <td key={mIdx} style={{ color: isLive ? '#60A5FA' : 'var(--text-muted)', fontWeight: isLive ? 600 : 400, opacity: isLive ? 1 : 0.45 }}>
                                {isLive ? currencyService.format(val) : '—'}
                              </td>
                            );
                          })}
                          <td className="col-year-total" style={{ color: '#60A5FA', fontWeight: 700 }}>
                            {(isFutureYear || selectedYear === curYear) ? currencyService.format(acc.balance || 0) : '—'}
                          </td>
                        </tr>
                      );
                    })}

                    {/* Cash in Hand Row */}
                    {(() => {
                      const curDate = new Date();
                      const curYear = curDate.getFullYear();
                      const curMonth = curDate.getMonth();
                      const isFutureYear = selectedYear > curYear;

                      return (
                        <tr style={{ background: 'rgba(16, 185, 129, 0.05)', borderBottom: '1px solid rgba(47, 57, 81, 0.35)' }}>
                          <td className="sticky-col" style={{ textAlign: 'left', padding: '6px 12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                            <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>💵</span>
                              <span style={{ fontWeight: 700 }}>Cash in Hand</span>
                              <span style={{ fontSize: 10, color: 'var(--text-secondary)' }}>(Physical Cash / Wallet)</span>
                            </div>
                          </td>
                          {MONTHS.map((_, mIdx) => {
                            const isLive = isFutureYear || (selectedYear === curYear && mIdx >= curMonth);
                            const val = isLive ? (cashWallet.balance || 0) : 0;
                            return (
                              <td key={mIdx} style={{ color: isLive ? '#34D399' : 'var(--text-muted)', fontWeight: isLive ? 600 : 400, opacity: isLive ? 1 : 0.45 }}>
                                {isLive ? currencyService.format(val) : '—'}
                              </td>
                            );
                          })}
                          <td className="col-year-total" style={{ color: '#34D399', fontWeight: 700 }}>
                            {(isFutureYear || selectedYear === curYear) ? currencyService.format(cashWallet.balance || 0) : '—'}
                          </td>
                        </tr>
                      );
                    })()}
                  </React.Fragment>
                )}

                {/* Always-visible TOTAL BANK & CASH RESERVES Row */}
                {(() => {
                  const curDate = new Date();
                  const curYear = curDate.getFullYear();
                  const curMonth = curDate.getMonth();
                  const isFutureYear = selectedYear > curYear;
                  const totalReserves = accounts.reduce((sum, a) => sum + (a.balance || 0), 0) + (cashWallet.balance || 0);

                  return (
                    <tr style={{ background: 'rgba(99, 102, 241, 0.12)', borderTop: '2px solid rgba(99, 102, 241, 0.4)', borderBottom: '2px solid rgba(99, 102, 241, 0.4)' }}>
                      <td className="sticky-col" style={{ textAlign: 'left', padding: '7px 12px', fontWeight: 800, color: '#A5B4FC' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span>🏦</span>
                          <span>TOTAL BANK & CASH RESERVES</span>
                        </div>
                      </td>
                      {MONTHS.map((_, mIdx) => {
                        const isLive = isFutureYear || (selectedYear === curYear && mIdx >= curMonth);
                        return (
                          <td key={mIdx} style={{ color: isLive ? '#A5B4FC' : 'var(--text-muted)', fontWeight: isLive ? 800 : 400, opacity: isLive ? 1 : 0.45 }}>
                            {isLive ? currencyService.format(totalReserves) : '—'}
                          </td>
                        );
                      })}
                      <td className="col-year-total" style={{ color: '#A5B4FC', fontWeight: 800 }}>
                        {(isFutureYear || selectedYear === curYear) ? currencyService.format(totalReserves) : '—'}
                      </td>
                    </tr>
                  );
                })()}

                {drawSection('income', 'INCOME', <TrendingUp size={15} />)}
                {drawSection('expense', 'EXPENSES', <TrendingDown size={15} />)}

                <tr className="net-cashflow-row" style={{ background: 'rgba(16, 185, 129, 0.08)', borderTop: '2px solid rgba(16, 185, 129, 0.3)' }}>
                  <td className="sticky-col" style={{ textAlign: 'center', verticalAlign: 'middle', fontWeight: 700, color: 'var(--text-primary)' }}>
                    NET SAVINGS (INCOME – EXPENSES)
                  </td>
                  {MONTHS.map((_, month) => {
                    const value = incomeTotals[month] - expenseTotals[month];
                    return (
                      <td key={month} className={value >= 0 ? 'positive' : 'negative'} style={{ fontWeight: 700 }}>
                        {cell(value)}
                      </td>
                    );
                  })}
                  <td className="col-year-total" style={{ fontWeight: 800 }}>
                    {currency(total(incomeTotals) - total(expenseTotals))}
                  </td>
                </tr>

                {drawSection('savings', 'SAVINGS & INVESTMENTS ALLOCATION', <PiggyBank size={15} />)}

                {/* Final TOTAL AVAILABLE = Bank + Cash Reserves + Net (Income - Expenses) - Savings */}
                <tr className="net-cashflow-row total-liquid-available-row" style={{ background: 'rgba(59, 130, 246, 0.12)', borderTop: '2px solid rgba(59, 130, 246, 0.35)', borderBottom: '2px solid rgba(59, 130, 246, 0.35)' }}>
                  <td className="sticky-col" style={{ textAlign: 'center', verticalAlign: 'middle', fontWeight: 800, color: '#93C5FD' }}>
                    TOTAL AVAILABLE (RESERVES + NET - SAVINGS)
                  </td>
                  {MONTHS.map((_, month) => {
                    const curDate = new Date();
                    const curYear = curDate.getFullYear();
                    const curMonth = curDate.getMonth();
                    const isLive = selectedYear > curYear || (selectedYear === curYear && month >= curMonth);
                    const netAfterSavings = incomeTotals[month] - expenseTotals[month] - savingsTotals[month];
                    const totalReserves = accounts.reduce((sum, a) => sum + (a.balance || 0), 0) + (cashWallet.balance || 0);
                    const finalVal = isLive ? (totalReserves + netAfterSavings) : netAfterSavings;

                    return (
                      <td key={month} className={finalVal >= 0 ? 'positive' : 'negative'} style={{ fontWeight: 800, color: finalVal >= 0 ? '#34D399' : '#F87171' }}>
                        {cell(finalVal)}
                      </td>
                    );
                  })}
                  <td className="col-year-total" style={{ fontWeight: 800, color: (() => {
                    const annualNetAfterSavings = total(incomeTotals) - total(expenseTotals) - total(savingsTotals);
                    const totalReserves = accounts.reduce((sum, a) => sum + (a.balance || 0), 0) + (cashWallet.balance || 0);
                    const finalVal = (selectedYear >= new Date().getFullYear()) ? (totalReserves + annualNetAfterSavings) : annualNetAfterSavings;
                    return finalVal >= 0 ? '#34D399' : '#F87171';
                  })() }}>
                    {currency((() => {
                      const annualNetAfterSavings = total(incomeTotals) - total(expenseTotals) - total(savingsTotals);
                      const totalReserves = accounts.reduce((sum, a) => sum + (a.balance || 0), 0) + (cashWallet.balance || 0);
                      return (selectedYear >= new Date().getFullYear()) ? (totalReserves + annualNetAfterSavings) : annualNetAfterSavings;
                    })())}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
            </>
          )}
        </section>
      )}

      {/* Month Transactions Details Drawer */}
      {monthDrawer && monthDrawer.isOpen && (
        <>
          <div
            className="month-transactions-drawer-backdrop"
            onClick={handleCloseMonthDrawer}
          />
          <aside className="month-transactions-drawer" role="dialog" aria-modal="true">
            {/* Header */}
            <div
              style={{
                padding: '24px 24px 18px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    color:
                      monthDrawer.section === 'income'
                        ? '#34d399'
                        : monthDrawer.section === 'savings'
                          ? '#60a5fa'
                          : '#f87171',
                  }}
                >
                  {monthDrawer.categoryName}
                  {monthDrawer.subcategoryName && ` / ${monthDrawer.subcategoryName}`}
                </div>
                <button
                  type="button"
                  onClick={handleCloseMonthDrawer}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    padding: 4,
                    borderRadius: 6,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title="Close details"
                >
                  <X size={18} />
                </button>
              </div>

              <div>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {monthDrawer.monthName} Transactions
                </h2>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginTop: 6,
                  }}
                >
                  <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                    {drawerTransactions.length} transaction{drawerTransactions.length === 1 ? '' : 's'}
                  </span>
                  <span
                    style={{
                      fontSize: 20,
                      fontWeight: 800,
                      color:
                        monthDrawer.section === 'income'
                          ? '#34d399'
                          : monthDrawer.section === 'savings'
                            ? '#60a5fa'
                            : '#f87171',
                    }}
                  >
                    {currency(drawerTotal || monthDrawer.totalAmount)}
                  </span>
                </div>
              </div>

              {/* Search input inside drawer */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  background: 'rgba(255, 255, 255, 0.04)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  borderRadius: 10,
                  padding: '8px 12px',
                  gap: 8,
                }}
              >
                <Search size={15} style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  placeholder="Search transactions..."
                  value={drawerSearch}
                  onChange={(e) => setDrawerSearch(e.target.value)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    outline: 'none',
                    color: 'var(--text-primary)',
                    fontSize: 13,
                    width: '100%',
                  }}
                />
                {drawerSearch && (
                  <button
                    onClick={() => setDrawerSearch('')}
                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0 }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            {/* Transaction List */}
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                padding: '16px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              {filteredDrawerTransactions.length === 0 ? (
                <div
                  style={{
                    padding: '40px 16px',
                    textAlign: 'center',
                    color: 'var(--text-muted)',
                    fontSize: 13,
                  }}
                >
                  No transactions found for {monthDrawer.monthName}.
                </div>
              ) : (
                filteredDrawerTransactions.map((tx) => {
                  const sectionColor =
                    monthDrawer.section === 'income'
                      ? '#34d399'
                      : monthDrawer.section === 'savings'
                        ? '#60a5fa'
                        : '#f87171';
                  const badgeBg =
                    monthDrawer.section === 'income'
                      ? 'rgba(16, 185, 129, 0.15)'
                      : monthDrawer.section === 'savings'
                        ? 'rgba(59, 130, 246, 0.15)'
                        : 'rgba(239, 68, 68, 0.15)';

                  return (
                    <div
                      key={tx.id}
                      onClick={() => {
                        if (tx.raw && tx.raw.id) {
                          handleEditTransaction(tx.raw);
                        }
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        borderRadius: 12,
                        background: 'rgba(255, 255, 255, 0.03)',
                        border: '1px solid rgba(255, 255, 255, 0.06)',
                        cursor: tx.raw?.id ? 'pointer' : 'default',
                        transition: 'all 0.15s ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'rgba(255, 255, 255, 0.03)';
                      }}
                      title={tx.raw?.id ? 'Click to edit transaction' : undefined}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 10,
                            background: badgeBg,
                            color: sectionColor,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 800,
                            fontSize: 12,
                            flexShrink: 0,
                          }}
                        >
                          {tx.day}
                        </div>
                        <div>
                          <div
                            style={{
                              fontSize: 14,
                              fontWeight: 600,
                              color: 'var(--text-primary)',
                              marginBottom: 3,
                            }}
                          >
                            {tx.name}
                          </div>
                          <div
                            style={{
                              fontSize: 11,
                              color: 'var(--text-muted)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <Building2 size={12} style={{ color: '#60a5fa' }} />
                            <span>{formatPaymentModeName(tx.paymentMode)}</span>
                          </div>
                        </div>
                      </div>

                      <div
                        style={{
                          fontSize: 15,
                          fontWeight: 700,
                          color: sectionColor,
                        }}
                      >
                        {currency(tx.amount)}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div
              style={{
                padding: '16px 20px',
                borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                background: 'var(--bg-secondary, #090e1a)',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
              }}
            >
              {!isViewOnly && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenNewTransaction(
                      monthDrawer.categoryName,
                      monthDrawer.subcategoryName !== 'Unallocated' ? monthDrawer.subcategoryName : undefined,
                      monthDrawer.section
                    );
                  }}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    padding: '11px 18px',
                    borderRadius: 10,
                    border: 'none',
                    background:
                      monthDrawer.section === 'income'
                        ? 'linear-gradient(135deg, #10b981 0%, #059669 100%)'
                        : monthDrawer.section === 'savings'
                          ? 'linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)'
                          : 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
                    color: '#ffffff',
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: 'pointer',
                    boxShadow: '0 4px 14px rgba(0, 0, 0, 0.4)',
                  }}
                >
                  <Plus size={16} />
                  <span>Add Transaction</span>
                </button>
              )}
            </div>
          </aside>
        </>
      )}

      {/* Undo Delete 5-Second Countdown Toasts (Stacked IntelliJ notification style) */}
      {pendingDeletions.length > 0 && (
        <div className="undo-toast-container">
          {pendingDeletions.map((item) => (
            <div key={item.id} className="undo-delete-toast" role="status" aria-live="polite">
              <div className="undo-countdown-badge">
                {item.secondsLeft}s
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    color: 'var(--text-primary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={item.name}
                >
                  {item.name}
                </span>
                <span style={{ fontSize: 11, color: '#94a3b8' }}>
                  Deleting permanently in {item.secondsLeft}s
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleUndoDeletionItem(item.id)}
                className="undo-button-action"
                title="Cancel deletion (Undo)"
              >
                <RotateCcw size={13} />
                <span>Undo</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Edit / Update Transaction Modal */}
      <TransactionModal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setEditingTransaction(null);
        }}
        onSuccess={() => {
          loadAllData(true);
          setIsEditModalOpen(false);
          setEditingTransaction(null);
        }}
        transactionToEdit={editingTransaction}
      />

      {/* Category & Subcategory Modal */}
      <CategoryModal
        isOpen={isCategoryModalOpen}
        onClose={() => setIsCategoryModalOpen(false)}
        onSuccess={() => {
          loadAllData();
          setIsCategoryModalOpen(false);
        }}
        initialMode={categoryModalInitialMode}
        initialSection={categoryModalInitialSection}
        initialCategoryName={categoryModalInitialCategoryName}
        categoriesBySection={modalCategoriesBySection}
      />

        {/* Edit Category / Subcategory Modal */}
        <EditCategoryModal
          isOpen={isEditCategoryModalOpen}
          onClose={() => {
            setIsEditCategoryModalOpen(false);
            setEditingCategoryTarget(null);
          }}
          onSave={handleSaveCategoryRename}
          target={editingCategoryTarget}
          existingNames={
            editingCategoryTarget
              ? editingCategoryTarget.type === 'category'
                ? (sections[editingCategoryTarget.section] || []).map((c) => c.name)
                : (sections[editingCategoryTarget.section] || [])
                    .find((c) => c.id === editingCategoryTarget.categoryId)
                    ?.subcategories.map((s) => s.name) || []
              : []
          }
        />
        {renderEditingBudgetPlanModal()}
    </main>
  );
};
