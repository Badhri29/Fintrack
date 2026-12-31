import React, { useState, useEffect, useMemo, useRef } from 'react';
import { LoanDurationTimeline } from '../components/LoanDurationTimeline';
import {
  Landmark,
  Plus,
  Trash2,
  AlertCircle,
  CheckCircle,
  CheckCircle2,
  TrendingDown,
  Clock,
  DollarSign,
  Edit3,
  Calendar,
  Mail,
  X,
  Check,
  Search,
  Filter,
  SlidersHorizontal,
  RotateCcw,
  Users,
  Printer
} from 'lucide-react';
import { printLoanDetailsPdf } from '../services/loanPrintService';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { currencyService } from '../services/currencyService';
import { seedDemoBudgetData } from '../services/demoBudgetSeed';
import { playNotificationChime } from '../services/soundService';
import { useTheme } from '../context/ThemeContext';
import {
  type LoanModel,
  type MonthEmiScheduleItem,
  type PdfLoanAnalysis,
  calculateEMI,
  calculateLoanTenureMonths,
  calculateLoanInterestAmount,
  calculateLoanEMIs,
  generateEmiSchedule,
  DEFAULT_LOANS,
  loanService
} from '../services/loanService';
import { cardService, type CardModel } from '../services/cardService';
import { bankAccountService } from '../services/bankAccountService';
import { categoryService } from '../services/categoryService';

export type { LoanModel, MonthEmiScheduleItem };
export { calculateEMI, calculateLoanTenureMonths, calculateLoanInterestAmount, calculateLoanEMIs, generateEmiSchedule, DEFAULT_LOANS };

const getTodayLocalDate = (): string => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};


// Helper to render formatted loan descriptions (bold tags and color spans)
const renderFormattedDescription = (desc: string) => {
  if (!desc) return null;

  // Split by supported tags <b>...</b>, <strong>...</strong>, and <span style="color: ...">...</span>
  // Also supports [b]...[/b] and [color=...][/color]
  const clean = desc
    .replace(/\[b\]/gi, '<b>')
    .replace(/\[\/b\]/gi, '</b>')
    .replace(/\[color=([^\]]+)\]/gi, '<span style="color: $1">')
    .replace(/\[\/color\]/gi, '</span>');

  const parts = clean.split(/(<[^>]+>[^<]*<\/[^>]+>)/g);

  return (
    <span style={{ display: 'inline-block', lineHeight: 1.5 }}>
      {parts.map((part, idx) => {
        const colorMatch = part.match(/<span\s+style="color:\s*([^"]+)">([\s\S]*?)<\/span>/i);
        if (colorMatch) {
          return <span key={idx} style={{ color: colorMatch[1] }}>{colorMatch[2]}</span>;
        }
        const boldMatch = part.match(/<(?:b|strong)>([\s\S]*?)<\/(?:b|strong)>/i);
        if (boldMatch) {
          return <strong key={idx} style={{ fontWeight: 800, color: 'inherit' }}>{boldMatch[1]}</strong>;
        }
        return part;
      })}
    </span>
  );
};

export interface LoansEmiViewProps {
  initialLoanId?: string | null;
  onClearInitialLoanId?: () => void;
}

