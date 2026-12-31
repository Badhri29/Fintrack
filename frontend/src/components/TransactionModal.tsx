import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  X,
  Check,
  ArrowDownRight,
  ArrowUpRight,
  PiggyBank,
  Calendar,
  IndianRupee,
  Tag,
  Layers,
  CreditCard,
  FileText,
  ChevronDown
} from 'lucide-react';
import api from '../services/api';
import { currencyService } from '../services/currencyService';
import { useAuth } from '../context/AuthContext';
import {
  categoryService,
  getDeletedCategorySet,
} from '../services/categoryService';
import { cardService, type CardModel } from '../services/cardService';
import { bankAccountService } from '../services/bankAccountService';
import { loanService, calculateLoanEMIs, generateEmiSchedule, type LoanModel } from '../services/loanService';
import { playNotificationChime } from '../services/soundService';
import { showToast } from './ToastNotification';

export type TransactionType = 'expense' | 'income' | 'savings';

export interface TransactionToEdit {
  id: number | string;
  type?: 'income' | 'expense' | 'savings' | string;
  date?: string;
  amount?: number | string;
  category?: string;
  subcategory?: string;
  paymentMode?: string;
  card?: string;
  description?: string;
}

interface TransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialCategory?: string;
  initialSubcategory?: string;
  initialType?: 'income' | 'expense' | 'savings';
  initialPaymentMode?: string;
  initialCard?: string;
  initialDate?: string;
  entryKind?: 'actual' | 'expected';
  onCustomSubmit?: (payload: {
    date: string;
    type: TransactionType;
    category: string;
    subcategory: string;
    amount: number;
    paymentMode: string;
    card: string | null;
    description: string;
  }) => Promise<void> | void;
  onDelete?: () => Promise<void> | void;
  transactionToEdit?: TransactionToEdit | null;
}

interface TypeConfig {
  label: string;
  color: string;
  bg: string;
  borderColor: string;
  shadow: string;
  cardBorder: string;
  cardShadow: string;
  buttonGradient: string;
  buttonShadow: string;
  icon: React.ReactNode;
}

const TYPE_CONFIGS: Record<TransactionType, TypeConfig> = {
  expense: {
    label: 'Expense',
    color: '#f87171',
    bg: 'rgba(239, 68, 68, 0.12)',
    borderColor: 'rgba(239, 68, 68, 0.42)',
    shadow: '0 0 14px rgba(239, 68, 68, 0.18)',
    cardBorder: 'rgba(239, 68, 68, 0.32)',
    cardShadow: '0 24px 50px rgba(0, 0, 0, 0.65), 0 0 28px rgba(239, 68, 68, 0.08)',
    buttonGradient: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
    buttonShadow: '0 4px 14px rgba(239, 68, 68, 0.35)',
    icon: <ArrowDownRight size={18} />,
  },
  income: {
    label: 'Income',
    color: '#34d399',
    bg: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(16, 185, 129, 0.42)',
    shadow: '0 0 14px rgba(16, 185, 129, 0.18)',
    cardBorder: 'rgba(16, 185, 129, 0.32)',
    cardShadow: '0 24px 50px rgba(0, 0, 0, 0.65), 0 0 28px rgba(16, 185, 129, 0.08)',
    buttonGradient: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
    buttonShadow: '0 4px 14px rgba(16, 185, 129, 0.35)',
    icon: <ArrowUpRight size={18} />,
  },
  savings: {
    label: 'Savings',
    color: '#60a5fa',
    bg: 'rgba(59, 130, 246, 0.12)',
    borderColor: 'rgba(59, 130, 246, 0.42)',
    shadow: '0 0 14px rgba(59, 130, 246, 0.18)',
    cardBorder: 'rgba(59, 130, 246, 0.32)',
    cardShadow: '0 24px 50px rgba(0, 0, 0, 0.65), 0 0 28px rgba(59, 130, 246, 0.08)',
    buttonGradient: 'linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)',
    buttonShadow: '0 4px 14px rgba(59, 130, 246, 0.35)',
    icon: <PiggyBank size={18} />,
  },
};

/**
 * Safely evaluates mathematical expressions like "1700+100", "500 * 3", "2500 - 300"
 */
export const evaluateMathExpression = (expr: string): number | null => {
  if (!expr) return null;
  const clean = expr.replace(/[,\s₹]/g, '');
  if (!clean) return null;
  // Allow digits and pure arithmetic operators: + - * / . ( )
  if (!/^[\d+\-*/.()]+$/.test(clean)) return null;
  try {
    const result = new Function(`"use strict"; return (${clean});`)();
    if (typeof result === 'number' && !isNaN(result) && isFinite(result)) {
      return Math.round(result * 100) / 100;
    }
  } catch {
    return null;
  }
  return null;
};

export const getTodayLocalDate = (): string => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Ensures any date representation (YYYY-MM-DD or DD-MM-YYYY) is converted to YYYY-MM-DD
 */