export const LoansEmiView: React.FC<LoansEmiViewProps> = ({ initialLoanId, onClearInitialLoanId }) => {
  const { user } = useAuth();
  const { effectiveTheme } = useTheme();
  const isLight = effectiveTheme === 'light';
  const isViewOnly = Boolean(user?.isReadOnly || (user?.isMember && user?.memberPermission === 'VIEW_ONLY'));

  const [loans, setLoans] = useState<LoanModel[]>(() => loanService.getLoans(user?.email));

  const [actualTransactions, setActualTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Split screen state: selected loan for isolated EMI details inspector (like Admin tool)
  const [selectedLoanId, setSelectedLoanId] = useState<string | null>(initialLoanId || null);
  const [multiSelectedLoanIds, setMultiSelectedLoanIds] = useState<string[]>([]);
  const [hoveredLoanCardId, setHoveredLoanCardId] = useState<string | null>(null);

  useEffect(() => {
    if (initialLoanId) {
      setSelectedLoanId(initialLoanId);
      setTimeout(() => {
        const el = document.getElementById(`loan-card-${initialLoanId}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 150);
      onClearInitialLoanId?.();
    }
  }, [initialLoanId, onClearInitialLoanId]);

  // Sorting state for active loan cards
  const scrollToInspectorMonth = (scope: 'combined' | 'single', target: 'current' | 'next') => {
    const el = document.querySelector<HTMLElement>(`[data-schedule-anchor="${scope}-${target}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const prevOutline = el.style.outline;
    const prevShadow = el.style.boxShadow;
    el.style.outline = '2px solid #6366F1';
    el.style.boxShadow = '0 0 0 4px rgba(99, 102, 241, 0.22)';
    window.setTimeout(() => {
      el.style.outline = prevOutline;
      el.style.boxShadow = prevShadow;
    }, 1200);
  };

  const [loanSortOption, setLoanSortOption] = useState<string>('latest');
  const [loanTitleLenderFilter, setLoanTitleLenderFilter] = useState<string>('');
  const [loanLenderSelect, setLoanLenderSelect] = useState<string>('all');
  const loanDueDayFilter: string = 'all';
  const [loanNetWorthFilter, setLoanNetWorthFilter] = useState<'all' | 'included' | 'excluded'>('included');
  const [mobileLoanFilterModal, setMobileLoanFilterModal] = useState<'networth' | 'lender' | 'status' | 'sort' | null>(null);
  const [loanStatusFilter, setLoanStatusFilter] = useState<'all' | 'active' | 'closed'>('all');

  const availableLoanLenders = useMemo(() => {
    const set = new Set<string>();
    loans.forEach(l => {
      const name = (l.lender || '').trim();
      if (name) set.add(name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [loans]);

  // Filtered + Sorted loans list based on user selection
  const sortedLoans = useMemo(() => {
    const q = loanTitleLenderFilter.trim().toLowerCase();
    const list = loans.filter(l => {
      if (q) {
        const matchName = (l.name || '').toLowerCase().includes(q);
        const matchLender = (l.lender || '').toLowerCase().includes(q);
        if (!matchName && !matchLender) return false;
      }
      if (loanLenderSelect !== 'all' && (l.lender || '').trim() !== loanLenderSelect) {
        return false;
      }
      if (loanDueDayFilter !== 'all' && String(Number(l.dueDay) || 5) !== loanDueDayFilter) {
        return false;
      }
      if (loanNetWorthFilter === 'included' && l.includeInNetWorth === false) {
        return false;
      }
      if (loanNetWorthFilter === 'excluded' && l.includeInNetWorth !== false) {
        return false;
      }
      if (loanStatusFilter !== 'all') {
        const m = calculateLoanEMIs(l);
        if (loanStatusFilter === 'active' && m.isClosed) return false;
        if (loanStatusFilter === 'closed' && !m.isClosed) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      const metricsA = calculateLoanEMIs(a);
      const metricsB = calculateLoanEMIs(b);

      switch (loanSortOption) {
        case 'outstanding_high':
          return metricsB.remaining - metricsA.remaining;
        case 'outstanding_low':
          return metricsA.remaining - metricsB.remaining;
        case 'repaid_high':
          return (metricsB.paidPct || 0) - (metricsA.paidPct || 0);
        case 'repaid_low':
          return (metricsA.paidPct || 0) - (metricsB.paidPct || 0);
        case 'rate_high':
          return (Number(b.interestRate) || 0) - (Number(a.interestRate) || 0);
        case 'rate_low':
          return (Number(a.interestRate) || 0) - (Number(b.interestRate) || 0);
        case 'name_asc':
          return (a.name || '').localeCompare(b.name || '');
        case 'name_desc':
          return (b.name || '').localeCompare(a.name || '');
        case 'amount_high':
          return (Number(b.principal) || 0) - (Number(a.principal) || 0);
        case 'amount_low':
          return (Number(a.principal) || 0) - (Number(b.principal) || 0);
        case 'monthly_high':
          return metricsB.emi - metricsA.emi;
        case 'monthly_low':
          return metricsA.emi - metricsB.emi;
        case 'emis_high':
          return metricsB.remainingEmis - metricsA.remainingEmis;
        case 'emis_low':
          return metricsA.remainingEmis - metricsB.remainingEmis;
        case 'due_day':
          return (a.dueDay || 5) - (b.dueDay || 5);
        case 'due_day_desc':
          return (b.dueDay || 5) - (a.dueDay || 5);
        case 'oldest':
          return new Date(a.startDate || 0).getTime() - new Date(b.startDate || 0).getTime();
        case 'latest':
        default:
          return new Date(b.startDate || 0).getTime() - new Date(a.startDate || 0).getTime();
      }
    });
    return list;
  }, [loans, loanSortOption, loanTitleLenderFilter, loanLenderSelect, loanDueDayFilter, loanNetWorthFilter, loanStatusFilter]);

  // Add Loan Modal Form State
  const [isAddLoanOpen, setIsAddLoanOpen] = useState<boolean>(false);
  const [loanName, setLoanName] = useState<string>('');
  const [loanNumber, setLoanNumber] = useState<string>('');
  const [loanLender, setLoanLender] = useState<string>('');
  const [loanDueDay, setLoanDueDay] = useState<number>(5);
  const [loanAmount, setLoanAmount] = useState<string>('');
  const [loanEmi, setLoanEmi] = useState<string>('');
  const [loanRemaining, setLoanRemaining] = useState<string>('');
  const [loanStartDate, setLoanStartDate] = useState<string>(() => getTodayLocalDate());
  const [loanEndDate, setLoanEndDate] = useState<string>('');
  const [loanDescription, setLoanDescription] = useState<string>('');
  const [loanIncludeNetWorth, setLoanIncludeNetWorth] = useState<boolean>(true);
  const [loanPaidMonths, setLoanPaidMonths] = useState<number>(0);
  const [loanRepaymentSource, setLoanRepaymentSource] = useState<'bank' | 'credit_card'>('bank');
  const [loanLinkedCardId, setLoanLinkedCardId] = useState<string>('');
  const [loanCreditCardType, setLoanCreditCardType] = useState<'instant' | 'transaction_emi'>('transaction_emi');
  const [loanGstPercent, setLoanGstPercent] = useState<string>('18');
  const [loanPdfBreakdown, setLoanPdfBreakdown] = useState<{ index: number; emi: number; principal: number; interest: number }[] | undefined>(undefined);
  const [loanPdfFileName, setLoanPdfFileName] = useState<string>('');
  const [loanBatchCommonPassword, setLoanBatchCommonPassword] = useState<string>('');
  const [loanPdfBatch, setLoanPdfBatch] = useState<{
    id: string;
    file: File;
    password: string;
    parsing: boolean;
    needsPassword: boolean;
    error: string;
    analysis?: PdfLoanAnalysis;
    name?: string;
    loanNumber?: string;
    lender?: string;
    dueDay?: number;
    principal?: string;
    emi?: string;
    remaining?: string;
    tenureMonths?: number;
    startDate?: string;
    endDate?: string;
    paidMonths?: number;
    description?: string;
    includeInNetWorth?: boolean;
    isForSomeoneElse?: boolean;
    borrowerName?: string;
    borrowerPhone?: string;
    borrowerNotes?: string;
  }[]>([]);
  const [loanIsForSomeoneElse, setLoanIsForSomeoneElse] = useState<boolean>(false);
  const [loanBorrowerName, setLoanBorrowerName] = useState<string>('');
  const [loanBorrowerPhone, setLoanBorrowerPhone] = useState<string>('');
  const [loanBorrowerNotes, setLoanBorrowerNotes] = useState<string>('');

  // Edit Loan Modal State
  const [isEditLoanOpen, setIsEditLoanOpen] = useState<boolean>(false);
  const [editingLoan, setEditingLoan] = useState<LoanModel | null>(null);
  const [editName, setEditName] = useState<string>('');
  const [editLoanNumber, setEditLoanNumber] = useState<string>('');
  const [editLender, setEditLender] = useState<string>('');
  const [editDueDay, setEditDueDay] = useState<number>(5);
  const [editAmount, setEditAmount] = useState<string>('');
  const [editEmi, setEditEmi] = useState<string>('');
  const [editRemaining, setEditRemaining] = useState<string>('');
  const [editStartDate, setEditStartDate] = useState<string>('');
  const [editEndDate, setEditEndDate] = useState<string>('');
  const [editDescription, setEditDescription] = useState<string>('');
  const [editStatus, setEditStatus] = useState<'active' | 'closed'>('active');
  const [editIncludeNetWorth, setEditIncludeNetWorth] = useState<boolean>(true);
  const [editPaidMonths, setEditPaidMonths] = useState<number>(0);
  const [editRepaymentSource, setEditRepaymentSource] = useState<'bank' | 'credit_card'>('bank');
  const [editLinkedCardId, setEditLinkedCardId] = useState<string>('');
  const [editCreditCardLoanType, setEditCreditCardLoanType] = useState<'instant' | 'transaction_emi'>('transaction_emi');
  const [editGstPercent, setEditGstPercent] = useState<string>('18');
  const [editPdfBreakdown, setEditPdfBreakdown] = useState<{ index: number; emi: number; principal: number; interest: number }[] | undefined>(undefined);
  const [editPdfFileName, setEditPdfFileName] = useState<string>('');
  const [editPdfParsing, setEditPdfParsing] = useState<boolean>(false);
  const [editPdfFile, setEditPdfFile] = useState<File | null>(null);
  const [editPdfPassword, setEditPdfPassword] = useState<string>('');
  const [editPdfError, setEditPdfError] = useState<string>('');
  const [editIsForSomeoneElse, setEditIsForSomeoneElse] = useState<boolean>(false);
  const [editBorrowerName, setEditBorrowerName] = useState<string>('');
  const [editBorrowerPhone, setEditBorrowerPhone] = useState<string>('');
  const [editBorrowerNotes, setEditBorrowerNotes] = useState<string>('');

  // User Credit Cards for linking
  const [userCards, setUserCards] = useState<CardModel[]>(() => cardService.getCards(user?.email));

  useEffect(() => {
    const handleCards = (e: any) => {
      if (e.detail && Array.isArray(e.detail)) {
        setUserCards(e.detail);
      } else {
        setUserCards(cardService.getCards(user?.email));
      }
    };
    window.addEventListener('fintrack-cards-updated', handleCards);
    return () => window.removeEventListener('fintrack-cards-updated', handleCards);
  }, [user]);

  useEffect(() => {
    const handleLoansChanged = (e: any) => {
      if (e.detail && Array.isArray(e.detail)) {
        setLoans(e.detail);
      } else {
        setLoans(loanService.getLoans(user?.email));
      }
    };
    window.addEventListener('fintrack-loans-changed', handleLoansChanged);
    return () => window.removeEventListener('fintrack-loans-changed', handleLoansChanged);
  }, [user]);

  // Sending email reminder loader
  const [sendingReminderId, setSendingReminderId] = useState<string | null>(null);

  // Pay EMI Modal
  const [isPayEmiOpen, setIsPayEmiOpen] = useState<boolean>(false);
  const [loanToDelete, setLoanToDelete] = useState<LoanModel | null>(null);
  const [payingLoan, setPayingLoan] = useState<LoanModel | null>(null);
  const [payEmiAmount, setPayEmiAmount] = useState<string>('');
  const [payEmiDate, setPayEmiDate] = useState<string>(() => getTodayLocalDate());
  const [recordTransaction, setRecordTransaction] = useState<boolean>(true);
  const [payEmiMode, setPayEmiMode] = useState<string>('upi');
  const [payEmiSubMode, setPayEmiSubMode] = useState<string>('upi');
  const [paySaving, setPaySaving] = useState<boolean>(false);

  useEffect(() => {
    if (payingLoan) {
      setRecordTransaction(payingLoan.repaymentSource !== 'credit_card');
    }
  }, [payingLoan]);

  // Loan Cards Section ref
  const loanCardsContainerRef = useRef<HTMLDivElement>(null);



  // Pagination & Filtering for Loans/EMI Transactions Table (Budget & Transactions style)
  const [emiSearchQuery, setEmiSearchQuery] = useState<string>('');
  const [emiFilterType, setEmiFilterType] = useState<'all' | 'paid' | 'recent'>('all');
  const [emiSelectedLoanFilter, setEmiSelectedLoanFilter] = useState<string>('all');
  const [emiPaymentModeFilter, setEmiPaymentModeFilter] = useState<string>('all');
  const [emiFromDate, setEmiFromDate] = useState<string>('');
  const [emiToDate, setEmiToDate] = useState<string>('');
  const [emiMinAmount, setEmiMinAmount] = useState<string>('');
  const [emiMaxAmount, setEmiMaxAmount] = useState<string>('');
  const [showEmiDatePopover, setShowEmiDatePopover] = useState<boolean>(false);
  const [showEmiAmountPopover, setShowEmiAmountPopover] = useState<boolean>(false);
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState<boolean>(false);
  const emiDateRef = useRef<HTMLDivElement>(null);
  const emiAmountRef = useRef<HTMLDivElement>(null);

  const [emiCurrentPage, setEmiCurrentPage] = useState<number>(1);
  const [emiPageSize, setEmiPageSize] = useState<number>(10);

  const saveLoans = (newLoans: LoanModel[]) => {
    setLoans(newLoans);
    loanService.saveLoans(newLoans, user?.email);
  };

  const fetchTransactions = async () => {
    try {
      if (actualTransactions.length === 0) {
        setLoading(true);
      }
      const res = await api.get('/transactions');
      if (res.data && res.data.success && Array.isArray(res.data.data)) {
        setActualTransactions(res.data.data);
      }
    } catch (err) {
      console.error('Failed to fetch transactions:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.email === 'demo@fintrack.io') {
      seedDemoBudgetData();
    }
    const healedLocal = loanService.getLoans(user?.email);
    setLoans(healedLocal);
    fetchTransactions();
    loanService.fetchLoansFromServer(user?.email).then((serverLoans) => {
      if (Array.isArray(serverLoans) && serverLoans.length > 0) {
        setLoans(serverLoans);
      }
    }).catch(() => {});
  }, [user]);

  // Filter actual transactions related to Loans/EMI
  const emiTransactions = useMemo(() => {
    return actualTransactions.filter(t => {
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
    });
  }, [actualTransactions]);

  // Close popovers on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (emiDateRef.current && !emiDateRef.current.contains(e.target as Node)) {
        setShowEmiDatePopover(false);
      }
      if (emiAmountRef.current && !emiAmountRef.current.contains(e.target as Node)) {
        setShowEmiAmountPopover(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Reset pagination to page 1 on filter changes
  useEffect(() => {
    setEmiCurrentPage(1);
  }, [emiSearchQuery, emiFilterType, emiSelectedLoanFilter, emiPaymentModeFilter, emiFromDate, emiToDate, emiMinAmount, emiMaxAmount]);

  const applyEmiDatePreset = (preset: 'all' | 'this_month' | 'last_month' | 'last_30' | 'this_year') => {
    const now = new Date();
    if (preset === 'all') {
      setEmiFromDate('');
      setEmiToDate('');
    } else if (preset === 'this_month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().substring(0, 10);
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().substring(0, 10);
      setEmiFromDate(start);
      setEmiToDate(end);
    } else if (preset === 'last_month') {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().substring(0, 10);
      const end = new Date(now.getFullYear(), now.getMonth(), 0).toISOString().substring(0, 10);
      setEmiFromDate(start);
      setEmiToDate(end);
    } else if (preset === 'last_30') {
      const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString().substring(0, 10);
      const end = now.toISOString().substring(0, 10);
      setEmiFromDate(start);
      setEmiToDate(end);
    } else if (preset === 'this_year') {
      const start = `${now.getFullYear()}-01-01`;
      const end = `${now.getFullYear()}-12-31`;
      setEmiFromDate(start);
      setEmiToDate(end);
    }
    setShowEmiDatePopover(false);
    setEmiCurrentPage(1);
  };

  const applyEmiAmountPreset = (preset: 'all' | 'under_10k' | '10k_30k' | 'above_30k') => {
    if (preset === 'all') {
      setEmiMinAmount('');
      setEmiMaxAmount('');
    } else if (preset === 'under_10k') {
      setEmiMinAmount('');
      setEmiMaxAmount('10000');
    } else if (preset === '10k_30k') {
      setEmiMinAmount('10000');
      setEmiMaxAmount('30000');
    } else if (preset === 'above_30k') {
      setEmiMinAmount('30000');
      setEmiMaxAmount('');
    }
    setShowEmiAmountPopover(false);
    setEmiCurrentPage(1);
  };

  const getEmiDateLabel = () => {
    if (emiFromDate && emiToDate) return `${emiFromDate.substring(5)} to ${emiToDate.substring(5)}`;
    if (emiFromDate) return `From ${emiFromDate.substring(5)}`;
    if (emiToDate) return `Until ${emiToDate.substring(5)}`;
    return 'Date Range';
  };

  const getEmiAmountLabel = () => {
    const cur = currencyService.getActiveCurrencyConfig().symbol;
    if (emiMinAmount && emiMaxAmount) return `${cur}${emiMinAmount} - ${cur}${emiMaxAmount}`;
    if (emiMinAmount) return `≥ ${cur}${emiMinAmount}`;
    if (emiMaxAmount) return `≤ ${cur}${emiMaxAmount}`;
    return 'Amount Range';
  };

  // Filtered EMI Transactions
  const filteredEmiTransactions = useMemo(() => {
    return emiTransactions.filter(t => {
      if (emiSearchQuery.trim()) {
        const q = emiSearchQuery.toLowerCase().trim();
        const desc = String(t.description || t.details || '').toLowerCase();
        const cat = String(t.category || '').toLowerCase();
        const sub = String(t.subcategory || '').toLowerCase();
        const mode = String(t.paymentMode || '').toLowerCase();
        const date = String(t.date || '').toLowerCase();
        const amt = String(t.amount || '');
        if (!desc.includes(q) && !cat.includes(q) && !sub.includes(q) && !mode.includes(q) && !date.includes(q) && !amt.includes(q)) {
          return false;
        }
      }

      if (emiFilterType === 'recent') {
        const txDate = new Date(t.date);
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        if (txDate < thirtyDaysAgo) return false;
      }

      if (emiSelectedLoanFilter !== 'all') {
        const desc = String(t.description || t.details || '').toLowerCase();
        const sub = String(t.subcategory || '').toLowerCase();
        const targetLoan = loans.find(l => l.id === emiSelectedLoanFilter);
        if (targetLoan) {
          const lName = targetLoan.name.toLowerCase();
          const lLender = targetLoan.lender.toLowerCase();
          if (!desc.includes(lName) && !desc.includes(lLender) && !sub.includes(lName) && !sub.includes(lLender)) {
            return false;
          }
        }
      }

      if (emiPaymentModeFilter !== 'all') {
        const mode = String(t.paymentMode || '').toLowerCase();
        if (mode !== emiPaymentModeFilter.toLowerCase()) return false;
      }

      if (emiFromDate && t.date < emiFromDate) return false;
      if (emiToDate && t.date > emiToDate) return false;

      const amt = Number(t.amount) || 0;
      if (emiMinAmount && amt < Number(emiMinAmount)) return false;
      if (emiMaxAmount && amt > Number(emiMaxAmount)) return false;

      return true;
    });
  }, [emiTransactions, emiSearchQuery, emiFilterType, emiSelectedLoanFilter, emiPaymentModeFilter, emiFromDate, emiToDate, emiMinAmount, emiMaxAmount, loans]);

  const emiTotalPages = Math.max(1, Math.ceil(filteredEmiTransactions.length / emiPageSize));
  const safeEmiCurrentPage = Math.min(emiCurrentPage, emiTotalPages);

  const paginatedEmiTransactions = useMemo(() => {
    const startIndex = (safeEmiCurrentPage - 1) * emiPageSize;
    return filteredEmiTransactions.slice(startIndex, startIndex + emiPageSize);
  }, [filteredEmiTransactions, safeEmiCurrentPage, emiPageSize]);

  const hasActiveEmiFilters = Boolean(
    emiSearchQuery ||
    emiFilterType !== 'all' ||
    emiSelectedLoanFilter !== 'all' ||
    emiPaymentModeFilter !== 'all' ||
    emiFromDate ||
    emiToDate ||
    emiMinAmount ||
    emiMaxAmount
  );

  const handleResetEmiFilters = () => {
    setEmiSearchQuery('');
    setEmiFilterType('all');
    setEmiSelectedLoanFilter('all');
    setEmiPaymentModeFilter('all');
    setEmiFromDate('');
    setEmiToDate('');
    setEmiMinAmount('');
    setEmiMaxAmount('');
    setEmiCurrentPage(1);
  };

  const handleDeleteTransaction = async (id: number) => {
    if (!window.confirm('Are you sure you want to delete this EMI repayment record?')) return;
    try {
      const txToDelete = actualTransactions.find(t => t.id === id);
      const res = await api.delete(`/transactions/${id}`);
      if (res.data?.success) {
        if (txToDelete) {
          bankAccountService.applyTransactionImpact(txToDelete, true, user?.email);
        }
        setActualTransactions(prev => prev.filter(t => t.id !== id));
        window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
        setBannerMsg({ type: 'success', text: 'Transaction removed from EMI repayments ledger.' });
        playNotificationChime();
        setTimeout(() => setBannerMsg(null), 3000);
      }
    } catch {
      alert('Failed to delete transaction.');
    }
  };

  // Loan Metrics Calculations (Driven by currently displayed/filtered sortedLoans)
  const metrics = useMemo(() => {
    let totalPrincipal = 0;
    let totalOutstanding = 0;
    let totalMonthlyEmi = 0;
    let totalPaid = 0;
    let netWorthLiabilities = 0;

    sortedLoans.forEach(loan => {
      const p = Number(loan.principal) || 0;
      totalPrincipal += p;

      const emiMetrics = calculateLoanEMIs(loan);
      if (!emiMetrics.isClosed) {
        totalMonthlyEmi += emiMetrics.emi;
      }
      totalOutstanding += emiMetrics.remaining;
      totalPaid += emiMetrics.completedPrincipal;

      if (loan.includeInNetWorth !== false) {
        netWorthLiabilities += emiMetrics.remaining;
      }
    });

    const payoffProgress = totalPrincipal > 0 ? Math.min(100, Math.round((totalPaid / totalPrincipal) * 100)) : 100;

    return {
      totalPrincipal,
      totalPaid,
      totalOutstanding,
      totalMonthlyEmi,
      payoffProgress,
      netWorthLiabilities
    };
  }, [sortedLoans]);



  // Toggle net worth calculation on any loan card
  const handleToggleNetWorth = (loanId: string, checked: boolean) => {
    const updated = loans.map(l => (l.id === loanId ? { ...l, includeInNetWorth: checked } : l));
    saveLoans(updated);
  };

  // Add Loan Submission (supports both single loan and multi-PDF batch creation)
  const handleAddLoanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const linkedCard = userCards.find(c => c.id === loanLinkedCardId);
    const readyBatch = loanPdfBatch.filter(
      item => item.analysis && !item.needsPassword && (!item.error || item.analysis.rows.length > 0 || (item.analysis.principal ?? 0) > 0)
    );

    if (readyBatch.length >= 1) {
      if (loanRepaymentSource === 'credit_card' && !linkedCard) return;
      const nowBase = Date.now();
      let totalPrincipalBlocked = 0;
      const todayIso = getTodayLocalDate();

      const newLoans: LoanModel[] = readyBatch.map((item, idx) => {
        const a = item.analysis!;
        const principal = Math.round(parseFloat(item.principal || '') || a.principal || a.rows.reduce((s, r) => s + r.principal, 0) || 0);
        const emi = Math.round(parseFloat(item.emi || '') || a.emiAmount || (a.rows[0]?.emi ?? 0));
        const tenure = item.tenureMonths || (a.rows.length > 0
          ? a.rows.length
          : (a.tenureMonths || (emi > 0 && principal > emi ? Math.max(1, Math.round(principal / emi)) : 12)));

        const start = item.startDate || a.startDate || loanStartDate || todayIso;
        let end = item.endDate || (a.endDate && a.endDate > start ? a.endDate : '');
        if (!end && start) {
          const sd = new Date(start);
          if (!isNaN(sd.getTime())) {
            sd.setMonth(sd.getMonth() + tenure);
            end = `${sd.getFullYear()}-${String(sd.getMonth() + 1).padStart(2, '0')}-${String(sd.getDate()).padStart(2, '0')}`;
          }
        }
        const initialPaidCount = Math.max(0, Number(item.paidMonths) || 0);
        const initialPaidIndices = Array.from({ length: initialPaidCount }, (_, i) => i + 1);
        const totalInt = a.rows.length > 0
          ? Math.round(a.rows.reduce((s, r) => s + r.interest, 0))
          : Math.max(0, emi * tenure - principal);
        const gstPct = Math.max(0, parseFloat(loanGstPercent) || 0);
        const totalGstAmt = Math.round(totalInt * (gstPct / 100));
        const avgMonthlyGst = tenure > 0 ? Math.round(totalGstAmt / tenure) : 0;
        const defaultTotalRem = Math.max(0, principal + totalInt + totalGstAmt - initialPaidCount * (emi + avgMonthlyGst));
        const parsedItemRem = parseFloat(item.remaining || '');
        const calculatedRem = !isNaN(parsedItemRem) && parsedItemRem >= 0 ? Math.round(parsedItemRem) : defaultTotalRem;
        totalPrincipalBlocked += Math.max(0, principal - initialPaidCount * emi);

        const resolvedStartDay = start ? Number(start.split('-')[2]) : 5;
        const resolvedDueDay = item.dueDay || a.dueDay || (!isNaN(resolvedStartDay) && resolvedStartDay >= 1 && resolvedStartDay <= 31 ? resolvedStartDay : 5);
        const itemForOther = Boolean(item.isForSomeoneElse);

        return {
          id: `loan-${nowBase + idx}`,
          name: (item.name || loanName || a.loanName || item.file.name.replace(/\.pdf$/i, '')).trim(),
          loanNumber: (item.loanNumber || a.loanNumber || loanNumber || '').trim() || `LN-${Math.floor(100000 + Math.random() * 900000)}`,
          lender: (item.lender || loanLender || (loanRepaymentSource === 'credit_card' && linkedCard ? `${linkedCard.name} (EMI)` : '')).trim(),
          dueDay: resolvedDueDay,
          principal,
          emiAmount: emi,
          remainingAmount: calculatedRem,
          startDate: start,
          endDate: end,
          description: (item.description ?? loanDescription).trim(),
          includeInNetWorth: item.includeInNetWorth !== false,
          type: loanRepaymentSource === 'credit_card' ? 'Credit Card EMI' : 'Other',
          interestRate: 0,
          tenureMonths: tenure,
          paidMonths: initialPaidCount,
          paidScheduleIndices: initialPaidIndices,
          status: (calculatedRem <= 0 || (tenure > 0 && initialPaidCount >= tenure)) ? 'closed' : 'active',
          repaymentSource: loanRepaymentSource,
          linkedCardId: loanRepaymentSource === 'credit_card' ? loanLinkedCardId : undefined,
          linkedCardName: loanRepaymentSource === 'credit_card' && linkedCard ? linkedCard.name : undefined,
          creditCardLoanType: loanRepaymentSource === 'credit_card' ? loanCreditCardType : undefined,
          amortizationBreakdown: a.rows.length > 0 ? a.rows : undefined,
          pdfScheduleFileName: item.file.name,
          gstPercent: loanRepaymentSource === 'credit_card' ? Math.max(0, parseFloat(loanGstPercent) || 0) : 0,
          isForSomeoneElse: itemForOther,
          borrowerName: itemForOther ? (item.borrowerName || '').trim() : undefined,
          borrowerPhone: itemForOther ? (item.borrowerPhone || '').trim() : undefined,
          borrowerNotes: itemForOther ? (item.borrowerNotes || '').trim() : undefined,
          receivedScheduleIndices: []
        };
      });

      saveLoans([...loans, ...newLoans]);
      if (loanRepaymentSource === 'credit_card' && linkedCard && loanCreditCardType === 'transaction_emi' && linkedCard.availableBalance !== undefined && linkedCard.availableBalance !== null && !isNaN(Number(linkedCard.availableBalance))) {
        const nextAvail = Math.max(0, Number(linkedCard.availableBalance) - totalPrincipalBlocked);
        cardService.updateCard(linkedCard.id, { availableBalance: nextAvail }, user?.email);
      }

      setIsAddLoanOpen(false);
      setLoanPdfBatch([]);
      setLoanPdfBreakdown(undefined);
      setLoanPdfFileName('');
      setLoanName('');
      setLoanNumber('');
      setLoanLender('');
      setLoanAmount('');
      setLoanEmi('');
      setLoanRemaining('');
      setLoanEndDate('');
      setLoanDescription('');
      setBannerMsg({ type: 'success', text: `Created ${newLoans.length} loan cards from uploaded PDFs!` });
      playNotificationChime();
      setTimeout(() => setBannerMsg(null), 4000);
      return;
    }

    const principal = parseFloat(loanAmount);
    const emi = parseFloat(loanEmi);
    const remaining = parseFloat(loanRemaining);

    if (!loanName.trim()) return;
    if (isNaN(principal) || principal <= 0) return;

    let tenureMonths = 12;
    if (loanStartDate && loanEndDate) {
      tenureMonths = calculateLoanTenureMonths(loanStartDate, loanEndDate);
    }

    const initialPaidCount = Math.max(0, Number(loanPaidMonths) || 0);
    const initialPaidIndices = Array.from({ length: initialPaidCount }, (_, i) => i + 1);
    const calculatedRem = !isNaN(remaining) && remaining >= 0
      ? remaining
      : Math.max(0, principal - (initialPaidCount * (!isNaN(emi) && emi >= 0 ? emi : 0)));

    const newLoan: LoanModel = {
      id: `loan-${Date.now()}`,
      name: loanName.trim(),
      loanNumber: loanNumber.trim() || `LN-${Math.floor(100000 + Math.random() * 900000)}`,
      lender: loanRepaymentSource === 'credit_card' && linkedCard ? `${linkedCard.name} (EMI)` : (loanLender.trim() || 'Bank / Lender'),
      dueDay: Number(loanDueDay) || 5,
      principal: principal,
      emiAmount: !isNaN(emi) && emi >= 0 ? emi : 0,
      remainingAmount: calculatedRem,
      startDate: loanStartDate,
      endDate: loanEndDate,
      description: loanDescription.trim(),
      includeInNetWorth: loanIncludeNetWorth,
      type: loanRepaymentSource === 'credit_card' ? 'Credit Card EMI' : 'Other',
      interestRate: 0,
      tenureMonths: tenureMonths,
      paidMonths: initialPaidCount,
      paidScheduleIndices: initialPaidIndices,
      status: (calculatedRem <= 0 || (tenureMonths > 0 && initialPaidCount >= tenureMonths)) ? 'closed' : 'active',
      repaymentSource: loanRepaymentSource,
      linkedCardId: loanRepaymentSource === 'credit_card' ? loanLinkedCardId : undefined,
      linkedCardName: loanRepaymentSource === 'credit_card' && linkedCard ? linkedCard.name : undefined,
      creditCardLoanType: loanRepaymentSource === 'credit_card' ? loanCreditCardType : undefined,
      amortizationBreakdown: loanPdfBreakdown,
      pdfScheduleFileName: loanPdfFileName || undefined,
      gstPercent: loanRepaymentSource === 'credit_card' ? Math.max(0, parseFloat(loanGstPercent) || 0) : 0,
      isForSomeoneElse: loanIsForSomeoneElse,
      borrowerName: loanIsForSomeoneElse ? loanBorrowerName.trim() : undefined,
      borrowerPhone: loanIsForSomeoneElse ? loanBorrowerPhone.trim() : undefined,
      borrowerNotes: loanIsForSomeoneElse ? loanBorrowerNotes.trim() : undefined,
      receivedScheduleIndices: []
    };

    const updated = [...loans, newLoan];
    saveLoans(updated);

    // If this is a Transaction EMI Loan on a card with a manually tracked availableBalance, block the unpaid principal
    if (loanRepaymentSource === 'credit_card' && loanCreditCardType === 'transaction_emi' && linkedCard) {
      if (linkedCard.availableBalance !== undefined && linkedCard.availableBalance !== null && !isNaN(Number(linkedCard.availableBalance))) {
        const nextAvail = Math.max(0, Number(linkedCard.availableBalance) - calculatedRem);
        cardService.updateCard(linkedCard.id, { availableBalance: nextAvail }, user?.email);
      }
    }

    setIsAddLoanOpen(false);
    setLoanName('');
    setLoanNumber('');
    setLoanLender('');
    setLoanDueDay(5);
    setLoanCreditCardType('transaction_emi');
    setLoanPdfBreakdown(undefined);
    setLoanPdfFileName('');
    setLoanBatchCommonPassword('');
    setLoanPdfBatch([]);
    setLoanAmount('');
    setLoanEmi('');
    setLoanRemaining('');
    setLoanStartDate(getTodayLocalDate());
    setLoanEndDate('');
    setLoanDescription('');
    setLoanIncludeNetWorth(true);
    setLoanPaidMonths(0);
    setLoanIsForSomeoneElse(false);
    setLoanBorrowerName('');
    setLoanBorrowerPhone('');
    setLoanBorrowerNotes('');
    setBannerMsg({ type: 'success', text: `Loan "${newLoan.name}" added to tracker successfully!` });
    playNotificationChime();
    setTimeout(() => setBannerMsg(null), 3500);
  };

  // Open Edit Loan Modal
  const openEditLoanModal = (loan: LoanModel) => {
    setEditingLoan(loan);
    setEditName(loan.name);
    setEditLoanNumber(loan.loanNumber || '');
    setEditLender(loan.lender);
    setEditDueDay(loan.dueDay || 5);
    setEditAmount(String(loan.principal));
    setEditEmi(String(loan.emiAmount || ''));
    setEditRemaining(String(loan.remainingAmount !== undefined ? loan.remainingAmount : loan.principal));
    setEditStartDate(loan.startDate || '');
    setEditEndDate(loan.endDate || '');
    setEditDescription(loan.description || '');
    setEditStatus(loan.status || (loan.remainingAmount <= 0 ? 'closed' : 'active'));
    setEditIncludeNetWorth(loan.includeInNetWorth !== false);
    setEditPaidMonths(loan.paidMonths || (Array.isArray(loan.paidScheduleIndices) ? loan.paidScheduleIndices.length : 0));
    setEditRepaymentSource(loan.repaymentSource || 'bank');
    setEditLinkedCardId(loan.linkedCardId || '');
    setEditCreditCardLoanType(loan.creditCardLoanType || (loan.name.toLowerCase().includes('instant') ? 'instant' : 'transaction_emi'));
    setEditGstPercent(String(loan.gstPercent ?? 18));
    setEditPdfBreakdown(loan.amortizationBreakdown);
    setEditPdfFileName(loan.pdfScheduleFileName || '');
    setEditPdfFile(null);
    setEditPdfPassword('');
    setEditPdfError('');
    setEditIsForSomeoneElse(Boolean(loan.isForSomeoneElse));
    setEditBorrowerName(loan.borrowerName || '');
    setEditBorrowerPhone(loan.borrowerPhone || '');
    setEditBorrowerNotes(loan.borrowerNotes || '');
    setIsEditLoanOpen(true);
  };

  // Shift an ISO YYYY-MM-DD date by N months (for live Start <-> End Date sync)
  const shiftIsoMonths = (isoDate: string, monthsDelta: number): string => {
    if (!isoDate) return '';
    const d = new Date(isoDate);
    if (isNaN(d.getTime())) return '';
    d.setMonth(d.getMonth() + monthsDelta);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  // Analyze a single item inside the multi-PDF batch list
  const analyzeBatchPdfItem = async (itemId: string, file: File, password?: string) => {
    setLoanPdfBatch(prev => prev.map(p => (p.id === itemId ? { ...p, parsing: true, error: '' } : p)));
    try {
      const analysis = await loanService.analyzeLoanPdf(file, password);
      const needsPwd = Boolean(analysis.needsPassword);
      const errMsg = analysis.needsPassword
        ? (analysis.error || 'Password required to unlock this PDF.')
        : (analysis.error && analysis.rows.length === 0 && !analysis.principal ? analysis.error : '');

      const linkedCard = userCards.find(c => c.id === loanLinkedCardId);
      const todayIso = getTodayLocalDate();
      const principalNum = Math.round(analysis.principal || analysis.rows.reduce((s, r) => s + r.principal, 0) || 0);
      const emiNum = Math.round(analysis.emiAmount || (analysis.rows[0]?.emi ?? 0));
      const tenureNum = analysis.rows.length > 0
        ? analysis.rows.length
        : (analysis.tenureMonths || (emiNum > 0 && principalNum > emiNum ? Math.max(1, Math.round(principalNum / emiNum)) : 12));
      const totalInt = analysis.rows.length > 0
        ? Math.round(analysis.rows.reduce((s, r) => s + r.interest, 0))
        : Math.max(0, emiNum * tenureNum - principalNum);
      const gstPct = Math.max(0, parseFloat(loanGstPercent) || 0);
      const totalGstAmt = Math.round(totalInt * (gstPct / 100));
      const avgMonthlyGst = tenureNum > 0 ? Math.round(totalGstAmt / tenureNum) : 0;
      const totalRem = Math.max(0, principalNum + totalInt + totalGstAmt - (Math.max(0, Number(loanPaidMonths) || 0) * (emiNum + avgMonthlyGst)));
      const resolvedStart = (loanStartDate && loanStartDate !== todayIso)
        ? loanStartDate
        : (analysis.startDate || loanStartDate || todayIso);
      const resolvedEnd = (analysis.endDate && analysis.endDate > resolvedStart)
        ? analysis.endDate
        : shiftIsoMonths(resolvedStart, tenureNum);
      const resolvedDue = loanDueDay !== 5
        ? loanDueDay
        : (analysis.dueDay || (resolvedStart ? Number(resolvedStart.split('-')[2]) || 5 : 5));

      const defaultCcName = loanCreditCardType === 'transaction_emi' ? 'CC Transactions convert to EMI' : 'CC Instant Loan';
      const fileStemName = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
      const resolvedPdfName = analysis.loanName && analysis.loanName !== fileStemName ? analysis.loanName : defaultCcName;

      setLoanPdfBatch(prev => {
        const next = prev.map(p =>
          p.id === itemId
            ? {
                ...p,
                parsing: false,
                needsPassword: needsPwd,
                error: errMsg,
                analysis,
                name: loanName.trim() || resolvedPdfName,
                loanNumber: analysis.loanNumber || loanNumber.trim() || '',
                lender: loanLender.trim() || (linkedCard ? `${linkedCard.name} (EMI)` : 'Credit Card EMI'),
                dueDay: resolvedDue,
                principal: principalNum > 0 ? String(principalNum) : '',
                emi: emiNum > 0 ? String(emiNum) : '',
                remaining: totalRem > 0 ? String(totalRem) : '',
                tenureMonths: tenureNum,
                startDate: resolvedStart,
                endDate: resolvedEnd,
                paidMonths: p.paidMonths ?? 0,
                description: p.description ?? '',
                includeInNetWorth: p.includeInNetWorth ?? true,
                isForSomeoneElse: p.isForSomeoneElse ?? false,
                borrowerName: p.borrowerName ?? '',
                borrowerPhone: p.borrowerPhone ?? '',
                borrowerNotes: p.borrowerNotes ?? ''
              }
            : p
        );
        // If only 1 file is in the batch and it succeeded, auto-fill the single-loan form below too
        if (next.length === 1 && !needsPwd && !errMsg) {
          applyPdfAnalysisToSingleForm(file, analysis);
        }
        return next;
      });
    } catch {
      setLoanPdfBatch(prev =>
        prev.map(p => (p.id === itemId ? { ...p, parsing: false, error: 'Failed to analyze PDF file.' } : p))
      );
    }
  };

  const applyPdfAnalysisToSingleForm = (file: File, analysis: PdfLoanAnalysis) => {
    setLoanPdfFileName(file.name);
    setLoanPdfBreakdown(analysis.rows.length > 0 ? analysis.rows : undefined);
    if (!loanName.trim() && analysis.loanName) setLoanName(analysis.loanName);
    if (!loanNumber.trim() && analysis.loanNumber) setLoanNumber(analysis.loanNumber);
    const selectedCard = userCards.find(c => c.id === loanLinkedCardId);
    if (!loanLender.trim()) {
      if (selectedCard) {
        setLoanLender(`${selectedCard.name} (EMI)`);
      } else {
        setLoanLender('Credit Card EMI');
      }
    }
    if (analysis.principal && analysis.principal > 0) {
      setLoanAmount(String(Math.round(analysis.principal)));
      setLoanRemaining(String(Math.round(analysis.principal)));
    }
    if (analysis.emiAmount && analysis.emiAmount > 0) {
      setLoanEmi(String(Math.round(analysis.emiAmount)));
    }
    if (loanDueDay === 5 && analysis.dueDay) {
      setLoanDueDay(analysis.dueDay);
    }
    const todayIso = getTodayLocalDate();
    const resolvedStart = (loanStartDate && loanStartDate !== todayIso)
      ? loanStartDate
      : (analysis.startDate || loanStartDate || todayIso);
    setLoanStartDate(resolvedStart);
    const tenure = analysis.rows.length > 0
      ? analysis.rows.length
      : (analysis.tenureMonths || 0);
    if (analysis.endDate && analysis.endDate > resolvedStart) {
      setLoanEndDate(analysis.endDate);
    } else if (tenure > 0) {
      const sd = new Date(resolvedStart);
      if (!isNaN(sd.getTime())) {
        sd.setMonth(sd.getMonth() + tenure);
        const y = sd.getFullYear();
        const m = String(sd.getMonth() + 1).padStart(2, '0');
        const d = String(sd.getDate()).padStart(2, '0');
        setLoanEndDate(`${y}-${m}-${d}`);
      }
    }
  };

  const runEditLoanPdfAnalysis = async (file: File, password?: string) => {
    setEditPdfFile(file);
    setEditPdfFileName(file.name);
    setEditPdfParsing(true);
    setEditPdfError('');
    try {
      const analysis = await loanService.analyzeLoanPdf(file, password);
      if (analysis.needsPassword) {
        setEditPdfError(analysis.error || 'This PDF is password-protected. Enter the password above and click Unlock & Read.');
        return;
      }
      if (analysis.error && analysis.rows.length === 0 && !analysis.principal) {
        setEditPdfError(analysis.error);
        return;
      }
      setEditPdfError('');
      setEditPdfBreakdown(analysis.rows.length > 0 ? analysis.rows : undefined);
      if (analysis.loanName) setEditName(analysis.loanName);
      if (analysis.loanNumber) setEditLoanNumber(analysis.loanNumber);
      if (analysis.principal && analysis.principal > 0) {
        setEditAmount(String(Math.round(analysis.principal)));
        const paidCount = Math.max(0, Number(editPaidMonths) || 0);
        const emiVal = analysis.emiAmount ? Math.round(analysis.emiAmount) : (parseFloat(editEmi) || 0);
        setEditRemaining(String(Math.max(0, Math.round(analysis.principal) - paidCount * emiVal)));
      }
      if (analysis.emiAmount && analysis.emiAmount > 0) setEditEmi(String(Math.round(analysis.emiAmount)));
      if (analysis.dueDay) setEditDueDay(analysis.dueDay);
      const resolvedStart = analysis.startDate || editStartDate || getTodayLocalDate();
      setEditStartDate(resolvedStart);
      const tenure = analysis.rows.length > 0 ? analysis.rows.length : (analysis.tenureMonths || 0);
      if (analysis.endDate && analysis.endDate > resolvedStart) {
        setEditEndDate(analysis.endDate);
      } else if (tenure > 0) {
        const sd = new Date(resolvedStart);
        if (!isNaN(sd.getTime())) {
          sd.setMonth(sd.getMonth() + tenure);
          setEditEndDate(`${sd.getFullYear()}-${String(sd.getMonth() + 1).padStart(2, '0')}-${String(sd.getDate()).padStart(2, '0')}`);
        }
      }
    } catch {
      setEditPdfError('Failed to analyze PDF file.');
    } finally {
      setEditPdfParsing(false);
    }
  };

  // Save Edited Loan
  const handleEditLoanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLoan) return;

    const principal = parseFloat(editAmount);
    const emi = parseFloat(editEmi);
    const remaining = parseFloat(editRemaining);

    if (!editName.trim()) return;
    if (isNaN(principal) || principal <= 0) return;

    const rawTenure = calculateLoanTenureMonths(editStartDate, editEndDate, editingLoan.tenureMonths);
    const tenureMonths = (Array.isArray(editPdfBreakdown) && editPdfBreakdown.length > 1)
      ? Math.max(rawTenure, editPdfBreakdown.length)
      : rawTenure;
    const newPaidCount = Math.max(0, Number(editPaidMonths) || 0);

    const updatedLoans = loans.map(l => {
      if (l.id === editingLoan.id) {
        let indices = Array.isArray(l.paidScheduleIndices) ? [...l.paidScheduleIndices] : [];
        if (newPaidCount !== l.paidMonths || indices.length !== newPaidCount) {
          indices = Array.from({ length: newPaidCount }, (_, i) => i + 1);
        }
        const isNowClosed = editStatus === 'closed' || remaining <= 0 || (tenureMonths > 0 && newPaidCount >= tenureMonths);
        return {
          ...l,
          name: editName.trim(),
          loanNumber: editLoanNumber.trim() || l.loanNumber,
          lender: editLender.trim() || l.lender,
          dueDay: Number(editDueDay) || 5,
          principal: principal,
          emiAmount: !isNaN(emi) && emi >= 0 ? emi : l.emiAmount,
          remainingAmount: !isNaN(remaining) && remaining >= 0 ? remaining : l.remainingAmount,
          startDate: editStartDate,
          endDate: editEndDate,
          description: editDescription.trim(),
          includeInNetWorth: editIncludeNetWorth,
          tenureMonths: tenureMonths,
          paidMonths: newPaidCount,
          paidScheduleIndices: indices,
          status: isNowClosed ? ('closed' as const) : ('active' as const),
          repaymentSource: editRepaymentSource,
          linkedCardId: editRepaymentSource === 'credit_card' ? editLinkedCardId : undefined,
          linkedCardName: editRepaymentSource === 'credit_card' ? (userCards.find(c => c.id === editLinkedCardId)?.name || l.linkedCardName) : undefined,
          creditCardLoanType: editRepaymentSource === 'credit_card' ? editCreditCardLoanType : undefined,
          amortizationBreakdown: editPdfBreakdown,
          pdfScheduleFileName: editPdfFileName || undefined,
          gstPercent: editRepaymentSource === 'credit_card' ? Math.max(0, parseFloat(editGstPercent) || 0) : 0,
          isForSomeoneElse: editIsForSomeoneElse,
          borrowerName: editIsForSomeoneElse ? editBorrowerName.trim() : undefined,
          borrowerPhone: editIsForSomeoneElse ? editBorrowerPhone.trim() : undefined,
          borrowerNotes: editIsForSomeoneElse ? editBorrowerNotes.trim() : undefined,
          receivedScheduleIndices: l.receivedScheduleIndices || []
        };
      }
      return l;
    });

    saveLoans(updatedLoans);
    setIsEditLoanOpen(false);
    setEditingLoan(null);
    setBannerMsg({ type: 'success', text: `Loan "${editName}" updated successfully!` });
    playNotificationChime();
    setTimeout(() => setBannerMsg(null), 3500);
  };

  // Mark / Unmark individual schedule item as Paid without creating any expense transaction in the ledger
  const handleToggleSchedulePaid = (loanId: string, monthIndex: number) => {
    const targetLoan = loans.find(l => l.id === loanId);
    if (!targetLoan) return;

    const metrics = calculateLoanEMIs(targetLoan);
    let currentIndices: number[] = [];
    if (Array.isArray(targetLoan.paidScheduleIndices)) {
      currentIndices = [...targetLoan.paidScheduleIndices];
    } else {
      currentIndices = Array.from({ length: metrics.completedEmis }, (_, i) => i + 1);
    }

    let newIndices: number[];
    const isAlreadyPaid = currentIndices.includes(monthIndex);
    if (isAlreadyPaid) {
      newIndices = currentIndices.filter(idx => idx !== monthIndex);
    } else {
      newIndices = [...currentIndices, monthIndex].sort((a, b) => a - b);
    }

    const newPaidCount = newIndices.length;
    const newRemaining = Math.max(0, targetLoan.principal - (newPaidCount * metrics.emi));
    const isNowClosed = newRemaining <= 0 || (metrics.totalEmis > 0 && newPaidCount >= metrics.totalEmis);

    const updated = loans.map(l => {
      if (l.id === loanId) {
        return {
          ...l,
          paidMonths: newPaidCount,
          paidScheduleIndices: newIndices,
          remainingAmount: newRemaining,
          status: isNowClosed ? ('closed' as const) : ('active' as const)
        };
      }
      return l;
    });

    saveLoans(updated);

    // Top up (or revert) only the principal portion on the linked card's manual availableBalance for Transaction EMI loans
    if (targetLoan.repaymentSource === 'credit_card' && targetLoan.creditCardLoanType === 'transaction_emi') {
      const sch = generateEmiSchedule(targetLoan, metrics);
      const item = sch.find(s => s.index === monthIndex);
      const principalPortion = item?.principalAmount ?? metrics.emi;
      const linkedCard = userCards.find(c => c.id === targetLoan.linkedCardId || (targetLoan.linkedCardName && c.name.toLowerCase() === targetLoan.linkedCardName.trim().toLowerCase()));
      if (linkedCard && linkedCard.availableBalance !== undefined && linkedCard.availableBalance !== null && !isNaN(Number(linkedCard.availableBalance))) {
        const delta = isAlreadyPaid ? -principalPortion : principalPortion;
        const nextAvail = Math.max(0, Math.min(linkedCard.limit || Infinity, Number(linkedCard.availableBalance) + delta));
        cardService.updateCard(linkedCard.id, { availableBalance: nextAvail }, user?.email);
      }
    }

    setBannerMsg({
      type: 'success',
      text: isAlreadyPaid
        ? `Month #${monthIndex} marked as pending.`
        : `Month #${monthIndex} marked as Paid (No transaction added to ledger).`
    });
    playNotificationChime();
    setTimeout(() => setBannerMsg(null), 3000);
  };

  // Mark all past pending EMIs as Paid in bulk without creating expense transactions in the ledger
  const handleMarkAllPastDueAsPaid = (loanId: string) => {
    const targetLoan = loans.find(l => l.id === loanId);
    if (!targetLoan) return;

    const metrics = calculateLoanEMIs(targetLoan);
    const schedule = generateEmiSchedule(targetLoan, metrics);
    const pastPendingIndices = schedule.filter(s => s.status === 'pending').map(s => s.index);

    if (pastPendingIndices.length === 0) return;

    let currentIndices: number[] = [];
    if (Array.isArray(targetLoan.paidScheduleIndices)) {
      currentIndices = [...targetLoan.paidScheduleIndices];
    } else {
      currentIndices = Array.from({ length: metrics.completedEmis }, (_, i) => i + 1);
    }

    const setUnion = new Set([...currentIndices, ...pastPendingIndices]);
    const newIndices = Array.from(setUnion).sort((a, b) => a - b);

    const newPaidCount = newIndices.length;
    const newRemaining = Math.max(0, targetLoan.principal - (newPaidCount * metrics.emi));
    const isNowClosed = newRemaining <= 0 || (metrics.totalEmis > 0 && newPaidCount >= metrics.totalEmis);

    const updated = loans.map(l => {
      if (l.id === loanId) {
        return {
          ...l,
          paidMonths: newPaidCount,
          paidScheduleIndices: newIndices,
          remainingAmount: newRemaining,
          status: isNowClosed ? ('closed' as const) : ('active' as const)
        };
      }
      return l;
    });

    saveLoans(updated);

    setBannerMsg({
      type: 'success',
      text: `Marked ${pastPendingIndices.length} pending EMI(s) as Paid without logging transactions!`
    });
    playNotificationChime();
    setTimeout(() => setBannerMsg(null), 3500);
  };

  // Partial Received state for borrower EMI
  const [partialEditKey, setPartialEditKey] = useState<string | null>(null);
  const [partialEditAmount, setPartialEditAmount] = useState<string>('');

  // Mark / Unmark individual schedule item as Received from the borrower
  const handleToggleScheduleReceived = (loanId: string, monthIndex: number) => {
    const targetLoan = loans.find(l => l.id === loanId);
    if (!targetLoan) return;

    let currentIndices: number[] = Array.isArray(targetLoan.receivedScheduleIndices)
      ? [...targetLoan.receivedScheduleIndices]
      : [];

    let newIndices: number[];
    const isAlreadyReceived = currentIndices.includes(monthIndex);
    if (isAlreadyReceived) {
      newIndices = currentIndices.filter(idx => idx !== monthIndex);
    } else {
      newIndices = [...currentIndices, monthIndex].sort((a, b) => a - b);
    }

    const nextPartialMap = { ...(targetLoan.partialReceivedMap || {}) };
    delete nextPartialMap[monthIndex];

    const borrower = targetLoan.borrowerName || 'Borrower';
    const updated = loans.map(l => {
      if (l.id === loanId) {
        return {
          ...l,
          receivedScheduleIndices: newIndices,
          partialReceivedMap: nextPartialMap
        };
      }
      return l;
    });

    saveLoans(updated);

    setBannerMsg({
      type: 'success',
      text: isAlreadyReceived
        ? `Month #${monthIndex} marked as pending from ${borrower}.`
        : `Month #${monthIndex} marked as Received from ${borrower}!`
    });
    playNotificationChime();
    setTimeout(() => setBannerMsg(null), 3000);
  };

  // Save Partial Received Amount from Borrower
  const handleSavePartialReceived = (loanId: string, monthIndex: number, emiAmount: number) => {
    const targetLoan = loans.find(l => l.id === loanId);
    if (!targetLoan) return;

    const amt = Number(partialEditAmount);
    if (isNaN(amt) || amt <= 0) {
      setPartialEditKey(null);
      setPartialEditAmount('');
      return;
    }

    const borrower = targetLoan.borrowerName || 'Borrower';
    let currentIndices: number[] = Array.isArray(targetLoan.receivedScheduleIndices)
      ? [...targetLoan.receivedScheduleIndices]
      : [];
    const nextPartialMap = { ...(targetLoan.partialReceivedMap || {}) };

    if (amt >= emiAmount) {
      if (!currentIndices.includes(monthIndex)) {
        currentIndices = [...currentIndices, monthIndex].sort((a, b) => a - b);
      }
      delete nextPartialMap[monthIndex];
    } else {
      currentIndices = currentIndices.filter(idx => idx !== monthIndex);
      nextPartialMap[monthIndex] = Math.round(amt * 100) / 100;
    }

    const updated = loans.map(l => {
      if (l.id === loanId) {
        return {
          ...l,
          receivedScheduleIndices: currentIndices,
          partialReceivedMap: nextPartialMap
        };
      }
      return l;
    });

    saveLoans(updated);
    setPartialEditKey(null);
    setPartialEditAmount('');
    setBannerMsg({
      type: 'success',
      text: amt >= emiAmount
        ? `Month #${monthIndex} marked as Full Received from ${borrower}!`
        : `Recorded partial receipt of ${currencyService.format(amt)} from ${borrower} for Month #${monthIndex}.`
    });
    playNotificationChime();
    setTimeout(() => setBannerMsg(null), 3500);
  };

  const handleClearPartialReceived = (loanId: string, monthIndex: number) => {
    const targetLoan = loans.find(l => l.id === loanId);
    if (!targetLoan) return;
    const nextPartialMap = { ...(targetLoan.partialReceivedMap || {}) };
    delete nextPartialMap[monthIndex];
    const updated = loans.map(l => (l.id === loanId ? { ...l, partialReceivedMap: nextPartialMap } : l));
    saveLoans(updated);
  };

  // Mark all past due EMIs as received from the borrower in bulk
  const handleMarkAllPastDueAsReceived = (loanId: string) => {
    const targetLoan = loans.find(l => l.id === loanId);
    if (!targetLoan) return;

    const metrics = calculateLoanEMIs(targetLoan);
    const schedule = generateEmiSchedule(targetLoan, metrics);
    const pastPendingIndices = schedule.filter(s => s.receivedStatus === 'pending').map(s => s.index);

    if (pastPendingIndices.length === 0) return;

    let currentIndices: number[] = Array.isArray(targetLoan.receivedScheduleIndices)
      ? [...targetLoan.receivedScheduleIndices]
      : [];

    const setUnion = new Set([...currentIndices, ...pastPendingIndices]);
    const newIndices = Array.from(setUnion).sort((a, b) => a - b);
    const borrower = targetLoan.borrowerName || 'Borrower';

    const updated = loans.map(l => {
      if (l.id === loanId) {
        return {
          ...l,
          receivedScheduleIndices: newIndices
        };
      }
      return l;
    });

    saveLoans(updated);

    setBannerMsg({
      type: 'success',
      text: `Marked ${pastPendingIndices.length} month(s) as Received from ${borrower}!`
    });
    playNotificationChime();
    setTimeout(() => setBannerMsg(null), 3500);
  };

  // Open Delete Confirmation Modal on screen (No browser popup)
  const handleDeleteLoan = (loanId: string, name: string) => {
    const loan = loans.find(l => l.id === loanId);
    if (loan) {
      setLoanToDelete(loan);
    } else {
      setLoanToDelete({ id: loanId, name } as any);
    }
  };

  const confirmDeleteLoan = () => {
    if (!loanToDelete) return;
    const updated = loans.filter(l => l.id !== loanToDelete.id);
    setLoans(updated);
    loanService.deleteLoan(loanToDelete.id, user?.email);
    if (selectedLoanId === loanToDelete.id) {
      setSelectedLoanId(null);
    }
    setBannerMsg({
      type: 'success',
      text: `Loan "${loanToDelete.name}" removed successfully.`
    });
    playNotificationChime();
    setLoanToDelete(null);
    setTimeout(() => setBannerMsg(null), 3500);
  };

  // Dispatch Official Email Reminder for Loan EMI
  const handleSendEmailReminder = async (loan: LoanModel) => {
    try {
      setSendingReminderId(loan.id);
      const emiInfo = calculateLoanEMIs(loan);
      const res = await api.post('/user/send-loan-reminder', {
        loanName: loan.name,
        loanNumber: loan.loanNumber || '',
        lender: loan.lender,
        emiAmount: emiInfo.emi,
        dueDay: loan.dueDay || 5,
        remainingAmount: emiInfo.remaining
      });
      if (res.data?.success) {
        setBannerMsg({ type: 'success', text: `EMI reminder email dispatched to ${user?.email} for "${loan.name}"!` });
        playNotificationChime();
        setTimeout(() => setBannerMsg(null), 4000);
      } else {
        setBannerMsg({ type: 'error', text: res.data?.error || 'Failed to dispatch email reminder.' });
      }
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err?.response?.data?.error || 'Email reminder could not be sent. Please verify SMTP settings.' });
    } finally {
      setSendingReminderId(null);
    }
  };

  // Pay EMI Submission -> Records to actual database /api/transactions (or marks paid only)
  const handlePayEmiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingLoan) return;

    const amt = parseFloat(payEmiAmount);
    if (!amt || amt <= 0) return;

    setPaySaving(true);
    try {
      if (recordTransaction) {
        const baseAmount = currencyService.convertToBase(amt);

        // Resolve "Loan & Emi" category (case-insensitive) and create if missing
        const expenseCats = categoryService.getCachedCategoriesByType(user?.email)?.expense || {};
        const catKeys = Object.keys(expenseCats);
        const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
        let resolvedCategory = catKeys.find(k => {
          const nk = norm(k);
          return nk === 'loan & emi' || nk === 'loan and emi' || nk === 'loans & emis' || nk === 'loans & emi' || nk === 'loan & emis';
        });
        if (!resolvedCategory) {
          resolvedCategory = 'Loan & Emi';
          try {
            await categoryService.addCategory(resolvedCategory, 'expense', user?.email);
          } catch (catErr) {
            console.debug('Category create notice:', catErr);
          }
        }

        // Resolve subcategory from loan's lender (case-insensitive) and create if missing
        const lenderName = (payingLoan.lender || payingLoan.name || 'Loan EMI').trim();
        const existingSubs = expenseCats[resolvedCategory] || [];
        let resolvedSubcategory = existingSubs.find(s => norm(s) === norm(lenderName));
        if (!resolvedSubcategory) {
          resolvedSubcategory = lenderName;
          try {
            await categoryService.addSubcategory(undefined, resolvedCategory, resolvedSubcategory, 'expense', user?.email);
          } catch (subErr) {
            console.debug('Subcategory create notice:', subErr);
          }
        }

        const resolvedPaymentMode =
          payEmiMode === 'cash'
            ? 'cash'
            : (payEmiSubMode || payEmiMode);

        const payload = {
          date: payEmiDate || getTodayLocalDate(),
          type: 'expense',
          category: resolvedCategory,
          subcategory: resolvedSubcategory,
          description: `EMI payment for ${payingLoan.name} (${payingLoan.lender})`,
          amount: baseAmount,
          paymentMode: resolvedPaymentMode
        };

        const res = await api.post('/transactions', payload);
        if (!res.data || !res.data.success) {
          throw new Error('Failed to record transaction');
        }
        bankAccountService.applyTransactionImpact(payload, false, user?.email);
      }

      const metrics = calculateLoanEMIs(payingLoan);
      let currentIndices: number[] = [];
      if (Array.isArray(payingLoan.paidScheduleIndices)) {
        currentIndices = [...payingLoan.paidScheduleIndices];
      } else {
        currentIndices = Array.from({ length: metrics.completedEmis }, (_, i) => i + 1);
      }

      const schedule = generateEmiSchedule(payingLoan, metrics);
      const nextPendingItem = schedule.find(s => s.status !== 'paid');
      const nextIndex = nextPendingItem ? nextPendingItem.index : (metrics.completedEmis + 1);

      if (!currentIndices.includes(nextIndex) && nextIndex <= metrics.totalEmis) {
        currentIndices.push(nextIndex);
        currentIndices.sort((a, b) => a - b);
      }

      const updated = loans.map(l => {
        if (l.id === payingLoan.id) {
          const currentRem = typeof l.remainingAmount === 'number' && !isNaN(l.remainingAmount)
            ? l.remainingAmount
            : l.principal;
          const newRemaining = Math.max(0, currentRem - amt);
          const isNowClosed = newRemaining <= 0 || currentIndices.length >= metrics.totalEmis;
          return {
            ...l,
            paidMonths: currentIndices.length,
            paidScheduleIndices: currentIndices,
            remainingAmount: newRemaining,
            status: isNowClosed ? ('closed' as const) : l.status
          };
        }
        return l;
      });
      saveLoans(updated);

      // For Transaction EMI credit card loans with manual availableBalance, top up ONLY the principal portion
      if (payingLoan.repaymentSource === 'credit_card' && payingLoan.creditCardLoanType === 'transaction_emi') {
        const paidItem = schedule.find(s => s.index === nextIndex);
        const principalPortion = paidItem?.principalAmount ?? amt;
        const linkedCard = userCards.find(c => c.id === payingLoan.linkedCardId || (payingLoan.linkedCardName && c.name.toLowerCase() === payingLoan.linkedCardName.trim().toLowerCase()));
        if (linkedCard && linkedCard.availableBalance !== undefined && linkedCard.availableBalance !== null && !isNaN(Number(linkedCard.availableBalance))) {
          const nextAvail = Math.max(0, Math.min(linkedCard.limit || Infinity, Number(linkedCard.availableBalance) + principalPortion));
          cardService.updateCard(linkedCard.id, { availableBalance: nextAvail }, user?.email);
        }
      }

      setBannerMsg({
        type: 'success',
        text: recordTransaction
          ? `EMI payment of ${currencyService.format(amt)} for "${payingLoan.name}" recorded on ${payEmiDate} and loan balance updated!`
          : `EMI marked as Paid for "${payingLoan.name}". Balance updated without creating a transaction!`
      });
      playNotificationChime();
      setTimeout(() => setBannerMsg(null), 4000);
      setIsPayEmiOpen(false);
      setPayingLoan(null);
      if (recordTransaction) {
        await fetchTransactions();
      }
    } catch {
      alert('Failed to record EMI payment.');
    } finally {
      setPaySaving(false);
    }
  };



  // Ref for loan details inspector panel to smoothly scroll into view on mobile
  const loanDetailsInspectorRef = useRef<HTMLDivElement>(null);

  const handleSelectLoan = (loanId: string, isCtrlClick?: boolean) => {
    if (isCtrlClick) {
      const currentIds = multiSelectedLoanIds.length > 0
        ? [...multiSelectedLoanIds]
        : (selectedLoanId ? [selectedLoanId] : []);
      const exists = currentIds.includes(loanId);
      const nextIds = exists ? currentIds.filter(id => id !== loanId) : [...currentIds, loanId];
      if (nextIds.length >= 2) {
        setMultiSelectedLoanIds(nextIds);
        setSelectedLoanId(null);
      } else if (nextIds.length === 1) {
        setMultiSelectedLoanIds([]);
        setSelectedLoanId(nextIds[0]);
      } else {
        setMultiSelectedLoanIds([]);
        setSelectedLoanId(null);
      }
      return;
    }

    setMultiSelectedLoanIds([]);
    setSelectedLoanId(prev => prev === loanId ? null : loanId);
  };

  // Multi-selected loans (via Ctrl+Click)
  const multiSelectedLoans = useMemo(
    () => loans.filter(l => multiSelectedLoanIds.includes(l.id)),
    [loans, multiSelectedLoanIds]
  );
  const isMultiSelected = multiSelectedLoans.length >= 2;
  const targetCombinedLoans = useMemo(
    () => (isMultiSelected ? multiSelectedLoans : (!selectedLoanId ? sortedLoans : [])),
    [isMultiSelected, multiSelectedLoans, selectedLoanId, sortedLoans]
  );

  const combinedInspectorData = useMemo(() => {
    if (targetCombinedLoans.length === 0) return null;
    let principal = 0;
    let emi = 0;
    let totalPayable = 0;
    let completedPrincipal = 0;
    let outstandingPrincipal = 0;
    let completedInterest = 0;
    let outstandingInterest = 0;
    let completedGst = 0;
    let outstandingGst = 0;
    let gstPercent = 0;
    let remaining = 0;
    let maxTotalEmis = 0;
    let maxRemainingEmis = 0;
    let sumCompletedEmis = 0;
    let sumTotalEmis = 0;
    let remainingEmiAmount = 0;
    let hasCreditCardLoan = false;

    const monthBucket = new Map<string, {
      monthKey: string;
      monthStr: string;
      year: number;
      month: number;
      emiAmount: number;
      principalAmount: number;
      interestAmount: number;
      gstAmount: number;
      allPaid: boolean;
      isCurrentMonth: boolean;
      isNextMonth: boolean;
      isPastOrCurrent: boolean;
    }>();

    const now = new Date();
    const curY = now.getFullYear();
    const curM = now.getMonth();

    targetCombinedLoans.forEach(l => {
      const m = calculateLoanEMIs(l);
      const sch = generateEmiSchedule(l, m);
      principal += Number(l.principal) || 0;
      emi += m.emi || 0;
      totalPayable += m.totalPayable || 0;
      completedPrincipal += m.completedPrincipal || 0;
      outstandingPrincipal += m.outstandingPrincipal || 0;
      completedInterest += m.completedInterest || 0;
      outstandingInterest += m.outstandingInterest || 0;
      completedGst += m.completedGst || 0;
      outstandingGst += m.outstandingGst || 0;
      gstPercent = Math.max(gstPercent, m.gstPercent || 0);
      remaining += m.remaining || 0;
      maxTotalEmis = Math.max(maxTotalEmis, m.totalEmis || 0);
      maxRemainingEmis = Math.max(maxRemainingEmis, m.remainingEmis || 0);
      sumCompletedEmis += m.completedEmis || 0;
      sumTotalEmis += m.totalEmis || 0;
      if (l.repaymentSource === 'credit_card') hasCreditCardLoan = true;

      sch.forEach(s => {
        if (s.status !== 'paid') {
          remainingEmiAmount += s.emiAmount || 0;
        }
        const mKey = s.dateStr ? s.dateStr.slice(0, 7) : `${s.year}-${String((s.month ?? 0) + 1).padStart(2, '0')}`;
        const sYear = s.year;
        const sMonth = s.month ?? (Number(mKey.split('-')[1]) - 1);
        const isCur = sYear === curY && sMonth === curM;
        const isNext = (sYear === curY && sMonth === curM + 1) || (sMonth === 0 && sYear === curY + 1 && curM === 11);
        const isPastOrCur = sYear < curY || (sYear === curY && sMonth <= curM);

        const existing = monthBucket.get(mKey);
        if (!existing) {
          monthBucket.set(mKey, {
            monthKey: mKey,
            monthStr: s.monthStr,
            year: sYear,
            month: sMonth,
            emiAmount: s.emiAmount || 0,
            principalAmount: s.principalAmount ?? 0,
            interestAmount: s.interestAmount ?? 0,
            gstAmount: s.gstAmount ?? 0,
            allPaid: s.status === 'paid',
            isCurrentMonth: isCur,
            isNextMonth: isNext,
            isPastOrCurrent: isPastOrCur
          });
        } else {
          existing.emiAmount += s.emiAmount || 0;
          existing.principalAmount += s.principalAmount ?? 0;
          existing.interestAmount += s.interestAmount ?? 0;
          existing.gstAmount += s.gstAmount ?? 0;
          existing.allPaid = existing.allPaid && s.status === 'paid';
        }
      });
    });

    const schedule = Array.from(monthBucket.values())
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
      .map((item, idx) => ({
        index: idx + 1,
        ...item,
        status: item.allPaid ? ('paid' as const) : (item.isPastOrCurrent ? ('pending' as const) : ('upcoming' as const))
      }));

    const paidPct = sumTotalEmis > 0 ? Math.min(100, Math.max(0, Math.round((sumCompletedEmis / sumTotalEmis) * 100))) : 0;

    return {
      count: targetCombinedLoans.length,
      principal,
      emi,
      totalPayable,
      completedPrincipal,
      outstandingPrincipal,
      completedInterest,
      outstandingInterest,
      completedGst,
      outstandingGst,
      gstPercent,
      hasCreditCardLoan,
      remaining,
      totalEmis: maxTotalEmis,
      remainingEmis: maxRemainingEmis,
      remainingEmiAmount,
      paidPct,
      isClosed: remaining <= 0,
      schedule
    };
  }, [targetCombinedLoans]);

  // Get currently selected loan for split view (null by default until user clicks a loan card)
  const selectedLoan = useMemo(() => {
    if (!selectedLoanId) return null;
    return loans.find(l => l.id === selectedLoanId) || null;
  }, [loans, selectedLoanId]);

  const selectedLoanMetrics = useMemo(() => {
    if (!selectedLoan) return null;
    return calculateLoanEMIs(selectedLoan);
  }, [selectedLoan]);

  const selectedLoanSchedule = useMemo(() => {
    if (!selectedLoan || !selectedLoanMetrics) return [];
    return generateEmiSchedule(selectedLoan, selectedLoanMetrics);
  }, [selectedLoan, selectedLoanMetrics]);

  return (
    <main className="fintrack-page-container">
      {bannerMsg && (
        <div
          style={{
            padding: '12px 18px',
            borderRadius: 10,
            background: bannerMsg.type === 'success' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
            border: bannerMsg.type === 'success' ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(239, 68, 68, 0.3)',
            color: bannerMsg.type === 'success' ? '#10B981' : '#EF4444',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: 13,
            fontWeight: 600,
            marginBottom: 16
          }}
        >
          {bannerMsg.type === 'success' ? <CheckCircle size={18} /> : <AlertCircle size={18} />}
          <span>{bannerMsg.text}</span>
        </div>
      )}

      {/* Top-to-Bottom 2-Column Layout: Left (4 Compact KPIs + Active Loans), Right (Add New Loan + Always-Open Inspector) */}
      {/* Full-Width Loan Duration Timeline at the very top above KPI cards */}
      <LoanDurationTimeline loans={sortedLoans} section="timeline" />

      <div
        className="loans-top-split-layout"
        style={{ display: 'flex', gap: 20, alignItems: 'flex-start', marginBottom: 30 }}
      >
        {/* LEFT COLUMN: 4 Compact KPI Cards + Active Loans & Schedules */}
        <div className="loans-left-main-column" style={{ flex: '1 1 0%', minWidth: 0 }}>
          {/* Compact 4 KPI Stats Row (Sticky until Loan Details table arrives) */}
          <div
            className="loans-kpi-compact-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: 12,
              position: 'sticky',
              top: 90,
              zIndex: 25,
              background: 'var(--bg-primary)',
              paddingTop: 10,
              paddingBottom: 10,
              paddingLeft: 4,
              paddingRight: 4,
              marginLeft: -4,
              marginRight: -4,
              marginTop: -6,
              marginBottom: 16,
              boxShadow: '0 6px 14px -10px rgba(15, 23, 42, 0.18)'
            }}
          >
            {/* 1. Total Borrowed Principal */}
            <div className="kpi-card" style={{ minWidth: 0, overflow: 'hidden', padding: '10px 14px', borderRadius: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span className="kpi-title" style={{ fontSize: 10.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>TOTAL BORROWED</span>
                <div style={{ width: 26, height: 26, borderRadius: 7, background: 'rgba(99, 102, 241, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6366F1', flexShrink: 0 }}>
                  <Landmark size={14} />
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginTop: 6 }}>
                <div className="kpi-value" style={{ fontSize: 17, fontWeight: 800, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {currencyService.format(metrics.totalPrincipal)}
                </div>
                <div className="hide-on-mobile" style={{ fontSize: 10.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'right' }}>
                  Across {sortedLoans.length} accounts
                </div>
              </div>
            </div>

            {/* 2. Paid / Repaid Amount + Progress Bar */}
            <div className="kpi-card" style={{ minWidth: 0, overflow: 'hidden', padding: '10px 14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span className="kpi-title" style={{ fontSize: 10.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>TOTAL REPAID</span>
                <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999, background: 'rgba(16, 185, 129, 0.15)', color: '#10B981', flexShrink: 0 }}>
                  {metrics.payoffProgress}%
                </span>
              </div>
              <div className="kpi-value" style={{ fontSize: 17, margin: '6px 0 0', color: '#10B981', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {currencyService.format(metrics.totalPaid)}
              </div>
              <div style={{ width: '100%', height: 4, background: 'var(--border-color)', borderRadius: 999, marginTop: 6, overflow: 'hidden' }}>
                <div style={{ width: `${metrics.payoffProgress}%`, height: '100%', background: '#10B981', borderRadius: 999 }} />
              </div>
            </div>

            {/* 3. Total Outstanding Balance */}
            <div className="kpi-card" style={{ minWidth: 0, overflow: 'hidden', padding: '10px 14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span className="kpi-title" style={{ fontSize: 10.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>OUTSTANDING</span>
                <div style={{ width: 26, height: 26, borderRadius: 7, background: 'rgba(239, 68, 68, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#EF4444', flexShrink: 0 }}>
                  <TrendingDown size={14} />
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginTop: 6 }}>
                <div className="kpi-value" style={{ fontSize: 17, fontWeight: 800, margin: 0, color: '#EF4444', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {currencyService.format(metrics.totalOutstanding)}
                </div>
                <div className="hide-on-mobile" style={{ fontSize: 10.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'right' }}>
                  {metrics.netWorthLiabilities !== metrics.totalOutstanding
                    ? `${currencyService.format(metrics.netWorthLiabilities)} Net Worth`
                    : 'Remaining'}
                </div>
              </div>
            </div>

            {/* 4. Monthly EMI Outflow */}
            <div className="kpi-card" style={{ minWidth: 0, overflow: 'hidden', padding: '10px 14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span className="kpi-title" style={{ fontSize: 10.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>MONTHLY EMI</span>
                <div style={{ width: 26, height: 26, borderRadius: 7, background: 'rgba(245, 158, 11, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#F59E0B', flexShrink: 0 }}>
                  <Clock size={14} />
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginTop: 6 }}>
                <div className="kpi-value" style={{ fontSize: 17, fontWeight: 800, margin: 0, color: '#F59E0B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {currencyService.format(metrics.totalMonthlyEmi)}
                </div>
                <div className="hide-on-mobile" style={{ fontSize: 10.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'right' }}>
                  Monthly debit
                </div>
              </div>
            </div>
          </div>

          {/* Active Loans & Schedules */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h2 className="loans-section-heading" style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                  Active Loans & Schedules ({loans.length})
                </h2>
                <span className="hide-on-mobile" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Click any loan card to inspect its EMI schedule on the right
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {!isViewOnly ? (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setIsAddLoanOpen(true)}
                    style={{ padding: '7px 14px', fontSize: 12.5, fontWeight: 700, width: 'auto', whiteSpace: 'nowrap' }}
                  >
                    <Plus size={15} />
                    <span>Add New Loan</span>
                  </button>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border-color)', color: 'var(--text-muted)', fontSize: 12, fontWeight: 600 }}>
                    View-only Access
                  </div>
                )}
              </div>
            </div>

            {loans.length === 0 ? (
              <div
                className="summary-card"
                style={{
                  padding: '48px 24px',
                  textAlign: 'center',
                  borderRadius: 16,
                  border: '1px dashed var(--border-color)',
                  background: 'var(--card-bg)'
                }}
              >
                <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'rgba(99, 102, 241, 0.12)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                  <Landmark size={28} style={{ color: 'var(--accent-indigo)' }} />
                </div>
                <h3 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>
                  No Active Loans or EMIs
                </h3>
                <p style={{ fontSize: 14, color: 'var(--text-secondary)', maxWidth: 460, margin: '0 auto 20px', lineHeight: 1.5 }}>
                  Track home loans, car loans, personal loans, and consumer EMIs with live amortization schedules, outstanding balances, and monthly dues.
                </p>
                {!isViewOnly && (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setIsAddLoanOpen(true)}
                  >
                    <Plus size={16} />
                    <span>Add Your First Loan</span>
                  </button>
                )}
              </div>
            ) : (
              <div
                ref={loanCardsContainerRef}
                className="loans-cards-column"
                style={{
                  width: '100%',
                  minWidth: 0
                }}
              >
              {/* Loan Cards Filter Bar (Search + Filters + Clear Filter) */}
              <style>{`
                @media (max-width: 768px) {
                  .kpi-card .kpi-value {
                    font-size: 17px !important;
                    font-weight: 800 !important;
                  }
                  .loans-cards-column .loans-filter-toolbar {
                    display: grid !important;
                    grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
                    gap: 6px !important;
                  }
                  .loans-cards-column .loans-filter-toolbar > *,
                  .loans-cards-column .loans-filter-toolbar select,
                  .loans-cards-column .loans-filter-toolbar input {
                    width: 100% !important;
                    min-width: 0 !important;
                    max-width: 100% !important;
                    font-size: 10.5px !important;
                    padding-left: 6px !important;
                    padding-right: 6px !important;
                  }
                }
              `}</style>
              <div
                className="loans-filter-toolbar"
                style={{
                  display: typeof window !== 'undefined' && window.innerWidth <= 768 ? 'grid' : 'flex',
                  gridTemplateColumns: typeof window !== 'undefined' && window.innerWidth <= 768 ? 'repeat(3, minmax(0, 1fr))' : undefined,
                  flexWrap: 'nowrap',
                  alignItems: 'center',
                  gap: 6,
                  background: 'rgba(255, 255, 255, 0.02)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 12,
                  padding: '8px 10px',
                  marginBottom: 16,
                  overflowX: 'auto'
                }}
              >
                <div style={{ flex: '1 1 130px', minWidth: 105, maxWidth: 175, position: 'relative' }}>
                  <input
                    type="text"
                    placeholder="Search..."
                    value={loanTitleLenderFilter}
                    onChange={e => setLoanTitleLenderFilter(e.target.value)}
                    className="modal-input"
                    style={{ padding: '5px 8px', fontSize: 11.5, borderRadius: 8, width: '100%', boxSizing: 'border-box' }}
                  />
                </div>

                <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap', flexShrink: 0 }}>
                  {typeof window !== 'undefined' && window.innerWidth <= 768 ? (
                    <>
                      {[
                        {
                          key: 'networth' as const,
                          label: loanNetWorthFilter === 'included' ? '✓ My Loans' : loanNetWorthFilter === 'excluded' ? '✕ Not My Loans' : 'All Loans'
                        },
                        {
                          key: 'lender' as const,
                          label: loanLenderSelect === 'all' ? 'All Lenders' : loanLenderSelect
                        },
                        {
                          key: 'status' as const,
                          label: loanStatusFilter === 'all' ? 'All Status' : loanStatusFilter === 'active' ? 'Active' : 'Closed'
                        },
                        {
                          key: 'sort' as const,
                          label: loanSortOption === 'latest' ? 'Sort: Default' : loanSortOption === 'monthly_high' ? 'EMI: High' : loanSortOption === 'monthly_low' ? 'EMI: Low' : 'Sorted'
                        }
                      ].map(btn => (
                        <button
                          key={btn.key}
                          type="button"
                          onClick={() => setMobileLoanFilterModal(btn.key)}
                          className="modal-select"
                          style={{
                            width: '100%',
                            padding: '6px 6px',
                            fontSize: 10.5,
                            borderRadius: 8,
                            cursor: 'pointer',
                            textAlign: 'left',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border-color)',
                            color: 'var(--text-primary)'
                          }}
                        >
                          {btn.label}
                        </button>
                      ))}

                      {mobileLoanFilterModal && (
                        <div
                          onClick={() => setMobileLoanFilterModal(null)}
                          style={{
                            position: 'fixed',
                            inset: 0,
                            background: 'rgba(0, 0, 0, 0.55)',
                            zIndex: 1300,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: 16
                          }}
                        >
                          <div
                            onClick={e => e.stopPropagation()}
                            style={{
                              width: '100%',
                              maxWidth: 340,
                              maxHeight: '60vh',
                              background: document.documentElement.getAttribute('data-theme') === 'light' ? '#FFFFFF' : '#1E293B',
                              border: '1px solid var(--border-color)',
                              borderRadius: 14,
                              padding: 14,
                              boxShadow: '0 20px 44px rgba(0, 0, 0, 0.45)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 10
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <span style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-primary)' }}>
                                {mobileLoanFilterModal === 'networth'
                                  ? 'Loan Ownership'
                                  : mobileLoanFilterModal === 'lender'
                                    ? 'Select Lender'
                                    : mobileLoanFilterModal === 'status'
                                      ? 'Loan Status'
                                      : 'Sort Loans'}
                              </span>
                              <button
                                type="button"
                                onClick={() => setMobileLoanFilterModal(null)}
                                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2, width: 'auto' }}
                              >
                                <X size={16} />
                              </button>
                            </div>
                            <div style={{ overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                              {(mobileLoanFilterModal === 'networth'
                                ? [
                                    { value: 'included', label: '✓ My Loans' },
                                    { value: 'excluded', label: '✕ Not My Loans' },
                                    { value: 'all', label: 'All Loans' }
                                  ]
                                : mobileLoanFilterModal === 'lender'
                                  ? [{ value: 'all', label: 'All Lenders' }, ...availableLoanLenders.map(l => ({ value: l, label: l }))]
                                  : mobileLoanFilterModal === 'status'
                                    ? [
                                        { value: 'all', label: 'All Status' },
                                        { value: 'active', label: 'Active' },
                                        { value: 'closed', label: 'Closed' }
                                      ]
                                    : [
                                        { value: 'latest', label: 'Sort: Default' },
                                        { value: 'monthly_high', label: 'EMI: High' },
                                        { value: 'monthly_low', label: 'EMI: Low' },
                                        { value: 'amount_high', label: 'Loan: High' },
                                        { value: 'amount_low', label: 'Loan: Low' },
                                        { value: 'due_day', label: 'Due: Early' },
                                        { value: 'due_day_desc', label: 'Due: Late' }
                                      ]
                              ).map(opt => {
                                const currentVal =
                                  mobileLoanFilterModal === 'networth'
                                    ? loanNetWorthFilter
                                    : mobileLoanFilterModal === 'lender'
                                      ? loanLenderSelect
                                      : mobileLoanFilterModal === 'status'
                                        ? loanStatusFilter
                                        : loanSortOption;
                                const isSel = currentVal === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => {
                                      if (mobileLoanFilterModal === 'networth') setLoanNetWorthFilter(opt.value as any);
                                      else if (mobileLoanFilterModal === 'lender') setLoanLenderSelect(opt.value);
                                      else if (mobileLoanFilterModal === 'status') setLoanStatusFilter(opt.value as any);
                                      else setLoanSortOption(opt.value);
                                      setMobileLoanFilterModal(null);
                                    }}
                                    style={{
                                      width: '100%',
                                      textAlign: 'left',
                                      padding: '9px 12px',
                                      borderRadius: 8,
                                      border: `1px solid ${isSel ? '#3B82F6' : 'var(--border-color)'}`,
                                      background: isSel ? 'rgba(59, 130, 246, 0.14)' : 'var(--bg-input)',
                                      color: isSel ? '#3B82F6' : 'var(--text-primary)',
                                      fontSize: 12.5,
                                      fontWeight: isSel ? 700 : 500,
                                      cursor: 'pointer'
                                    }}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                  <>
                  <select
                    value={loanNetWorthFilter}
                    onChange={e => setLoanNetWorthFilter(e.target.value as 'all' | 'included' | 'excluded')}
                    className="modal-select"
                    style={{ width: 'auto', maxWidth: 120, padding: '5px 6px', fontSize: 11.5, borderRadius: 8, cursor: 'pointer' }}
                  >
                    <option value="included">✓ My Loans</option>
                    <option value="excluded">✕ Not My Loans</option>
                    <option value="all">All Loans</option>
                  </select>

                  <select
                    value={loanLenderSelect}
                    onChange={e => setLoanLenderSelect(e.target.value)}
                    className="modal-select"
                    style={{ width: 'auto', maxWidth: 122, padding: '5px 6px', fontSize: 11.5, borderRadius: 8, cursor: 'pointer' }}
                    title="Filter by lender / bank"
                  >
                    <option value="all">All Lenders</option>
                    {availableLoanLenders.map(lender => (
                      <option key={lender} value={lender}>{lender}</option>
                    ))}
                  </select>

                  <select
                    value={loanStatusFilter}
                    onChange={e => setLoanStatusFilter(e.target.value as 'all' | 'active' | 'closed')}
                    className="modal-select"
                    style={{ width: 'auto', maxWidth: 96, padding: '5px 6px', fontSize: 11.5, borderRadius: 8, cursor: 'pointer' }}
                  >
                    <option value="all">All Status</option>
                    <option value="active">Active</option>
                    <option value="closed">Closed</option>
                  </select>

                  <select
                    value={loanSortOption}
                    onChange={e => setLoanSortOption(e.target.value)}
                    className="modal-select"
                    style={{ width: 'auto', maxWidth: 112, padding: '5px 6px', fontSize: 11.5, borderRadius: 8, cursor: 'pointer' }}
                  >
                    <option value="latest">Sort: Default</option>
                    <option value="monthly_low">EMI: Low</option>
                    <option value="monthly_high">EMI: High</option>
                    <option value="amount_high">Loan: High</option>
                    <option value="amount_low">Loan: Low</option>
                    <option value="due_day">Due: Early</option>
                    <option value="due_day_desc">Due: Late</option>
                  </select>
                  </>
                  )}

                  {(() => {
                    const hasActiveLoanFilters =
                      loanTitleLenderFilter.trim() !== '' ||
                      loanLenderSelect !== 'all' ||
                      loanNetWorthFilter !== 'all' ||
                      loanStatusFilter !== 'active' ||
                      loanSortOption !== 'latest';

                    return (
                      <button
                        type="button"
                        disabled={!hasActiveLoanFilters}
                        onClick={() => {
                          if (!hasActiveLoanFilters) return;
                          setLoanTitleLenderFilter('');
                          setLoanLenderSelect('all');
                          setLoanNetWorthFilter('all');
                          setLoanStatusFilter('active');
                          setLoanSortOption('latest');
                        }}
                        style={{
                          background: hasActiveLoanFilters ? 'rgba(239, 68, 68, 0.12)' : 'rgba(148, 163, 184, 0.12)',
                          border: hasActiveLoanFilters ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid var(--border-color)',
                          color: hasActiveLoanFilters ? '#F87171' : 'var(--text-muted)',
                          borderRadius: 8,
                          padding: '5px 8px',
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: hasActiveLoanFilters ? 'pointer' : 'not-allowed',
                          opacity: hasActiveLoanFilters ? 1 : 0.7,
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                          transition: 'all 0.15s ease'
                        }}
                        title={hasActiveLoanFilters ? 'Clear filters and show all active loans' : 'No filters to clear'}
                      >
                        Clear
                      </button>
                    );
                  })()}

                  <div className="loans-count-label" style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                    <strong style={{ color: 'var(--text-primary)' }}>{sortedLoans.length}</strong> loans
                  </div>
                </div>
              </div>

              {sortedLoans.length === 0 ? (
                <div
                  className="summary-card"
                  style={{
                    padding: '28px 20px',
                    textAlign: 'center',
                    borderRadius: 14,
                    border: '1px dashed var(--border-color)'
                  }}
                >
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
                    No matching loans found
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 14 }}>
                    {loanNetWorthFilter === 'included'
                      ? 'No loans are currently marked as "My Loan".'
                      : loanNetWorthFilter === 'excluded'
                      ? 'No loans are currently marked as "Not My Loan".'
                      : 'Try adjusting your search or filter criteria.'}
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      setLoanTitleLenderFilter('');
                      setLoanNetWorthFilter('all');
                    }}
                    style={{ fontSize: 12, padding: '6px 14px', borderRadius: 8 }}
                  >
                    Show All Loans
                  </button>
                </div>
              ) : (
              <div
                className="loans-grid-container"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                  gap: 14
                }}
              >
                {sortedLoans.map(loan => {
                  const emiInfo = calculateLoanEMIs(loan);
                  const isSelected = isMultiSelected ? multiSelectedLoanIds.includes(loan.id) : selectedLoan?.id === loan.id;
                  const isIncludedInNetWorth = loan.includeInNetWorth !== false;
                  const todayDay = new Date().getDate();
                  const dueDay = loan.dueDay || 5;
                  const diffDays = dueDay - todayDay;

                  return (
                    <div
                      key={loan.id}
                      id={`loan-card-${loan.id}`}
                      className={`summary-card loan-card-item${isSelected ? ' is-selected' : ''}`}
                      onClick={e => handleSelectLoan(loan.id, e.ctrlKey || e.metaKey)}
                      onMouseEnter={() => setHoveredLoanCardId(loan.id)}
                      onMouseLeave={() => setHoveredLoanCardId(null)}
                      style={{
                        padding: 20,
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        minHeight: 260,
                        cursor: 'pointer',
                        borderRadius: 16,
                        position: 'relative',
                        transition: 'all 0.2s ease',
                        background: isSelected
                          ? 'linear-gradient(145deg, rgba(99, 102, 241, 0.12) 0%, rgba(129, 140, 248, 0.06) 100%)'
                          : undefined,
                        border: isSelected
                          ? '2px solid #6366F1'
                          : isIncludedInNetWorth
                          ? '1px solid var(--border-color)'
                          : '1px dashed rgba(239, 68, 68, 0.45)',
                        boxShadow: isSelected
                          ? '0 0 0 3px rgba(99, 102, 241, 0.25), 0 8px 24px rgba(99, 102, 241, 0.15)'
                          : undefined
                      }}
                    >
                      <div>
                        {/* Top Bar: Status Dot (Green / Red) + Badges + Hover Action Icons */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                          <div className="loan-badges-row" style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', flex: 1, minWidth: 0 }}>
                                {/* Green / Red Indicator Dot (Requirement 7) */}
                              {!emiInfo.isClosed ? (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '1.5px 6px', borderRadius: 999, background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.3)', whiteSpace: 'nowrap' }}>
                                  <span style={{ position: 'relative', display: 'flex', height: 6, width: 6 }}>
                                    <span style={{ position: 'absolute', height: '100%', width: '100%', borderRadius: '50%', background: '#10B981', opacity: 0.75, animation: 'ping 1.5s infinite' }} />
                                    <span style={{ borderRadius: '50%', height: 6, width: 6, background: '#10B981' }} />
                                  </span>
                                  <span style={{ fontSize: 9, fontWeight: 800, color: '#10B981', letterSpacing: '0.03em' }}>ACTIVE</span>
                                </span>
                              ) : (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '1.5px 6px', borderRadius: 999, background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.3)', whiteSpace: 'nowrap' }}>
                                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#EF4444' }} />
                                  <span style={{ fontSize: 9, fontWeight: 800, color: '#EF4444', letterSpacing: '0.03em' }}>CLOSED</span>
                                </span>
                              )}

                              {loan.loanNumber && (
                                <span style={{ fontSize: 9.5, fontWeight: 700, fontFamily: 'monospace', color: '#6366F1', background: 'rgba(99, 102, 241, 0.1)', padding: '1.5px 5px', borderRadius: 6, border: '1px solid rgba(99, 102, 241, 0.2)', whiteSpace: 'nowrap' }}>
                                  {loan.loanNumber}
                                </span>
                              )}

                              {isIncludedInNetWorth ? (
                                <span style={{ fontSize: 9.5, fontWeight: 700, padding: '1.5px 6px', borderRadius: 6, background: 'rgba(16, 185, 129, 0.08)', color: '#10B981', whiteSpace: 'nowrap' }}>
                                  ✓ My Loan
                                </span>
                              ) : (
                                <span style={{ fontSize: 9.5, fontWeight: 700, padding: '1.5px 6px', borderRadius: 6, background: 'rgba(239, 68, 68, 0.08)', color: '#EF4444', whiteSpace: 'nowrap' }}>
                                  ✕ Not My Loan
                                </span>
                              )}

                              {loan.isForSomeoneElse && (
                                <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 6, background: 'rgba(99, 102, 241, 0.15)', color: '#818CF8', border: '1px solid rgba(99, 102, 241, 0.3)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                  👤 For: {loan.borrowerName || 'Other Person'}
                                </span>
                              )}
                            </div>

                          {/* Action Buttons: Print, Edit, Delete (Visible on Hover Only) */}
                          <div
                            className="loan-card-actions"
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 3,
                              flexShrink: 0,
                              marginTop: -4,
                              marginRight: -4,
                              opacity: hoveredLoanCardId === loan.id ? 1 : 0,
                              pointerEvents: hoveredLoanCardId === loan.id ? 'auto' : 'none',
                              transition: 'opacity 0.18s ease'
                            }}
                            onClick={e => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                printLoanDetailsPdf(loan, user?.name, user?.email);
                              }}
                              title="Print / Save Loan Details as PDF"
                              style={{
                                background: 'rgba(99, 102, 241, 0.1)',
                                border: '1px solid rgba(99, 102, 241, 0.25)',
                                color: '#6366F1',
                                borderRadius: 5,
                                cursor: 'pointer',
                                padding: '3px 5px',
                                display: 'flex',
                                alignItems: 'center'
                              }}
                            >
                              <Printer size={12} />
                            </button>
                            {!isViewOnly && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditLoanModal(loan)}
                                  title="Edit loan details"
                                  style={{
                                    background: 'rgba(99, 102, 241, 0.1)',
                                    border: '1px solid rgba(99, 102, 241, 0.25)',
                                    color: '#6366F1',
                                    borderRadius: 5,
                                    cursor: 'pointer',
                                    padding: '3px 5px',
                                    display: 'flex',
                                    alignItems: 'center'
                                  }}
                                >
                                  <Edit3 size={12} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteLoan(loan.id, loan.name)}
                                  title="Remove loan"
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: 'var(--text-muted)',
                                    cursor: 'pointer',
                                    padding: 3,
                                    display: 'flex',
                                    alignItems: 'center'
                                  }}
                                  onMouseEnter={e => (e.currentTarget.style.color = '#EF4444')}
                                  onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <h3
                          className="loan-card-title"
                          title={loan.name}
                          style={{
                            fontSize: 14,
                            fontWeight: 800,
                            color: 'var(--text-primary)',
                            margin: '8px 0 4px',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                        >
                          {loan.name}
                        </h3>

                        <div className="loan-lender-info" style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                            <span
                              title={`Lender: ${loan.lender}`}
                              style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}
                            >
                              <strong style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{loan.lender}</strong>
                            </span>
                            {loan.repaymentSource === 'credit_card' && (
                              <span
                                title={`Billed to: ${loan.linkedCardName || 'Credit Card'}`}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 9.5, fontWeight: 700, color: '#38BDF8', background: 'rgba(56, 189, 248, 0.15)', padding: '1.5px 6px', borderRadius: 6, whiteSpace: 'nowrap', flexShrink: 0 }}
                              >
                                💳 {loan.linkedCardName || 'Credit Card'}
                              </span>
                            )}
                          </div>
                          {loan.description && (
                            <span className="loan-card-description" style={{ display: 'block', fontSize: 11.5, color: 'var(--text-muted)', marginTop: 3 }}>
                              {renderFormattedDescription(loan.description)}
                            </span>
                          )}
                        </div>

                        {/* Due Date & Urgency Indicator (Requirement 8) */}
                        <div
                          className="loan-due-row"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: 6,
                            marginTop: 10,
                            padding: '6px 10px',
                            borderRadius: 8,
                            background: 'var(--bg-secondary)',
                            border: '1px solid var(--border-color)',
                            fontSize: 11
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <Calendar size={13} style={{ color: '#F59E0B' }} />
                            <span>
                              Monthly Due: <strong style={{ color: 'var(--text-primary)' }}>{dueDay}th</strong> of every month
                            </span>
                          </div>
                          <div>
                            {!emiInfo.isClosed ? (
                              diffDays === 0 ? (
                                <span style={{ color: '#EF4444', fontWeight: 800 }}>⚠️ DUE TODAY</span>
                              ) : diffDays > 0 && diffDays <= 3 ? (
                                <span style={{ color: '#F59E0B', fontWeight: 700 }}>Due in {diffDays} day{diffDays > 1 ? 's' : ''}</span>
                              ) : (
                                <span style={{ color: 'var(--text-muted)' }}>Next cycle on {dueDay}th</span>
                              )
                            ) : (
                              <span style={{ color: '#10B981', fontWeight: 600 }}>Fully Repaid</span>
                            )}
                          </div>
                        </div>

                        {/* Loan Amount, EMI & Remaining Stats */}
                        <div className="loan-stats-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginTop: 12, padding: '10px 12px', background: 'var(--bg-secondary)', borderRadius: 10, border: '1px solid var(--border-color)' }}>
                          <div>
                            <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block', letterSpacing: '0.04em' }}>
                              LOAN AMOUNT
                            </span>
                            <span style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-primary)' }}>
                              {currencyService.format(loan.principal)}
                            </span>
                          </div>
                          <div>
                            <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block', letterSpacing: '0.04em' }}>
                              MONTHLY EMI
                            </span>
                            <span style={{ fontSize: 14, fontWeight: 800, color: '#6366F1' }}>
                              {currencyService.format(emiInfo.emi)}
                            </span>
                          </div>
                          <div>
                            <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block', letterSpacing: '0.04em' }}>
                              OUTSTANDING
                            </span>
                            <span style={{ fontSize: 14, fontWeight: 800, color: emiInfo.remaining > 0 ? '#EF4444' : '#10B981' }}>
                              {currencyService.format(emiInfo.remaining)}
                            </span>
                          </div>
                        </div>

                        {/* EMIs: Total, Completed, Remaining (Requirement 5) */}
                        <div className="loan-emis-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginTop: 8, padding: '8px 10px', background: 'rgba(99, 102, 241, 0.05)', borderRadius: 8, border: '1px solid rgba(99, 102, 241, 0.15)', textAlign: 'center' }}>
                          <div>
                            <span style={{ fontSize: 9, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>TOTAL EMIs</span>
                            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-primary)' }}>{emiInfo.totalEmis}</div>
                          </div>
                          <div>
                            <span style={{ fontSize: 9, color: '#10B981', fontWeight: 700, textTransform: 'uppercase' }}>COMPLETED</span>
                            <div style={{ fontSize: 13, fontWeight: 800, color: '#10B981' }}>{emiInfo.completedEmis}</div>
                          </div>
                          <div>
                            <span style={{ fontSize: 9, color: emiInfo.remainingEmis > 0 ? '#EF4444' : '#10B981', fontWeight: 700, textTransform: 'uppercase' }}>REMAINING</span>
                            <div style={{ fontSize: 13, fontWeight: 800, color: emiInfo.remainingEmis > 0 ? '#EF4444' : '#10B981' }}>{emiInfo.remainingEmis}</div>
                          </div>
                        </div>

                        {/* Calculated Interest Amount Display (Requirement 6) */}
                        <div className="loan-interest-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, padding: '6px 10px', borderRadius: 8, background: 'rgba(239, 68, 68, 0.06)', border: '1px solid rgba(239, 68, 68, 0.15)', fontSize: 11 }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Calculated Total Interest:</span>
                          <strong style={{ color: '#EF4444', fontWeight: 800 }}>
                            {currencyService.format(emiInfo.totalInterest)}
                          </strong>
                        </div>

                        {/* Progress Bar */}
                        <div className="loan-progress-box" style={{ marginTop: 10 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>
                            <span>Paid: <strong>{currencyService.format(emiInfo.paidPrincipal)}</strong> ({emiInfo.paidPct}%)</span>
                            <span>{emiInfo.remainingEmis} EMIs left</span>
                          </div>
                          <div style={{ width: '100%', height: 6, background: 'var(--bg-secondary)', borderRadius: 999, overflow: 'hidden' }}>
                            <div style={{ width: `${emiInfo.paidPct}%`, height: '100%', background: 'linear-gradient(90deg, #6366F1, #10B981)', borderRadius: 999 }} />
                          </div>
                        </div>

                        {/* Third-Party Borrower Repayment Metrics */}
                        {loan.isForSomeoneElse && (
                          <div className="loan-reimburse-box" style={{ marginTop: 10, padding: '8px 10px', borderRadius: 8, background: emiInfo.pendingFromBorrower > 0 ? 'rgba(245, 158, 11, 0.08)' : 'rgba(16, 185, 129, 0.08)', border: emiInfo.pendingFromBorrower > 0 ? '1px solid rgba(245, 158, 11, 0.25)' : '1px solid rgba(16, 185, 129, 0.25)', fontSize: 11 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ color: 'var(--text-secondary)' }}>
                                👤 Recv'd from <strong>{loan.borrowerName || 'Borrower'}</strong>:
                              </span>
                              <strong style={{ color: '#10B981', fontWeight: 800 }}>
                                {currencyService.format(emiInfo.totalReceivedAmount)} ({emiInfo.receivedEmisCount}/{emiInfo.totalEmis})
                              </strong>
                            </div>
                            {emiInfo.pendingFromBorrower > 0 ? (
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, paddingTop: 4, borderTop: '1px dashed rgba(245, 158, 11, 0.25)' }}>
                                <span style={{ color: '#F59E0B', fontWeight: 700 }}>⚠️ Owed by {loan.borrowerName || 'Person'}:</span>
                                <strong style={{ color: '#F59E0B', fontWeight: 800 }}>{currencyService.format(emiInfo.pendingFromBorrower)}</strong>
                              </div>
                            ) : (
                              <div style={{ marginTop: 3, fontSize: 10, color: '#10B981', fontWeight: 600 }}>
                                ✓ All bank payments reimbursed
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Card Footer Actions */}
                      <div
                        className="loan-card-footer"
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          marginTop: 14,
                          paddingTop: 10,
                          borderTop: '1px solid var(--border-color)',
                          flexWrap: 'wrap',
                          gap: 8
                        }}
                        onClick={e => e.stopPropagation()}
                      >
                        {/* My Loan (Include in Net Worth) Toggle */}
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: isViewOnly ? 'default' : 'pointer', userSelect: 'none', margin: 0 }}>
                          <input
                            type="checkbox"
                            disabled={isViewOnly}
                            checked={isIncludedInNetWorth}
                            onChange={e => handleToggleNetWorth(loan.id, e.target.checked)}
                            style={{ width: 15, height: 15, cursor: isViewOnly ? 'default' : 'pointer', accentColor: '#6366F1' }}
                          />
                          <span style={{ fontSize: 11, fontWeight: 600, color: isIncludedInNetWorth ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                            My Loan
                          </span>
                        </label>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {/* Send Due Email Reminder Button */}
                          <button
                            type="button"
                            onClick={() => handleSendEmailReminder(loan)}
                            disabled={sendingReminderId === loan.id}
                            title="Dispatch EMI reminder notification to your email"
                            style={{
                              padding: '5px 9px',
                              fontSize: 11,
                              borderRadius: 6,
                              background: 'rgba(99, 102, 241, 0.1)',
                              border: '1px solid rgba(99, 102, 241, 0.25)',
                              color: '#6366F1',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4
                            }}
                          >
                            <Mail size={12} />
                            <span>{sendingReminderId === loan.id ? 'Sending...' : 'Mail Alert'}</span>
                          </button>

                          {/* Record Payment Button */}
                          {!isViewOnly && (
                            <button
                              type="button"
                              className="btn-primary"
                              style={{ padding: '5px 10px', fontSize: 11 }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setPayingLoan(loan);
                                setPayEmiAmount(String(emiInfo.emi));
                                setIsPayEmiOpen(true);
                              }}
                            >
                              <span>Pay EMI</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Mobile-only inline accordion details (expands right inside the clicked loan card) */}
                      {selectedLoanId === loan.id && (() => {
                        const inlineSchedule = generateEmiSchedule(loan, emiInfo);
                        return (
                          <div
                            className="mobile-loan-inline-details"
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              marginTop: 12,
                              paddingTop: 12,
                              borderTop: '1px dashed var(--border-color)',
                              flexDirection: 'column',
                              gap: 10
                            }}
                          >
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, padding: 8, borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                              <div>
                                <div style={{ fontSize: 8.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Principal</div>
                                <div style={{ fontSize: 11.5, fontWeight: 700 }}>{currencyService.format(loan.principal)}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: 8.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Monthly EMI</div>
                                <div style={{ fontSize: 11.5, fontWeight: 700, color: '#6366F1' }}>{currencyService.format(emiInfo.emi)}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: 8.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Total Repay</div>
                                <div style={{ fontSize: 11.5, fontWeight: 700 }}>{currencyService.format(emiInfo.totalPayable)}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: 8.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Paid Pri</div>
                                <div style={{ fontSize: 11, fontWeight: 700, color: '#10B981' }}>{currencyService.format(emiInfo.completedPrincipal)}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: 8.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Out. Pri</div>
                                <div style={{ fontSize: 11, fontWeight: 700, color: '#EF4444' }}>{currencyService.format(emiInfo.outstandingPrincipal)}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: 8.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Out. Int</div>
                                <div style={{ fontSize: 11, fontWeight: 700, color: '#F59E0B' }}>{currencyService.format(emiInfo.outstandingInterest)}</div>
                              </div>
                            </div>

                            {emiInfo.gstPercent > 0 && (
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, padding: '5px 8px', borderRadius: 8, background: 'rgba(14, 165, 233, 0.08)', border: '1px solid rgba(14, 165, 233, 0.25)' }}>
                                <span>GST Paid ({emiInfo.gstPercent}%): <strong>{currencyService.format(emiInfo.completedGst)}</strong></span>
                                <span>Pending: <strong>{currencyService.format(emiInfo.outstandingGst)}</strong></span>
                              </div>
                            )}

                            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em', display: 'flex', justifyContent: 'space-between' }}>
                              <span>Schedule ({loan.startDate || 'Start'} → {loan.endDate || 'End'})</span>
                              <span>{emiInfo.completedEmis}/{emiInfo.totalEmis} paid</span>
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 280, overflowY: 'auto', paddingRight: 2 }}>
                              {inlineSchedule.map(s => (
                                <div
                                  key={s.index}
                                  style={{
                                    padding: '7px 9px',
                                    borderRadius: 8,
                                    background: s.isCurrentMonth ? 'rgba(99, 102, 241, 0.1)' : 'var(--bg-secondary)',
                                    border: s.isCurrentMonth ? '1px solid rgba(99, 102, 241, 0.35)' : '1px solid var(--border-color)',
                                    fontSize: 10.5
                                  }}
                                >
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                                    <strong style={{ color: s.isCurrentMonth ? '#6366F1' : 'var(--text-primary)' }}>
                                      #{s.index} {s.monthStr}
                                    </strong>
                                    <span style={{ fontSize: 9, fontWeight: 800, padding: '1px 6px', borderRadius: 999, background: s.status === 'paid' ? 'rgba(16, 185, 129, 0.15)' : s.status === 'pending' ? 'rgba(245, 158, 11, 0.15)' : 'rgba(148, 163, 184, 0.15)', color: s.status === 'paid' ? '#10B981' : s.status === 'pending' ? '#F59E0B' : 'var(--text-muted)' }}>
                                      {s.status === 'paid' ? '✓ PAID' : s.status === 'pending' ? 'PENDING' : 'UPCOMING'}
                                    </span>
                                  </div>
                                  <div style={{ fontSize: 9.5, color: 'var(--text-muted)', marginTop: 2 }}>
                                    EMI: <strong>{currencyService.format(s.emiAmount)}</strong>
                                    {' • '}PRI: <strong>{currencyService.format(s.principalAmount ?? 0)}</strong>
                                    {' • '}INT: <strong>{currencyService.format(s.interestAmount ?? 0)}</strong>
                                    {(s.gstAmount ?? 0) > 0 ? ` • GST: ${currencyService.format(s.gstAmount ?? 0)}` : ''}
                                  </div>
                                  {loan.repaymentSource === 'credit_card' && s.status !== 'paid' && (s.foreclosureAmount ?? 0) > 0 && (
                                    <div style={{ fontSize: 8.5, fontWeight: 700, color: '#7C3AED', marginTop: 2 }}>
                                      FC (3%): {currencyService.format(s.foreclosureAmount ?? 0)}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
              )}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: EMI Details Inspector (Always visible by default; shows centered prompt when no card is selected) */}
        <div
          className="loans-right-inspector-column"
          style={{
            flex: '0 0 360px',
            width: 360,
            minWidth: 360,
            maxWidth: 360,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            position: 'sticky',
            top: 100,
            alignSelf: 'flex-start'
          }}
        >
            <div
              ref={loanDetailsInspectorRef}
              className="loan-details-inspector-panel"
              style={{
                width: '100%',
                minWidth: 0,
                maxWidth: '100%',
                boxSizing: 'border-box',
                background: isLight
                  ? 'linear-gradient(180deg, #FFFFFF 0%, #F8FAFF 100%)'
                  : 'linear-gradient(180deg, #151D2E 0%, #101624 100%)',
                border: isLight
                  ? '1px solid #CBD5E1'
                  : '1px solid rgba(148, 163, 184, 0.24)',
                borderRadius: 20,
                padding: 20,
                display: 'flex',
                flexDirection: 'column',
                maxHeight: 'calc(100vh - 96px)',
                height: 'calc(100vh - 96px)',
                overflow: 'hidden',
                boxShadow: isLight
                  ? '0 10px 30px rgba(15, 23, 42, 0.08)'
                  : '0 16px 40px rgba(0, 0, 0, 0.55)'
              }}
            >
              {!combinedInspectorData && !(selectedLoan && selectedLoanMetrics) ? (
                <div
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    textAlign: 'center',
                    padding: '32px 18px',
                    gap: 12
                  }}
                >
                  <div
                    style={{
                      width: 54,
                      height: 54,
                      borderRadius: 16,
                      background: 'rgba(99, 102, 241, 0.14)',
                      border: '1px solid rgba(99, 102, 241, 0.28)',
                      color: '#6366F1',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    <Landmark size={26} />
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-primary)' }}>
                    No Matching Loans
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5, maxWidth: 260 }}>
                    Adjust your filters or add a loan to view its combined EMI progress and repayment schedule.
                  </div>
                </div>
              ) : combinedInspectorData && (isMultiSelected || !selectedLoan) ? (
                <>
                {/* Combined Split Screen Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 14, borderBottom: '1px solid var(--border-color)', marginBottom: 16, flexShrink: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ position: 'relative', display: 'flex', height: 8, width: 8 }}>
                      <span style={{ position: 'absolute', height: '100%', width: '100%', borderRadius: '50%', background: '#6366F1', opacity: 0.75, animation: 'ping 1.5s infinite' }} />
                      <span style={{ borderRadius: '50%', height: 8, width: 8, background: '#6366F1' }} />
                    </span>
                    <h4 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: 'var(--text-primary)' }}>
                      {isMultiSelected
                        ? `${combinedInspectorData.count} Cards Selected`
                        : `All Filtered Loans (${combinedInspectorData.count})`}
                    </h4>
                  </div>

                  {isMultiSelected && (
                    <button
                      type="button"
                      onClick={() => {
                        setMultiSelectedLoanIds([]);
                        setSelectedLoanId(null);
                      }}
                      style={{
                        background: 'rgba(255, 255, 255, 0.08)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        borderRadius: 8,
                        width: 28,
                        height: 28,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 14
                      }}
                      title="Clear Multi-Selection"
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div style={{ flex: '1 1 0%', minHeight: 0, overflowY: 'auto', overflowX: 'hidden', paddingRight: 4 }}>
                  {/* Combined Key Loan Figures Overview */}
                  <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 14, marginBottom: 16, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                      <div>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>PRINCIPAL AMOUNT</span>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-primary)' }}>
                          {currencyService.format(combinedInspectorData.principal)}
                        </div>
                      </div>
                      <div>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>EMI AMOUNT</span>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: '#6366F1' }}>
                          {currencyService.format(combinedInspectorData.emi)}
                        </div>
                      </div>
                      <div>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>TOTAL REPAYMENT</span>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-primary)' }}>
                          {currencyService.format(combinedInspectorData.totalPayable)}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, paddingTop: 8, borderTop: '1px dashed var(--border-color)' }}>
                      <div>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>COMPLETED PRINCIPAL</span>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: '#10B981' }}>
                          {currencyService.format(combinedInspectorData.completedPrincipal)}
                        </div>
                      </div>
                      <div>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>OUTSTANDING PRINCIPAL</span>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: combinedInspectorData.outstandingPrincipal > 0 ? '#EF4444' : '#10B981' }}>
                          {currencyService.format(combinedInspectorData.outstandingPrincipal)}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, paddingTop: 8, borderTop: '1px dashed var(--border-color)' }}>
                      <div>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>COMPLETED INTEREST</span>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: '#10B981' }}>
                          {currencyService.format(combinedInspectorData.completedInterest)}
                        </div>
                      </div>
                      <div>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>OUTSTANDING INTEREST</span>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: combinedInspectorData.outstandingInterest > 0 ? '#F59E0B' : '#10B981' }}>
                          {currencyService.format(combinedInspectorData.outstandingInterest)}
                        </div>
                      </div>
                    </div>

                    {(combinedInspectorData.gstPercent > 0 || combinedInspectorData.hasCreditCardLoan) && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, paddingTop: 8, borderTop: '1px dashed var(--border-color)' }}>
                        <div>
                          <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>
                            GST PAID ({combinedInspectorData.gstPercent}%)
                          </span>
                          <div style={{ fontSize: 13.5, fontWeight: 800, color: '#10B981' }}>
                            {currencyService.format(combinedInspectorData.completedGst)}
                          </div>
                        </div>
                        <div>
                          <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>
                            GST PENDING ({combinedInspectorData.gstPercent}%)
                          </span>
                          <div style={{ fontSize: 13.5, fontWeight: 800, color: combinedInspectorData.outstandingGst > 0 ? '#38BDF8' : '#10B981' }}>
                            {currencyService.format(combinedInspectorData.outstandingGst)}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Combined EMI Progress & Outstanding (Percentage only for Total EMIs Completed) */}
                  <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 12, marginBottom: 16, flexShrink: 0 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>
                      EMI Progress &amp; Outstanding
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>TOTAL EMIs COMPLETED</span>
                        <strong style={{ fontSize: 12.5, color: '#10B981', fontWeight: 800 }}>
                          {combinedInspectorData.paidPct}%
                        </strong>
                      </div>
                      <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>REMAINING EMIs</span>
                        <strong style={{ fontSize: 12.5, color: '#F59E0B', fontWeight: 800 }}>
                          {combinedInspectorData.remainingEmis} Months Left
                        </strong>
                      </div>
                      <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>REMAINING EMI AMOUNT</span>
                        <strong style={{ fontSize: 12.5, color: '#EC4899', fontWeight: 800 }}>
                          {currencyService.format(combinedInspectorData.remainingEmiAmount)}
                        </strong>
                      </div>
                      <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>OUTSTANDING BALANCE</span>
                        <strong style={{ fontSize: 12.5, color: combinedInspectorData.remaining > 0 ? '#EF4444' : '#10B981', fontWeight: 800 }}>
                          {currencyService.format(combinedInspectorData.remaining)}
                        </strong>
                      </div>
                    </div>
                  </div>

                  {/* Combined Current & Next Month Status */}
                  {(() => {
                    const now = new Date();
                    const curShort = now.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
                    const nextD = new Date(now.getFullYear(), now.getMonth() + 1, 1);
                    const nextShort = nextD.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
                    const curRow = combinedInspectorData.schedule.find(s => s.isCurrentMonth);
                    const nextRow = combinedInspectorData.schedule.find(s => s.isNextMonth);
                    const isCurPaid = curRow ? curRow.status === 'paid' : combinedInspectorData.isClosed;
                    return (
                      <div style={{ marginBottom: 16, flexShrink: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8, letterSpacing: '0.03em', textTransform: 'uppercase' }}>
                          Current &amp; Next Month Status
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => curRow && scrollToInspectorMonth('combined', 'current')}
                            onKeyDown={e => { if (curRow && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); scrollToInspectorMonth('combined', 'current'); } }}
                            title={curRow ? `Jump to ${curShort} in schedule` : undefined}
                            style={{ minWidth: 0, padding: '8px 10px', borderRadius: 10, background: isCurPaid ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 158, 11, 0.08)', border: isCurPaid ? '1px solid rgba(16, 185, 129, 0.25)' : '1px solid rgba(245, 158, 11, 0.25)', cursor: curRow ? 'pointer' : 'default', transition: 'transform 0.12s ease' }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                              <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-primary)' }}>{curShort}</span>
                              <span style={{ fontSize: 9.5, fontWeight: 800, color: isCurPaid ? '#10B981' : '#F59E0B' }}>
                                {isCurPaid ? '✓ PAID' : 'PENDING'}
                              </span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
                              <strong style={{ fontSize: 11, color: '#6366F1' }}>{currencyService.format(curRow?.emiAmount ?? combinedInspectorData.emi)}</strong>
                            </div>
                          </div>
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => nextRow && scrollToInspectorMonth('combined', 'next')}
                            onKeyDown={e => { if (nextRow && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); scrollToInspectorMonth('combined', 'next'); } }}
                            title={nextRow ? `Jump to ${nextShort} in schedule` : undefined}
                            style={{ minWidth: 0, padding: '8px 10px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', cursor: nextRow ? 'pointer' : 'default', transition: 'transform 0.12s ease' }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                              <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-secondary)' }}>{nextShort}</span>
                              <span style={{ fontSize: 9.5, fontWeight: 700, color: '#6366F1' }}>Upcoming</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
                              <strong style={{ fontSize: 11, color: 'var(--text-primary)' }}>{currencyService.format(nextRow?.emiAmount ?? combinedInspectorData.emi)}</strong>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Combined Month-by-Month Schedule (Grouped by Month, No Duplicates) */}
                  <div style={{ display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                      <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.02em' }}>
                        Combined Monthly Schedule ({combinedInspectorData.schedule.length} Months)
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {combinedInspectorData.schedule.map(s => (
                        <div
                          key={s.monthKey}
                          data-schedule-anchor={s.isCurrentMonth ? 'combined-current' : s.isNextMonth ? 'combined-next' : undefined}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                            padding: '6px 8px',
                            borderRadius: 8,
                            background: s.isCurrentMonth ? 'rgba(99, 102, 241, 0.1)' : 'var(--bg-secondary)',
                            border: s.isCurrentMonth ? '1px solid rgba(99, 102, 241, 0.3)' : '1px solid var(--border-color)',
                            fontSize: 11,
                            transition: 'outline 0.2s ease, box-shadow 0.2s ease'
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 10.5, fontWeight: 600, color: s.isCurrentMonth ? '#6366F1' : 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              #{s.index} {s.monthStr} {s.isCurrentMonth ? '• (Current)' : ''}
                            </div>
                            <div style={{ fontSize: 8.5, letterSpacing: '-0.02em', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              EMI: {currencyService.format(s.emiAmount)}
                              {' • '}PRI: {currencyService.format(s.principalAmount)}
                              {' • '}INT: {currencyService.format(s.interestAmount)}
                              {s.gstAmount > 0 && (
                                <>
                                  {' • '}GST: {currencyService.format(s.gstAmount)}
                                </>
                              )}
                            </div>
                          </div>
                          <span
                            style={{
                              fontSize: 9,
                              fontWeight: 700,
                              padding: '2px 6px',
                              borderRadius: 999,
                              flexShrink: 0,
                              whiteSpace: 'nowrap',
                              background: s.status === 'paid'
                                ? 'rgba(16, 185, 129, 0.15)'
                                : s.status === 'pending'
                                ? 'rgba(245, 158, 11, 0.15)'
                                : 'rgba(255, 255, 255, 0.05)',
                              color: s.status === 'paid'
                                ? '#10B981'
                                : s.status === 'pending'
                                ? '#F59E0B'
                                : 'var(--text-muted)'
                            }}
                          >
                            {s.status === 'paid' ? '✓ PAID' : s.status === 'pending' ? 'PENDING' : 'UPCOMING'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                </>
              ) : selectedLoan && selectedLoanMetrics ? (
                <>
                {/* Split Screen Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', paddingBottom: 14, borderBottom: '1px solid var(--border-color)', marginBottom: 16, flexShrink: 0 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {!selectedLoanMetrics.isClosed ? (
                        <span style={{ position: 'relative', display: 'flex', height: 8, width: 8 }}>
                          <span style={{ position: 'absolute', height: '100%', width: '100%', borderRadius: '50%', background: '#10B981', opacity: 0.75, animation: 'ping 1.5s infinite' }} />
                          <span style={{ borderRadius: '50%', height: 8, width: 8, background: '#10B981' }} />
                        </span>
                      ) : (
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#EF4444' }} />
                      )}
                      <h4 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: 'var(--text-primary)' }}>
                        {selectedLoan.name}
                      </h4>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
                      {selectedLoan.lender} {selectedLoan.loanNumber ? `• ${selectedLoan.loanNumber}` : ''}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      onClick={() => printLoanDetailsPdf(selectedLoan, user?.name, user?.email)}
                      style={{
                        background: 'rgba(99, 102, 241, 0.12)',
                        border: '1px solid rgba(99, 102, 241, 0.3)',
                        color: '#6366F1',
                        cursor: 'pointer',
                        borderRadius: 8,
                        width: 28,
                        height: 28,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                      title="Print / Save Loan Details as PDF"
                    >
                      <Printer size={14} />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSendEmailReminder(selectedLoan)}
                      disabled={sendingReminderId === selectedLoan.id}
                      style={{
                        background: 'rgba(99, 102, 241, 0.12)',
                        border: '1px solid rgba(99, 102, 241, 0.3)',
                        color: '#6366F1',
                        cursor: sendingReminderId === selectedLoan.id ? 'wait' : 'pointer',
                        opacity: sendingReminderId === selectedLoan.id ? 0.6 : 1,
                        borderRadius: 8,
                        width: 28,
                        height: 28,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                      title={sendingReminderId === selectedLoan.id ? 'Sending Mail Reminder...' : 'Send Mail Reminder'}
                    >
                      <Mail size={14} />
                    </button>

                    {!isViewOnly && (
                      <button
                        type="button"
                        onClick={() => openEditLoanModal(selectedLoan)}
                        style={{
                          background: 'rgba(99, 102, 241, 0.12)',
                          border: '1px solid rgba(99, 102, 241, 0.3)',
                          color: '#6366F1',
                          cursor: 'pointer',
                          borderRadius: 8,
                          width: 28,
                          height: 28,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                        title="Edit Loan Details"
                      >
                        <Edit3 size={14} />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setSelectedLoanId(null)}
                      style={{
                        background: 'rgba(255, 255, 255, 0.08)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        borderRadius: 8,
                        width: 28,
                        height: 28,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 14
                      }}
                      title="Close EMI Details Panel"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                {/* Internal Scrollable Body (keeps header & action buttons pinned and scrollbar cleanly inside panel) */}
                <div style={{ flex: '1 1 0%', minHeight: 0, overflowY: 'auto', overflowX: 'hidden', paddingRight: 4 }}>
                {/* Key Loan Figures Overview */}
                <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 14, marginBottom: 16, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {/* Row 1: Principal, EMI, Total Repayment */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                    <div>
                      <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>PRINCIPAL AMOUNT</span>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-primary)' }}>
                        {currencyService.format(selectedLoan.principal)}
                      </div>
                    </div>
                    <div>
                      <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>EMI AMOUNT</span>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: '#6366F1' }}>
                        {currencyService.format(selectedLoanMetrics.emi)}
                      </div>
                    </div>
                    <div>
                      <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>TOTAL REPAYMENT</span>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-primary)' }}>
                        {currencyService.format(selectedLoanMetrics.totalPayable)}
                      </div>
                    </div>
                  </div>

                  {/* Row 2: Completed Principal & Outstanding Principal */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, paddingTop: 8, borderTop: '1px dashed var(--border-color)' }}>
                    <div>
                      <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>COMPLETED PRINCIPAL</span>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: '#10B981' }}>
                        {currencyService.format(selectedLoanMetrics.completedPrincipal)}
                      </div>
                    </div>
                    <div>
                      <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>OUTSTANDING PRINCIPAL</span>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: selectedLoanMetrics.outstandingPrincipal > 0 ? '#EF4444' : '#10B981' }}>
                        {currencyService.format(selectedLoanMetrics.outstandingPrincipal)}
                      </div>
                    </div>
                  </div>

                  {/* Row 3: Completed Interest & Outstanding Interest */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, paddingTop: 8, borderTop: '1px dashed var(--border-color)' }}>
                    <div>
                      <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>COMPLETED INTEREST</span>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: '#10B981' }}>
                        {currencyService.format(selectedLoanMetrics.completedInterest)}
                      </div>
                    </div>
                    <div>
                      <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>OUTSTANDING INTEREST</span>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: selectedLoanMetrics.outstandingInterest > 0 ? '#F59E0B' : '#10B981' }}>
                        {currencyService.format(selectedLoanMetrics.outstandingInterest)}
                      </div>
                    </div>
                  </div>

                  {/* Row 4: GST Paid & GST Pending */}
                  {(selectedLoanMetrics.gstPercent > 0 || selectedLoan.repaymentSource === 'credit_card') && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, paddingTop: 8, borderTop: '1px dashed var(--border-color)' }}>
                      <div>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>
                          GST PAID ({selectedLoanMetrics.gstPercent}%)
                        </span>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: '#10B981' }}>
                          {currencyService.format(selectedLoanMetrics.completedGst)}
                        </div>
                      </div>
                      <div>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>
                          GST PENDING ({selectedLoanMetrics.gstPercent}%)
                        </span>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: selectedLoanMetrics.outstandingGst > 0 ? '#38BDF8' : '#10B981' }}>
                          {currencyService.format(selectedLoanMetrics.outstandingGst)}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Total EMI Completed, Remaining EMI Amount, Outstanding Section (User requirement) */}
                <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 12, marginBottom: 16, flexShrink: 0 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>
                    EMI Progress &amp; Outstanding
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                      <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>TOTAL EMIs COMPLETED</span>
                      <strong style={{ fontSize: 12.5, color: '#10B981', fontWeight: 800 }}>
                        {selectedLoanMetrics.completedEmis} of {selectedLoanMetrics.totalEmis} ({selectedLoanMetrics.paidPct}%)
                      </strong>
                    </div>
                    <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                      <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>REMAINING EMIs</span>
                      <strong style={{ fontSize: 12.5, color: '#F59E0B', fontWeight: 800 }}>
                        {selectedLoanMetrics.remainingEmis} Months Left
                      </strong>
                    </div>
                    <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                      <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>REMAINING EMI AMOUNT</span>
                      <strong style={{ fontSize: 12.5, color: '#EC4899', fontWeight: 800 }}>
                        {currencyService.format(selectedLoanMetrics.remainingEmis * selectedLoanMetrics.emi)}
                      </strong>
                    </div>
                    <div style={{ background: isLight ? '#FFFFFF' : 'rgba(0,0,0,0.2)', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                      <span style={{ fontSize: 9.5, color: 'var(--text-muted)', fontWeight: 600, display: 'block' }}>OUTSTANDING BALANCE</span>
                      <strong style={{ fontSize: 12.5, color: selectedLoanMetrics.remaining > 0 ? '#EF4444' : '#10B981', fontWeight: 800 }}>
                        {currencyService.format(selectedLoanMetrics.remaining)}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* Current & Next Month EMI Payment Status Box (Requirement 9) */}
                <div style={{ marginBottom: 16, flexShrink: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8, letterSpacing: '0.03em', textTransform: 'uppercase' }}>
                    Current & Next Month Status
                  </div>

                  {(() => {
                    const now = new Date();
                    const currentMonthShort = now.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
                    const nextDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
                    const nextMonthShort = nextDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
                    const dueDay = selectedLoan.dueDay || 5;
                    const diffDays = dueDay - now.getDate();

                    const currentItem = selectedLoanSchedule.find(s => s.isCurrentMonth);
                    const nextItem = selectedLoanSchedule.find(s => s.isNextMonth);
                    const isCurrentPaid = currentItem ? currentItem.status === 'paid' : selectedLoanMetrics.isClosed;

                    return (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        {/* Current Month Box (Left) */}
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => currentItem && scrollToInspectorMonth('single', 'current')}
                          onKeyDown={e => { if (currentItem && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); scrollToInspectorMonth('single', 'current'); } }}
                          title={currentItem ? `Jump to ${currentMonthShort} in schedule` : undefined}
                          style={{ minWidth: 0, padding: '8px 10px', borderRadius: 10, background: isCurrentPaid ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 158, 11, 0.08)', border: isCurrentPaid ? '1px solid rgba(16, 185, 129, 0.25)' : '1px solid rgba(245, 158, 11, 0.25)', cursor: currentItem ? 'pointer' : 'default', transition: 'transform 0.12s ease' }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {currentMonthShort}
                            </span>
                            {isCurrentPaid ? (
                              <span style={{ fontSize: 9.5, fontWeight: 800, color: '#10B981', display: 'inline-flex', alignItems: 'center', gap: 2, whiteSpace: 'nowrap', flexShrink: 0 }}>
                                <Check size={11} /> PAID
                              </span>
                            ) : (
                              <span style={{ fontSize: 9.5, fontWeight: 800, color: diffDays === 0 ? '#EF4444' : '#F59E0B', whiteSpace: 'nowrap', flexShrink: 0 }}>
                                {diffDays === 0 ? 'DUE' : `DUE ${diffDays}d`}
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, marginTop: 4, fontSize: 9.5, color: 'var(--text-secondary)' }}>
                            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Due: {dueDay}th</span>
                            <strong style={{ fontSize: 11, color: '#6366F1', whiteSpace: 'nowrap', flexShrink: 0 }}>{currencyService.format(selectedLoanMetrics.emi)}</strong>
                          </div>
                        </div>

                        {/* Next Month Box (Right) */}
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => nextItem && scrollToInspectorMonth('single', 'next')}
                          onKeyDown={e => { if (nextItem && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); scrollToInspectorMonth('single', 'next'); } }}
                          title={nextItem ? `Jump to ${nextMonthShort} in schedule` : undefined}
                          style={{ minWidth: 0, padding: '8px 10px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', cursor: nextItem ? 'pointer' : 'default', transition: 'transform 0.12s ease' }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {nextMonthShort}
                            </span>
                            <span style={{ fontSize: 9.5, fontWeight: 700, color: '#6366F1', whiteSpace: 'nowrap', flexShrink: 0 }}>
                              Upcoming
                            </span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, marginTop: 4, fontSize: 9.5, color: 'var(--text-muted)' }}>
                            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Due: {dueDay}th {nextDate.toLocaleDateString('en-US', { month: 'short' })}</span>
                            <strong style={{ fontSize: 11, color: 'var(--text-primary)', whiteSpace: 'nowrap', flexShrink: 0 }}>{currencyService.format(selectedLoanMetrics.emi)}</strong>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Proxy Loan / Beneficiary Status Summary Box */}
                {selectedLoan.isForSomeoneElse && (
                  <div style={{ marginBottom: 14, padding: '12px 14px', borderRadius: 10, background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.08), rgba(168, 85, 247, 0.08))', border: '1px solid rgba(99, 102, 241, 0.25)', flexShrink: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-primary)' }}>
                          👤 Taken for: <strong style={{ color: '#6366F1' }}>{selectedLoan.borrowerName || 'Borrower'}</strong>
                        </span>
                        {selectedLoan.borrowerPhone && (
                          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>({selectedLoan.borrowerPhone})</span>
                        )}
                      </div>
                      <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'rgba(99, 102, 241, 0.15)', color: '#818CF8' }}>
                        NOT MY LOAN
                      </span>
                    </div>

                    {selectedLoan.borrowerNotes && (
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8, fontStyle: 'italic' }}>
                        "{selectedLoan.borrowerNotes}"
                      </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 11 }}>
                      <div style={{ padding: '6px 8px', borderRadius: 6, background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', display: 'block', fontWeight: 600 }}>RECEIVED FROM BORROWER</span>
                        <strong style={{ fontSize: 12.5, color: '#10B981', fontWeight: 800 }}>
                          {currencyService.format(selectedLoanMetrics.totalReceivedAmount)} ({selectedLoanMetrics.receivedEmisCount}/{selectedLoanMetrics.totalEmis})
                        </strong>
                      </div>
                      <div style={{ padding: '6px 8px', borderRadius: 6, background: selectedLoanMetrics.pendingFromBorrower > 0 ? 'rgba(245, 158, 11, 0.12)' : 'var(--bg-secondary)', border: selectedLoanMetrics.pendingFromBorrower > 0 ? '1px solid rgba(245, 158, 11, 0.3)' : '1px solid var(--border-color)' }}>
                        <span style={{ fontSize: 9.5, color: selectedLoanMetrics.pendingFromBorrower > 0 ? '#F59E0B' : 'var(--text-muted)', display: 'block', fontWeight: 600 }}>
                          {selectedLoanMetrics.pendingFromBorrower > 0 ? `⚠️ OWED BY ${selectedLoan.borrowerName?.toUpperCase() || 'PERSON'}` : 'REIMBURSEMENT STATUS'}
                        </span>
                        <strong style={{ fontSize: 12.5, color: selectedLoanMetrics.pendingFromBorrower > 0 ? '#F59E0B' : '#10B981', fontWeight: 800 }}>
                          {selectedLoanMetrics.pendingFromBorrower > 0 ? currencyService.format(selectedLoanMetrics.pendingFromBorrower) : '✓ Up to Date'}
                        </strong>
                      </div>
                    </div>

                    {/* Bulk action to mark past due received from borrower */}
                    {(() => {
                      const unreceivedPastCount = selectedLoanSchedule.filter(s => s.receivedStatus === 'pending').length;
                      if (unreceivedPastCount > 0 && !isViewOnly) {
                        return (
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 8, paddingTop: 8, borderTop: '1px dashed rgba(99, 102, 241, 0.25)', flexWrap: 'nowrap' }}>
                            <span style={{ fontSize: 10, color: '#F59E0B', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                              {unreceivedPastCount} month(s) pending receipt from {selectedLoan.borrowerName || 'person'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleMarkAllPastDueAsReceived(selectedLoan.id)}
                              style={{
                                background: 'rgba(99, 102, 241, 0.15)',
                                border: '1px solid rgba(99, 102, 241, 0.35)',
                                color: '#6366F1',
                                borderRadius: 6,
                                padding: '3px 8px',
                                fontSize: 9.5,
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                whiteSpace: 'nowrap',
                                flexShrink: 0
                              }}
                              title={`Mark all past pending EMIs as received from ${selectedLoan.borrowerName || 'borrower'}`}
                            >
                              <Check size={11} />
                              <span>Mark All Received</span>
                            </button>
                          </div>
                        );
                      }
                      return null;
                    })()}
                  </div>
                )}

                {/* Month-by-Month Amortization Schedule (Start Date to End Date) */}
                <div style={{ display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 8, flexShrink: 0 }}>
                    <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                      Schedule ({selectedLoan.startDate || 'Start'} to {selectedLoan.endDate || 'End'})
                    </span>
                    <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                      {selectedLoanMetrics.completedEmis}/{selectedLoanMetrics.totalEmis} paid
                    </span>
                  </div>

                  {/* Bulk action if past pending EMIs exist */}
                  {(() => {
                    const pendingPastCount = selectedLoanSchedule.filter(s => s.status === 'pending').length;
                    if (pendingPastCount > 0 && !isViewOnly) {
                      return (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, padding: '6px 10px', borderRadius: 8, background: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.25)', flexShrink: 0 }}>
                          <span style={{ fontSize: 11, color: '#F59E0B', fontWeight: 600 }}>
                            {pendingPastCount} Pending Due EMI{pendingPastCount > 1 ? 's' : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleMarkAllPastDueAsPaid(selectedLoan.id)}
                            style={{
                              background: '#10B981',
                              border: 'none',
                              color: '#FFFFFF',
                              borderRadius: 6,
                              padding: '3px 8px',
                              fontSize: 10.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4
                            }}
                            title="Mark all pending dues as paid without creating transactions in your ledger"
                          >
                            <Check size={11} />
                            <span>Mark All Paid (No Txn)</span>
                          </button>
                        </div>
                      );
                    }
                    return null;
                  })()}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {selectedLoanSchedule.map(s => {
                      if (selectedLoan.isForSomeoneElse) {
                        return (
                          <div
                            key={s.index}
                            data-schedule-anchor={s.isCurrentMonth ? 'single-current' : s.isNextMonth ? 'single-next' : undefined}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 6,
                              padding: '10px 12px',
                              borderRadius: 10,
                              background: s.isCurrentMonth
                                ? 'rgba(99, 102, 241, 0.1)'
                                : 'var(--bg-secondary)',
                              border: s.isCurrentMonth
                                ? '1px solid rgba(99, 102, 241, 0.35)'
                                : '1px solid var(--border-color)',
                              fontSize: 12,
                              transition: 'outline 0.2s ease, box-shadow 0.2s ease'
                            }}
                          >
                            {/* Row Header: Date on left & Overall Net Status Pill on same line right */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'nowrap' }}>
                                <span style={{ fontWeight: 700, color: s.isCurrentMonth ? '#6366F1' : 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                                  #{s.index} {s.monthStr} {s.isCurrentMonth ? '• (Current)' : ''}
                                </span>

                                <div style={{ flexShrink: 0 }}>
                                  {s.status === 'paid' && s.isReceived ? (
                                    <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'rgba(16, 185, 129, 0.15)', color: '#10B981', display: 'inline-flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap' }}>
                                      ✓ SETTLED
                                    </span>
                                  ) : s.status === 'paid' && !s.isReceived ? (
                                    <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'rgba(245, 158, 11, 0.15)', color: '#F59E0B', display: 'inline-flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap' }} title="You paid bank EMI, but borrower hasn't paid you!">
                                      ⚠️ OWED BY {selectedLoan.borrowerName?.toUpperCase() || 'PERSON'}
                                    </span>
                                  ) : s.status !== 'paid' && s.isReceived ? (
                                    <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'rgba(56, 189, 248, 0.15)', color: '#38BDF8', display: 'inline-flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap' }} title="Received money from person, but Bank EMI not yet paid!">
                                      📥 RECEIVED • PAY BANK
                                    </span>
                                  ) : (
                                    <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: 'rgba(255, 255, 255, 0.05)', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                                      ⏳ PENDING
                                    </span>
                                  )}
                                </div>
                              </div>

                              <span style={{ fontSize: 10, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                EMI: <strong>{currencyService.format(s.emiAmount)}</strong>
                                {' • '}PRI: <strong>{currencyService.format(s.principalAmount ?? 0)}</strong>
                                {' • '}INT: <strong>{currencyService.format(s.interestAmount ?? 0)}</strong>
                                {(s.gstAmount ?? 0) > 0 && (
                                  <>
                                    {' • '}GST: <strong>{currencyService.format(s.gstAmount ?? 0)}</strong>
                                  </>
                                )}
                              </span>
                            </div>

                            {/* Dual Tracking Controls */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 0.92fr) minmax(0, 1.08fr)', gap: 6, marginTop: 4, paddingTop: 6, borderTop: '1px dashed var(--border-color)', alignItems: 'end' }}>
                              {/* 1. Foreclose pill (above Bank) + Bank EMI Payment */}
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                                {selectedLoan.repaymentSource === 'credit_card' && s.status !== 'paid' && (s.foreclosureAmount ?? 0) > 0 && (
                                  <div
                                    title={`Foreclose at #${s.index}: Principal ₹${(s.remainingPrincipalBefore ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} + 3% fee ₹${(((s.remainingPrincipalBefore ?? 0) * 0.03)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} = ₹${(s.foreclosureAmount ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                                    style={{
                                      fontSize: 8.5,
                                      fontWeight: 700,
                                      color: '#7C3AED',
                                      background: 'rgba(139, 92, 246, 0.1)',
                                      border: '1px solid rgba(139, 92, 246, 0.28)',
                                      borderRadius: 5,
                                      padding: '2px 6px',
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      textAlign: 'center'
                                    }}
                                  >
                                    FC (3%): {currencyService.format(s.foreclosureAmount ?? 0)}
                                  </div>
                                )}
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, padding: '4px 6px', borderRadius: 6, background: 'var(--bg-primary)', border: '1px solid var(--border-color)', minWidth: 0, overflow: 'hidden' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap', minWidth: 0 }}>
                                    <span style={{ fontSize: 9.5, fontWeight: 600, color: 'var(--text-secondary)' }}>Bank:</span>
                                    {s.status === 'paid' ? (
                                      <span style={{ fontSize: 9.5, fontWeight: 800, color: '#10B981' }}>✓ PAID</span>
                                    ) : (
                                      <span style={{ fontSize: 9, fontWeight: 700, color: '#EF4444' }}>UNPAID</span>
                                    )}
                                  </div>
                                  {!isViewOnly && (
                                    s.status === 'paid' ? (
                                      <button
                                        type="button"
                                        onClick={() => handleToggleSchedulePaid(selectedLoan.id, s.index)}
                                        title="Revert bank paid"
                                        style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2, display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
                                      >
                                        <RotateCcw size={11} />
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handleToggleSchedulePaid(selectedLoan.id, s.index)}
                                        style={{ background: 'rgba(16, 185, 129, 0.15)', border: '1px solid rgba(16, 185, 129, 0.35)', color: '#10B981', padding: '2px 5px', borderRadius: 5, fontSize: 9, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}
                                      >
                                        Pay Bank
                                      </button>
                                    )
                                  )}
                                </div>
                              </div>

                              {/* 2. From Person Receipt (with Partial Received support) */}
                              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 4, padding: '4px 6px', borderRadius: 6, background: 'var(--bg-primary)', border: '1px solid var(--border-color)', minWidth: 0, overflow: 'hidden' }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, flexWrap: 'nowrap', minWidth: 0 }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                                    <span style={{ fontSize: 9.5, fontWeight: 600, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis' }}>From {selectedLoan.borrowerName || 'Person'}:</span>
                                    {s.isReceived ? (
                                      <span style={{ fontSize: 9.5, fontWeight: 800, color: '#10B981', flexShrink: 0 }}>✓ RCVD</span>
                                    ) : s.isPartialReceived ? (
                                      <span style={{ fontSize: 9, fontWeight: 800, color: '#38BDF8', flexShrink: 0 }}>
                                        ◐ {currencyService.format(s.receivedAmount || 0)}
                                      </span>
                                    ) : (
                                      <span style={{ fontSize: 9, fontWeight: 700, color: '#F59E0B', flexShrink: 0 }}>DUE</span>
                                    )}
                                  </div>
                                  {!isViewOnly && s.isReceived && (
                                    <button
                                      type="button"
                                      onClick={() => handleToggleScheduleReceived(selectedLoan.id, s.index)}
                                      title={`Revert received from ${selectedLoan.borrowerName || 'borrower'}`}
                                      style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2, display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
                                    >
                                      <RotateCcw size={11} />
                                    </button>
                                  )}
                                </div>
                                {!isViewOnly && !s.isReceived && (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', flexWrap: 'nowrap' }}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const rowKey = `${selectedLoan.id}-${s.index}`;
                                        if (partialEditKey === rowKey) {
                                          setPartialEditKey(null);
                                        } else {
                                          setPartialEditKey(rowKey);
                                          setPartialEditAmount(s.receivedAmount ? String(s.receivedAmount) : '');
                                        }
                                      }}
                                      style={{ flex: 1, minWidth: 0, background: 'rgba(56, 189, 248, 0.14)', border: '1px solid rgba(56, 189, 248, 0.35)', color: '#38BDF8', padding: '2px 4px', borderRadius: 5, fontSize: 9, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
                                    >
                                      {s.isPartialReceived ? 'Edit Part' : 'Partial'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleScheduleReceived(selectedLoan.id, s.index)}
                                      style={{ flex: 1, minWidth: 0, background: 'rgba(99, 102, 241, 0.15)', border: '1px solid rgba(99, 102, 241, 0.35)', color: '#6366F1', padding: '2px 4px', borderRadius: 5, fontSize: 9, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
                                    >
                                      {s.isPartialReceived ? 'Full Rcvd' : 'Mark Rcvd'}
                                    </button>
                                    {s.isPartialReceived && (
                                      <button
                                        type="button"
                                        onClick={() => handleClearPartialReceived(selectedLoan.id, s.index)}
                                        title="Clear partial receipt"
                                        style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2, display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
                                      >
                                        <RotateCcw size={11} />
                                      </button>
                                    )}
                                  </div>
                                )}

                                {partialEditKey === `${selectedLoan.id}-${s.index}` && !isViewOnly && (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingTop: 4, borderTop: '1px dashed var(--border-color)' }}>
                                    <input
                                      type="number"
                                      min={1}
                                      max={s.emiAmount}
                                      step="any"
                                      placeholder={`How much? (max ${Math.round(s.emiAmount)})`}
                                      value={partialEditAmount}
                                      onChange={e => setPartialEditAmount(e.target.value)}
                                      style={{
                                        flex: 1,
                                        minWidth: 0,
                                        background: 'var(--bg-secondary)',
                                        border: '1px solid rgba(56, 189, 248, 0.4)',
                                        color: 'var(--text-primary)',
                                        borderRadius: 6,
                                        padding: '4px 8px',
                                        fontSize: 11
                                      }}
                                      autoFocus
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleSavePartialReceived(selectedLoan.id, s.index, s.emiAmount)}
                                      style={{ background: '#0EA5E9', border: 'none', color: '#FFF', borderRadius: 6, padding: '4px 8px', fontSize: 10.5, fontWeight: 700, cursor: 'pointer' }}
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setPartialEditKey(null)}
                                      style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: 11, cursor: 'pointer' }}
                                    >
                                      ✕
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={s.index}
                          data-schedule-anchor={s.isCurrentMonth ? 'single-current' : s.isNextMonth ? 'single-next' : undefined}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            borderRadius: 8,
                            background: s.isCurrentMonth
                              ? 'rgba(99, 102, 241, 0.12)'
                              : 'var(--bg-secondary)',
                            border: s.isCurrentMonth
                              ? '1px solid rgba(99, 102, 241, 0.3)'
                              : '1px solid var(--border-color)',
                            fontSize: 11,
                            gap: 6,
                            padding: '6px 8px',
                            transition: 'outline 0.2s ease, box-shadow 0.2s ease'
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 10.5, fontWeight: 600, color: s.isCurrentMonth ? '#6366F1' : 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              #{s.index} {s.monthStr} {s.isCurrentMonth ? '• (Current)' : ''}
                            </div>
                            <div style={{ fontSize: 8.5, letterSpacing: '-0.02em', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              EMI: {currencyService.format(s.emiAmount)}
                              {' • '}PRI: {currencyService.format(s.principalAmount ?? 0)}
                              {' • '}INT: {currencyService.format(s.interestAmount ?? 0)}
                              {(s.gstAmount ?? 0) > 0 && (
                                <>
                                  {' • '}GST: {currencyService.format(s.gstAmount ?? 0)}
                                </>
                              )}
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                            {s.status === 'paid' ? (
                              <>
                                <span style={{ fontSize: 9, fontWeight: 700, padding: '2px 6px', borderRadius: 999, background: 'rgba(16, 185, 129, 0.15)', color: '#10B981', whiteSpace: 'nowrap' }}>
                                  ✓ PAID
                                </span>
                                {!isViewOnly && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleSchedulePaid(selectedLoan.id, s.index)}
                                    title="Revert to pending"
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      color: 'var(--text-muted)',
                                      cursor: 'pointer',
                                      padding: '2px 4px',
                                      fontSize: 10,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      opacity: 0.7
                                    }}
                                  >
                                    <RotateCcw size={11} />
                                  </button>
                                )}
                              </>
                            ) : s.status === 'pending' ? (
                              <>
                                <span style={{ fontSize: 8.5, fontWeight: 700, padding: '2px 5px', borderRadius: 999, background: 'rgba(245, 158, 11, 0.15)', color: '#F59E0B', whiteSpace: 'nowrap' }}>
                                  DUE
                                </span>
                                {!isViewOnly && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleSchedulePaid(selectedLoan.id, s.index)}
                                      title="Mark as Paid without creating an expense transaction in the ledger"
                                      style={{
                                        background: 'rgba(16, 185, 129, 0.15)',
                                        border: '1px solid rgba(16, 185, 129, 0.35)',
                                        color: '#10B981',
                                        padding: '2px 5px',
                                        borderRadius: 5,
                                        fontSize: 8.5,
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 2,
                                        whiteSpace: 'nowrap'
                                      }}
                                    >
                                      <Check size={9} />
                                      <span>Paid</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPayingLoan(selectedLoan);
                                        setPayEmiAmount(String(s.emiAmount));
                                        const todayStr = getTodayLocalDate();
                                        setPayEmiDate(s.dateStr <= todayStr ? todayStr : s.dateStr);
                                        setRecordTransaction(true);
                                        setIsPayEmiOpen(true);
                                      }}
                                      title="Pay now & record as expense transaction in your ledger"
                                      style={{
                                        background: 'rgba(99, 102, 241, 0.15)',
                                        border: '1px solid rgba(99, 102, 241, 0.35)',
                                        color: '#6366F1',
                                        padding: '2px 5px',
                                        borderRadius: 5,
                                        fontSize: 8.5,
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 2,
                                        whiteSpace: 'nowrap'
                                      }}
                                    >
                                      <DollarSign size={9} />
                                      <span>Pay</span>
                                    </button>
                                  </>
                                )}
                              </>
                            ) : (
                              <>
                                <span style={{ fontSize: 8.5, fontWeight: 600, padding: '2px 5px', borderRadius: 999, background: 'rgba(255, 255, 255, 0.05)', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                                  UPCOMING
                                </span>
                                {!isViewOnly && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleSchedulePaid(selectedLoan.id, s.index)}
                                    title="Prepay & mark as paid without transaction"
                                    style={{
                                      background: 'transparent',
                                      border: '1px solid var(--border-color)',
                                      color: 'var(--text-muted)',
                                      padding: '2px 5px',
                                      borderRadius: 5,
                                      fontSize: 8.5,
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 2,
                                      whiteSpace: 'nowrap'
                                    }}
                                  >
                                    <Check size={9} />
                                    <span>Mark Paid</span>
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                </div>

                {/* Actions in Split View (Single compact row: Pay EMI + Mark Next EMI Paid) */}
                {!isViewOnly && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border-color)', flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ width: '100%', justifyContent: 'center', padding: '8px 8px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', gap: 4 }}
                      onClick={() => {
                        setPayingLoan(selectedLoan);
                        setPayEmiAmount(String(selectedLoanMetrics.emi));
                        setPayEmiDate(getTodayLocalDate());
                        setRecordTransaction(true);
                        setIsPayEmiOpen(true);
                      }}
                    >
                      <DollarSign size={13} />
                      <span>Pay EMI &amp; Record</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPayingLoan(selectedLoan);
                        setPayEmiAmount(String(selectedLoanMetrics.emi));
                        setPayEmiDate(new Date().toISOString().substring(0, 10));
                        setRecordTransaction(false);
                        setIsPayEmiOpen(true);
                      }}
                      style={{
                        width: '100%',
                        padding: '8px 8px',
                        borderRadius: 8,
                        background: 'rgba(16, 185, 129, 0.1)',
                        border: '1px solid rgba(16, 185, 129, 0.3)',
                        color: '#10B981',
                        fontSize: 11,
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 4,
                        whiteSpace: 'nowrap'
                      }}
                      title="Mark Next EMI Paid (No Transaction)"
                    >
                      <CheckCircle2 size={13} />
                      <span>Mark Next Paid</span>
                    </button>
                  </div>
                )}
                </>
              ) : null}
              </div>
        </div>
      </div>

      {/* Actual EMI Payment History Ledger (moved to Transactions tab) */}
      <div className="summary-card" style={{ display: 'none', padding: 24, borderRadius: 16, marginBottom: 30 }}>
        {/* Table Header Controls */}
        <div className="loans-ledger-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
              Actual Loan EMI Repayments Ledger ({filteredEmiTransactions.length})
            </h3>
            <span className="hide-on-mobile" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Search, filter, and track loan repayments, EMI auto-debits & principal payoffs
            </span>
          </div>

          <div className="loans-ledger-top-actions hide-on-mobile" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {/* Desktop Segmented Control */}
            <div className="segmented-control loans-ledger-segmented" style={{ display: 'inline-flex', background: 'var(--bg-secondary)', padding: 3, borderRadius: 10, border: '1px solid var(--border-color)' }}>
              <button
                type="button"
                onClick={() => setEmiFilterType('all')}
                style={{
                  padding: '5px 12px',
                  borderRadius: 7,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: emiFilterType === 'all' ? 700 : 500,
                  background: emiFilterType === 'all' ? 'var(--accent-indigo)' : 'transparent',
                  color: emiFilterType === 'all' ? '#FFF' : 'var(--text-secondary)',
                  cursor: 'pointer'
                }}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setEmiFilterType('paid')}
                style={{
                  padding: '5px 12px',
                  borderRadius: 7,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: emiFilterType === 'paid' ? 700 : 500,
                  background: emiFilterType === 'paid' ? 'var(--accent-indigo)' : 'transparent',
                  color: emiFilterType === 'paid' ? '#FFF' : 'var(--text-secondary)',
                  cursor: 'pointer'
                }}
              >
                Paid
              </button>
              <button
                type="button"
                onClick={() => setEmiFilterType('recent')}
                style={{
                  padding: '5px 12px',
                  borderRadius: 7,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: emiFilterType === 'recent' ? 700 : 500,
                  background: emiFilterType === 'recent' ? 'var(--accent-indigo)' : 'transparent',
                  color: emiFilterType === 'recent' ? '#FFF' : 'var(--text-secondary)',
                  cursor: 'pointer'
                }}
              >
                Last 30 Days
              </button>
            </div>

            {/* Record EMI Payment Button (full text on desktop) */}
            {!isViewOnly && (
              <button
                type="button"
                className="btn-primary loans-ledger-record-btn"
                style={{
                  minWidth: 32,
                  height: 32,
                  padding: '0 12px',
                  fontSize: 12,
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  borderRadius: 8,
                  cursor: 'pointer'
                }}
                onClick={() => {
                  if (loans.length === 0) {
                    setBannerMsg({ type: 'error', text: 'Please add a loan first before recording EMI repayments.' });
                    setTimeout(() => setBannerMsg(null), 3500);
                    setIsAddLoanOpen(true);
                    return;
                  }
                  setPayingLoan(loans[0]);
                  setPayEmiAmount(String(calculateLoanEMIs(loans[0]).emi));
                  setIsPayEmiOpen(true);
                }}
                title="Record EMI payment"
                aria-label="Record EMI payment"
              >
                <Plus size={16} />
                <span>Record EMI</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Ledger Controls Row: Left = Segmented [All | Paid | Last 30 Days], Right = Filter & + Buttons */}
        <div className="hide-on-desktop" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginBottom: 12, gap: 8 }}>
          {/* Left: Segmented control */}
          <div className="segmented-control loans-ledger-segmented" style={{ display: 'inline-flex', background: 'var(--bg-secondary)', padding: 3, borderRadius: 10, border: '1px solid var(--border-color)' }}>
            <button
              type="button"
              onClick={() => setEmiFilterType('all')}
              style={{
                padding: '5px 10px',
                borderRadius: 7,
                border: 'none',
                fontSize: 11,
                fontWeight: emiFilterType === 'all' ? 700 : 500,
                background: emiFilterType === 'all' ? 'var(--accent-indigo)' : 'transparent',
                color: emiFilterType === 'all' ? '#FFF' : 'var(--text-secondary)',
                cursor: 'pointer'
              }}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setEmiFilterType('paid')}
              style={{
                padding: '5px 10px',
                borderRadius: 7,
                border: 'none',
                fontSize: 11,
                fontWeight: emiFilterType === 'paid' ? 700 : 500,
                background: emiFilterType === 'paid' ? 'var(--accent-indigo)' : 'transparent',
                color: emiFilterType === 'paid' ? '#FFF' : 'var(--text-secondary)',
                cursor: 'pointer'
              }}
            >
              Paid
            </button>
            <button
              type="button"
              onClick={() => setEmiFilterType('recent')}
              style={{
                padding: '5px 10px',
                borderRadius: 7,
                border: 'none',
                fontSize: 11,
                fontWeight: emiFilterType === 'recent' ? 700 : 500,
                background: emiFilterType === 'recent' ? 'var(--accent-indigo)' : 'transparent',
                color: emiFilterType === 'recent' ? '#FFF' : 'var(--text-secondary)',
                cursor: 'pointer'
              }}
            >
              Last 30 Days
            </button>
          </div>

          {/* Right: Filter & + Icon Buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setIsMobileFilterOpen(true)}
              title="Filter EMI Repayments"
              aria-label="Filter EMI Repayments"
              style={{
                width: 32,
                height: 32,
                minWidth: 32,
                padding: 0,
                borderRadius: 8,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                position: 'relative'
              }}
            >
              <Filter size={15} />
              {hasActiveEmiFilters && (
                <span
                  style={{
                    position: 'absolute',
                    top: 4,
                    right: 4,
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: '#6366F1'
                  }}
                />
              )}
            </button>

            {!isViewOnly && (
              <button
                type="button"
                className="btn-primary"
                style={{
                  width: 32,
                  height: 32,
                  minWidth: 32,
                  padding: 0,
                  fontSize: 12,
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 8,
                  cursor: 'pointer'
                }}
                onClick={() => {
                  if (loans.length === 0) {
                    setBannerMsg({ type: 'error', text: 'Please add a loan first before recording EMI repayments.' });
                    setTimeout(() => setBannerMsg(null), 3500);
                    setIsAddLoanOpen(true);
                    return;
                  }
                  setPayingLoan(loans[0]);
                  setPayEmiAmount(String(calculateLoanEMIs(loans[0]).emi));
                  setIsPayEmiOpen(true);
                }}
                title="Record EMI payment"
                aria-label="Record EMI payment"
              >
                <Plus size={16} />
              </button>
            )}
          </div>
        </div>

        {/* Search Box & Record EMI Payment Button for Desktop */}
        <div className="loans-search-record-row hide-on-mobile" style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%', marginBottom: 12 }}>
          {/* Left: Search Box (75% width) */}
          <div
            className="loans-ledger-search"
            style={{
              flex: '3 1 75%',
              width: '75%',
              display: 'flex',
              alignItems: 'center',
              background: 'var(--bg-input)',
              border: '1px solid var(--border-color)',
              borderRadius: 10,
              padding: '8px 12px',
              gap: 8,
              minWidth: 0,
              boxSizing: 'border-box'
            }}
          >
            <Search size={15} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
            <input
              type="text"
              placeholder="Search loan repayments..."
              value={emiSearchQuery}
              onChange={e => setEmiSearchQuery(e.target.value)}
              style={{
                border: 'none',
                background: 'transparent',
                outline: 'none',
                color: 'var(--text-primary)',
                width: '100%',
                fontSize: 12
              }}
            />
            {emiSearchQuery && (
              <button
                type="button"
                onClick={() => setEmiSearchQuery('')}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 2 }}
                title="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Right: Record EMI Payment Button (25% width) */}
          {!isViewOnly && (
            <button
              type="button"
              className="btn-primary loans-ledger-record-btn"
              style={{
                flex: '1 1 25%',
                width: '25%',
                padding: '8px 10px',
                fontSize: 12,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                minWidth: 0,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                boxSizing: 'border-box'
              }}
              onClick={() => {
                if (loans.length === 0) {
                  setBannerMsg({ type: 'error', text: 'Please add a loan first before recording EMI repayments.' });
                  setTimeout(() => setBannerMsg(null), 3500);
                  setIsAddLoanOpen(true);
                  return;
                }
                setPayingLoan(loans[0]);
                setPayEmiAmount(String(calculateLoanEMIs(loans[0]).emi));
                setIsPayEmiOpen(true);
              }}
            >
              <Plus size={14} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Record EMI</span>
            </button>
          )}
        </div>

        {/* Filter Toolbar (Dropdowns & Popovers) - Desktop */}
        <div className="loans-ledger-toolbar hide-on-mobile" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>

          <div className="loans-ledger-filter-row">
            {/* Loan Filter Dropdown */}
            <div className="loans-ledger-select-wrapper" style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <Filter size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
              <select
                value={emiSelectedLoanFilter}
                onChange={e => setEmiSelectedLoanFilter(e.target.value)}
                style={{
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                  padding: '8px 12px',
                  borderRadius: 10,
                  fontSize: 12,
                  outline: 'none',
                  cursor: 'pointer',
                  width: '100%'
                }}
              >
                <option value="all">All Loans & Accounts</option>
                {loans.map(l => (
                  <option key={l.id} value={l.id}>{l.name} ({l.lender})</option>
                ))}
              </select>
            </div>

            {/* Payment Mode Filter Dropdown */}
            <div className="loans-ledger-select-wrapper" style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <select
                value={emiPaymentModeFilter}
                onChange={e => setEmiPaymentModeFilter(e.target.value)}
                style={{
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                  padding: '8px 12px',
                  borderRadius: 10,
                  fontSize: 12,
                  outline: 'none',
                  cursor: 'pointer',
                  width: '100%'
                }}
              >
                <option value="all">All Payment Modes</option>
                <option value="bank_transfer">Bank Auto-Debit</option>
                <option value="upi">UPI</option>
                <option value="netbanking">Net Banking</option>
                <option value="debit">Debit Card</option>
              </select>
            </div>
          </div>

          {/* Date & Amount Filter Popovers in 2-Column Row on Mobile */}
          <div className="loans-ledger-popover-row">
            {/* Date Filter Popover */}
            <div style={{ position: 'relative', flexShrink: 0 }} ref={emiDateRef}>
            <button
              type="button"
              onClick={() => {
                setShowEmiDatePopover(open => !open);
                setShowEmiAmountPopover(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                background: emiFromDate || emiToDate ? 'rgba(99, 102, 241, 0.15)' : 'var(--bg-input)',
                border: emiFromDate || emiToDate ? '1px solid var(--accent-indigo)' : '1px solid var(--border-color)',
                color: emiFromDate || emiToDate ? 'var(--accent-indigo)' : 'var(--text-primary)',
                padding: '8px 12px',
                borderRadius: 10,
                fontSize: 12,
                fontWeight: emiFromDate || emiToDate ? 600 : 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              <Calendar size={14} />
              <span>{getEmiDateLabel()}</span>
              {(emiFromDate || emiToDate) && (
                <span
                  onClick={e => {
                    e.stopPropagation();
                    setEmiFromDate('');
                    setEmiToDate('');
                  }}
                  style={{ display: 'flex', alignItems: 'center', marginLeft: 2 }}
                >
                  <X size={12} />
                </span>
              )}
            </button>

            {showEmiDatePopover && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 6px)',
                  left: 0,
                  width: 300,
                  background: 'var(--bg-card, #0d1527)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: 12,
                  padding: 14,
                  boxShadow: '0 16px 36px rgba(0, 0, 0, 0.65)',
                  zIndex: 100,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>
                  QUICK DATE PRESETS
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {[
                    { key: 'all', label: 'All Time' },
                    { key: 'this_month', label: 'This Month' },
                    { key: 'last_month', label: 'Last Month' },
                    { key: 'last_30', label: 'Last 30 Days' },
                    { key: 'this_year', label: 'This Year' }
                  ].map(p => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyEmiDatePreset(p.key as any)}
                      style={{
                        padding: '4px 8px',
                        borderRadius: 6,
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-secondary)',
                        color: 'var(--text-primary)',
                        fontSize: 11,
                        cursor: 'pointer'
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div style={{ height: 1, background: 'var(--border-color)', margin: '2px 0' }} />

                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>
                  CUSTOM RANGE
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', width: 34 }}>From:</span>
                    <input
                      type="date"
                      value={emiFromDate}
                      onChange={e => setEmiFromDate(e.target.value)}
                      className="modal-input"
                      style={{ flex: 1, padding: '5px 8px', fontSize: 11 }}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', width: 34 }}>To:</span>
                    <input
                      type="date"
                      value={emiToDate}
                      onChange={e => setEmiToDate(e.target.value)}
                      className="modal-input"
                      style={{ flex: 1, padding: '5px 8px', fontSize: 11 }}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={() => { setEmiFromDate(''); setEmiToDate(''); }}
                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: 11, cursor: 'pointer' }}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEmiDatePopover(false)}
                    style={{ background: 'var(--accent-indigo)', color: '#fff', border: 'none', borderRadius: 6, padding: '4px 10px', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Amount Filter Popover */}
          <div style={{ position: 'relative', flexShrink: 0 }} ref={emiAmountRef}>
            <button
              type="button"
              onClick={() => {
                setShowEmiAmountPopover(open => !open);
                setShowEmiDatePopover(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                background: emiMinAmount || emiMaxAmount ? 'rgba(99, 102, 241, 0.15)' : 'var(--bg-input)',
                border: emiMinAmount || emiMaxAmount ? '1px solid var(--accent-indigo)' : '1px solid var(--border-color)',
                color: emiMinAmount || emiMaxAmount ? 'var(--accent-indigo)' : 'var(--text-primary)',
                padding: '8px 12px',
                borderRadius: 10,
                fontSize: 12,
                fontWeight: emiMinAmount || emiMaxAmount ? 600 : 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              <SlidersHorizontal size={14} />
              <span>{getEmiAmountLabel()}</span>
              {(emiMinAmount || emiMaxAmount) && (
                <span
                  onClick={e => {
                    e.stopPropagation();
                    setEmiMinAmount('');
                    setEmiMaxAmount('');
                  }}
                  style={{ display: 'flex', alignItems: 'center', marginLeft: 2 }}
                >
                  <X size={12} />
                </span>
              )}
            </button>

            {showEmiAmountPopover && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 6px)',
                  left: 0,
                  width: 300,
                  background: 'var(--bg-card, #0d1527)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: 12,
                  padding: 14,
                  boxShadow: '0 16px 36px rgba(0, 0, 0, 0.65)',
                  zIndex: 100,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>
                  AMOUNT PRESETS
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {[
                    { key: 'all', label: 'All' },
                    { key: 'under_10k', label: `< 10k` },
                    { key: '10k_30k', label: `10k - 30k` },
                    { key: 'above_30k', label: `> 30k` }
                  ].map(p => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyEmiAmountPreset(p.key as any)}
                      style={{
                        padding: '4px 8px',
                        borderRadius: 6,
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-secondary)',
                        color: 'var(--text-primary)',
                        fontSize: 11,
                        cursor: 'pointer'
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div style={{ height: 1, background: 'var(--border-color)', margin: '2px 0' }} />

                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>
                  CUSTOM RANGE ({currencyService.getActiveCurrencyConfig().symbol})
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="number"
                    placeholder="Min"
                    value={emiMinAmount}
                    onChange={e => setEmiMinAmount(e.target.value)}
                    className="modal-input"
                    style={{ flex: 1, padding: '5px 8px', fontSize: 11 }}
                  />
                  <span style={{ color: 'var(--text-muted)' }}>—</span>
                  <input
                    type="number"
                    placeholder="Max"
                    value={emiMaxAmount}
                    onChange={e => setEmiMaxAmount(e.target.value)}
                    className="modal-input"
                    style={{ flex: 1, padding: '5px 8px', fontSize: 11 }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={() => { setEmiMinAmount(''); setEmiMaxAmount(''); }}
                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: 11, cursor: 'pointer' }}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEmiAmountPopover(false)}
                    style={{ background: 'var(--accent-indigo)', color: '#fff', border: 'none', borderRadius: 6, padding: '4px 10px', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
          </div>

          {/* Reset Filters Button */}
          {hasActiveEmiFilters && (
            <button
              type="button"
              onClick={handleResetEmiFilters}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.25)',
                color: '#EF4444',
                padding: '8px 12px',
                borderRadius: 10,
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer'
              }}
              title="Reset all search & filter controls"
            >
              <RotateCcw size={13} />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* Repayments Table with Min/Max Height (Bounded limit, no overflow) */}
        {loading && filteredEmiTransactions.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '60px 0', minHeight: 280, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
            Loading EMI repayment history from database...
          </div>
        ) : filteredEmiTransactions.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '48px 20px', minHeight: 280, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', border: '1px dashed var(--border-color)', borderRadius: 12, background: 'var(--bg-secondary)' }}>
            <div style={{ width: 48, height: 48, borderRadius: 12, background: 'rgba(99, 102, 241, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px', color: '#6366F1' }}>
              <Landmark size={24} />
            </div>
            <h4 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 6px' }}>
              No Loan Repayments Found
            </h4>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 16px', maxWidth: 450 }}>
              {hasActiveEmiFilters
                ? 'No transactions match your active search and filter criteria. Try resetting filters.'
                : 'Transactions recorded under Debt Repayment or Loan EMI will automatically display here.'}
            </p>
            {hasActiveEmiFilters ? (
              <button
                type="button"
                className="btn-primary"
                onClick={handleResetEmiFilters}
                style={{ padding: '6px 14px', fontSize: 12 }}
              >
                <span>Clear All Filters</span>
              </button>
            ) : !isViewOnly && (
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  if (loans.length > 0) {
                    setPayingLoan(loans[0]);
                    setPayEmiAmount(String(calculateLoanEMIs(loans[0]).emi));
                    setIsPayEmiOpen(true);
                  }
                }}
                style={{ padding: '6px 14px', fontSize: 12 }}
              >
                <Plus size={14} />
                <span>Record First EMI Payment</span>
              </button>
            )}
          </div>
        ) : (
          <div>
            {/* Scrollable table container with strict minHeight & maxHeight (Prevents infinite expansion) */}
            <div style={{ overflowX: 'auto', minHeight: 280, maxHeight: 460, overflowY: 'auto' }}>
              <table className="loans-ledger-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 12 }}>
                <thead className="sticky-table-header">
                  <tr>
                    <th style={{ padding: '9px 12px', textAlign: 'center' }}>Date</th>
                    <th style={{ padding: '9px 12px', textAlign: 'center' }}>Description</th>
                    <th style={{ padding: '9px 12px', textAlign: 'center' }}>Category</th>
                    <th style={{ padding: '9px 12px', textAlign: 'center' }}>Payment Mode</th>
                    <th style={{ padding: '9px 12px', textAlign: 'center' }}>Amount Paid</th>
                    <th style={{ padding: '9px 12px', textAlign: 'center' }}>Status</th>
                    <th style={{ padding: '9px 12px', textAlign: 'center' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedEmiTransactions.map(tx => (
                    <tr
                      key={tx.id}
                      style={{ borderBottom: '1px solid var(--border-color)', transition: 'background 0.15s' }}
                      onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-secondary)')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    >
                      <td style={{ padding: '12px 14px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                        {tx.date}
                      </td>
                      <td style={{ padding: '12px 14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span>{tx.description || tx.details || 'Loan EMI Repayment'}</span>
                        </div>
                      </td>
                      <td style={{ padding: '12px 14px', color: 'var(--text-secondary)' }}>
                        {tx.subcategory || tx.category || 'Debt Repayment'}
                      </td>
                      <td style={{ padding: '12px 14px' }}>
                        <span style={{ padding: '2px 8px', borderRadius: 6, background: 'rgba(99, 102, 241, 0.12)', color: 'var(--accent-indigo)', fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>
                          {tx.paymentMode || 'BANK AUTO-DEBIT'}
                        </span>
                      </td>
                      <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 700, color: '#10B981', whiteSpace: 'nowrap' }}>
                        {currencyService.format(Number(tx.amount) || 0)}
                      </td>
                      <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#10B981', fontSize: 12, fontWeight: 600 }}>
                          <CheckCircle size={14} /> Paid
                        </span>
                      </td>
                      <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                        {!isViewOnly ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteTransaction(tx.id)}
                            title="Delete repayment record"
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: 'var(--text-muted)',
                              cursor: 'pointer',
                              padding: 4,
                              borderRadius: 6,
                              transition: 'color 0.15s'
                            }}
                            onMouseEnter={e => (e.currentTarget.style.color = '#EF4444')}
                            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
                          >
                            <Trash2 size={15} />
                          </button>
                        ) : (
                          <span style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>View only</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls (Exact Budget & Transactions style) */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
                marginTop: 16,
                paddingTop: 14,
                borderTop: '1px solid var(--border-color)',
                fontSize: 12,
                color: 'var(--text-secondary)'
              }}
            >
              {/* Range Info */}
              <div>
                Showing{' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  {(safeEmiCurrentPage - 1) * emiPageSize + 1}
                </strong>{' '}
                to{' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  {Math.min(safeEmiCurrentPage * emiPageSize, filteredEmiTransactions.length)}
                </strong>{' '}
                of{' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  {filteredEmiTransactions.length}
                </strong>{' '}
                repayments
              </div>

              {/* Rows Per Page & Page Navigation */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>Rows:</span>
                  <select
                    value={emiPageSize}
                    onChange={e => {
                      setEmiPageSize(Number(e.target.value));
                      setEmiCurrentPage(1);
                    }}
                    style={{
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      padding: '4px 8px',
                      borderRadius: 6,
                      fontSize: 12,
                      cursor: 'pointer'
                    }}
                  >
                    <option value={5}>5</option>
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                  </select>
                </div>

                {/* Page Navigation Buttons */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    onClick={() => setEmiCurrentPage(p => Math.max(1, p - 1))}
                    disabled={safeEmiCurrentPage === 1}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color)',
                      background: safeEmiCurrentPage === 1 ? 'transparent' : 'var(--bg-secondary)',
                      color: safeEmiCurrentPage === 1 ? 'var(--text-muted)' : 'var(--text-primary)',
                      cursor: safeEmiCurrentPage === 1 ? 'not-allowed' : 'pointer',
                      fontSize: 12,
                      fontWeight: 600
                    }}
                  >
                    Prev
                  </button>

                  {Array.from({ length: emiTotalPages }, (_, i) => i + 1)
                    .filter(page => page === 1 || page === emiTotalPages || Math.abs(page - safeEmiCurrentPage) <= 1)
                    .map((page, idx, arr) => {
                      const prev = arr[idx - 1];
                      const showEllipsis = prev && page - prev > 1;

                      return (
                        <React.Fragment key={page}>
                          {showEllipsis && <span style={{ padding: '0 4px', color: 'var(--text-muted)' }}>...</span>}
                          <button
                            type="button"
                            onClick={() => setEmiCurrentPage(page)}
                            style={{
                              width: 30,
                              height: 30,
                              borderRadius: 6,
                              border: '1px solid',
                              borderColor: page === safeEmiCurrentPage ? 'var(--accent-indigo)' : 'var(--border-color)',
                              background: page === safeEmiCurrentPage ? 'var(--accent-indigo)' : 'var(--bg-secondary)',
                              color: page === safeEmiCurrentPage ? '#FFF' : 'var(--text-primary)',
                              fontWeight: page === safeEmiCurrentPage ? 700 : 500,
                              fontSize: 12,
                              cursor: 'pointer'
                            }}
                          >
                            {page}
                          </button>
                        </React.Fragment>
                      );
                    })}

                  <button
                    type="button"
                    onClick={() => setEmiCurrentPage(p => Math.min(emiTotalPages, p + 1))}
                    disabled={safeEmiCurrentPage === emiTotalPages}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color)',
                      background: safeEmiCurrentPage === emiTotalPages ? 'transparent' : 'var(--bg-secondary)',
                      color: safeEmiCurrentPage === emiTotalPages ? 'var(--text-muted)' : 'var(--text-primary)',
                      cursor: safeEmiCurrentPage === emiTotalPages ? 'not-allowed' : 'pointer',
                      fontSize: 12,
                      fontWeight: 600
                    }}
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Full-Width Loan Details Summary Table at bottom */}
      <LoanDurationTimeline loans={loans} section="details" />

      {/* Modal: Add New Loan (Requirements 2 & 8: Name, Loan Number, Lender, Due Day, Principal, EMI, Remaining, Start Date, End Date, Description, Net Worth) */}
      {isAddLoanOpen && (
        <div className="modal-overlay">
          <div className="modal-container" style={{ width: '100%', maxWidth: 560, maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: 14, marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 36, height: 36, borderRadius: 8, background: 'rgba(139, 92, 246, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8B5CF6' }}>
                  <Plus size={18} />
                </div>
                <div>
                  <h3 className="modal-title" style={{ margin: 0, fontSize: 17 }}>Add New Loan / Account</h3>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Configure loan details, monthly due date & commitments</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddLoanOpen(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 18 }}
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={handleAddLoanSubmit}
              noValidate={
                loanRepaymentSource === 'credit_card' &&
                loanPdfBatch.filter(p => p.analysis && !p.needsPassword && (!p.error || p.analysis.rows.length > 0 || (p.analysis.principal ?? 0) > 0)).length >= 1
              }
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              {/* Repayment Method at Top for Straight Credit Card / PDF Flow */}
              <div style={{ padding: '12px 14px', background: 'rgba(99, 102, 241, 0.06)', borderRadius: 10, border: '1px solid var(--border-color)' }}>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>
                  REPAYMENT METHOD (HOW THIS LOAN IS BILLED / PAID)
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, marginBottom: loanRepaymentSource === 'credit_card' ? 10 : 0 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer', fontWeight: 600, whiteSpace: 'nowrap' }}>
                    <input
                      type="radio"
                      name="loanRepaymentSource"
                      value="bank"
                      checked={loanRepaymentSource === 'bank'}
                      onChange={() => setLoanRepaymentSource('bank')}
                      style={{ width: 'auto', margin: 0, flexShrink: 0 }}
                    />
                    <span style={{ whiteSpace: 'nowrap' }}>🏦 Direct Bank Account</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer', fontWeight: 600, whiteSpace: 'nowrap' }}>
                    <input
                      type="radio"
                      name="loanRepaymentSource"
                      value="credit_card"
                      checked={loanRepaymentSource === 'credit_card'}
                      onChange={() => setLoanRepaymentSource('credit_card')}
                      style={{ width: 'auto', margin: 0, flexShrink: 0 }}
                    />
                    <span style={{ whiteSpace: 'nowrap' }}>💳 Credit Card EMI</span>
                  </label>
                </div>

                {loanRepaymentSource === 'credit_card' && (
                  <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                        SELECT LINKED CREDIT CARD *
                      </label>
                      <select
                        value={loanLinkedCardId}
                        onChange={e => {
                          const cid = e.target.value;
                          setLoanLinkedCardId(cid);
                          const cardObj = userCards.find(c => c.id === cid);
                          if (cardObj) {
                            setLoanLender(`${cardObj.name} (EMI)`);
                          }
                        }}
                        className="modal-select"
                        required
                      >
                        <option value="">-- Choose Credit Card --</option>
                        {userCards.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.bank} •••• {c.last4})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                        CREDIT CARD LOAN CATEGORY *
                      </label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        <label
                          style={{
                            display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer',
                            padding: '8px 10px', borderRadius: 8,
                            background: loanCreditCardType === 'transaction_emi' ? 'rgba(99, 102, 241, 0.14)' : 'var(--bg-surface)',
                            border: loanCreditCardType === 'transaction_emi' ? '1px solid #6366F1' : '1px solid var(--border-color)'
                          }}
                        >
                          <input
                            type="radio"
                            name="loanCreditCardType"
                            checked={loanCreditCardType === 'transaction_emi'}
                            onChange={() => setLoanCreditCardType('transaction_emi')}
                            style={{ width: 'auto', margin: 0, flexShrink: 0 }}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                              Transaction EMI
                            </div>
                            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              Blocks limit by principal
                            </div>
                          </div>
                        </label>
                        <label
                          style={{
                            display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer',
                            padding: '8px 10px', borderRadius: 8,
                            background: loanCreditCardType === 'instant' ? 'rgba(99, 102, 241, 0.14)' : 'var(--bg-surface)',
                            border: loanCreditCardType === 'instant' ? '1px solid #6366F1' : '1px solid var(--border-color)'
                          }}
                        >
                          <input
                            type="radio"
                            name="loanCreditCardType"
                            checked={loanCreditCardType === 'instant'}
                            onChange={() => setLoanCreditCardType('instant')}
                            style={{ width: 'auto', margin: 0, flexShrink: 0 }}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                              Instant Loan
                            </div>
                            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              Keeps card limit untouched
                            </div>
                          </div>
                        </label>
                      </div>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                        GST % ON INTEREST (DEFAULT 18%)
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        max="100"
                        placeholder="18"
                        value={loanGstPercent}
                        onChange={e => setLoanGstPercent(e.target.value)}
                        className="modal-input"
                        style={{ fontSize: 12, padding: '6px 10px' }}
                      />
                    </div>

                    <span style={{ fontSize: 11, color: '#10B981', display: 'block' }}>
                      {loanCreditCardType === 'instant'
                        ? '✓ Instant Loan: Card available limit remains untouched. Monthly EMI automatically bills to the card on the due date.'
                        : '✓ Transaction EMI: Available limit reduces by unpaid principal and tops up strictly by the Principal portion as each EMI/bill is paid.'}
                    </span>
                  </div>
                )}

                    <div style={{ marginTop: 10, padding: '12px', borderRadius: 8, background: 'var(--bg-surface)', border: '1px dashed rgba(99, 102, 241, 0.5)' }}>
                        <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
                          UPLOAD LOAN / EMI SCHEDULE PDF(s) — AUTO-FILLS ALL DETAILS (1 FILE = 1 LOAN CARD)
                        </label>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
                          <input
                            type="password"
                            name="pdf-common-unlock-key"
                            autoComplete="new-password"
                            placeholder="Common PDF password for all files (optional)..."
                            value={loanBatchCommonPassword}
                            onChange={e => setLoanBatchCommonPassword(e.target.value)}
                            className="modal-input"
                            style={{ flex: 1, fontSize: 11.5, padding: '6px 10px' }}
                          />
                          {loanPdfBatch.length > 0 && (
                            <button
                              type="button"
                              onClick={async () => {
                                const pwd = loanBatchCommonPassword;
                                const snapshot = loanPdfBatch.map(p => ({ ...p, password: pwd || p.password }));
                                setLoanPdfBatch(snapshot);
                                for (const item of snapshot) {
                                  await analyzeBatchPdfItem(item.id, item.file, pwd || item.password);
                                }
                              }}
                              style={{
                                padding: '6px 10px',
                                borderRadius: 8,
                                border: 'none',
                                background: '#6366F1',
                                color: '#FFF',
                                fontWeight: 700,
                                fontSize: 11.5,
                                cursor: 'pointer',
                                whiteSpace: 'nowrap'
                              }}
                            >
                              Unlock All
                            </button>
                          )}
                        </div>
                        <input
                          type="file"
                          accept=".pdf,application/pdf"
                          multiple
                          onChange={async e => {
                            const files = Array.from(e.target.files || []);
                            if (files.length === 0) return;
                            const commonPwd = loanBatchCommonPassword;
                            const newItems = files.map((file, idx) => ({
                              id: `pdf-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
                              file,
                              password: commonPwd,
                              parsing: true,
                              needsPassword: false,
                              error: ''
                            }));
                            setLoanPdfBatch(prev => [...prev, ...newItems]);
                            e.target.value = '';
                            for (const item of newItems) {
                              await analyzeBatchPdfItem(item.id, item.file, commonPwd);
                            }
                          }}
                          style={{ fontSize: 12, color: 'var(--text-primary)', width: '100%' }}
                        />

                        {loanPdfBatch.length > 0 && (
                          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                            {loanPdfBatch.map((item, idx) => {
                              const isReady = Boolean(item.analysis && !item.needsPassword && (!item.error || item.analysis.rows.length > 0 || (item.analysis.principal ?? 0) > 0));
                              return (
                                <div
                                  key={item.id}
                                  style={{
                                    padding: '10px',
                                    borderRadius: 8,
                                    background: 'rgba(255, 255, 255, 0.03)',
                                    border: item.needsPassword
                                      ? '1px solid rgba(245, 158, 11, 0.5)'
                                      : isReady
                                      ? '1px solid rgba(16, 185, 129, 0.45)'
                                      : '1px solid var(--border-color)'
                                  }}
                                >
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      #{idx + 1} 📄 {item.file.name}
                                    </span>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                                      <span
                                        style={{
                                          fontSize: 10.5,
                                          fontWeight: 700,
                                          padding: '2px 7px',
                                          borderRadius: 999,
                                          background: item.parsing
                                            ? 'rgba(99, 102, 241, 0.16)'
                                            : item.needsPassword
                                            ? 'rgba(245, 158, 11, 0.18)'
                                            : isReady
                                            ? 'rgba(16, 185, 129, 0.16)'
                                            : 'rgba(239, 68, 68, 0.16)',
                                          color: item.parsing
                                            ? '#818CF8'
                                            : item.needsPassword
                                            ? '#F59E0B'
                                            : isReady
                                            ? '#10B981'
                                            : '#EF4444'
                                        }}
                                      >
                                        {item.parsing
                                          ? 'Reading...'
                                          : item.needsPassword
                                          ? '🔒 Password Needed'
                                          : isReady
                                          ? '✓ Ready'
                                          : 'Error'}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setLoanPdfBatch(prev => prev.filter(p => p.id !== item.id))}
                                        title="Remove file"
                                        style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 13, padding: '0 4px' }}
                                      >
                                        ✕
                                      </button>
                                    </div>
                                  </div>

                                  {/* Always-visible per-file password field + Unlock/Read button */}
                                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                    <input
                                      type="password"
                                      name={`pdf-item-unlock-${item.id}`}
                                      autoComplete="new-password"
                                      placeholder="PDF password (if protected)..."
                                      value={item.password}
                                      onChange={e => {
                                        const val = e.target.value;
                                        setLoanPdfBatch(prev => prev.map(p => (p.id === item.id ? { ...p, password: val } : p)));
                                      }}
                                      className="modal-input"
                                      style={{ flex: 1, fontSize: 11.5, padding: '6px 10px' }}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => analyzeBatchPdfItem(item.id, item.file, item.password)}
                                      disabled={item.parsing}
                                      style={{
                                        padding: '6px 10px',
                                        borderRadius: 8,
                                        border: 'none',
                                        background: '#6366F1',
                                        color: '#FFF',
                                        fontWeight: 700,
                                        fontSize: 11.5,
                                        cursor: item.parsing ? 'not-allowed' : 'pointer',
                                        whiteSpace: 'nowrap',
                                        opacity: item.parsing ? 0.65 : 1
                                      }}
                                    >
                                      {item.parsing ? 'Reading...' : item.needsPassword ? 'Unlock & Read' : 'Read PDF'}
                                    </button>
                                  </div>

                                  {item.error && (
                                    <div style={{ fontSize: 11, color: item.needsPassword ? '#F59E0B' : '#EF4444', marginTop: 5, fontWeight: 600 }}>
                                      {item.error}
                                    </div>
                                  )}

                                  {isReady && item.analysis && (
                                    <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px dashed var(--border-color)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                                      <div style={{ fontSize: 11, color: '#10B981', fontWeight: 700 }}>
                                        ✓ Analyzed ({item.tenureMonths || item.analysis.rows.length || item.analysis.tenureMonths || 0} months) — Edit fields below if needed:
                                      </div>

                                      <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 6 }}>
                                        <div>
                                          <label style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>LOAN / ACCOUNT NAME</label>
                                          <input
                                            type="text"
                                            autoComplete="off"
                                            value={item.name || ''}
                                            onChange={e => setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, name: e.target.value } : p))}
                                            className="modal-input"
                                            style={{ fontSize: 11.5, padding: '5px 8px' }}
                                          />
                                        </div>
                                        <div>
                                          <label style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>LOAN / REF NUMBER</label>
                                          <input
                                            type="text"
                                            autoComplete="off"
                                            value={item.loanNumber || ''}
                                            onChange={e => setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, loanNumber: e.target.value } : p))}
                                            className="modal-input"
                                            style={{ fontSize: 11.5, padding: '5px 8px', fontFamily: 'monospace' }}
                                          />
                                        </div>
                                      </div>

                                      <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 6 }}>
                                        <div>
                                          <label style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>LENDER / BANK</label>
                                          <input
                                            type="text"
                                            value={item.lender || ''}
                                            onChange={e => setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, lender: e.target.value } : p))}
                                            className="modal-input"
                                            style={{ fontSize: 11.5, padding: '5px 8px' }}
                                          />
                                        </div>
                                        <div>
                                          <label style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>DUE DATE (1-31)</label>
                                          <select
                                            value={item.dueDay || 5}
                                            onChange={e => setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, dueDay: Number(e.target.value) } : p))}
                                            className="modal-select"
                                            style={{ fontSize: 11.5, padding: '5px 8px' }}
                                          >
                                            {Array.from({ length: 31 }, (_, dIdx) => dIdx + 1).map(day => (
                                              <option key={day} value={day}>{day}th</option>
                                            ))}
                                          </select>
                                        </div>
                                      </div>

                                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                                        <div>
                                          <label style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>LOAN AMOUNT</label>
                                          <input
                                            type="number"
                                            value={item.principal || ''}
                                            onChange={e => setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, principal: e.target.value } : p))}
                                            className="modal-input"
                                            style={{ fontSize: 11.5, padding: '5px 8px' }}
                                          />
                                        </div>
                                        <div>
                                          <label style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>EMI AMOUNT</label>
                                          <input
                                            type="number"
                                            value={item.emi || ''}
                                            onChange={e => setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, emi: e.target.value } : p))}
                                            className="modal-input"
                                            style={{ fontSize: 11.5, padding: '5px 8px' }}
                                          />
                                        </div>
                                        <div>
                                          <label style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>REMAINING (P+I)</label>
                                          <input
                                            type="number"
                                            value={item.remaining || ''}
                                            onChange={e => setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, remaining: e.target.value } : p))}
                                            className="modal-input"
                                            style={{ fontSize: 11.5, padding: '5px 8px' }}
                                          />
                                        </div>
                                      </div>

                                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                                        <div>
                                          <label style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>START DATE (AUTO-SETS END)</label>
                                          <input
                                            type="date"
                                            value={item.startDate || ''}
                                            onChange={e => {
                                              const nextStart = e.target.value;
                                              const dur = item.tenureMonths || 12;
                                              const nextEnd = shiftIsoMonths(nextStart, dur);
                                              setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, startDate: nextStart, endDate: nextEnd || p.endDate } : p));
                                            }}
                                            className="modal-input"
                                            style={{ fontSize: 11.5, padding: '5px 8px' }}
                                          />
                                        </div>
                                        <div>
                                          <label style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>END DATE (AUTO-SETS START)</label>
                                          <input
                                            type="date"
                                            value={item.endDate || ''}
                                            onChange={e => {
                                              const nextEnd = e.target.value;
                                              const dur = item.tenureMonths || 12;
                                              const nextStart = shiftIsoMonths(nextEnd, -dur);
                                              setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, endDate: nextEnd, startDate: nextStart || p.startDate } : p));
                                            }}
                                            className="modal-input"
                                            style={{ fontSize: 11.5, padding: '5px 8px' }}
                                          />
                                        </div>
                                      </div>

                                      {/* Per-PDF Already Paid EMIs + Auto-Calc from Start */}
                                      <div>
                                        <label style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>
                                          ALREADY PAID EMIs (PREVIOUS MONTHS)
                                        </label>
                                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                          <input
                                            type="number"
                                            min="0"
                                            placeholder="e.g. 12"
                                            value={item.paidMonths || ''}
                                            onChange={e => {
                                              const nextPaid = Math.max(0, parseInt(e.target.value) || 0);
                                              const prin = Math.round(parseFloat(item.principal || '') || item.analysis?.principal || 0);
                                              const emiVal = Math.round(parseFloat(item.emi || '') || item.analysis?.emiAmount || 0);
                                              const dur = item.tenureMonths || item.analysis?.rows.length || 12;
                                              const totInt = item.analysis?.rows?.length
                                                ? Math.round(item.analysis.rows.reduce((s, r) => s + r.interest, 0))
                                                : Math.max(0, emiVal * dur - prin);
                                              const gstPct = Math.max(0, parseFloat(loanGstPercent) || 0);
                                              const totGst = Math.round(totInt * (gstPct / 100));
                                              const avgGst = dur > 0 ? Math.round(totGst / dur) : 0;
                                              const nextRem = Math.max(0, prin + totInt + totGst - Math.min(dur, nextPaid) * (emiVal + avgGst));
                                              setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, paidMonths: nextPaid, remaining: String(nextRem) } : p));
                                            }}
                                            className="modal-input"
                                            style={{ flex: 1, fontSize: 11.5, padding: '5px 8px' }}
                                          />
                                          <button
                                            type="button"
                                            disabled={!item.startDate}
                                            onClick={() => {
                                              if (!item.startDate) return;
                                              const sd = new Date(item.startDate);
                                              if (isNaN(sd.getTime())) return;
                                              const now = new Date();
                                              const dueDayVal = item.dueDay || sd.getDate();
                                              let monthsElapsed = (now.getFullYear() - sd.getFullYear()) * 12 + (now.getMonth() - sd.getMonth());
                                              if (now.getDate() >= dueDayVal) monthsElapsed += 1;
                                              const dur = item.tenureMonths || item.analysis?.rows.length || 12;
                                              const paidCount = Math.min(dur, Math.max(0, monthsElapsed));
                                              const prin = Math.round(parseFloat(item.principal || '') || item.analysis?.principal || 0);
                                              const emiVal = Math.round(parseFloat(item.emi || '') || item.analysis?.emiAmount || 0);
                                              const totInt = item.analysis?.rows?.length
                                                ? Math.round(item.analysis.rows.reduce((s, r) => s + r.interest, 0))
                                                : Math.max(0, emiVal * dur - prin);
                                              const gstPct = Math.max(0, parseFloat(loanGstPercent) || 0);
                                              const totGst = Math.round(totInt * (gstPct / 100));
                                              const avgGst = dur > 0 ? Math.round(totGst / dur) : 0;
                                              const nextRem = Math.max(0, prin + totInt + totGst - paidCount * (emiVal + avgGst));
                                              setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, paidMonths: paidCount, remaining: String(nextRem) } : p));
                                            }}
                                            style={{
                                              padding: '5px 10px',
                                              borderRadius: 6,
                                              border: '1px solid rgba(99, 102, 241, 0.45)',
                                              background: item.startDate ? 'rgba(99, 102, 241, 0.14)' : 'var(--bg-secondary)',
                                              color: item.startDate ? '#6366F1' : 'var(--text-muted)',
                                              fontWeight: 700,
                                              fontSize: 11,
                                              cursor: item.startDate ? 'pointer' : 'not-allowed',
                                              opacity: item.startDate ? 1 : 0.5,
                                              whiteSpace: 'nowrap'
                                            }}
                                          >
                                            Auto-Calc from Start
                                          </button>
                                        </div>
                                      </div>

                                      {/* Per-PDF Description */}
                                      <div>
                                        <label style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>
                                          DESCRIPTION / PURPOSE
                                        </label>
                                        <input
                                          type="text"
                                          placeholder="Enter description or purpose..."
                                          value={item.description || ''}
                                          onChange={e => setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, description: e.target.value } : p))}
                                          className="modal-input"
                                          style={{ fontSize: 11.5, padding: '5px 8px' }}
                                        />
                                      </div>

                                      {/* Per-PDF My Loan & Taken for Someone Else */}
                                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', paddingTop: 2 }}>
                                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer' }}>
                                          <input
                                            type="checkbox"
                                            checked={item.includeInNetWorth !== false}
                                            onChange={e => setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, includeInNetWorth: e.target.checked } : p))}
                                            style={{ width: 15, height: 15, accentColor: '#6366F1' }}
                                          />
                                          <span>My Loan (Include in Net Worth)</span>
                                        </label>
                                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 600, color: item.isForSomeoneElse ? '#818CF8' : 'var(--text-primary)', cursor: 'pointer' }}>
                                          <input
                                            type="checkbox"
                                            checked={Boolean(item.isForSomeoneElse)}
                                            onChange={e => setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, isForSomeoneElse: e.target.checked } : p))}
                                            style={{ width: 15, height: 15, accentColor: '#6366F1' }}
                                          />
                                          <span>Taken for someone else?</span>
                                        </label>
                                      </div>

                                      {item.isForSomeoneElse && (
                                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, padding: 8, borderRadius: 6, background: 'rgba(99, 102, 241, 0.08)', border: '1px solid rgba(99, 102, 241, 0.25)' }}>
                                          <input
                                            type="text"
                                            placeholder="Borrower Name *"
                                            value={item.borrowerName || ''}
                                            onChange={e => setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, borrowerName: e.target.value } : p))}
                                            className="modal-input"
                                            style={{ fontSize: 11, padding: '5px 8px' }}
                                          />
                                          <input
                                            type="tel"
                                            placeholder="Phone (Optional)"
                                            value={item.borrowerPhone || ''}
                                            onChange={e => setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, borrowerPhone: e.target.value } : p))}
                                            className="modal-input"
                                            style={{ fontSize: 11, padding: '5px 8px' }}
                                          />
                                          <input
                                            type="text"
                                            placeholder="Repayment notes (Optional)"
                                            value={item.borrowerNotes || ''}
                                            onChange={e => setLoanPdfBatch(prev => prev.map(p => p.id === item.id ? { ...p, borrowerNotes: e.target.value } : p))}
                                            className="modal-input"
                                            style={{ fontSize: 11, padding: '5px 8px', gridColumn: '1 / -1' }}
                                          />
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
              </div>

              {!(loanPdfBatch.length > 0) && (
                <>
              {/* Row 1: Loan Name & Loan Number */}
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    LOAN / ACCOUNT NAME *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. HDFC Home Loan, Car Loan"
                    value={loanName}
                    onChange={e => setLoanName(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    LOAN NUMBER / ACC NO
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. HL-849201"
                    value={loanNumber}
                    onChange={e => setLoanNumber(e.target.value)}
                    className="modal-input"
                    style={{ fontFamily: 'monospace' }}
                  />
                </div>
              </div>

              {/* Row 2: Lender / Bank & Monthly Due Day */}
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    LENDER / BANK NAME *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. SBI, HDFC, ICICI"
                    value={loanLender}
                    onChange={e => setLoanLender(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    MONTHLY DUE DATE (1-31) *
                  </label>
                  <select
                    value={loanDueDay}
                    onChange={e => setLoanDueDay(Number(e.target.value))}
                    className="modal-select"
                  >
                    {Array.from({ length: 31 }, (_, i) => i + 1).map(day => (
                      <option key={day} value={day}>
                        {day}{day === 1 ? 'st' : day === 2 ? 'nd' : day === 3 ? 'rd' : 'th'} of month
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 3: Loan Amount, EMI Amount, Remaining Amount */}
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    LOAN AMOUNT ({currencyService.getActiveCurrencyCode()}) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="e.g. 500000"
                    value={loanAmount}
                    onChange={e => setLoanAmount(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    EMI AMOUNT ({currencyService.getActiveCurrencyCode()}) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="e.g. 15000"
                    value={loanEmi}
                    onChange={e => setLoanEmi(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    REMAINING ({currencyService.getActiveCurrencyCode()}) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="e.g. 350000"
                    value={loanRemaining}
                    onChange={e => setLoanRemaining(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
              </div>

              {/* Row 4: Start Date & End Date */}
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    START DATE *
                  </label>
                  <input
                    type="date"
                    value={loanStartDate}
                    onChange={e => setLoanStartDate(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    END DATE *
                  </label>
                  <input
                    type="date"
                    value={loanEndDate}
                    onChange={e => setLoanEndDate(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
              </div>

              {/* Row 4.5: Already Paid EMIs + Auto-Calculate from Start Date Button */}
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  ALREADY PAID EMIs (PREVIOUS MONTHS)
                </label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="number"
                    min="0"
                    placeholder="e.g. 12 (if loan started previously)"
                    value={loanPaidMonths || ''}
                    onChange={e => setLoanPaidMonths(Math.max(0, parseInt(e.target.value) || 0))}
                    className="modal-input"
                    style={{ flex: 1 }}
                  />
                  {(() => {
                    const effectiveStart = loanPdfBatch.length > 0
                      ? (loanPdfBatch.find(p => p.startDate)?.startDate || loanStartDate)
                      : loanStartDate;
                    const hasStart = Boolean(effectiveStart && effectiveStart.trim());
                    return (
                      <button
                        type="button"
                        disabled={!hasStart}
                        onClick={() => {
                          if (!effectiveStart) return;
                          const sd = new Date(effectiveStart);
                          if (isNaN(sd.getTime())) return;
                          const now = new Date();
                          const dueDayVal = loanPdfBatch.length > 0
                            ? (loanPdfBatch[0]?.dueDay || loanDueDay || sd.getDate())
                            : (loanDueDay || sd.getDate());
                          let monthsElapsed = (now.getFullYear() - sd.getFullYear()) * 12 + (now.getMonth() - sd.getMonth());
                          if (now.getDate() >= dueDayVal) {
                            monthsElapsed += 1;
                          }
                          const paidCount = Math.max(0, monthsElapsed);
                          setLoanPaidMonths(paidCount);
                          if (loanPdfBatch.length > 0) {
                            setLoanPdfBatch(prev =>
                              prev.map(p => {
                                const prin = Math.round(parseFloat(p.principal || '') || p.analysis?.principal || 0);
                                const emiVal = Math.round(parseFloat(p.emi || '') || p.analysis?.emiAmount || 0);
                                const dur = p.tenureMonths || p.analysis?.rows.length || 12;
                                const totInt = p.analysis?.rows?.length
                                  ? Math.round(p.analysis.rows.reduce((s, r) => s + r.interest, 0))
                                  : Math.max(0, emiVal * dur - prin);
                                const clampedPaid = Math.min(dur, paidCount);
                                const nextRem = Math.max(0, prin + totInt - clampedPaid * emiVal);
                                return { ...p, remaining: String(nextRem) };
                              })
                            );
                          }
                        }}
                        style={{
                          padding: '9px 12px',
                          borderRadius: 8,
                          border: '1px solid rgba(99, 102, 241, 0.45)',
                          background: hasStart ? 'rgba(99, 102, 241, 0.14)' : 'var(--bg-secondary)',
                          color: hasStart ? '#6366F1' : 'var(--text-muted)',
                          fontWeight: 700,
                          fontSize: 12,
                          cursor: hasStart ? 'pointer' : 'not-allowed',
                          opacity: hasStart ? 1 : 0.5,
                          whiteSpace: 'nowrap'
                        }}
                        title={hasStart ? 'Calculate completed EMIs from Start Date up to today' : 'Enter a Start Date first to enable'}
                      >
                        Auto-Calc from Start
                      </button>
                    );
                  })()}
                </div>
                <span style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, display: 'block' }}>
                  Enter past paid EMIs or click &quot;Auto-Calc from Start&quot; once Start Date is filled.
                </span>
              </div>

              {/* Third-Party Loan Toggle & Beneficiary Details (Placed prominently right after Repayment Method) */}
              <div
                style={{
                  padding: '14px 16px',
                  background: loanIsForSomeoneElse
                    ? 'linear-gradient(135deg, rgba(99, 102, 241, 0.12) 0%, rgba(139, 92, 246, 0.08) 100%)'
                    : 'rgba(255, 255, 255, 0.03)',
                  borderRadius: 12,
                  border: loanIsForSomeoneElse
                    ? '1.5px solid rgba(99, 102, 241, 0.5)'
                    : '1px solid var(--border-color)',
                  boxShadow: loanIsForSomeoneElse ? '0 4px 16px rgba(99, 102, 241, 0.15)' : 'none',
                  transition: 'all 0.2s ease'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <div style={{ paddingTop: 2 }}>
                      <input
                        type="checkbox"
                        id="addLoanForSomeoneElse"
                        checked={loanIsForSomeoneElse}
                        onChange={e => setLoanIsForSomeoneElse(e.target.checked)}
                        style={{ width: 20, height: 20, cursor: 'pointer', accentColor: '#6366F1' }}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="addLoanForSomeoneElse"
                        style={{
                          fontSize: 13.5,
                          fontWeight: 700,
                          color: loanIsForSomeoneElse ? '#818CF8' : 'var(--text-primary)',
                          cursor: 'pointer',
                          margin: 0,
                          userSelect: 'none',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6
                        }}
                      >
                        <Users size={16} style={{ color: '#818CF8' }} />
                        <span>Is this loan taken for someone else?</span>
                      </label>
                      <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'block', marginTop: 3 }}>
                        Check this if you took this loan in your name for a friend or relative. Tracks both bank payments and reimbursement collections.
                      </span>
                    </div>
                  </div>
                  {loanIsForSomeoneElse && (
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 800,
                        padding: '3px 8px',
                        borderRadius: 6,
                        background: '#6366F1',
                        color: '#FFF',
                        letterSpacing: '0.04em',
                        textTransform: 'uppercase',
                        flexShrink: 0
                      }}
                    >
                      Not My Loan
                    </span>
                  )}
                </div>

                {loanIsForSomeoneElse && (
                  <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px dashed rgba(99, 102, 241, 0.3)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 1fr)', gap: 12 }}>
                      <div style={{ minWidth: 0 }}>
                        <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#818CF8', marginBottom: 4 }}>
                          BORROWER / PERSON NAME *
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Ramesh, Karthik / Relative"
                          value={loanBorrowerName}
                          onChange={e => setLoanBorrowerName(e.target.value)}
                          className="modal-input"
                          required={loanIsForSomeoneElse}
                        />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <label style={{ display: 'block', fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                          PHONE / CONTACT NUMBER (OPTIONAL)
                        </label>
                        <input
                          type="tel"
                          placeholder="e.g. +91 98765 43210"
                          value={loanBorrowerPhone}
                          onChange={e => setLoanBorrowerPhone(e.target.value)}
                          className="modal-input"
                        />
                      </div>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                        REPAYMENT TERMS / AGREEMENT NOTES (OPTIONAL)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Will transfer EMI amount to my account on or before 3rd of every month"
                        value={loanBorrowerNotes}
                        onChange={e => setLoanBorrowerNotes(e.target.value)}
                        className="modal-input"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Row 5: Simple Description Field */}
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  DESCRIPTION / PURPOSE
                </label>
                <textarea
                  rows={2}
                  placeholder="Enter description or purpose..."
                  value={loanDescription}
                  onChange={e => setLoanDescription(e.target.value)}
                  className="modal-input"
                  style={{ resize: 'vertical' }}
                />
              </div>

              {/* Checkbox: Calculate this loan towards Net Worth */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '12px 14px',
                  background: 'var(--bg-secondary)',
                  borderRadius: 10,
                  border: '1px solid var(--border-color)',
                  marginTop: 2
                }}
              >
                <input
                  type="checkbox"
                  id="addLoanNetWorth"
                  checked={loanIncludeNetWorth}
                  onChange={e => setLoanIncludeNetWorth(e.target.checked)}
                  style={{ width: 18, height: 18, cursor: 'pointer', accentColor: '#6366F1' }}
                />
                <label
                  htmlFor="addLoanNetWorth"
                  style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer', margin: 0, userSelect: 'none' }}
                >
                  My Loan (Include in Net Worth)
                </label>
              </div>
                </>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ background: 'transparent', border: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}
                  onClick={() => setIsAddLoanOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  {(() => {
                    const readyCount = loanPdfBatch.filter(
                      p => p.analysis && !p.needsPassword && (!p.error || p.analysis.rows.length > 0 || (p.analysis.principal ?? 0) > 0)
                    ).length;
                    return readyCount >= 1
                      ? `Create ${readyCount} Loan Card${readyCount > 1 ? 's' : ''}`
                      : 'Save Loan';
                  })()}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Existing Loan (Requirement 3) */}
      {isEditLoanOpen && editingLoan && (
        <div className="modal-overlay">
          <div className="modal-container" style={{ width: '100%', maxWidth: 560, maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: 14, marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 36, height: 36, borderRadius: 8, background: 'rgba(99, 102, 241, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6366F1' }}>
                  <Edit3 size={18} />
                </div>
                <div>
                  <h3 className="modal-title" style={{ margin: 0, fontSize: 17 }}>Edit Loan Details</h3>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Update loan info, monthly due date & repayment status</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsEditLoanOpen(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 18 }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleEditLoanSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Row 1: Loan Name & Loan Number */}
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    LOAN / ACCOUNT NAME *
                  </label>
                  <input
                    type="text"
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    LOAN NUMBER / ACC NO
                  </label>
                  <input
                    type="text"
                    value={editLoanNumber}
                    onChange={e => setEditLoanNumber(e.target.value)}
                    className="modal-input"
                    style={{ fontFamily: 'monospace' }}
                  />
                </div>
              </div>

              {/* Row 2: Lender & Monthly Due Date */}
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    LENDER / BANK NAME *
                  </label>
                  <input
                    type="text"
                    value={editLender}
                    onChange={e => setEditLender(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    MONTHLY DUE DATE (1-31) *
                  </label>
                  <select
                    value={editDueDay}
                    onChange={e => setEditDueDay(Number(e.target.value))}
                    className="modal-select"
                  >
                    {Array.from({ length: 31 }, (_, i) => i + 1).map(day => (
                      <option key={day} value={day}>
                        {day}{day === 1 ? 'st' : day === 2 ? 'nd' : day === 3 ? 'rd' : 'th'} of month
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 3: Principal, EMI, Remaining */}
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    LOAN AMOUNT ({currencyService.getActiveCurrencyCode()}) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={editAmount}
                    onChange={e => setEditAmount(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    EMI AMOUNT ({currencyService.getActiveCurrencyCode()}) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={editEmi}
                    onChange={e => setEditEmi(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    REMAINING ({currencyService.getActiveCurrencyCode()}) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={editRemaining}
                    onChange={e => setEditRemaining(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
              </div>

              {/* Row 4: Start Date, End Date, Status */}
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    START DATE *
                  </label>
                  <input
                    type="date"
                    value={editStartDate}
                    onChange={e => setEditStartDate(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    END DATE *
                  </label>
                  <input
                    type="date"
                    value={editEndDate}
                    onChange={e => setEditEndDate(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    LOAN STATUS *
                  </label>
                  <select
                    value={editStatus}
                    onChange={e => setEditStatus(e.target.value as any)}
                    className="modal-select"
                  >
                    <option value="active">Active (Repaying)</option>
                    <option value="closed">Closed / Paid Off</option>
                  </select>
                </div>
              </div>

              {/* Row 4.5: Already Paid EMIs */}
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  ALREADY PAID EMIs (MONTHS)
                </label>
                <input
                  type="number"
                  min="0"
                  value={editPaidMonths}
                  onChange={e => setEditPaidMonths(Math.max(0, parseInt(e.target.value) || 0))}
                  className="modal-input"
                />
                <span style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, display: 'block' }}>
                  Total EMIs marked as paid. Adjusting this updates the schedule and remaining balance without creating extra transactions.
                </span>
              </div>

              {/* Row 5: Simple Description Field */}
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  DESCRIPTION / PURPOSE
                </label>
                <textarea
                  rows={2}
                  placeholder="Enter description or purpose..."
                  value={editDescription}
                  onChange={e => setEditDescription(e.target.value)}
                  className="modal-input"
                  style={{ resize: 'vertical' }}
                />
              </div>

              {/* Repayment Source in Edit Modal */}
              <div style={{ padding: '10px 12px', background: 'rgba(255, 255, 255, 0.03)', borderRadius: 8, border: '1px solid var(--border-color)' }}>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                  REPAYMENT METHOD
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, marginBottom: editRepaymentSource === 'credit_card' ? 10 : 0 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                    <input
                      type="radio"
                      name="editRepaymentSource"
                      value="bank"
                      checked={editRepaymentSource === 'bank'}
                      onChange={() => setEditRepaymentSource('bank')}
                      style={{ width: 'auto', margin: 0, flexShrink: 0 }}
                    />
                    <span style={{ whiteSpace: 'nowrap' }}>🏦 Direct Bank Account</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                    <input
                      type="radio"
                      name="editRepaymentSource"
                      value="credit_card"
                      checked={editRepaymentSource === 'credit_card'}
                      onChange={() => setEditRepaymentSource('credit_card')}
                      style={{ width: 'auto', margin: 0, flexShrink: 0 }}
                    />
                    <span style={{ whiteSpace: 'nowrap' }}>💳 Credit Card EMI</span>
                  </label>
                </div>

                {editRepaymentSource === 'credit_card' && (
                  <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                        LINKED CREDIT CARD
                      </label>
                      <select
                        value={editLinkedCardId}
                        onChange={e => setEditLinkedCardId(e.target.value)}
                        className="modal-select"
                      >
                        <option value="">-- Choose Credit Card --</option>
                        {userCards.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.bank} •••• {c.last4})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                        CREDIT CARD LOAN CATEGORY
                      </label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        <label
                          style={{
                            display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer',
                            padding: '8px 10px', borderRadius: 8,
                            background: editCreditCardLoanType === 'transaction_emi' ? 'rgba(99, 102, 241, 0.14)' : 'var(--bg-surface)',
                            border: editCreditCardLoanType === 'transaction_emi' ? '1px solid #6366F1' : '1px solid var(--border-color)'
                          }}
                        >
                          <input
                            type="radio"
                            name="editCreditCardLoanType"
                            checked={editCreditCardLoanType === 'transaction_emi'}
                            onChange={() => setEditCreditCardLoanType('transaction_emi')}
                            style={{ width: 'auto', margin: 0, flexShrink: 0 }}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                              Transaction EMI
                            </div>
                            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              Blocks limit by principal
                            </div>
                          </div>
                        </label>
                        <label
                          style={{
                            display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer',
                            padding: '8px 10px', borderRadius: 8,
                            background: editCreditCardLoanType === 'instant' ? 'rgba(99, 102, 241, 0.14)' : 'var(--bg-surface)',
                            border: editCreditCardLoanType === 'instant' ? '1px solid #6366F1' : '1px solid var(--border-color)'
                          }}
                        >
                          <input
                            type="radio"
                            name="editCreditCardLoanType"
                            checked={editCreditCardLoanType === 'instant'}
                            onChange={() => setEditCreditCardLoanType('instant')}
                            style={{ width: 'auto', margin: 0, flexShrink: 0 }}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                              Instant Loan
                            </div>
                            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              Keeps card limit untouched
                            </div>
                          </div>
                        </label>
                      </div>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                        GST % ON INTEREST (DEFAULT 18%)
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        max="100"
                        placeholder="18"
                        value={editGstPercent}
                        onChange={e => setEditGstPercent(e.target.value)}
                        className="modal-input"
                        style={{ fontSize: 12, padding: '6px 10px' }}
                      />
                    </div>
                  </div>
                )}

                    <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 8, background: 'var(--bg-surface)', border: '1px dashed rgba(99, 102, 241, 0.5)' }}>
                        <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
                          UPLOAD / RE-ANALYZE LOAN / EMI PDF (UPDATES LOAN FIELDS &amp; SCHEDULE)
                        </label>
                        <input
                          type="file"
                          accept=".pdf,application/pdf"
                          onChange={async e => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            await runEditLoanPdfAnalysis(file, editPdfPassword);
                          }}
                          style={{ fontSize: 12, color: 'var(--text-primary)', width: '100%' }}
                        />
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 8 }}>
                          <input
                            type="password"
                            name="pdf-edit-unlock-key"
                            autoComplete="new-password"
                            placeholder="PDF password (if protected)..."
                            value={editPdfPassword}
                            onChange={e => setEditPdfPassword(e.target.value)}
                            className="modal-input"
                            style={{ flex: 1, fontSize: 11.5, padding: '6px 10px' }}
                          />
                          <button
                            type="button"
                            onClick={() => editPdfFile && runEditLoanPdfAnalysis(editPdfFile, editPdfPassword)}
                            disabled={editPdfParsing || !editPdfFile}
                            style={{
                              padding: '6px 10px',
                              borderRadius: 8,
                              border: 'none',
                              background: '#6366F1',
                              color: '#FFF',
                              fontWeight: 700,
                              fontSize: 11.5,
                              cursor: editPdfParsing || !editPdfFile ? 'not-allowed' : 'pointer',
                              opacity: editPdfParsing || !editPdfFile ? 0.6 : 1,
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {editPdfParsing ? 'Reading...' : 'Unlock & Read'}
                          </button>
                        </div>
                        {editPdfError && (
                          <span style={{ fontSize: 11, color: '#F59E0B', marginTop: 5, display: 'block', fontWeight: 600 }}>
                            {editPdfError}
                          </span>
                        )}
                        {editPdfParsing && (
                          <span style={{ fontSize: 11, color: '#6366F1', marginTop: 4, display: 'block' }}>Analyzing PDF schedule...</span>
                        )}
                        {!editPdfParsing && !editPdfError && editPdfBreakdown && editPdfBreakdown.length > 0 && (
                          <span style={{ fontSize: 11, color: '#10B981', marginTop: 4, display: 'block', fontWeight: 600 }}>
                            ✓ Loaded {editPdfBreakdown.length} EMI rows {editPdfFileName ? `from ${editPdfFileName}` : ''}
                          </span>
                        )}
                      </div>
              </div>

              {/* Third-Party Loan Toggle & Beneficiary Details */}
              <div
                style={{
                  padding: '14px 16px',
                  background: editIsForSomeoneElse
                    ? 'linear-gradient(135deg, rgba(99, 102, 241, 0.12) 0%, rgba(139, 92, 246, 0.08) 100%)'
                    : 'rgba(255, 255, 255, 0.03)',
                  borderRadius: 12,
                  border: editIsForSomeoneElse
                    ? '1.5px solid rgba(99, 102, 241, 0.5)'
                    : '1px solid var(--border-color)',
                  boxShadow: editIsForSomeoneElse ? '0 4px 16px rgba(99, 102, 241, 0.15)' : 'none',
                  transition: 'all 0.2s ease'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <div style={{ paddingTop: 2 }}>
                      <input
                        type="checkbox"
                        id="editLoanForSomeoneElse"
                        checked={editIsForSomeoneElse}
                        onChange={e => setEditIsForSomeoneElse(e.target.checked)}
                        style={{ width: 20, height: 20, cursor: 'pointer', accentColor: '#6366F1' }}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="editLoanForSomeoneElse"
                        style={{
                          fontSize: 13.5,
                          fontWeight: 700,
                          color: editIsForSomeoneElse ? '#818CF8' : 'var(--text-primary)',
                          cursor: 'pointer',
                          margin: 0,
                          userSelect: 'none',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6
                        }}
                      >
                        <Users size={16} style={{ color: '#818CF8' }} />
                        <span>Is this loan taken for someone else?</span>
                      </label>
                      <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'block', marginTop: 3 }}>
                        Check this if you took this loan in your name for a friend or relative. Tracks both bank payments and reimbursement collections.
                      </span>
                    </div>
                  </div>
                  {editIsForSomeoneElse && (
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 800,
                        padding: '3px 8px',
                        borderRadius: 6,
                        background: '#6366F1',
                        color: '#FFF',
                        letterSpacing: '0.04em',
                        textTransform: 'uppercase',
                        flexShrink: 0
                      }}
                    >
                      Not My Loan
                    </span>
                  )}
                </div>

                {editIsForSomeoneElse && (
                  <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px dashed rgba(99, 102, 241, 0.3)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 1fr)', gap: 12 }}>
                      <div style={{ minWidth: 0 }}>
                        <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#818CF8', marginBottom: 4 }}>
                          BORROWER / PERSON NAME *
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Ramesh, Karthik / Relative"
                          value={editBorrowerName}
                          onChange={e => setEditBorrowerName(e.target.value)}
                          className="modal-input"
                          required={editIsForSomeoneElse}
                        />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <label style={{ display: 'block', fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                          PHONE / CONTACT NUMBER (OPTIONAL)
                        </label>
                        <input
                          type="tel"
                          placeholder="e.g. +91 98765 43210"
                          value={editBorrowerPhone}
                          onChange={e => setEditBorrowerPhone(e.target.value)}
                          className="modal-input"
                        />
                      </div>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                        REPAYMENT TERMS / AGREEMENT NOTES (OPTIONAL)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Will transfer EMI amount to my account on or before 3rd of every month"
                        value={editBorrowerNotes}
                        onChange={e => setEditBorrowerNotes(e.target.value)}
                        className="modal-input"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Checkbox: Calculate this loan towards Net Worth */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '12px 14px',
                  background: 'var(--bg-secondary)',
                  borderRadius: 10,
                  border: '1px solid var(--border-color)',
                  marginTop: 2
                }}
              >
                <input
                  type="checkbox"
                  id="editLoanNetWorth"
                  checked={editIncludeNetWorth}
                  onChange={e => setEditIncludeNetWorth(e.target.checked)}
                  style={{ width: 18, height: 18, cursor: 'pointer', accentColor: '#6366F1' }}
                />
                <label
                  htmlFor="editLoanNetWorth"
                  style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer', margin: 0, userSelect: 'none' }}
                >
                  My Loan (Include in Net Worth)
                </label>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ background: 'transparent', border: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}
                  onClick={() => setIsEditLoanOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Center Display Custom Confirmation for Loan Deletion (On-Screen, No Browser Popup) */}
      {loanToDelete && (
        <div className="modal-overlay" onClick={() => setLoanToDelete(null)}>
          <div
            className="modal-container"
            style={{
              maxWidth: 440,
              width: '90vw',
              textAlign: 'center',
              padding: '28px 24px',
              borderRadius: 18,
              border: '1px solid rgba(239, 68, 68, 0.35)',
              boxShadow: '0 20px 45px rgba(0, 0, 0, 0.7), 0 0 30px rgba(239, 68, 68, 0.12)'
            }}
            onClick={e => e.stopPropagation()}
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
              <AlertCircle size={30} />
            </div>

            <h3 style={{ fontSize: 18, fontWeight: 800, margin: '0 0 8px', color: 'var(--text-primary)' }}>
              Remove Active Loan?
            </h3>

            <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: '0 0 16px' }}>
              Are you sure you want to delete this loan from your dashboard? This will remove its EMI schedule and net worth liability tracking.
            </p>

            <div
              style={{
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid var(--border-color)',
                borderRadius: 12,
                padding: '14px 16px',
                margin: '14px 0 20px',
                textAlign: 'left'
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                {loanToDelete.name}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                Lender: <strong>{loanToDelete.lender}</strong>
              </div>
              {loanToDelete.principal && (
                <div style={{ fontSize: 12, color: '#10B981', fontWeight: 600, marginTop: 4 }}>
                  Principal Amount: {currencyService.format(loanToDelete.principal)}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <button
                type="button"
                className="btn-primary"
                style={{
                  background: 'transparent',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-secondary)',
                  padding: '10px 20px',
                  borderRadius: 10,
                  fontWeight: 600
                }}
                onClick={() => setLoanToDelete(null)}
              >
                Keep Loan
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{
                  background: '#EF4444',
                  border: 'none',
                  color: '#FFFFFF',
                  padding: '10px 22px',
                  borderRadius: 10,
                  fontWeight: 700,
                  boxShadow: '0 4px 14px rgba(239, 68, 68, 0.35)'
                }}
                onClick={confirmDeleteLoan}
              >
                Yes, Delete Loan
              </button>
            </div>
          </div>
        </div>
      )}

            {/* Modal: Pay Monthly EMI */}
      {isPayEmiOpen && payingLoan && (
        <div className="modal-overlay">
          <div className="modal-container" style={{ width: '100%', maxWidth: 440 }}>
            <div className="modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: 14, marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 36, height: 36, borderRadius: 8, background: 'rgba(16, 185, 129, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10B981' }}>
                  <DollarSign size={18} />
                </div>
                <div>
                  <h3 className="modal-title" style={{ margin: 0, fontSize: 17 }}>Record EMI Payment</h3>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>For {payingLoan.name}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPayEmiOpen(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 18 }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handlePayEmiSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {payingLoan?.repaymentSource === 'credit_card' && (
                <div style={{ padding: '10px 12px', background: 'rgba(99, 102, 241, 0.1)', borderRadius: 8, border: '1px solid rgba(99, 102, 241, 0.25)', fontSize: 12 }}>
                  <div style={{ fontWeight: 700, color: '#818CF8', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                    💳 Billed to Credit Card: {payingLoan?.linkedCardName || payingLoan?.lender || 'Credit Card'}
                  </div>
                  <div style={{ color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                    This EMI is billed through your credit card statement. When you pay your credit card bill, this EMI is automatically settled. 
                    <br />
                    <span style={{ color: '#10B981', fontWeight: 600 }}>Tip:</span> Use <strong>"Mark Paid Only"</strong> if you are recording an already-paid statement to prevent duplicate bank debits.
                  </div>
                </div>
              )}
              {/* Payment Action: Record Transaction vs Mark Paid Only */}
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                  PAYMENT ACTION
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => setRecordTransaction(true)}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: recordTransaction ? '2px solid #6366F1' : '1px solid var(--border-color)',
                      background: recordTransaction ? 'rgba(99, 102, 241, 0.12)' : 'var(--bg-secondary)',
                      color: recordTransaction ? 'var(--text-primary)' : 'var(--text-secondary)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.2s'
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 700, color: recordTransaction ? '#6366F1' : 'var(--text-primary)' }}>
                      💳 Record Transaction
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      Adds expense to ledger & updates loan balance
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRecordTransaction(false)}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: !recordTransaction ? '2px solid #10B981' : '1px solid var(--border-color)',
                      background: !recordTransaction ? 'rgba(16, 185, 129, 0.12)' : 'var(--bg-secondary)',
                      color: !recordTransaction ? 'var(--text-primary)' : 'var(--text-secondary)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.2s'
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 700, color: !recordTransaction ? '#10B981' : 'var(--text-primary)' }}>
                      ✓ Mark Paid Only
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      No transaction added (for past / offline EMIs)
                    </div>
                  </button>
                </div>
              </div>

              {/* Row: EMI Amount & Payment Date */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    EMI AMOUNT ({currencyService.getActiveCurrencyCode()}) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={payEmiAmount}
                    onChange={e => setPayEmiAmount(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    PAYMENT DATE *
                  </label>
                  <input
                    type="date"
                    value={payEmiDate}
                    onChange={e => setPayEmiDate(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
              </div>

              {/* Payment Mode & Contextual Sub-Selector (matches Add Transaction; excludes Credit Card) */}
              {recordTransaction && (() => {
                const emiBankAccounts = bankAccountService.getActiveAccounts(user?.email);
                const emiDebitCards = emiBankAccounts.flatMap(acc =>
                  (acc.debitCards || []).map(dc => ({
                    value: `debit_${dc.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${dc.last4}`,
                    label: `${dc.name} ••${dc.last4} (${acc.bankName})`
                  }))
                );
                const upiApps = [
                  { value: 'upi', label: 'Other UPI' },
                  { value: 'upi_gpay', label: 'GPay' },
                  { value: 'upi_phonepe', label: 'PhonePe' },
                  { value: 'upi_paytm', label: 'Paytm' }
                ];
                const hasSub = payEmiMode === 'upi' || payEmiMode === 'bank_transfer' || payEmiMode === 'debit';
                return (
                  <div style={{ display: 'grid', gridTemplateColumns: hasSub ? '1fr 1fr' : '1fr', gap: 12 }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                        PAYMENT MODE
                      </label>
                      <select
                        value={payEmiMode}
                        onChange={e => {
                          const next = e.target.value;
                          setPayEmiMode(next);
                          if (next === 'upi') setPayEmiSubMode('upi');
                          else if (next === 'cash') setPayEmiSubMode('cash');
                          else if (next === 'bank_transfer') {
                            const first = emiBankAccounts[0];
                            setPayEmiSubMode(
                              first
                                ? `bank_${first.bankName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${first.accountNumberLast4}`
                                : 'bank_transfer'
                            );
                          } else if (next === 'debit') {
                            setPayEmiSubMode(emiDebitCards[0]?.value || 'debit_card');
                          }
                        }}
                        className="modal-select"
                      >
                        <option value="upi">UPI</option>
                        <option value="cash">Cash</option>
                        <option value="bank_transfer">Bank Transfer</option>
                        <option value="debit">Debit Card</option>
                      </select>
                    </div>

                    {payEmiMode === 'upi' && (
                      <div>
                        <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                          SELECT UPI APP
                        </label>
                        <select
                          value={payEmiSubMode}
                          onChange={e => setPayEmiSubMode(e.target.value)}
                          className="modal-select"
                        >
                          {upiApps.map(u => (
                            <option key={u.value} value={u.value}>{u.label}</option>
                          ))}
                        </select>
                      </div>
                    )}

                    {payEmiMode === 'bank_transfer' && (
                      <div>
                        <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                          SELECT BANK ACCOUNT
                        </label>
                        <select
                          value={payEmiSubMode}
                          onChange={e => setPayEmiSubMode(e.target.value)}
                          className="modal-select"
                        >
                          {emiBankAccounts.length > 0 ? (
                            emiBankAccounts.map(acc => {
                              const val = `bank_${acc.bankName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${acc.accountNumberLast4}`;
                              return (
                                <option key={val} value={val}>
                                  {acc.bankName} ({acc.accountType} •••• {acc.accountNumberLast4})
                                </option>
                              );
                            })
                          ) : (
                            <option value="bank_transfer">Bank Transfer (No banks added)</option>
                          )}
                        </select>
                      </div>
                    )}

                    {payEmiMode === 'debit' && (
                      <div>
                        <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                          SELECT DEBIT CARD
                        </label>
                        <select
                          value={payEmiSubMode}
                          onChange={e => setPayEmiSubMode(e.target.value)}
                          className="modal-select"
                        >
                          {emiDebitCards.length > 0 ? (
                            emiDebitCards.map(dc => (
                              <option key={dc.value} value={dc.value}>{dc.label}</option>
                            ))
                          ) : (
                            <option value="debit_card">Debit Card (No cards linked)</option>
                          )}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 8,
                  background: recordTransaction ? 'rgba(99, 102, 241, 0.08)' : 'rgba(16, 185, 129, 0.08)',
                  border: recordTransaction ? '1px solid rgba(99, 102, 241, 0.2)' : '1px solid rgba(16, 185, 129, 0.25)',
                  fontSize: 12,
                  color: 'var(--text-secondary)'
                }}
              >
                {recordTransaction ? (
                  <span>
                    ℹ️ This logs an expense transaction dated <strong>{payEmiDate}</strong> to your database ledger and marks the EMI as paid.
                  </span>
                ) : (
                  <span>
                    ✓ <strong>Mark Paid Only:</strong> Updates loan balance and marks the schedule month as paid. No transaction will be added to your expense records.
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ background: 'transparent', border: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}
                  onClick={() => setIsPayEmiOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={paySaving}
                >
                  {paySaving ? 'Processing...' : (recordTransaction ? 'Confirm Payment & Log Txn' : 'Mark as Paid')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Mobile Filter Modal Popup for Loan Repayments Ledger */}
      {isMobileFilterOpen && (
        <div
          className="modal-backdrop mobile-filter-backdrop"
          onClick={() => setIsMobileFilterOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.72)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: 16
          }}
        >
          <div
            className="modal-content mobile-filter-modal"
            onClick={e => e.stopPropagation()}
            style={{
              background: 'var(--bg-primary, #0F172A)',
              border: '1px solid var(--border-color)',
              borderRadius: 16,
              width: '100%',
              maxWidth: 420,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)'
            }}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Filter size={16} color="var(--accent-indigo)" />
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                  Filter Loan Repayments
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileFilterOpen(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 4 }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxHeight: '65vh', overflowY: 'auto' }}>
              {/* Search Field */}
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Search Description or Lender
                </label>
                <div style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-input)', border: '1px solid var(--border-color)', borderRadius: 8, padding: '7px 10px', gap: 6 }}>
                  <Search size={14} style={{ color: 'var(--text-muted)' }} />
                  <input
                    type="text"
                    placeholder="Search repayments..."
                    value={emiSearchQuery}
                    onChange={e => setEmiSearchQuery(e.target.value)}
                    style={{ border: 'none', background: 'transparent', outline: 'none', color: 'var(--text-primary)', width: '100%', fontSize: 12 }}
                  />
                  {emiSearchQuery && (
                    <button type="button" onClick={() => setEmiSearchQuery('')} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>

              {/* Loan Account Dropdown */}
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Loan Account
                </label>
                <select
                  value={emiSelectedLoanFilter}
                  onChange={e => setEmiSelectedLoanFilter(e.target.value)}
                  style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '7px 10px', borderRadius: 8, fontSize: 12 }}
                >
                  <option value="all">All Loans & Accounts</option>
                  {loans.map(l => (
                    <option key={l.id} value={l.id}>{l.name} ({l.lender})</option>
                  ))}
                </select>
              </div>

              {/* Payment Mode */}
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Payment Mode
                </label>
                <select
                  value={emiPaymentModeFilter}
                  onChange={e => setEmiPaymentModeFilter(e.target.value)}
                  style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '7px 10px', borderRadius: 8, fontSize: 12 }}
                >
                  <option value="all">All Payment Modes</option>
                  <option value="bank_transfer">Bank Auto-Debit</option>
                  <option value="upi">UPI</option>
                  <option value="netbanking">Net Banking</option>
                  <option value="debit">Debit Card</option>
                </select>
              </div>

              {/* Date Presets & Range */}
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Date Range
                </label>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
                  <button type="button" onClick={() => applyEmiDatePreset('all')} style={{ padding: '3px 8px', fontSize: 10, borderRadius: 5, border: '1px solid var(--border-color)', background: !emiFromDate && !emiToDate ? 'var(--accent-indigo)' : 'var(--bg-secondary)', color: !emiFromDate && !emiToDate ? '#fff' : 'var(--text-secondary)', cursor: 'pointer' }}>All Time</button>
                  <button type="button" onClick={() => applyEmiDatePreset('this_month')} style={{ padding: '3px 8px', fontSize: 10, borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}>This Month</button>
                  <button type="button" onClick={() => applyEmiDatePreset('last_month')} style={{ padding: '3px 8px', fontSize: 10, borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}>Last Month</button>
                  <button type="button" onClick={() => applyEmiDatePreset('last_30')} style={{ padding: '3px 8px', fontSize: 10, borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}>Last 30 Days</button>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    type="date"
                    value={emiFromDate}
                    onChange={e => setEmiFromDate(e.target.value)}
                    style={{ flex: 1, background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '6px 8px', borderRadius: 6, fontSize: 11 }}
                  />
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>to</span>
                  <input
                    type="date"
                    value={emiToDate}
                    onChange={e => setEmiToDate(e.target.value)}
                    style={{ flex: 1, background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '6px 8px', borderRadius: 6, fontSize: 11 }}
                  />
                </div>
              </div>

              {/* Amount Range */}
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Amount Range
                </label>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    type="number"
                    placeholder="Min ₹"
                    value={emiMinAmount}
                    onChange={e => setEmiMinAmount(e.target.value)}
                    style={{ flex: 1, background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '6px 8px', borderRadius: 6, fontSize: 11 }}
                  />
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>to</span>
                  <input
                    type="number"
                    placeholder="Max ₹"
                    value={emiMaxAmount}
                    onChange={e => setEmiMaxAmount(e.target.value)}
                    style={{ flex: 1, background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '6px 8px', borderRadius: 6, fontSize: 11 }}
                  />
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, borderTop: '1px solid var(--border-color)', marginTop: 4 }}>
              <button
                type="button"
                onClick={() => {
                  handleResetEmiFilters();
                }}
                disabled={!hasActiveEmiFilters}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: hasActiveEmiFilters ? '#EF4444' : 'var(--text-muted)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: hasActiveEmiFilters ? 'pointer' : 'default'
                }}
              >
                Reset All
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => setIsMobileFilterOpen(false)}
                style={{ padding: '6px 16px', fontSize: 12, borderRadius: 8 }}
              >
                Apply Filters
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