export const toInputDate = (d?: string): string => {
  if (!d) return getTodayLocalDate();
  const str = String(d).trim();
  const dmyMatch = str.match(/^(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = dmyMatch[3];
    return `${year}-${month}-${day}`;
  }
  const ymdMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (ymdMatch) {
    const year = ymdMatch[1];
    const month = ymdMatch[2].padStart(2, '0');
    const day = ymdMatch[3].padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return str.substring(0, 10);
};

const UPI_APPS = [
  { value: 'upi_gpay', label: 'GPay (Google Pay)' },
  { value: 'upi_phonepe', label: 'PhonePe' },
  { value: 'upi_bhim', label: 'BHIM UPI' },
  { value: 'upi_paytm', label: 'Paytm' },
  { value: 'upi_amazonpay', label: 'Amazon Pay' },
  { value: 'upi', label: 'Other UPI' },
];

interface ContainedSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

const ContainedSelect: React.FC<{
  value: string;
  onChange: (value: string) => void;
  options: ContainedSelectOption[];
  placeholder?: string;
  inputStyle: React.CSSProperties;
  activeBorderColor: string;
  activeBg: string;
  activeColor: string;
}> = ({
  value,
  onChange,
  options,
  placeholder = 'Select',
  inputStyle,
  activeBorderColor,
  activeBg,
  activeColor,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const selectedOpt = options.find(o => o.value === value);

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%', minWidth: 0 }}>
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        style={{
          ...inputStyle,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          cursor: 'pointer',
          textAlign: 'left',
          borderColor: open ? activeBorderColor : (inputStyle.borderColor || 'var(--border-color)'),
          boxShadow: open ? `0 0 0 3px ${activeBg}` : 'none',
        }}
      >
        <span
          style={{
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            color: selectedOpt ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}
        >
          {selectedOpt ? selectedOpt.label : placeholder}
        </span>
        <ChevronDown
          size={14}
          style={{
            flexShrink: 0,
            color: 'var(--text-secondary)',
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.15s ease',
          }}
        />
      </button>

      {open && (
        <div
          role="listbox"
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            width: '100%',
            boxSizing: 'border-box',
            maxHeight: 190,
            overflowY: 'auto',
            overflowX: 'hidden',
            background: 'var(--bg-input)',
            border: '1px solid var(--border-color)',
            borderRadius: 10,
            boxShadow: 'var(--glass-shadow)',
            zIndex: 60,
            padding: 4,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          {options.map(opt => {
            const isSelected = opt.value === value;
            return (
              <button
                key={`${opt.value}-${opt.label}`}
                type="button"
                disabled={opt.disabled}
                onClick={() => {
                  if (opt.disabled) return;
                  onChange(opt.value);
                  setOpen(false);
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '8px 10px',
                  borderRadius: 7,
                  border: 'none',
                  background: isSelected ? activeBg : 'transparent',
                  color: opt.disabled
                    ? 'var(--text-muted)'
                    : isSelected
                    ? activeColor
                    : 'var(--text-primary)',
                  fontSize: 12.5,
                  fontWeight: isSelected ? 700 : 500,
                  lineHeight: 1.35,
                  whiteSpace: 'normal',
                  wordBreak: 'break-word',
                  cursor: opt.disabled ? 'not-allowed' : 'pointer',
                  transition: 'background 0.12s ease',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const TransactionModal: React.FC<TransactionModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialCategory,
  initialSubcategory,
  initialType,
  initialPaymentMode,
  initialCard,
  initialDate,
  entryKind = 'actual',
  onCustomSubmit,
  onDelete,
  transactionToEdit,
}) => {
  const isEditing = Boolean(transactionToEdit && transactionToEdit.id);
  const isExpectedMode = entryKind === 'expected';
  const { user } = useAuth();

  const [categoriesByType, setCategoriesByType] = useState<Record<TransactionType, Record<string, string[]>>>(() =>
    categoryService.getCachedCategoriesByType(user?.email)
  );

  const [type, setType] = useState<TransactionType>('expense');
  const [date, setDate] = useState<string>(() => getTodayLocalDate());
  const [amount, setAmount] = useState<string>('');
  const [category, setCategory] = useState<string>('Food & Dining');
  const [subcategory, setSubcategory] = useState<string>('Groceries');

  useEffect(() => {
    let isMounted = true;
    categoryService.fetchCategoriesFromDb(user?.email).then((data) => {
      if (isMounted && data && Object.keys(data.expense || {}).length > 0) {
        setCategoriesByType(data);
      }
    });

    const handleSync = (e?: any) => {
      const updated = e?.detail?.categoriesByType || categoryService.getCachedCategoriesByType(user?.email);
      if (isMounted && updated) {
        setCategoriesByType(updated);
      }
    };

    window.addEventListener('fintrack-categories-changed', handleSync);
    window.addEventListener('fintrack-category-updated', handleSync);
    return () => {
      isMounted = false;
      window.removeEventListener('fintrack-categories-changed', handleSync);
      window.removeEventListener('fintrack-category-updated', handleSync);
    };
  }, [user?.email, isOpen]);
  const [isCustomSubcategory, setIsCustomSubcategory] = useState<boolean>(false);
  const [customSubcategoryText, setCustomSubcategoryText] = useState<string>('');
  const [selectedLoanId, setSelectedLoanId] = useState<string>('');

  const activeMyLoans = useMemo<LoanModel[]>(() => {
    if (!isOpen) return [];
    // Only show direct bank My Loans (credit card loans are paid via the card bill, not individually)
    return loanService.getLoans(user?.email).filter(
      l => l.status !== 'closed' && l.includeInNetWorth !== false && l.repaymentSource !== 'credit_card'
    );
  }, [isOpen, user?.email]);
  const [paymentMode, setPaymentMode] = useState<'upi' | 'cash' | 'bank_transfer' | 'debit' | 'credit'>('upi');
  const [selectedDebitCard, setSelectedDebitCard] = useState<string>('');
  const [upiApp, setUpiApp] = useState<string>('upi_gpay');
  const [bankAccounts, setBankAccounts] = useState(() => bankAccountService.getActiveAccounts(user?.email));
  const [mobilePickerType, setMobilePickerType] = useState<'category' | 'subcategory' | null>(null);
  const isMobileModal = typeof window !== 'undefined' && window.innerWidth <= 768;
  const [selectedBankMode, setSelectedBankMode] = useState<string>('');

  useEffect(() => {
    const handleAccUpdated = () => {
      setBankAccounts(bankAccountService.getActiveAccounts(user?.email));
    };
    window.addEventListener('fintrack-accounts-updated', handleAccUpdated);
    return () => window.removeEventListener('fintrack-accounts-updated', handleAccUpdated);
  }, [user]);
  const [card, setCard] = useState<string>('');
  const [activeCards, setActiveCards] = useState<CardModel[]>(() => cardService.getActiveCards());

  useEffect(() => {
    const handleCardsUpdated = () => {
      setActiveCards(cardService.getActiveCards());
    };
    window.addEventListener('fintrack-cards-updated', handleCardsUpdated);
    return () => window.removeEventListener('fintrack-cards-updated', handleCardsUpdated);
  }, []);
  const [description, setDescription] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const activeConfig = TYPE_CONFIGS[type] || TYPE_CONFIGS.expense;

  const currencySymbol = useMemo(() => {
    try {
      return localStorage.getItem('fintrack_currency_symbol') || '₹';
    } catch {
      return '₹';
    }
  }, [isOpen]);

  // Live calculator calculation for amount box
  const evaluatedAmount = useMemo(() => {
    if (/[\+\-\*\/]/.test(amount)) {
      return evaluateMathExpression(amount);
    }
    return null;
  }, [amount]);

  const handleAmountBlur = () => {
    if (evaluatedAmount != null) {
      setAmount(String(evaluatedAmount));
    }
  };

  const handleAmountKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (evaluatedAmount != null) {
        e.preventDefault();
        setAmount(String(evaluatedAmount));
      }
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    if (transactionToEdit) {
      const rawType = String(transactionToEdit.type || '').toLowerCase();
      const existingCategory = String(transactionToEdit.category || '').trim();
      const editType: TransactionType =
        rawType === 'savings' || ['Investments', 'Savings', 'Mutual Funds', 'Emergency Fund'].includes(existingCategory)
          ? 'savings'
          : rawType === 'income' || ['Salary', 'Bonus & Incentives', 'Other Income', 'Freelance & Business'].includes(existingCategory)
          ? 'income'
          : 'expense';
      setType(editType);

      setDate(toInputDate(transactionToEdit.date));
      const displayAmt = transactionToEdit.amount != null
        ? Math.round(currencyService.convertFromBase(Number(transactionToEdit.amount)) * 100) / 100
        : '';
      setAmount(displayAmt !== '' ? String(displayAmt) : '');

      const typeMap = categoriesByType[editType] || categoriesByType.expense || {};
      const availableCategories = Object.keys(typeMap).filter(c => !deletedSet.has(c.toLowerCase()));
      const defaultCategory = availableCategories[0] || 'Food & Dining';
      const cat = existingCategory || defaultCategory;
      setCategory(cat);

      const knownSubcategories = typeMap[cat] || [];
      const sub = transactionToEdit.subcategory || '';
      if (sub && !knownSubcategories.includes(sub)) {
        setSubcategory('Other');
        setIsCustomSubcategory(true);
        setCustomSubcategoryText(sub);
      } else {
        setSubcategory(sub || knownSubcategories[0] || 'Other');
        setIsCustomSubcategory(false);
        setCustomSubcategoryText('');
      }

      const pm = (transactionToEdit.paymentMode || 'upi').toLowerCase();
      const accounts = bankAccountService.getActiveAccounts(user?.email);
      const firstBankVal = accounts[0]
        ? `bank_${accounts[0].bankName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${accounts[0].accountNumberLast4}`
        : 'bank_transfer';

      const allDebitCards = accounts.flatMap(acc =>
        (acc.debitCards || []).map(dc => ({
          value: `debit_${dc.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${dc.last4}`,
          label: `${dc.name} ••${dc.last4} (${acc.bankName})`
        }))
      );
      const firstDebitVal = allDebitCards[0]?.value || 'debit_card';

      if (pm === 'cash') {
        setPaymentMode('cash');
        setUpiApp('upi_gpay');
        setSelectedBankMode(firstBankVal);
        setSelectedDebitCard(firstDebitVal);
      } else if (pm === 'credit' || pm === 'credit card' || pm === 'credit_card' || pm === 'card' || pm.startsWith('cc_')) {
        setPaymentMode('credit');
        setUpiApp('upi_gpay');
        setSelectedBankMode(firstBankVal);
        setSelectedDebitCard(firstDebitVal);
      } else if (pm.startsWith('debit')) {
        setPaymentMode('debit');
        setSelectedDebitCard(pm);
        setUpiApp('upi_gpay');
        setSelectedBankMode(firstBankVal);
      } else if (pm.startsWith('bank_') || pm === 'bank_transfer' || pm === 'netbanking') {
        setPaymentMode('bank_transfer');
        setSelectedBankMode(pm.startsWith('bank_') ? pm : firstBankVal);
        setUpiApp('upi_gpay');
        setSelectedDebitCard(firstDebitVal);
      } else {
        setPaymentMode('upi');
        const matchedUpi = UPI_APPS.find(u => u.value === pm);
        setUpiApp(matchedUpi ? matchedUpi.value : 'upi');
        setSelectedBankMode(firstBankVal);
        setSelectedDebitCard(firstDebitVal);
      }
      setCard(transactionToEdit.card || '');
      setDescription(transactionToEdit.description || '');
      setError(null);
    } else {
      let defaultTypePref = (localStorage.getItem('fintrack-default-transaction-type') as TransactionType) || 'expense';
      if (!['expense', 'income', 'savings'].includes(defaultTypePref)) defaultTypePref = 'expense';
      const startingType: TransactionType =
        initialType === 'income'
          ? 'income'
          : initialType === 'savings'
          ? 'savings'
          : initialType === 'expense'
          ? 'expense'
          : defaultTypePref;
      setType(startingType);

      const typeMap = categoriesByType[startingType] || categoriesByType.expense || {};
      const savedCategory = localStorage.getItem('fintrack-default-category');
      const deletedSet = getDeletedCategorySet(user?.email);
      const availableCategories = Object.keys(typeMap).filter(c => !deletedSet.has(c.toLowerCase()));
      const fallbackCat = availableCategories[0] || 'Food & Dining';
      const defaultCategory = (savedCategory && typeMap[savedCategory] && !deletedSet.has(savedCategory.toLowerCase())) ? savedCategory : fallbackCat;
      const cat = (initialCategory && (!deletedSet.has(initialCategory.toLowerCase()) || typeMap[initialCategory]))
        ? initialCategory
        : defaultCategory;
      setCategory(cat);

      const options = typeMap[cat] || ['Other'];
      const defaultSub = initialSubcategory || options[0] || 'Other';
      setSubcategory(defaultSub);
      setIsCustomSubcategory(defaultSub === 'Other');
      setCustomSubcategoryText('');

      const defaultMode = (initialPaymentMode || localStorage.getItem('fintrack-default-payment-mode') || 'upi').toLowerCase();
      const accounts = bankAccountService.getActiveAccounts(user?.email);
      setBankAccounts(accounts);
      const firstBankVal = accounts[0]
        ? `bank_${accounts[0].bankName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${accounts[0].accountNumberLast4}`
        : 'bank_transfer';

      if (defaultMode === 'cash') {
        setPaymentMode('cash');
        setUpiApp('upi_gpay');
        setSelectedBankMode(firstBankVal);
      } else if (defaultMode === 'credit' || defaultMode === 'credit card' || defaultMode === 'credit_card' || defaultMode.startsWith('cc_')) {
        setPaymentMode('credit');
        setUpiApp('upi_gpay');
        setSelectedBankMode(firstBankVal);
      } else if (defaultMode.startsWith('bank_') || defaultMode === 'bank_transfer' || defaultMode === 'netbanking' || defaultMode.startsWith('debit_') || defaultMode === 'debit') {
        setPaymentMode('bank_transfer');
        setSelectedBankMode(defaultMode.startsWith('bank_') ? defaultMode : firstBankVal);
        setUpiApp('upi_gpay');
      } else {
        setPaymentMode('upi');
        const matchedUpi = UPI_APPS.find(u => u.value === defaultMode);
        setUpiApp(matchedUpi ? matchedUpi.value : 'upi_gpay');
        setSelectedBankMode(firstBankVal);
      }

      const currentActiveCards = cardService.getActiveCards();
      const defCard = initialCard || localStorage.getItem('fintrack-default-card') || currentActiveCards[0]?.name || '';
      setCard(defCard);

      const defaultDesc = localStorage.getItem('fintrack-default-note') || '';
      setDescription(defaultDesc);

      setDate(initialDate ? toInputDate(initialDate) : getTodayLocalDate());
      setAmount('');
      setError(null);
    }
  }, [isOpen, initialCategory, initialSubcategory, initialType, initialPaymentMode, initialCard, initialDate, transactionToEdit, categoriesByType]);

  if (!isOpen) return null;

  const handleTypeChange = (newType: TransactionType) => {
    setType(newType);
    const typeMap = categoriesByType[newType] || {};
    const deletedSet = getDeletedCategorySet(user?.email);
    const availableCategories = Object.keys(typeMap).filter(c => !deletedSet.has(c.toLowerCase()));
    if (!typeMap[category] || !availableCategories.includes(category)) {
      const defaultCat = availableCategories[0] || Object.keys(typeMap)[0] || 'General';
      setCategory(defaultCat);
      const defaultSub = typeMap[defaultCat]?.[0] || 'Other';
      setSubcategory(defaultSub);
      setIsCustomSubcategory(defaultSub === 'Other');
      setCustomSubcategoryText('');
    }
  };

  const handleCategoryChange = (newCat: string) => {
    setCategory(newCat);
    const typeMap = categoriesByType[type] || {};
    const options = typeMap[newCat] || ['Other'];
    const defaultSub = options[0] || 'Other';
    setSubcategory(defaultSub);
    setIsCustomSubcategory(defaultSub === 'Other');
    if (defaultSub !== 'Other') {
      setCustomSubcategoryText('');
    }
  };

  const handleSubcategoryChange = (newSub: string) => {
    setSubcategory(newSub);
    if (newSub === 'Other') {
      setIsCustomSubcategory(true);
    } else {
      setIsCustomSubcategory(false);
      setCustomSubcategoryText('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const evaluated = evaluateMathExpression(amount);
    const finalNumericAmount = evaluated != null ? evaluated : Number(amount);

    if (amount.trim() === '' || isNaN(finalNumericAmount) || finalNumericAmount < 0) {
      setError('Please enter a valid amount (0 or greater, e.g. 500 or 1700+100)');
      return;
    }

    const finalSubcategory = isCustomSubcategory
      ? customSubcategoryText.trim() || 'General'
      : subcategory;

    setSubmitting(true);
    setError(null);
    const linkedLoanToMarkPaid = !isEditing ? selectedLoanId : '';

    const resolvedPaymentMode =
      paymentMode === 'upi'
        ? (upiApp || 'upi')
        : paymentMode === 'bank_transfer'
        ? (selectedBankMode || 'bank_transfer')
        : paymentMode === 'debit'
        ? (selectedDebitCard || 'debit_card')
        : paymentMode;

    const payload = {
      date: toInputDate(date),
      type,
      category,
      subcategory: finalSubcategory,
      amount: Math.round(currencyService.convertToBase(finalNumericAmount) * 100) / 100,
      paymentMode: resolvedPaymentMode,
      card: paymentMode === 'credit' ? (card || activeCards[0]?.name || null) : null,
      description,
    };

    try {
      if (onCustomSubmit) {
        await onCustomSubmit(payload);
        playNotificationChime();
        showToast({
          title: isExpectedMode
            ? (isEditing ? 'Expected Transaction Updated' : 'Expected Transaction Added')
            : (isEditing ? 'Transaction Updated' : 'Transaction Recorded'),
          message: `${type.toUpperCase()}: ${currencyService.format(finalNumericAmount)} for ${category} (${finalSubcategory})`,
          type: 'success'
        });
        onSuccess();
        onClose();
        return;
      }

      if (isEditing && transactionToEdit?.id) {
        bankAccountService.applyTransactionImpact(transactionToEdit, true, user?.email);
        cardService.applyTransactionImpact(transactionToEdit, true, user?.email);
        try {
          await api.put(`/transactions/${transactionToEdit.id}`, payload);
        } catch (err: any) {
          console.warn('PUT failed, falling back to delete + post:', err);
          await api.delete(`/transactions/${transactionToEdit.id}`);
          await api.post('/transactions', payload);
        }
      } else {
        await api.post('/transactions', payload);
      }
      bankAccountService.applyTransactionImpact(payload, false, user?.email);
      cardService.applyTransactionImpact(payload, false, user?.email);
      if (linkedLoanToMarkPaid) {
        loanService.markNextEmiPaid(linkedLoanToMarkPaid, user?.email);
        setSelectedLoanId('');
      }
      playNotificationChime();
      showToast({
        title: isEditing ? 'Transaction Updated' : 'Transaction Recorded',
        message: `${type.toUpperCase()}: ${currencyService.format(finalNumericAmount)} for ${category} (${finalSubcategory})`,
        type: 'success'
      });
      api.post('/user/log-action', {
        action: isEditing ? 'EDIT_TRANSACTION' : 'ADD_TRANSACTION',
        details: `${type.toUpperCase()}: ${currencyService.format(finalNumericAmount)} in ${category}`
      }).catch(() => {});
      window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(
        err.response?.data?.message ||
          (isEditing ? 'Failed to update transaction' : 'Failed to save transaction'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const currentTypeCategories = categoriesByType[type] || {};
  const deletedSet = getDeletedCategorySet(user?.email);
  const rawList = Array.from(new Set([...Object.keys(currentTypeCategories), category].filter(Boolean)));
  const categoryList = rawList.filter(c => !deletedSet.has(c.toLowerCase()) || c === category);
  const subcategoryList = Array.from(
    new Set([...(currentTypeCategories[category] || []), subcategory, 'Other'].filter(Boolean)),
  );

  const inputStyle: React.CSSProperties = {
    width: '100%',
    minWidth: 0,
    maxWidth: '100%',
    boxSizing: 'border-box',
    padding: '10px 14px',
    background: 'var(--bg-input, #161f30)',
    border: '1px solid var(--border-color, rgba(255, 255, 255, 0.1))',
    borderRadius: 9,
    color: 'var(--text-primary, #f8fafc)',
    fontSize: 13,
    outline: 'none',
    transition: 'border-color 0.2s ease, box-shadow 0.2s ease',
  };

  const selectStyle: React.CSSProperties = {
    ...inputStyle,
    cursor: 'pointer',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-container"
        style={{
          width: '100%',
          maxWidth: 520,
          boxSizing: 'border-box',
          overflowX: 'hidden',
          border: `1px solid ${activeConfig.cardBorder}`,
          boxShadow: activeConfig.cardShadow,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid var(--border-color)',
            paddingBottom: 16,
            marginBottom: 20,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                display: 'grid',
                placeItems: 'center',
                background: activeConfig.bg,
                border: `1px solid ${activeConfig.borderColor}`,
                color: activeConfig.color,
                transition: 'all 0.25s ease',
              }}
            >
              {activeConfig.icon}
            </div>
            <div>
              <h2
                style={{
                  margin: 0,
                  fontSize: 18,
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                  letterSpacing: '-0.3px',
                }}
              >
                {isExpectedMode
                  ? (isEditing ? 'Update Expected Transaction' : 'Add Expected Transaction')
                  : (isEditing ? 'Update Transaction' : 'Add New Transaction')}
              </h2>
              <p
                style={{
                  fontSize: 10.5,
                  color: 'var(--text-secondary)',
                  margin: '2px 0 0',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}
              >
                {isExpectedMode
                  ? (isEditing
                      ? 'Modify planned transaction details in your budget forecast'
                      : 'Plan an expected income, expense, or savings item')
                  : (isEditing
                      ? 'Modify transaction details in your personal financial record'
                      : 'Log income, savings, or expense into your personal financial record')}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 6,
              borderRadius: 8,
              transition: 'all 0.2s ease',
            }}
            title="Close modal"
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--text-primary)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
          >
            <X size={18} />
          </button>
        </div>

        {/* Error banner */}
        {error && (
          <div
            style={{
              background: 'rgba(239, 68, 68, 0.15)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              color: '#EF4444',
              padding: '10px 14px',
              borderRadius: 8,
              fontSize: 13,
              marginBottom: 16,
            }}
          >
            {error}
          </div>
        )}

        {/* Type Selector (Expense, Income, Savings) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr 1fr',
            gap: 10,
            marginBottom: 20,
          }}
        >
          {(['expense', 'income', 'savings'] as TransactionType[]).map((t) => {
            const config = TYPE_CONFIGS[t];
            const isSelected = type === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => handleTypeChange(t)}
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: isSelected
                    ? `1px solid ${config.borderColor}`
                    : '1px solid rgba(255, 255, 255, 0.08)',
                  background: isSelected ? config.bg : 'var(--bg-secondary, rgba(15, 23, 42, 0.55))',
                  color: isSelected ? config.color : 'var(--text-secondary)',
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 7,
                  boxShadow: isSelected ? config.shadow : 'none',
                  transition: 'all 0.2s ease',
                }}
              >
                {config.icon}
                <span>{config.label}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Row 1: Date & Amount */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 12 }}>
            <div>
              <label
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  marginBottom: 6,
                }}
              >
                <Calendar size={13} style={{ color: activeConfig.color }} />
                <span>Date</span>
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                style={inputStyle}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor = activeConfig.borderColor;
                  e.currentTarget.style.boxShadow = `0 0 0 3px ${activeConfig.bg}`;
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
                  e.currentTarget.style.boxShadow = 'none';
                }}
                required
              />
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                <label
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <IndianRupee size={13} style={{ color: activeConfig.color }} />
                  <span>Amount</span>
                </label>
              </div>

              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span
                  style={{
                    position: 'absolute',
                    left: 12,
                    color: activeConfig.color,
                    fontWeight: 700,
                    fontSize: 14,
                    pointerEvents: 'none',
                  }}
                >
                  {currencySymbol}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00 (e.g. 1700+100)"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  onBlur={handleAmountBlur}
                  onKeyDown={handleAmountKeyDown}
                  style={{
                    ...inputStyle,
                    paddingLeft: 30,
                    paddingRight: evaluatedAmount != null ? 90 : 14,
                    fontWeight: 600,
                    fontSize: 14,
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = activeConfig.borderColor;
                    e.currentTarget.style.boxShadow = `0 0 0 3px ${activeConfig.bg}`;
                  }}
                  required
                />

                {evaluatedAmount != null && (
                  <div
                    style={{
                      position: 'absolute',
                      right: 8,
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: activeConfig.bg,
                      border: `1px solid ${activeConfig.borderColor}`,
                      color: activeConfig.color,
                      fontSize: 12,
                      fontWeight: 700,
                      pointerEvents: 'none',
                    }}
                    title="Calculated total"
                  >
                    = {currencySymbol}{evaluatedAmount.toLocaleString()}
                  </div>
                )}
              </div>

              {/* Quick Amount Chips */}
              <div style={{ display: 'flex', gap: 3, marginTop: 6, flexWrap: 'nowrap', width: '100%', minWidth: 0 }}>
                {[10, 20, 50, 100, 1000].map((quick) => (
                  <button
                    key={quick}
                    type="button"
                    onClick={() => {
                      const cur = (evaluateMathExpression(amount) ?? Number(amount)) || 0;
                      setAmount(String(cur + quick));
                    }}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: '2px 2px',
                      fontSize: 9,
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      textAlign: 'center',
                      borderRadius: 5,
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-input)',
                      color: 'var(--text-secondary, #94a3b8)',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = activeConfig.borderColor;
                      e.currentTarget.style.color = activeConfig.color;
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                      e.currentTarget.style.color = 'var(--text-secondary, #94a3b8)';
                    }}
                  >
                    +{currencySymbol}{quick.toLocaleString()}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Row 2: Category & Subcategory */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 12 }}>
            <div>
              <label
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  marginBottom: 6,
                }}
              >
                <Tag size={13} style={{ color: activeConfig.color }} />
                <span>Category</span>
              </label>
              {isMobileModal ? (
                <button
                  type="button"
                  onClick={() => setMobilePickerType('category')}
                  style={{
                    ...inputStyle,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    textAlign: 'left',
                    width: '100%'
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{category}</span>
                  <ChevronDown size={14} style={{ flexShrink: 0, opacity: 0.7 }} />
                </button>
              ) : (
                <select
                  value={category}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  style={{
                    ...inputStyle,
                    cursor: 'pointer',
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = activeConfig.borderColor;
                    e.currentTarget.style.boxShadow = `0 0 0 3px ${activeConfig.bg}`;
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
                    e.currentTarget.style.boxShadow = 'none';
                  }}
                >
                  {categoryList.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  marginBottom: 6,
                }}
              >
                <Layers size={13} style={{ color: activeConfig.color }} />
                <span>Subcategory</span>
              </label>
              {isMobileModal ? (
                <button
                  type="button"
                  onClick={() => setMobilePickerType('subcategory')}
                  style={{
                    ...inputStyle,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    textAlign: 'left',
                    width: '100%'
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{subcategory}</span>
                  <ChevronDown size={14} style={{ flexShrink: 0, opacity: 0.7 }} />
                </button>
              ) : (
                <select
                  value={subcategory}
                  onChange={(e) => handleSubcategoryChange(e.target.value)}
                  style={{
                    ...inputStyle,
                    cursor: 'pointer',
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = activeConfig.borderColor;
                    e.currentTarget.style.boxShadow = `0 0 0 3px ${activeConfig.bg}`;
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
                    e.currentTarget.style.boxShadow = 'none';
                  }}
                >
                  {subcategoryList.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              )}

              {mobilePickerType && (
                <div
                  onClick={() => setMobilePickerType(null)}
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
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      width: '100%',
                      maxWidth: 340,
                      maxHeight: '65vh',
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
                        {mobilePickerType === 'category' ? 'Select Category' : 'Select Subcategory'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setMobilePickerType(null)}
                        style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2 }}
                      >
                        <X size={16} />
                      </button>
                    </div>
                    <div style={{ overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 6, paddingRight: 2 }}>
                      {(mobilePickerType === 'category' ? categoryList : subcategoryList).map((item) => {
                        const isSelected = (mobilePickerType === 'category' ? category : subcategory) === item;
                        return (
                          <button
                            key={item}
                            type="button"
                            onClick={() => {
                              if (mobilePickerType === 'category') handleCategoryChange(item);
                              else handleSubcategoryChange(item);
                              setMobilePickerType(null);
                            }}
                            style={{
                              width: '100%',
                              textAlign: 'left',
                              padding: '9px 12px',
                              borderRadius: 8,
                              border: `1px solid ${isSelected ? activeConfig.borderColor : 'var(--border-color)'}`,
                              background: isSelected ? activeConfig.bg : 'var(--bg-input)',
                              color: isSelected ? activeConfig.color : 'var(--text-primary)',
                              fontSize: 12.5,
                              fontWeight: isSelected ? 700 : 500,
                              cursor: 'pointer'
                            }}
                          >
                            {item}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Quick-Pick Active My Loans (Add mode only — auto-fills Subcategory, Amount & marks EMI Paid on save) */}
          {!isEditing && type === 'expense' && activeMyLoans.length > 0 && /debt|loan|emi/i.test(category) && (
            <div style={{ padding: '10px 12px', borderRadius: 10, background: 'rgba(99, 102, 241, 0.08)', border: '1px solid rgba(99, 102, 241, 0.25)' }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: '#818CF8', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>
                Quick-Pick Active My Loan ({activeMyLoans.length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {activeMyLoans.map(l => {
                  const m = calculateLoanEMIs(l);
                  const sch = generateEmiSchedule(l, m);
                  const next = sch.find(s => s.status !== 'paid');
                  const nextAmt = next ? (next.emiAmount || m.emi) : m.emi;
                  const isPicked = selectedLoanId === l.id;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        setSelectedLoanId(isPicked ? '' : l.id);
                        if (!isPicked) {
                          setAmount(String(Math.round(nextAmt)));
                          if (l.repaymentSource === 'credit_card') {
                            setPaymentMode('credit');
                            if (l.linkedCardName) setCard(l.linkedCardName);
                          } else {
                            setPaymentMode('bank_transfer');
                          }
                          setSubcategory('Other');
                          setIsCustomSubcategory(true);
                          setCustomSubcategoryText(l.name);
                          setDescription(`${l.name}${next ? ` (EMI ${next.index}/${m.totalEmis})` : ''}`);
                        }
                      }}
                      style={{
                        padding: '4px 9px',
                        borderRadius: 999,
                        fontSize: 11,
                        fontWeight: 700,
                        cursor: 'pointer',
                        background: isPicked ? '#6366F1' : 'rgba(255, 255, 255, 0.06)',
                        color: isPicked ? '#FFFFFF' : 'var(--text-primary)',
                        border: isPicked ? '1px solid #6366F1' : '1px solid rgba(99, 102, 241, 0.3)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5
                      }}
                    >
                      <span>{l.name}</span>
                      <span style={{ opacity: 0.85, fontSize: 10 }}>
                        {currencyService.format(nextAmt)}{l.repaymentSource === 'credit_card' ? ' • CC' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Custom Subcategory Text Input */}
          {isCustomSubcategory && (
            <div>
              <label
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  display: 'block',
                  marginBottom: 6,
                }}
              >
                Custom Subcategory Name
              </label>
              <input
                type="text"
                value={customSubcategoryText}
                onChange={(e) => setCustomSubcategoryText(e.target.value)}
                placeholder="e.g. Special Holiday Gift"
                style={inputStyle}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor = activeConfig.borderColor;
                  e.currentTarget.style.boxShadow = `0 0 0 3px ${activeConfig.bg}`;
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
                  e.currentTarget.style.boxShadow = 'none';
                }}
              />
            </div>
          )}

          {/* Row 3: Payment Mode & Contextual Sub-Selector */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: paymentMode !== 'cash' ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)',
              gap: 12,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <label
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  marginBottom: 6,
                }}
              >
                <CreditCard size={13} style={{ color: activeConfig.color }} />
                <span>Payment Mode</span>
              </label>
              <ContainedSelect
                value={paymentMode}
                onChange={(val) => {
                  const newMode = val as 'upi' | 'cash' | 'bank_transfer' | 'debit' | 'credit';
                  setPaymentMode(newMode);
                  if (newMode === 'credit' && (!card || !activeCards.some(c => c.name === card))) {
                    setCard(activeCards[0]?.name || '');
                  }
                  if (newMode === 'debit' && !selectedDebitCard) {
                    const firstDc = bankAccounts.flatMap(acc =>
                      (acc.debitCards || []).map(dc => `debit_${dc.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${dc.last4}`)
                    )[0];
                    setSelectedDebitCard(firstDc || 'debit_card');
                  }
                  if (newMode === 'bank_transfer' && !selectedBankMode) {
                    const firstAcc = bankAccounts[0];
                    setSelectedBankMode(
                      firstAcc
                        ? `bank_${firstAcc.bankName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${firstAcc.accountNumberLast4}`
                        : 'bank_transfer'
                    );
                  }
                }}
                options={[
                  { value: 'upi', label: 'UPI' },
                  { value: 'cash', label: 'Cash' },
                  { value: 'bank_transfer', label: 'Bank Transfer' },
                  { value: 'debit', label: 'Debit Card' },
                  { value: 'credit', label: 'Credit Card' },
                ]}
                inputStyle={selectStyle}
                activeBorderColor={activeConfig.borderColor}
                activeBg={activeConfig.bg}
                activeColor={activeConfig.color}
              />
            </div>

            {paymentMode === 'debit' && (
              <div style={{ minWidth: 0 }}>
                <label
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    display: 'block',
                    marginBottom: 6,
                  }}
                >
                  Select Debit Card
                </label>
                <ContainedSelect
                  value={selectedDebitCard}
                  onChange={setSelectedDebitCard}
                  options={(() => {
                    const allDebitCards = bankAccounts.flatMap(acc =>
                      (acc.debitCards || []).map(dc => ({
                        value: `debit_${dc.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${dc.last4}`,
                        label: `${dc.name} ••${dc.last4} (${acc.bankName})`
                      }))
                    );
                    if (allDebitCards.length === 0) {
                      return [{ value: 'debit_card', label: 'Debit Card (No cards linked in Accounts)' }];
                    }
                    return allDebitCards;
                  })()}
                  inputStyle={selectStyle}
                  activeBorderColor={activeConfig.borderColor}
                  activeBg={activeConfig.bg}
                  activeColor={activeConfig.color}
                />
              </div>
            )}

            {paymentMode === 'upi' && (
              <div style={{ minWidth: 0 }}>
                <label
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    display: 'block',
                    marginBottom: 6,
                  }}
                >
                  Select UPI App
                </label>
                <ContainedSelect
                  value={upiApp}
                  onChange={setUpiApp}
                  options={UPI_APPS}
                  inputStyle={selectStyle}
                  activeBorderColor={activeConfig.borderColor}
                  activeBg={activeConfig.bg}
                  activeColor={activeConfig.color}
                />
              </div>
            )}

            {paymentMode === 'bank_transfer' && (
              <div style={{ minWidth: 0 }}>
                <label
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    display: 'block',
                    marginBottom: 6,
                  }}
                >
                  Select Bank Account
                </label>
                <ContainedSelect
                  value={selectedBankMode}
                  onChange={setSelectedBankMode}
                  options={
                    bankAccounts.length > 0
                      ? bankAccounts.map((acc) => ({
                          value: `bank_${acc.bankName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${acc.accountNumberLast4}`,
                          label: `${acc.bankName} (${acc.accountType} •••• ${acc.accountNumberLast4})`,
                        }))
                      : [{ value: 'bank_transfer', label: 'Bank Transfer (No banks added)' }]
                  }
                  inputStyle={selectStyle}
                  activeBorderColor={activeConfig.borderColor}
                  activeBg={activeConfig.bg}
                  activeColor={activeConfig.color}
                />
              </div>
            )}

            {paymentMode === 'credit' && (
              <div style={{ minWidth: 0 }}>
                <label
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    display: 'block',
                    marginBottom: 6,
                  }}
                >
                  Select Active Card
                </label>
                <ContainedSelect
                  value={card}
                  onChange={setCard}
                  placeholder="Select Card"
                  options={
                    activeCards.length > 0
                      ? activeCards.map((c) => ({
                          value: c.name,
                          label: `${c.name} (•••• ${c.last4})`,
                        }))
                      : [{ value: '', label: 'No active cards configured', disabled: true }]
                  }
                  inputStyle={selectStyle}
                  activeBorderColor={activeConfig.borderColor}
                  activeBg={activeConfig.bg}
                  activeColor={activeConfig.color}
                />
              </div>
            )}
          </div>

          {/* Row 4: Description */}
          <div>
            <label
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                marginBottom: 6,
              }}
            >
              <FileText size={13} style={{ color: activeConfig.color }} />
              <span>Description / Notes</span>
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Monthly apartment rent or grocery bill"
              style={inputStyle}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = activeConfig.borderColor;
                e.currentTarget.style.boxShadow = `0 0 0 3px ${activeConfig.bg}`;
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
                e.currentTarget.style.boxShadow = 'none';
              }}
            />
          </div>

          {/* Actions Footer */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: isEditing && onDelete ? 'space-between' : 'flex-end',
              gap: 12,
              marginTop: 8,
              paddingTop: 12,
              borderTop: '1px solid rgba(255, 255, 255, 0.07)',
            }}
          >
            {isEditing && onDelete ? (
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  setSubmitting(true);
                  try {
                    await onDelete();
                    onSuccess();
                    onClose();
                  } catch (err: any) {
                    setError(err?.message || 'Failed to delete item');
                  } finally {
                    setSubmitting(false);
                  }
                }}
                style={{
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  color: '#ef4444',
                  padding: '10px 16px',
                  borderRadius: 9,
                  cursor: submitting ? 'not-allowed' : 'pointer',
                  fontWeight: 700,
                  fontSize: 13,
                  transition: 'all 0.2s ease',
                }}
              >
                Delete
              </button>
            ) : null}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                color: 'var(--text-secondary, #94a3b8)',
                padding: '10px 18px',
                borderRadius: 9,
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: 13,
                transition: 'all 0.2s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.09)';
                e.currentTarget.style.color = 'var(--text-primary, #ffffff)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
                e.currentTarget.style.color = 'var(--text-secondary, #94a3b8)';
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              style={{
                background: activeConfig.buttonGradient,
                boxShadow: activeConfig.buttonShadow,
                color: '#FFFFFF',
                border: 'none',
                padding: '10px 22px',
                borderRadius: 9,
                cursor: submitting ? 'not-allowed' : 'pointer',
                fontWeight: 700,
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                transition: 'all 0.2s ease',
                opacity: submitting ? 0.7 : 1,
              }}
            >
              <Check size={16} />
              <span>
                {submitting
                  ? 'Saving...'
                  : isExpectedMode
                  ? (isEditing ? `Update Expected ${activeConfig.label}` : `Add Expected ${activeConfig.label}`)
                  : isEditing
                  ? `Update ${activeConfig.label}`
                  : `Add ${activeConfig.label}`}
              </span>
            </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
