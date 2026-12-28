import { YearWheelPicker } from '../components/YearWheelPicker';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  CreditCard,
  Plus,
  Trash2,
  AlertCircle,
  CheckCircle,
  TrendingUp,
  Search,
  DollarSign,
  Shield,
  Eye,
  EyeOff,
  Edit3,
  CalendarDays,
  ChevronDown,
  PieChart,
  Activity,
  BarChart2,
  Check,
  Lock,
  Calendar,
  RotateCcw,
  X,
  Filter,
  Share2,
  Printer,
  Copy
} from 'lucide-react';
import { playNotificationChime } from '../services/soundService';
import { getCardArtwork } from '../services/cardArtworkService';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Filler,
  Title,
  Tooltip,
  Legend
} from 'chart.js';
import { Line, Bar } from 'react-chartjs-2';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { currencyService } from '../services/currencyService';
import { cardService, type CardModel } from '../services/cardService';
import { bankAccountService } from '../services/bankAccountService';
import { loanService, type LoanModel, calculateLoanEMIs, generateEmiSchedule } from '../services/loanService';
import { yearService } from '../services/yearService';
import { seedDemoBudgetData } from '../services/demoBudgetSeed';
import { useTheme } from '../context/ThemeContext';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Filler,
  Title,
  Tooltip,
  Legend
);

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const CARD_GRADIENTS = [
  { label: 'Obsidian Midnight', gradient: 'linear-gradient(135deg, #1E293B 0%, #0F172A 60%, #334155 100%)', accent: '#F59E0B' },
  { label: 'Sapphire Ocean', gradient: 'linear-gradient(135deg, #0369A1 0%, #075985 60%, #0C4A6E 100%)', accent: '#38BDF8' },
  { label: 'Emerald Forest', gradient: 'linear-gradient(135deg, #047857 0%, #065F46 60%, #064E3B 100%)', accent: '#34D399' },
  { label: 'Imperial Velvet', gradient: 'linear-gradient(135deg, #831843 0%, #4C0519 60%, #1E1B4B 100%)', accent: '#F43F5E' },
  { label: 'Deep Indigo', gradient: 'linear-gradient(135deg, #1E1B4B 0%, #312E81 50%, #4338CA 100%)', accent: '#818CF8' },
  { label: 'Royal Violet', gradient: 'linear-gradient(135deg, #701A75 0%, #86198F 50%, #A21CAF 100%)', accent: '#E879F9' }
];

const CREDIT_CATEGORIES: Record<string, string[]> = {
  'Food & Dining': ['Restaurants', 'Swiggy/Zomato', 'Groceries', 'Cafes & Fast Food'],
  'Shopping': ['Amazon/Flipkart', 'Clothing & Fashion', 'Electronics', 'Home Decor'],
  'Travel & Fuel': ['Flights & Hotels', 'Fuel & Gas', 'Uber/Ola', 'Train/Metro'],
  'Entertainment': ['Movies & Shows', 'OTT Subscriptions', 'Gaming & Events'],
  'Utilities & Bills': ['Electricity/Water', 'Credit Card Bill Payment', 'Mobile & Wifi Recharge', 'Insurance Premium'],
  'Other Expenses': ['Medical & Pharmacy', 'Fitness & Gym', 'Personal Care', 'General']
};

/**
 * Safely evaluates mathematical expressions like "1500+250", "500*4", "2000-150"
 */
export const evaluateMathExpression = (expr: string): number | null => {
  if (!expr) return null;
  const clean = expr.replace(/[,\s₹]/g, '');
  if (!clean) return null;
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

/**
 * Check if a transaction is a credit card bill payment
 */
export const isBillPaymentTx = (t: any): boolean => {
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

export const CreditCardsView: React.FC = () => {
  const { user } = useAuth();
  const isViewOnly = Boolean(user?.isReadOnly || (user?.isMember && user?.memberPermission === 'VIEW_ONLY'));
  const [isCardLimitModalOpen, setIsCardLimitModalOpen] = useState<boolean>(false);
  const [requestingLimit, setRequestingLimit] = useState<boolean>(false);
  const [limitRequestSuccess, setLimitRequestSuccess] = useState<boolean>(() => {
    return localStorage.getItem(`fintrack_pending_cc_limit_${user?.email}`) === 'true';
  });
  const cardLimit = user?.cardLimit || 2;
  const isEnterprise = (user?.subscriptionTier || '').toUpperCase() === 'ENTERPRISE' || (user?.cardLimit || 0) >= 99;
  const { effectiveTheme } = useTheme();
  const isLight = effectiveTheme === 'light';

  useEffect(() => {
    const checkPendingQuotaRequest = async () => {
      const cached = localStorage.getItem(`fintrack_pending_cc_limit_${user?.email}`);
      if (cached === 'true') {
        setLimitRequestSuccess(true);
      }
      try {
        const res = await api.get('/access-requests/my');
        if (res.data?.success && Array.isArray(res.data.data)) {
          const hasPending = res.data.data.some((r: any) =>
            (r.requestType?.includes('CARD') || r.requestType?.includes('PLAN') || r.requestType?.includes('PRO') || r.requestType?.includes('ENTERPRISE')) && r.status === 'PENDING'
          );
          setLimitRequestSuccess(hasPending);
          if (hasPending) {
            localStorage.setItem(`fintrack_pending_cc_limit_${user?.email}`, 'true');
          } else {
            localStorage.removeItem(`fintrack_pending_cc_limit_${user?.email}`);
          }
        }
      } catch {}
    };
    checkPendingQuotaRequest();
  }, [user]);

  // Synchronized Year State (Points 5 & 6)
  const [selectedYear, setSelectedYear] = useState<number>(() => yearService.getSelectedYear());

  // Multi-Month Filter State: Default to current month (Point 5 & 6)
  const [selectedMonths, setSelectedMonths] = useState<number[]>([new Date().getMonth()]);
  const [isDraggingMonths, setIsDraggingMonths] = useState<boolean>(false);
  const [dragStartMonth, setDragStartMonth] = useState<number | null>(null);

  // Cards state loaded through cardService
  const [cards, setCards] = useState<CardModel[]>(() => cardService.getCards(user?.email));

  // Add-on card modal states
  const [newIsAddon, setNewIsAddon] = useState<boolean>(false);
  const [newPrimaryCardId, setNewPrimaryCardId] = useState<string>('');
  const [newAddonHolderName, setNewAddonHolderName] = useState<string>('');
  const [allLoans, setAllLoans] = useState<LoanModel[]>(() => loanService.getLoans(user?.email));

  // Utilization calculation toggle: Card Only vs Card + Linked Loans & EMI
  const [includeLoansInUtilization, setIncludeLoansInUtilization] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('fintrack_util_with_loans_' + (user?.email || ''));
      if (saved === null) return true;
      return saved === 'true';
    } catch {
      return true;
    }
  });

  const handleToggleLoansUtilization = (withLoans: boolean) => {
    setIncludeLoansInUtilization(withLoans);
    try {
      localStorage.setItem('fintrack_util_with_loans_' + (user?.email || ''), String(withLoans));
    } catch {}
  };

  useEffect(() => {
    const handleLoansChanged = (e: any) => {
      if (e.detail && Array.isArray(e.detail)) {
        setAllLoans(e.detail);
      } else {
        setAllLoans(loanService.getLoans(user?.email));
      }
    };
    window.addEventListener('fintrack-loans-changed', handleLoansChanged);
    return () => window.removeEventListener('fintrack-loans-changed', handleLoansChanged);
  }, [user]);
  const [selectedCardId, setSelectedCardId] = useState<string>('all');
  const [actualTransactions, setActualTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Segmented Type Filter ('all' | 'spends' | 'bills')
  const [ccFilterType, setCcFilterType] = useState<'all' | 'spends' | 'bills'>('all');
  // Date and Amount range filters
  const [ccFromDate, setCcFromDate] = useState<string>('');
  const [ccToDate, setCcToDate] = useState<string>('');
  const [ccMinAmount, setCcMinAmount] = useState<string>('');
  const [ccMaxAmount, setCcMaxAmount] = useState<string>('');
  // Popover state for Date & Amount filter dropdowns
  const [showCcDatePopover, setShowCcDatePopover] = useState<boolean>(false);
  const [showCcAmountPopover, setShowCcAmountPopover] = useState<boolean>(false);
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState<boolean>(false);
  const ccDateFilterRef = useRef<HTMLDivElement>(null);
  const ccAmountFilterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ccDateFilterRef.current && !ccDateFilterRef.current.contains(e.target as Node)) {
        setShowCcDatePopover(false);
      }
      if (ccAmountFilterRef.current && !ccAmountFilterRef.current.contains(e.target as Node)) {
        setShowCcAmountPopover(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const applyCcDatePreset = (preset: 'all' | 'this_month' | 'last_month' | 'last_30' | 'this_year') => {
    const now = new Date();
    if (preset === 'all') {
      setCcFromDate('');
      setCcToDate('');
    } else if (preset === 'this_month') {
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const lastDay = new Date(y, now.getMonth() + 1, 0).getDate();
      setCcFromDate(`${y}-${m}-01`);
      setCcToDate(`${y}-${m}-${String(lastDay).padStart(2, '0')}`);
    } else if (preset === 'last_month') {
      const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const lastDay = new Date(y, d.getMonth() + 1, 0).getDate();
      setCcFromDate(`${y}-${m}-01`);
      setCcToDate(`${y}-${m}-${String(lastDay).padStart(2, '0')}`);
    } else if (preset === 'last_30') {
      const end = now.toISOString().slice(0, 10);
      const start = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
      setCcFromDate(start);
      setCcToDate(end);
    } else if (preset === 'this_year') {
      setCcFromDate(`${selectedYear}-01-01`);
      setCcToDate(`${selectedYear}-12-31`);
    }
  };

  const applyCcAmountPreset = (preset: 'all' | 'under_1k' | '1k_5k' | '5k_20k' | 'above_20k') => {
    if (preset === 'all') {
      setCcMinAmount('');
      setCcMaxAmount('');
    } else if (preset === 'under_1k') {
      setCcMinAmount('');
      setCcMaxAmount('1000');
    } else if (preset === '1k_5k') {
      setCcMinAmount('1000');
      setCcMaxAmount('5000');
    } else if (preset === '5k_20k') {
      setCcMinAmount('5000');
      setCcMaxAmount('20000');
    } else if (preset === 'above_20k') {
      setCcMinAmount('20000');
      setCcMaxAmount('');
    }
  };

  const getCcDateFilterLabel = () => {
    if (ccFromDate && ccToDate) return `${ccFromDate.slice(5)} to ${ccToDate.slice(5)}`;
    if (ccFromDate) return `From ${ccFromDate.slice(5)}`;
    if (ccToDate) return `Until ${ccToDate.slice(5)}`;
    return 'Date Range';
  };

  const getCcAmountFilterLabel = () => {
    const cur = currencyService.getActiveCurrencyConfig().symbol;
    if (ccMinAmount && ccMaxAmount) return `${cur}${ccMinAmount} - ${cur}${ccMaxAmount}`;
    if (ccMinAmount) return `≥ ${cur}${ccMinAmount}`;
    if (ccMaxAmount) return `≤ ${cur}${ccMaxAmount}`;
    return 'Amount Range';
  };

  const hasActiveCcFilters = Boolean(
    searchQuery ||
    categoryFilter !== 'all' ||
    selectedCardId !== 'all' ||
    ccFilterType !== 'all' ||
    ccFromDate ||
    ccToDate ||
    ccMinAmount ||
    ccMaxAmount
  );

  const handleResetCcFilters = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setSelectedCardId('all');
    setCcFilterType('all');
    setCcFromDate('');
    setCcToDate('');
    setCcMinAmount('');
    setCcMaxAmount('');
    setCurrentPage(1);
  };

  // Hovered Card State: Automatically expands on hover, collapses on mouse leave with smooth grace window
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const hoverTimeoutRef = useRef<any>(null);

  const handleCardMouseEnter = (cardId: string) => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    setHoveredCardId(cardId);
  };

  const handleCardMouseLeave = (cardId: string) => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
    }
    hoverTimeoutRef.current = setTimeout(() => {
      setHoveredCardId(prev => (prev === cardId ? null : prev));
    }, 70);
  };

  const [isCategorySectionExpanded, setIsCategorySectionExpanded] = useState<boolean>(true);

  // Chart Display Mode: 'flow' (TradeChart Spline Curve) vs 'bars' (Point 8)
  const [chartMode, setChartMode] = useState<'flow' | 'bars'>('flow');

  // Eye icon revealed state per card (mask/unmask sensitive info)
  const [revealedCards, setRevealedCards] = useState<Record<string, boolean>>({});

  // Centered Delete Card Confirmation Modal
  const [cardToDelete, setCardToDelete] = useState<CardModel | null>(null);

  // Pagination State for Credit Card Transactions Table (Budget & Transactions style)
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // Add Card Spend Modal State (with Calculator amount)
  const [isAddSpendOpen, setIsAddSpendOpen] = useState<boolean>(false);
  const [spendDate, setSpendDate] = useState<string>(new Date().toISOString().substring(0, 10));
  const [spendDesc, setSpendDesc] = useState<string>('');
  const [spendAmount, setSpendAmount] = useState<string>('');
  const [spendCard, setSpendCard] = useState<string>(() => cards[0]?.name || 'HDFC Regalia Gold');
  const [spendCategory, setSpendCategory] = useState<string>('Shopping');
  const [spendSubcategory, setSpendSubcategory] = useState<string>('Amazon/Flipkart');
  const [spendSaving, setSpendSaving] = useState<boolean>(false);
  const [spendError, setSpendError] = useState<string | null>(null);

  // Live calculator calculation for Add Spend amount
  const evaluatedSpendAmount = useMemo(() => {
    if (/[\+\-\*\/]/.test(spendAmount)) {
      return evaluateMathExpression(spendAmount);
    }
    return null;
  }, [spendAmount]);

  const handleSpendAmountBlur = () => {
    if (evaluatedSpendAmount != null) {
      setSpendAmount(String(evaluatedSpendAmount));
    }
  };

  const handleSpendAmountKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (evaluatedSpendAmount != null) {
        e.preventDefault();
        setSpendAmount(String(evaluatedSpendAmount));
      }
    }
  };

  const handleQuickAddSpend = (val: number) => {
    const cur = (evaluateMathExpression(spendAmount) ?? Number(spendAmount)) || 0;
    setSpendAmount(String(cur + val));
  };

  // Add New Card Modal State (Well-arranged boxes)
  const [isAddCardOpen, setIsAddCardOpen] = useState<boolean>(false);
  const [newCardName, setNewCardName] = useState<string>('');
  const [newCardBank, setNewCardBank] = useState<string>('HDFC Bank');
  const [newCardNetwork, setNewCardNetwork] = useState<'Visa' | 'Mastercard' | 'RuPay' | 'Amex'>('Visa');
  const [newCardFullNumber, setNewCardFullNumber] = useState<string>('');
  const [newCardLast4, setNewCardLast4] = useState<string>('');
  const [newCardExpiryMonth, setNewCardExpiryMonth] = useState<number>(12);
  const [newCardExpiryYear, setNewCardExpiryYear] = useState<number>(28);
  const [newCardCvv, setNewCardCvv] = useState<string>('');
  const [newCardLimit, setNewCardLimit] = useState<string>('100000');
  const [newCardBillingDay, setNewCardBillingDay] = useState<number>(15);
  const [newCardDueDay, setNewCardDueDay] = useState<number>(5);
  const [newCardGradientIdx, setNewCardGradientIdx] = useState<number>(0);

  // Edit Card Modal State (Well-arranged boxes)
  const [editingCard, setEditingCard] = useState<CardModel | null>(null);
  const [editName, setEditName] = useState<string>('');
  const [editBank, setEditBank] = useState<string>('');
  const [editNetwork, setEditNetwork] = useState<'Visa' | 'Mastercard' | 'RuPay' | 'Amex'>('Visa');
  const [editFullNumber, setEditFullNumber] = useState<string>('');
  const [editLast4, setEditLast4] = useState<string>('');
  const [editExpiryMonth, setEditExpiryMonth] = useState<number>(12);
  const [editExpiryYear, setEditExpiryYear] = useState<number>(28);
  const [editCvv, setEditCvv] = useState<string>('');
  const [editLimit, setEditLimit] = useState<string>('100000');
  const [editBillingDay, setEditBillingDay] = useState<number>(15);
  const [editDueDay, setEditDueDay] = useState<number>(5);
  const [editGradient, setEditGradient] = useState<string>(CARD_GRADIENTS[0].gradient);
  const [editAccent, setEditAccent] = useState<string>(CARD_GRADIENTS[0].accent);
  const [editFrontImage, setEditFrontImage] = useState<string>('');
  const [editBackImage, setEditBackImage] = useState<string>('');
  const [editPhotoError, setEditPhotoError] = useState<string | null>(null);
  const [editPhotoInfo, setEditPhotoInfo] = useState<string | null>(null);
  const [editPhotoBusy, setEditPhotoBusy] = useState<'front' | 'back' | null>(null);

  // Generate a clean, crisp digital vector-style card graphic from Gemini AI's extracted colors & pattern
  // (Zero raw camera photo, zero bedsheet/shadows, zero printed card numbers/CVV/name!)
  const renderStyledCardArtwork = (design: {
    primaryColor?: string;
    secondaryColor?: string;
    accentColor?: string;
    gradientAngle?: number;
    pattern?: string;
  }, outW = 800, outH = 504): string => {
    const primary = /^#[0-9a-fA-F]{6}$/.test(design.primaryColor || '') ? design.primaryColor! : '#111827';
    const secondary = /^#[0-9a-fA-F]{6}$/.test(design.secondaryColor || '') ? design.secondaryColor! : '#1E293B';
    const accent = /^#[0-9a-fA-F]{6}$/.test(design.accentColor || '') ? design.accentColor! : '#6366F1';
    const angleDeg = typeof design.gradientAngle === 'number' ? design.gradientAngle : 135;
    const pattern = (design.pattern || 'sleek').toLowerCase();

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    // Base directional gradient
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    const cx = outW / 2;
    const cy = outH / 2;
    const len = Math.max(outW, outH) * 0.72;
    const grad = ctx.createLinearGradient(
      cx - Math.cos(rad) * len,
      cy - Math.sin(rad) * len,
      cx + Math.cos(rad) * len,
      cy + Math.sin(rad) * len
    );
    grad.addColorStop(0, primary);
    grad.addColorStop(0.62, secondary);
    grad.addColorStop(1, primary);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outW, outH);

    // Subtle accent radial glow
    const glow = ctx.createRadialGradient(outW * 0.82, outH * 0.22, 10, outW * 0.82, outH * 0.22, outW * 0.65);
    glow.addColorStop(0, `${accent}66`);
    glow.addColorStop(0.55, `${accent}18`);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, outW, outH);

    // Secondary soft bottom-left glow
    const glow2 = ctx.createRadialGradient(outW * 0.14, outH * 0.88, 10, outW * 0.14, outH * 0.88, outW * 0.55);
    glow2.addColorStop(0, `${accent}44`);
    glow2.addColorStop(1, 'transparent');
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, outW, outH);

    // Vector graphic pattern matching the card's design vibe
    ctx.save();
    if (pattern === 'wave' || pattern === 'sleek') {
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        const baseY = outH * (0.28 + i * 0.18);
        ctx.moveTo(-20, baseY);
        ctx.bezierCurveTo(
          outW * 0.28, baseY - 70 + i * 18,
          outW * 0.62, baseY + 85 - i * 16,
          outW + 20, baseY - 24
        );
        ctx.lineTo(outW + 20, outH + 20);
        ctx.lineTo(-20, outH + 20);
        ctx.closePath();
        ctx.fillStyle = i % 2 === 0 ? `${accent}1A` : 'rgba(255,255,255,0.035)';
        ctx.fill();
      }
      // Crisp metallic sweeping arc
      ctx.beginPath();
      ctx.moveTo(outW * 0.18, outH * 0.88);
      ctx.bezierCurveTo(outW * 0.42, outH * 0.22, outW * 0.72, outH * 0.78, outW * 0.96, outH * 0.16);
      ctx.strokeStyle = `${accent}66`;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (pattern === 'geometric') {
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 1.5;
      for (let i = -outH; i < outW + outH; i += 64) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + outH * 0.6, outH);
        ctx.stroke();
      }
      ctx.fillStyle = `${accent}26`;
      ctx.beginPath();
      ctx.moveTo(outW * 0.62, 0);
      ctx.lineTo(outW, 0);
      ctx.lineTo(outW, outH * 0.78);
      ctx.closePath();
      ctx.fill();
    } else if (pattern === 'radial') {
      for (let r = 80; r <= 520; r += 75) {
        ctx.beginPath();
        ctx.arc(outW * 0.78, outH * 0.5, r, 0, Math.PI * 2);
        ctx.strokeStyle = r % 150 === 0 ? `${accent}33` : 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else if (pattern === 'striped') {
      ctx.fillStyle = `${accent}28`;
      for (let x = outW * 0.45; x < outW; x += 48) {
        ctx.save();
        ctx.translate(x, 0);
        ctx.rotate(0.32);
        ctx.fillRect(0, -40, 18, outH + 120);
        ctx.restore();
      }
    } else {
      // Minimal brushed metallic sheen
      const sheen = ctx.createLinearGradient(0, 0, outW, outH);
      sheen.addColorStop(0, 'rgba(255,255,255,0.10)');
      sheen.addColorStop(0.45, 'rgba(255,255,255,0.02)');
      sheen.addColorStop(0.55, 'rgba(255,255,255,0.09)');
      sheen.addColorStop(1, 'transparent');
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, outW, outH);
    }
    ctx.restore();

    // Subtle glass specular highlight across top-left corner
    const spec = ctx.createLinearGradient(0, 0, outW * 0.6, outH * 0.55);
    spec.addColorStop(0, 'rgba(255,255,255,0.14)');
    spec.addColorStop(0.45, 'rgba(255,255,255,0.03)');
    spec.addColorStop(1, 'transparent');
    ctx.fillStyle = spec;
    ctx.fillRect(0, 0, outW, outH);

    // Subtle brand accent stripe along top edge
    ctx.fillStyle = `${accent}CC`;
    ctx.fillRect(0, 0, outW, 6);

    let dataUrl = canvas.toDataURL('image/webp', 0.9);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    }
    return dataUrl;
  };

  // Smart analyze via Gemini Vision AI: extract ONLY the card's graphic design theme (colors & pattern)
  // and generate a crisp digital card artwork — never pasting the raw camera photo or printed numbers!
  const processAndCropCardPhoto = async (
    file: File
  ): Promise<{ dataUrl: string; trimmed: boolean; width: number; height: number; usedAi: boolean; rotateDegrees: number; detectedSide?: string; aiError?: string; gradient?: string; accent?: string; pattern?: string }> => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      throw new Error('Only JPG, PNG, or WebP images are accepted.');
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('Image size must be 5 MB or smaller.');
    }

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not read image file.'));
        el.src = String(reader.result);
      };
      reader.onerror = () => reject(new Error('Failed to load file.'));
      reader.readAsDataURL(file);
    });

    const rawW = img.naturalWidth;
    const rawH = img.naturalHeight;
    if (Math.min(rawW, rawH) < 120) {
      throw new Error(`Image resolution too low (${rawW}×${rawH}). Please use a clearer card photo.`);
    }

    const targetRatio = 1.586;
    const outW = 800;
    const outH = Math.round(outW / targetRatio); // 504px

    // 1. Try Gemini Vision AI endpoint for exact physical card bounding box & upright rotation
    let aiError: string | undefined;
    try {
      const sendMax = 1280;
      const sendScale = Math.min(1, sendMax / Math.max(rawW, rawH));
      const sendCanvas = document.createElement('canvas');
      sendCanvas.width = Math.max(1, Math.round(rawW * sendScale));
      sendCanvas.height = Math.max(1, Math.round(rawH * sendScale));
      const sendCtx = sendCanvas.getContext('2d');
      if (sendCtx) {
        sendCtx.drawImage(img, 0, 0, sendCanvas.width, sendCanvas.height);
        const sendDataUrl = sendCanvas.toDataURL('image/jpeg', 0.82);
        const aiRes = await api.post('/ai/analyze-card-photo', {
          imageBase64: sendDataUrl,
          mimeType: 'image/jpeg'
        }, { timeout: 28000 });

        const analysis = aiRes.data?.data;
        if (aiRes.data?.success && analysis?.found) {
          const primaryColor = /^#[0-9a-fA-F]{6}$/.test(analysis.primaryColor || '') ? analysis.primaryColor : '#111827';
          const secondaryColor = /^#[0-9a-fA-F]{6}$/.test(analysis.secondaryColor || '') ? analysis.secondaryColor : '#1E293B';
          const accentColor = /^#[0-9a-fA-F]{6}$/.test(analysis.accentColor || '') ? analysis.accentColor : '#6366F1';
          const gradientAngle = typeof analysis.gradientAngle === 'number' ? analysis.gradientAngle : 135;
          const pattern = analysis.pattern || 'sleek';

          const dataUrl = renderStyledCardArtwork({
            primaryColor,
            secondaryColor,
            accentColor,
            gradientAngle,
            pattern
          }, outW, outH);

          return {
            dataUrl,
            trimmed: true,
            width: outW,
            height: outH,
            usedAi: true,
            rotateDegrees: 0,
            detectedSide: analysis.side && analysis.side !== 'unknown' ? analysis.side : undefined,
            gradient: `linear-gradient(${gradientAngle}deg, ${primaryColor} 0%, ${secondaryColor} 65%, ${primaryColor} 100%)`,
            accent: accentColor,
            pattern
          };
        } else {
          aiError = aiRes.data?.message || (analysis && !analysis.found ? 'Card not detected in image' : 'Invalid AI response');
        }
      }
    } catch (aiErr: any) {
      const status = aiErr?.response?.status;
      aiError = aiErr?.response?.data?.message || (status ? `HTTP ${status}` : aiErr?.message) || 'AI request failed';
      console.debug('Gemini card photo analysis unavailable, falling back to local crop:', aiError);
    }

    // 2. Fallback: Local canvas auto-rotate & uniform border trim

    // Accept ANY orientation (portrait, square, or landscape) — auto-rotate portrait photos to landscape
    const autoRotated = rawH > rawW * 1.15;
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = autoRotated ? rawH : rawW;
    srcCanvas.height = autoRotated ? rawW : rawH;
    const srcCtx = srcCanvas.getContext('2d');
    if (!srcCtx) throw new Error('Canvas not supported in this browser.');
    if (autoRotated) {
      srcCtx.translate(srcCanvas.width / 2, srcCanvas.height / 2);
      srcCtx.rotate(Math.PI / 2);
      srcCtx.drawImage(img, -rawW / 2, -rawH / 2);
    } else {
      srcCtx.drawImage(img, 0, 0);
    }

    const srcW = srcCanvas.width;
    const srcH = srcCanvas.height;

    // Draw onto analysis canvas to auto-detect & trim uniform background margins around the card
    const maxSampleW = 400;
    const sampleScale = Math.min(1, maxSampleW / srcW);
    const sw = Math.max(1, Math.round(srcW * sampleScale));
    const sh = Math.max(1, Math.round(srcH * sampleScale));
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = sw;
    sampleCanvas.height = sh;
    const sctx = sampleCanvas.getContext('2d');
    if (!sctx) throw new Error('Canvas not supported in this browser.');
    sctx.drawImage(srcCanvas, 0, 0, sw, sh);
    const { data } = sctx.getImageData(0, 0, sw, sh);

    const getPixel = (x: number, y: number) => {
      const i = (y * sw + x) * 4;
      return [data[i], data[i + 1], data[i + 2], data[i + 3]] as const;
    };

    const corners = [
      getPixel(0, 0),
      getPixel(sw - 1, 0),
      getPixel(0, sh - 1),
      getPixel(sw - 1, sh - 1)
    ];
    const bgR = corners.reduce((s, c) => s + c[0], 0) / 4;
    const bgG = corners.reduce((s, c) => s + c[1], 0) / 4;
    const bgB = corners.reduce((s, c) => s + c[2], 0) / 4;
    const bgA = corners.reduce((s, c) => s + c[3], 0) / 4;

    const isBorderPixel = (x: number, y: number) => {
      const [r, g, b, a] = getPixel(x, y);
      if (a < 20 && bgA < 20) return true;
      const dist = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);
      return dist < 52;
    };

    const isRowBorder = (y: number) => {
      let borderHits = 0;
      const step = Math.max(1, Math.floor(sw / 40));
      let total = 0;
      for (let x = 0; x < sw; x += step) {
        total++;
        if (isBorderPixel(x, y)) borderHits++;
      }
      return borderHits / total > 0.92;
    };

    const isColBorder = (x: number) => {
      let borderHits = 0;
      const step = Math.max(1, Math.floor(sh / 30));
      let total = 0;
      for (let y = 0; y < sh; y += step) {
        total++;
        if (isBorderPixel(x, y)) borderHits++;
      }
      return borderHits / total > 0.92;
    };

    let top = 0;
    let bottom = sh - 1;
    let left = 0;
    let right = sw - 1;
    const maxTrimY = Math.floor(sh * 0.35);
    const maxTrimX = Math.floor(sw * 0.35);

    while (top < maxTrimY && isRowBorder(top)) top++;
    while (bottom > sh - 1 - maxTrimY && isRowBorder(bottom)) bottom--;
    while (left < maxTrimX && isColBorder(left)) left++;
    while (right > sw - 1 - maxTrimX && isColBorder(right)) right--;

    const trimmed = top > 2 || left > 2 || bottom < sh - 3 || right < sw - 3;
    let cropX = Math.floor(left / sampleScale);
    let cropY = Math.floor(top / sampleScale);
    let cropW = Math.max(1, Math.floor((right - left + 1) / sampleScale));
    let cropH = Math.max(1, Math.floor((bottom - top + 1) / sampleScale));

    // Fit tightly to ISO ID-1 credit card aspect ratio (1.586 : 1)
    const curRatio = cropW / cropH;
    if (curRatio > targetRatio) {
      const nextW = Math.round(cropH * targetRatio);
      cropX += Math.round((cropW - nextW) / 2);
      cropW = nextW;
    } else if (curRatio < targetRatio) {
      const nextH = Math.round(cropW / targetRatio);
      cropY += Math.round((cropH - nextH) / 2);
      cropH = nextH;
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const octx = outCanvas.getContext('2d');
    if (!octx) throw new Error('Could not initialize crop canvas.');
    octx.drawImage(srcCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

    let dataUrl = outCanvas.toDataURL('image/webp', 0.85);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = outCanvas.toDataURL('image/jpeg', 0.85);
    }
    return { dataUrl, trimmed, width: outW, height: outH, usedAi: false, rotateDegrees: autoRotated ? 90 : 0, aiError };
  };

  const handleCardPhotoUpload = async (side: 'front' | 'back', file?: File | null) => {
    if (!file) return;
    setEditPhotoError(null);
    setEditPhotoInfo(null);
    setEditPhotoBusy(side);
    try {
      const res = await processAndCropCardPhoto(file);
      if (side === 'front') setEditFrontImage(res.dataUrl);
      else setEditBackImage(res.dataUrl);
      if (res.gradient) setEditGradient(res.gradient);
      if (res.accent) setEditAccent(res.accent);
      const label = side === 'front' ? 'Front' : 'Back';
      if (res.usedAi) {
        setEditPhotoInfo(
          `✨ AI designed clean ${label} artwork (${res.pattern || 'sleek'} theme) inspired by your photo — no raw photo or card numbers copied! Your entered details will be shown on it. Click Save Changes to apply.`
        );
      } else {
        setEditPhotoInfo(
          `${label} photo ready (${res.width}×${res.height}) — local fallback used${res.aiError ? ` (AI: ${res.aiError})` : ''}. Click Save Changes to apply.`
        );
      }
    } catch (err: any) {
      setEditPhotoError(err?.message || 'Could not process card photo.');
    } finally {
      setEditPhotoBusy(null);
    }
  };
  const [editAvailableBalance, setEditAvailableBalance] = useState<string>('');

  // Share / Print Card Details Modal State
  const [shareCard, setShareCard] = useState<CardModel | null>(null);
  const [shareIncludeSensitive, setShareIncludeSensitive] = useState<boolean>(true);
  const [shareCopied, setShareCopied] = useState<boolean>(false);

  // Quick Manual Available Balance Update Modal State
  const [balanceEditCard, setBalanceEditCard] = useState<CardModel | null>(null);
  const [balanceEditValue, setBalanceEditValue] = useState<string>('');

  // Manual Card Outstanding (for unlogged past card spends/outstanding per card)
  const manualOutstandingStorageKey = `fintrack_card_manual_outstanding_${user?.email || ''}`;
  const [manualOutstandingMap, setManualOutstandingMap] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(`fintrack_card_manual_outstanding_${user?.email || ''}`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [manualOutstandingEditCard, setManualOutstandingEditCard] = useState<CardModel | null>(null);
  const [manualOutstandingEditValue, setManualOutstandingEditValue] = useState<string>('');

  const saveManualOutstanding = (cardId: string, amount: number) => {
    const clean = Math.max(0, Math.round(amount * 100) / 100);
    setManualOutstandingMap(prev => {
      const next = { ...prev };
      if (clean <= 0) {
        delete next[cardId];
      } else {
        next[cardId] = clean;
      }
      try {
        localStorage.setItem(manualOutstandingStorageKey, JSON.stringify(next));
      } catch {}
      return next;
    });
    cardService.updateCard(cardId, { manualOutstanding: clean > 0 ? clean : null }, user?.email);
    setCards(cardService.getCards(user?.email));
  };

  // Bill payment quick modal (Calculator amount & reduces outstanding)
  const [isPayBillOpen, setIsPayBillOpen] = useState<boolean>(false);
  const [payCardName, setPayCardName] = useState<string>('');
  const [payAmount, setPayAmount] = useState<string>('');
  const [payMode, setPayMode] = useState<string>('upi');
  const [paySaving, setPaySaving] = useState<boolean>(false);

  // Live calculator calculation for Bill Payment amount
  const evaluatedPayAmount = useMemo(() => {
    if (/[\+\-\*\/]/.test(payAmount)) {
      return evaluateMathExpression(payAmount);
    }
    return null;
  }, [payAmount]);

  const handlePayAmountBlur = () => {
    if (evaluatedPayAmount != null) {
      setPayAmount(String(evaluatedPayAmount));
    }
  };

  const handlePayAmountKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (evaluatedPayAmount != null) {
        e.preventDefault();
        setPayAmount(String(evaluatedPayAmount));
      }
    }
  };

  const handleQuickAddPay = (val: number) => {
    const cur = (evaluateMathExpression(payAmount) ?? Number(payAmount)) || 0;
    setPayAmount(String(cur + val));
  };

  // Notification / message banner
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Currency reactivity
  const [, setCurrencyTick] = useState<number>(0);
  useEffect(() => {
    const onCurChange = () => setCurrencyTick(t => t + 1);
    window.addEventListener('fintrack-currency-change', onCurChange);
    window.addEventListener('fintrack-currency-rates-updated', onCurChange);
    return () => {
      window.removeEventListener('fintrack-currency-change', onCurChange);
      window.removeEventListener('fintrack-currency-rates-updated', onCurChange);
    };
  }, []);

  // Synchronize year changes between Dashboard, Budget & Transactions, and Credit Cards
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

  // Global mouseup listener for smooth drag-to-select release
  useEffect(() => {
    const handleMouseUp = () => {
      setIsDraggingMonths(false);
      setDragStartMonth(null);
    };
    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, []);

  // Listen to cards updates across tabs/components
  useEffect(() => {
    const onCardsUpdated = (e: any) => {
      if (e.detail && Array.isArray(e.detail)) {
        setCards(e.detail);
      } else {
        setCards(cardService.getCards());
      }
    };
    window.addEventListener('fintrack-cards-updated', onCardsUpdated);
    return () => window.removeEventListener('fintrack-cards-updated', onCardsUpdated);
  }, []);

  // Fetch actual transactions from database
  const fetchActualTransactions = async () => {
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
      setCards(cardService.getCards('demo@fintrack.io'));
    } else {
      setCards(cardService.getCards(user?.email));
    }
    fetchActualTransactions();

    const onTxChanged = () => fetchActualTransactions();
    window.addEventListener('fintrack-transactions-changed', onTxChanged);
    window.addEventListener('focus', onTxChanged);
    return () => {
      window.removeEventListener('fintrack-transactions-changed', onTxChanged);
      window.removeEventListener('focus', onTxChanged);
    };
  }, [user]);

  // Helper to parse transaction date safely
  const parseTxDate = (dateStr?: string) => {
    if (!dateStr) return null;
    const parts = dateStr.split('-');
    if (parts.length >= 3) {
      const year = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1;
      const day = parseInt(parts[2], 10);
      if (!isNaN(year) && !isNaN(month)) {
        return { year, month, day };
      }
    }
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      return { year: d.getFullYear(), month: d.getMonth(), day: d.getDate() };
    }
    return null;
  };

  // Month navigation / drag handlers
  const handleMonthMouseDown = (mIdx: number, e: React.MouseEvent) => {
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

  const toggleMonth = (mIdx: number) => {
    setSelectedMonths(prev => {
      if (prev.length === 12) return [mIdx];
      if (prev.includes(mIdx)) {
        if (prev.length === 1) return prev;
        return prev.filter(m => m !== mIdx);
      } else {
        return [...prev, mIdx].sort((a, b) => a - b);
      }
    });
  };

  const selectFullYear = () => {
    setSelectedMonths([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  };

  // Robust check if transaction belongs to a card
  const doesTxMatchCard = (t: any, card: CardModel): boolean => {
    const tCard = String(t.card || '').toLowerCase().trim();
    const cName = card.name.toLowerCase().trim();
    const cLast4 = card.last4 ? card.last4.trim() : '';

    // If card is an Add-on card, strictly match only transactions specifically tagged with this add-on card
    if (card.isAddon) {
      if (tCard && (tCard === cName || (cLast4 && tCard.includes(cLast4)))) return true;
      const tDesc = String(t.description || '').toLowerCase();
      if (tDesc.includes(cName) || (cLast4 && tDesc.includes(cLast4))) return true;
      if (card.holderName && tDesc.includes(card.holderName.toLowerCase().trim())) return true;
      return false;
    }

    // For Primary cards: exact card name or last 4 match
    if (tCard && (tCard === cName || tCard.includes(cName) || cName.includes(tCard))) {
      return true;
    }

    const tDesc = String(t.description || '').toLowerCase();
    if (tDesc.includes(cName)) return true;

    // Specific bank/brand matching (only for primary cards)
    if (card.name.includes('Regalia') && (tCard.includes('regalia') || tDesc.includes('regalia'))) return true;
    if (card.name.includes('Amazon') && (tCard.includes('amazon') || tDesc.includes('amazon'))) return true;
    if (card.name.includes('Cashback') && (tCard.includes('sbi') || tDesc.includes('sbi'))) return true;
    if (card.name.includes('Magnus') && (tCard.includes('magnus') || tDesc.includes('magnus'))) return true;

    // Fallback: If payment mode is credit and no card specified, attribute to first primary card
    const pm = String(t.paymentMode || '').toLowerCase().trim();
    const isCreditMode = pm === 'credit' || pm === 'credit card' || pm === 'card';
    const firstPrimary = cards.find(c => !c.isAddon);
    if (isCreditMode && !tCard && firstPrimary && card.id === firstPrimary.id) {
      return true;
    }

    return false;
  };

  // Generate credit card EMI installment transactions from loans linked to credit cards
  const emiTransactions = useMemo(() => {
    const list: any[] = [];
    allLoans.forEach(l => {
      if (l.repaymentSource !== 'credit_card') return;
      const cleanCardName = (l.linkedCardName || '').trim().toLowerCase();
      const linkedCard = cards.find(c => c.id === l.linkedCardId) ||
                         cards.find(c => cleanCardName && c.name.toLowerCase() === cleanCardName) ||
                         cards.find(c => l.lender && c.name.toLowerCase().includes(l.lender.toLowerCase())) ||
                         cards[0];
      if (!linkedCard) return;

      const metrics = calculateLoanEMIs(l);
      const schedule = generateEmiSchedule(l, metrics);

      schedule.forEach(s => {
        list.push({
          id: `emi-card-${l.id}-${s.index}`,
          date: s.dateStr,
          type: 'expense',
          category: 'Debt Repayment',
          subcategory: 'Credit Card EMI',
          description: `${l.name} (EMI ${s.index}/${metrics.totalEmis})`,
          amount: s.emiAmount || metrics.emi,
          paymentMode: 'CREDIT',
          card: linkedCard.name,
          isEmiTx: true,
          emiStatus: s.status,
          loanId: l.id,
          loanName: l.name,
          loanIndex: s.index,
          totalEmis: metrics.totalEmis
        });
      });
    });
    return list;
  }, [allLoans, cards]);

  // Filter credit-related transactions and merge active Credit Card EMIs
  const allCreditTransactions = useMemo(() => {
    const baseTx = actualTransactions.filter(t => {
      const pm = String(t.paymentMode || '').toLowerCase().trim();
      const isCreditMode = pm === 'credit' || pm === 'credit card' || pm === 'credit_card' || pm === 'card';
      const hasCard = Boolean(t.card && String(t.card).trim());
      const isBillPay = isBillPaymentTx(t);
      return isCreditMode || hasCard || isBillPay;
    });
    const filteredEmis = emiTransactions.filter(emi => {
      return !baseTx.some(t => {
        const desc = (t.description || '').toLowerCase();
        return desc.includes(emi.loanName.toLowerCase()) && desc.includes(`emi ${emi.loanIndex}`) && t.date === emi.date;
      });
    });

    return [...baseTx, ...filteredEmis];
  }, [actualTransactions, emiTransactions]);

  // Year-filtered credit transactions
  const yearCreditTransactions = useMemo(() => {
    return allCreditTransactions.filter(t => {
      const p = parseTxDate(t.date);
      if (!p) return false;
      return p.year === selectedYear;
    });
  }, [allCreditTransactions, selectedYear]);

  // Card-specific year credit transactions (respects selected card tab)
  const cardYearCreditTransactions = useMemo(() => {
    if (selectedCardId === 'all') return yearCreditTransactions;
    const activeCard = cards.find(c => c.id === selectedCardId);
    if (!activeCard) return yearCreditTransactions;
    return yearCreditTransactions.filter(t => doesTxMatchCard(t, activeCard));
  }, [yearCreditTransactions, selectedCardId, cards]);

  // Fully filtered transactions for the ledger table (Year + Month(s) + Card + Search + Category)
  const creditTransactions = useMemo(() => {
    return yearCreditTransactions.filter(t => {
      // Month filter
      const p = parseTxDate(t.date);
      if (!p || !selectedMonths.includes(p.month)) {
        return false;
      }

      // Card filter
      if (selectedCardId !== 'all') {
        const activeCard = cards.find(c => c.id === selectedCardId);
        if (activeCard && !doesTxMatchCard(t, activeCard)) {
          return false;
        }
      }

      // Segmented Type filter (All / Card Spends / Bill Payments)
      const isPayment = isBillPaymentTx(t);
      if (ccFilterType === 'spends' && isPayment) return false;
      if (ccFilterType === 'bills' && !isPayment) return false;

      // Date Range filter
      if (ccFromDate && t.date && t.date < ccFromDate) return false;
      if (ccToDate && t.date && t.date > ccToDate) return false;

      // Amount Range filter
      const amt = Math.abs(Number(t.amount) || 0);
      if (ccMinAmount && amt < Number(ccMinAmount)) return false;
      if (ccMaxAmount && amt > Number(ccMaxAmount)) return false;

      // Search filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchDesc = (t.description || '').toLowerCase().includes(q);
        const matchCat = (t.category || '').toLowerCase().includes(q);
        const matchSub = (t.subcategory || '').toLowerCase().includes(q);
        const matchCard = (t.card || '').toLowerCase().includes(q);
        if (!matchDesc && !matchCat && !matchSub && !matchCard) return false;
      }

      // Category filter
      if (categoryFilter !== 'all' && t.category !== categoryFilter) {
        return false;
      }

      return true;
    });
  }, [yearCreditTransactions, selectedMonths, selectedCardId, searchQuery, categoryFilter, ccFilterType, ccFromDate, ccToDate, ccMinAmount, ccMaxAmount, cards]);

  // Reset pagination to page 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedMonths, selectedYear, selectedCardId, searchQuery, categoryFilter, ccFilterType, ccFromDate, ccToDate, ccMinAmount, ccMaxAmount]);

  // Pagination calculations (Budget & Transactions style)
  const totalPages = Math.max(1, Math.ceil(creditTransactions.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedTransactions = useMemo(() => {
    const startIndex = (safeCurrentPage - 1) * pageSize;
    return creditTransactions.slice(startIndex, startIndex + pageSize);
  }, [creditTransactions, safeCurrentPage, pageSize]);

  // Calculate card-by-card balance and metrics
  // NET OUTSTANDING = TOTAL CREDIT PURCHASES + ACTIVE LINKED LOAN EMIs - TOTAL BILL PAYMENTS
  const cardBalancesMap = useMemo(() => {
    const map: Record<string, { purchases: number; payments: number; activeLoanEmis: number; blockedLoanPrincipal: number; billedLoanPrincipal: number; manualOutstanding: number; billedOutstanding: number; unbilledLoanPrincipal: number; linkedLoans: LoanModel[]; netOutstanding: number; avail: number; util: number }> = {};

    cards.forEach(c => {
      const cleanCardName = (c.name || '').trim().toLowerCase();
      const linked = allLoans.filter(l => {
        if (l.status === 'closed') return false;
        const isCard = l.repaymentSource === 'credit_card';
        const matchesId = l.linkedCardId === c.id;
        const matchesName = l.linkedCardName && l.linkedCardName.trim().toLowerCase() === cleanCardName;
        const matchesLender = l.lender && cleanCardName.includes(l.lender.trim().toLowerCase());
        return (isCard && (matchesId || matchesName)) || matchesId || (isCard && matchesLender);
      });

      let emiSum = 0;
      let blockedLoanPrincipal = 0;
      let billedLoanPrincipal = 0;
      linked.forEach(l => {
        const m = calculateLoanEMIs(l);
        if (!m.isClosed) {
          const sch = generateEmiSchedule(l, m);
          // Check if this month's / target period's EMI is paid or pending
          const nowMonth = new Date().getMonth();
          const targetMonths = selectedMonths && selectedMonths.length > 0 ? selectedMonths : [nowMonth];
          const unpaidTargetItems = sch.filter(s => s.month !== undefined && targetMonths.includes(s.month) && s.status !== 'paid');
          if (unpaidTargetItems.length > 0) {
            emiSum += unpaidTargetItems.reduce((sum, s) => sum + (s.emiAmount || m.emi), 0);
          }

          // Instant Loan does NOT block card credit limit (only its monthly EMI bills to the card).
          // Transaction EMI Loan blocks card limit strictly by unpaid Principal, and tops up by Principal paid!
          const inferredType = l.creditCardLoanType || (l.name.toLowerCase().includes('instant') ? 'instant' : 'transaction_emi');
          if (inferredType === 'transaction_emi') {
            const unpaidPrincipalTotal = sch
              .filter(s => s.status !== 'paid')
              .reduce((sum, s) => sum + (s.principalAmount ?? (s.emiAmount || m.emi)), 0);
            blockedLoanPrincipal += unpaidPrincipalTotal;
            billedLoanPrincipal += unpaidTargetItems.reduce((sum, s) => sum + (s.principalAmount ?? (s.emiAmount || m.emi)), 0);
          }
        }
      });

      map[c.name] = {
        purchases: 0,
        payments: 0,
        activeLoanEmis: emiSum,
        blockedLoanPrincipal: blockedLoanPrincipal,
        billedLoanPrincipal: billedLoanPrincipal,
        manualOutstanding: Math.max(0, Number(manualOutstandingMap[c.id] ?? c.manualOutstanding ?? 0) || 0),
        billedOutstanding: 0,
        unbilledLoanPrincipal: 0,
        linkedLoans: linked,
        netOutstanding: 0,
        avail: c.limit,
        util: 0
      };
    });

    yearCreditTransactions.forEach(t => {
      const amt = Number(t.amount) || 0;
      const isPayment = isBillPaymentTx(t);

      cards.forEach(c => {
        if (doesTxMatchCard(t, c)) {
          if (isPayment) {
            map[c.name].payments += amt;
          } else if (t.type !== 'income' && !t.isEmiTx) {
            map[c.name].purchases += amt;
          }
        }
      });
    });

    // First pass: compute primary card metrics
    cards.forEach(c => {
      const p = map[c.name].purchases;
      const pay = map[c.name].payments;
      const emi = map[c.name].activeLoanEmis || 0;
      const manualOut = map[c.name].manualOutstanding || 0;
      const billedPrin = map[c.name].billedLoanPrincipal || 0;
      const fullBlockedLoanPrincipal = map[c.name].blockedLoanPrincipal || 0;
      // When the user enters Manual Outstanding (e.g., real statement balance from bank app),
      // it already includes any currently billed EMI — so do NOT double-count `activeLoanEmis`
      // or subtract `billedPrin` from `fullBlockedLoanPrincipal`.
      const billedOutstanding = manualOut > 0
        ? Math.max(0, p + manualOut - pay)
        : Math.max(0, p + emi - pay);
      const unbilledPrincipal = manualOut > 0
        ? Math.max(0, fullBlockedLoanPrincipal)
        : Math.max(0, fullBlockedLoanPrincipal - billedPrin);
      // Transaction EMI unpaid principal physically blocks the card's real available limit
      // regardless of the utilization toggle; personal spends & manual outstanding also deduct from it.
      const netWithBlockedLoans = Math.max(0, billedOutstanding + unbilledPrincipal);
      const loanBlocked = includeLoansInUtilization ? unbilledPrincipal : 0;
      let net = Math.max(0, billedOutstanding + loanBlocked);
      let avail = Math.max(0, c.limit - netWithBlockedLoans);

      if (c.availableBalance !== undefined && c.availableBalance !== null && !isNaN(Number(c.availableBalance))) {
        avail = Math.max(0, Math.min(c.limit || Infinity, Number(c.availableBalance)));
        net = Math.max(0, (c.limit || 0) - avail);
      }

      const util = c.limit > 0 ? (net / c.limit) * 100 : 0;

      map[c.name].billedOutstanding = billedOutstanding;
      map[c.name].unbilledLoanPrincipal = unbilledPrincipal;
      map[c.name].netOutstanding = net;
      map[c.name].avail = avail;
      map[c.name].util = util;
    });

    // Second pass: Add-on cards inherit parent card's shared available limit and credit limit, but keep their own 0% or independent usage!
    cards.forEach(c => {
      if (c.isAddon && c.primaryCardId) {
        const parent = cards.find(p => p.id === c.primaryCardId);
        if (parent && map[parent.name]) {
          const parentAvail = map[parent.name].avail;
          const parentLimit = parent.limit;
          map[c.name].avail = parentAvail;
          c.limit = parentLimit;
          // Util on add-on card represents only its own direct purchases against shared limit
          const ownPurchases = map[c.name].purchases;
          map[c.name].util = parentLimit > 0 ? (ownPurchases / parentLimit) * 100 : 0;
        }
      }
    });

    return map;
  }, [yearCreditTransactions, cards, allLoans, includeLoansInUtilization, selectedMonths, manualOutstandingMap]);

  // Aggregate Metrics Across Cards (Add-on cards share primary limit; no duplicate limit added)
  const totalCreditLimit = useMemo(() => {
    return cards.filter(c => !c.isAddon).reduce((sum, c) => sum + c.limit, 0);
  }, [cards]);

  const totalOutstanding = useMemo(() => {
    return cards.filter(c => !c.isAddon).reduce((sum, c) => sum + (cardBalancesMap[c.name]?.netOutstanding || 0), 0);
  }, [cards, cardBalancesMap]);

  const availableCredit = Math.max(0, totalCreditLimit - totalOutstanding);
  const utilizationRatio = totalCreditLimit > 0 ? (totalOutstanding / totalCreditLimit) * 100 : 0;

  // Monthly Spending for the 12-Month Graph & Month Filter Pills
  const monthlySpendingValues = useMemo(() => {
    const values = new Array(12).fill(0);
    cardYearCreditTransactions.forEach(t => {
      if (t.type === 'income' || isBillPaymentTx(t)) return;
      const p = parseTxDate(t.date);
      if (p && p.month >= 0 && p.month < 12) {
        values[p.month] += Number(t.amount) || 0;
      }
    });
    return values;
  }, [cardYearCreditTransactions]);

  const annualTotalSpent = useMemo(() => {
    return monthlySpendingValues.reduce((a, b) => a + b, 0);
  }, [monthlySpendingValues]);

  const monthlyAverageSpent = useMemo(() => {
    return annualTotalSpent / 12;
  }, [annualTotalSpent]);

  const peakMonthData = useMemo(() => {
    let maxVal = 0;
    let maxIdx = 0;
    monthlySpendingValues.forEach((val, idx) => {
      if (val > maxVal) {
        maxVal = val;
        maxIdx = idx;
      }
    });
    return { month: MONTH_NAMES[maxIdx], val: maxVal };
  }, [monthlySpendingValues]);

  // Active Month Status Text & Metrics for the Month Navigation Bar
  const activeMonthStatusText = useMemo(() => {
    if (selectedMonths.length === 12) {
      return `Full Year ${selectedYear}`;
    }
    if (selectedMonths.length === 1) {
      return `${MONTH_NAMES[selectedMonths[0]]} ${selectedYear}`;
    }
    if (selectedMonths.length === 0) {
      return 'No Month Selected';
    }
    const sorted = [...selectedMonths].sort((a, b) => a - b);
    return `${sorted.length} Months (${MONTH_NAMES[sorted[0]]} – ${MONTH_NAMES[sorted[sorted.length - 1]]})`;
  }, [selectedMonths, selectedYear]);

  const activePeriodSpend = useMemo(() => {
    return selectedMonths.reduce((sum, mIdx) => sum + (monthlySpendingValues[mIdx] || 0), 0);
  }, [selectedMonths, monthlySpendingValues]);

  const activePeriodUsagePct = totalCreditLimit > 0 ? (activePeriodSpend / totalCreditLimit) * 100 : 0;

  // Category Breakdown Data (Global period breakdown)
  const categoryBreakdown = useMemo(() => {
    const map: Record<string, { total: number; count: number }> = {};
    creditTransactions.forEach(t => {
      if (t.type === 'income') return;
      const cat = isBillPaymentTx(t) ? 'Bill Payments' : (t.category || 'General');
      const amt = Number(t.amount) || 0;
      if (!map[cat]) map[cat] = { total: 0, count: 0 };
      map[cat].total += amt;
      map[cat].count += 1;
    });

    const totalPeriodSpend = Object.values(map).reduce((sum, item) => sum + item.total, 0);
    return Object.entries(map)
      .map(([name, data]) => ({
        name,
        total: data.total,
        count: data.count,
        percentage: totalPeriodSpend > 0 ? (data.total / totalPeriodSpend) * 100 : 0
      }))
      .sort((a, b) => b.total - a.total);
  }, [creditTransactions]);

  // Card-Specific Category Usage Helper for the expanded tray
  const getCardCategoryBreakdown = (card: CardModel) => {
    const cardTxs = yearCreditTransactions.filter(t => {
      const p = parseTxDate(t.date);
      if (!p || !selectedMonths.includes(p.month)) return false;
      return doesTxMatchCard(t, card);
    });

    const catMap: Record<string, { total: number; count: number }> = {};
    let totalCardSpend = 0;

    cardTxs.forEach(t => {
      if (t.type === 'income' || isBillPaymentTx(t)) return;
      const cat = t.category || 'General';
      const amt = Number(t.amount) || 0;
      if (!catMap[cat]) catMap[cat] = { total: 0, count: 0 };
      catMap[cat].total += amt;
      catMap[cat].count += 1;
      totalCardSpend += amt;
    });

    return {
      totalSpent: totalCardSpend,
      categories: Object.entries(catMap)
        .map(([name, data]) => ({
          name,
          amount: data.total,
          count: data.count,
          percentage: totalCardSpend > 0 ? (data.total / totalCardSpend) * 100 : 0
        }))
        .sort((a, b) => b.amount - a.amount)
    };
  };

  // Open Edit Card Modal
  const handleOpenEditCard = (card: CardModel, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const parent = card.isAddon && card.primaryCardId ? cards.find(c => c.id === card.primaryCardId) : null;
    setEditingCard(card);
    setEditName(card.name);
    setEditBank(parent ? parent.bank : card.bank);
    setEditNetwork(card.network);
    setEditFullNumber(card.cardNumber || '');
    setEditLast4(card.last4 || '');
    setEditExpiryMonth(card.expiryMonth || 12);
    setEditExpiryYear(card.expiryYear || 28);
    setEditCvv(card.cvv || '');
    setEditLimit(String(parent ? parent.limit : (card.limit || 100000)));
    setEditBillingDay(card.billingDay || 15);
    setEditDueDay(card.dueDay || 5);
    setEditGradient(card.gradient);
    setEditAccent(card.accent);
    setEditFrontImage(card.frontImage || '');
    setEditBackImage(card.backImage || '');
    setEditPhotoError(null);
    setEditPhotoInfo(null);
    setEditAvailableBalance(card.availableBalance !== undefined && card.availableBalance !== null ? String(card.availableBalance) : '');
  };

  // Submit Edit Card
  const handleEditCardSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCard) return;

    const fullNumClean = editFullNumber.replace(/\s+/g, '');
    const derivedLast4 = editLast4.trim() || (fullNumClean ? fullNumClean.slice(-4) : editingCard.last4);
    const parentCard = editingCard.isAddon && editingCard.primaryCardId ? cards.find(c => c.id === editingCard.primaryCardId) : null;
    const resolvedBank = parentCard ? parentCard.bank : (editBank.trim() || editingCard.bank);

    const updates: Partial<CardModel> = {
      name: editName.trim() || editingCard.name,
      bank: resolvedBank,
      network: editNetwork,
      cardNumber: fullNumClean || undefined,
      last4: derivedLast4.slice(-4),
      expiryMonth: Number(editExpiryMonth) || 12,
      expiryYear: Number(editExpiryYear) || 28,
      cvv: editCvv.trim() || undefined,
      limit: parentCard ? parentCard.limit : (Number(editLimit) || editingCard.limit),
      availableBalance: editAvailableBalance.trim() !== '' ? Math.max(0, Number(editAvailableBalance)) : null,
      billingDay: Number(editBillingDay) || 15,
      dueDay: Number(editDueDay) || 5,
      gradient: editGradient,
      accent: editAccent,
      frontImage: editFrontImage || undefined,
      backImage: editBackImage || undefined
    };

    const updated = cardService.updateCard(editingCard.id, updates, user?.email);
    if (updated) {
      setCards(cardService.getCards(user?.email));
      setBannerMsg({ type: 'success', text: `Card ${updated.name} updated successfully!` });
      setTimeout(() => setBannerMsg(null), 3500);
    }
    setEditingCard(null);
  };

  // Add Credit Spend Submission
  const handleAddSpendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSpendError(null);

    const evaluated = evaluateMathExpression(spendAmount);
    const numAmt = evaluated != null ? evaluated : parseFloat(spendAmount);

    if (!numAmt || numAmt <= 0) {
      setSpendError('Please enter a valid amount (e.g. 1500 or 1200+300)');
      return;
    }
    if (!spendDesc.trim()) {
      setSpendError('Please enter a description or merchant name');
      return;
    }

    setSpendSaving(true);
    try {
      const baseAmount = currencyService.convertToBase(numAmt);
      const payload = {
        date: spendDate,
        type: 'expense',
        category: spendCategory,
        subcategory: spendSubcategory,
        description: spendDesc.trim(),
        amount: baseAmount,
        paymentMode: 'credit',
        card: spendCard
      };

      const res = await api.post('/transactions', payload);
      if (res.data && res.data.success) {
        cardService.applyTransactionImpact(payload, false, user?.email);
        setCards(cardService.getCards(user?.email));
        setBannerMsg({
          type: 'success',
          text: `Credit spend of ${currencyService.format(baseAmount)} on ${spendCard} saved directly to your ledger!`
        });
        setTimeout(() => setBannerMsg(null), 4000);
        setIsAddSpendOpen(false);
        setSpendAmount('');
        setSpendDesc('');
        await fetchActualTransactions();
        window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
      } else {
        setSpendError(res.data?.message || 'Failed to record credit transaction');
      }
    } catch (err: any) {
      setSpendError(err.response?.data?.message || err.message || 'Error saving transaction to database');
    } finally {
      setSpendSaving(false);
    }
  };

  // Delete actual transaction from database
  const handleDeleteTransaction = async (id: number) => {
    if (!window.confirm('Are you sure you want to delete this credit card transaction from the database?')) {
      return;
    }
    try {
      const txToDelete = actualTransactions.find(t => t.id === id);
      const res = await api.delete(`/transactions/${id}`);
      if (res.data && res.data.success) {
        if (txToDelete) {
          bankAccountService.applyTransactionImpact(txToDelete, true, user?.email);
          cardService.applyTransactionImpact(txToDelete, true, user?.email);
          setCards(cardService.getCards(user?.email));
        }
        setActualTransactions(prev => prev.filter(t => t.id !== id));
        window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
        setBannerMsg({ type: 'success', text: 'Transaction removed from credit card ledger.' });
        setTimeout(() => setBannerMsg(null), 3000);
      }
    } catch {
      alert('Failed to delete transaction.');
    }
  };

  // Add New Card Submission
  const handleAddCardSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCardName.trim()) return;

    const selectedGrad = CARD_GRADIENTS[newCardGradientIdx] || CARD_GRADIENTS[0];
    const fullNumClean = newCardFullNumber.replace(/\s+/g, '');
    const derivedLast4 = newCardLast4.trim() || (fullNumClean ? fullNumClean.slice(-4) : '9999');
    const parentCard = newIsAddon && newPrimaryCardId ? cards.find(c => c.id === newPrimaryCardId) : null;
    const resolvedBank = parentCard ? parentCard.bank : (newCardBank.trim() || 'HDFC Bank');

    const card = cardService.addCard({
      name: newCardName.trim(),
      bank: resolvedBank,
      network: newCardNetwork,
      cardNumber: fullNumClean || undefined,
      last4: derivedLast4.slice(-4),
      expiryMonth: Number(newCardExpiryMonth) || 12,
      expiryYear: Number(newCardExpiryYear) || 28,
      cvv: newCardCvv.trim() || undefined,
      limit: parentCard ? parentCard.limit : (Number(newCardLimit) || 100000),
      billingDay: Number(newCardBillingDay) || 15,
      dueDay: Number(newCardDueDay) || 5,
      gradient: selectedGrad.gradient,
      accent: selectedGrad.accent,
      isAddon: newIsAddon,
      primaryCardId: newIsAddon ? newPrimaryCardId : undefined,
      holderName: newIsAddon ? newAddonHolderName.trim() : undefined
    }, user?.email);

    setCards(cardService.getCards(user?.email));
    playNotificationChime();
    api.post('/user/log-action', { action: 'ADD_CREDIT_CARD', details: `Added card ${card.name} (${card.bank})` }).catch(() => {});
    setIsAddCardOpen(false);
    setNewIsAddon(false);
    setNewPrimaryCardId('');
    setNewAddonHolderName('');
    setNewCardName('');
    setNewCardFullNumber('');
    setNewCardLast4('');
    setNewCardCvv('');
    setBannerMsg({ type: 'success', text: `Credit card ${card.name} added successfully!` });
    setTimeout(() => setBannerMsg(null), 3500);
  };

  // Execute Card Deletion from custom modal
  const confirmDeleteCard = (cardId: string, cardName: string) => {
    cardService.deleteCard(cardId, user?.email);
    api.post('/user/log-action', { action: 'DELETE_CREDIT_CARD', details: `Removed card ${cardName}` }).catch(() => {});
    setCards(cardService.getCards(user?.email));
    if (selectedCardId === cardId) setSelectedCardId('all');
    setBannerMsg({ type: 'success', text: `Card ${cardName} removed. Past transactions remain in your ledger.` });
    setTimeout(() => setBannerMsg(null), 3500);
  };

  // Toggle sensitive data visibility
  const toggleCardVisibility = (cardId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setRevealedCards(prev => ({
      ...prev,
      [cardId]: !prev[cardId]
    }));
  };

  // Record Bill Payment
  const handlePayBillSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const evaluated = evaluateMathExpression(payAmount);
    const amt = evaluated != null ? evaluated : parseFloat(payAmount);
    if (!amt || amt <= 0) return;

    setPaySaving(true);
    try {
      const baseAmount = currencyService.convertToBase(amt);
      const billPayload = {
        date: new Date().toISOString().substring(0, 10),
        type: 'expense',
        category: 'Utilities & Bills',
        subcategory: 'Credit Card Bill Payment',
        description: `Payment towards ${payCardName} credit card bill`,
        amount: baseAmount,
        paymentMode: payMode,
        card: payCardName
      };
      const res = await api.post('/transactions', billPayload);

      if (res.data && res.data.success) {
        bankAccountService.applyTransactionImpact(billPayload, false, user?.email);
        cardService.applyTransactionImpact(billPayload, false, user?.email);
        setCards(cardService.getCards(user?.email));
        // Automatically settle linked loan EMI with ZERO duplicate debit
        const cardObj = cards.find(c => c.name === payCardName);
        const cardIdToSettle = cardObj ? cardObj.id : selectedCardId;
        const settleRes = loanService.settleCardLoansOnBillPayment(cardIdToSettle, payCardName, user?.email);

        let bannerText = `Bill payment of ${currencyService.format(baseAmount)} for ${payCardName} recorded! Outstanding balance reduced.`;
        if (settleRes.settledCount > 0) {
          bannerText += ` Linked loan EMI for "${settleRes.settledLoans.join(', ')}" was automatically marked as Paid with ZERO duplicate debit!`;
        }

        setBannerMsg({
          type: 'success',
          text: bannerText
        });
        setTimeout(() => setBannerMsg(null), 5000);
        setIsPayBillOpen(false);
        setPayAmount('');
        await fetchActualTransactions();
        window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
      }
    } catch {
      alert('Failed to record card bill payment.');
    } finally {
      setPaySaving(false);
    }
  };

  const activeSelectedCard = cards.find(c => c.id === selectedCardId);
  const chartCardTitle = selectedCardId === 'all'
    ? 'Monthly Spending Flow — All Cards'
    : `Monthly Spending Flow — ${activeSelectedCard?.name || 'Selected Card'}`;

  // TradeChart Smooth Flow Line Data
  const tradeChartData = {
    labels: MONTH_NAMES,
    datasets: [
      {
        label: 'Credit Spend Flow',
        data: monthlySpendingValues,
        borderColor: '#818CF8',
        borderWidth: 2.5,
        fill: true,
        backgroundColor: (context: any) => {
          const chart = context.chart;
          const { ctx, chartArea } = chart;
          if (!chartArea) return 'rgba(99, 102, 241, 0.15)';
          const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          gradient.addColorStop(0, 'rgba(99, 102, 241, 0.45)');
          gradient.addColorStop(0.65, 'rgba(99, 102, 241, 0.12)');
          gradient.addColorStop(1, 'rgba(99, 102, 241, 0.0)');
          return gradient;
        },
        tension: 0.42,
        cubicInterpolationMode: 'monotone' as const,
        pointRadius: monthlySpendingValues.map((_, idx) => (selectedMonths.includes(idx) ? 6 : 3)),
        pointHoverRadius: 8,
        pointBackgroundColor: monthlySpendingValues.map((_, idx) => (selectedMonths.includes(idx) ? '#818CF8' : '#6366F1')),
        pointBorderColor: '#FFFFFF',
        pointBorderWidth: 2
      }
    ]
  };

  // Bar Chart Data
  const barChartData = {
    labels: MONTH_NAMES,
    datasets: [
      {
        label: 'Credit Spend',
        data: monthlySpendingValues,
        backgroundColor: monthlySpendingValues.map((_, idx) =>
          selectedMonths.includes(idx)
            ? 'rgba(99, 102, 241, 0.95)'
            : 'rgba(99, 102, 241, 0.35)'
        ),
        hoverBackgroundColor: 'rgba(129, 140, 248, 1)',
        borderColor: monthlySpendingValues.map((_, idx) =>
          selectedMonths.includes(idx) ? '#818CF8' : 'rgba(99, 102, 241, 0.5)'
        ),
        borderWidth: monthlySpendingValues.map((_, idx) => (selectedMonths.includes(idx) ? 2 : 1)),
        borderRadius: 6,
        borderSkipped: false,
        barPercentage: 0.65
      }
    ]
  };

  const chartOptions: any = {
    responsive: true,
    maintainAspectRatio: false,
    onClick: (_: any, elements: any[]) => {
      if (elements && elements.length > 0) {
        const clickedMonth = elements[0].index;
        toggleMonth(clickedMonth);
      }
    },
    plugins: {
      legend: {
        display: false
      },
      tooltip: {
        backgroundColor: isLight ? '#FFFFFF' : '#1E293B',
        titleColor: isLight ? '#0F172A' : '#F8FAFC',
        bodyColor: isLight ? '#334155' : '#CBD5E1',
        borderColor: isLight ? '#E2E8F0' : '#334155',
        borderWidth: 1,
        padding: 12,
        cornerRadius: 8,
        callbacks: {
          title: (items: any[]) => {
            const mIdx = items[0].dataIndex;
            return `${MONTH_NAMES[mIdx]} ${selectedYear}`;
          },
          label: (ctx: any) => {
            const val = ctx.raw || 0;
            const util = totalCreditLimit > 0 ? ((val / totalCreditLimit) * 100).toFixed(1) : '0';
            return ` Total Spend: ${currencyService.format(val)} (${util}% of limit)`;
          }
        }
      }
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: {
          color: isLight ? '#64748B' : '#94A3B8',
          font: { family: 'Plus Jakarta Sans', size: 12, weight: '600' }
        }
      },
      y: {
        border: { dash: [4, 4] },
        grid: {
          color: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)'
        },
        ticks: {
          color: isLight ? '#64748B' : '#94A3B8',
          font: { family: 'Plus Jakarta Sans', size: 11 },
          callback: (val: any) => {
            const sym = currencyService.getActiveCurrencyConfig().symbol;
            if (val === 0) return `${sym}0`;
            if (val >= 1000000) return `${sym}${(val / 1000000).toFixed(1)}M`;
            if (val >= 1000) return `${sym}${(val / 1000).toFixed(0)}k`;
            return `${sym}${val}`;
          }
        }
      }
    }
  };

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

      {/* 1. KPI Overview Cards (Positioned FIRST at the very top as requested) */}
      <div className="kpi-grid" style={{ marginBottom: 16 }}>
        {/* Total Credit Limit */}
        <div className="kpi-card" style={{ position: 'relative', overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span className="kpi-title">TOTAL CREDIT LIMIT</span>
            <div style={{ width: 34, height: 34, borderRadius: 8, background: 'rgba(99, 102, 241, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6366F1' }}>
              <Shield size={18} />
            </div>
          </div>
          <div className="kpi-value" style={{ marginTop: 8 }}>
            {currencyService.format(totalCreditLimit)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
            Across {cards.length} active credit cards
          </div>
        </div>

        {/* Current Outstanding Spends */}
        <div className="kpi-card" style={{ position: 'relative', overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span className="kpi-title kpi-title-wrap">CURRENT OUTSTANDING</span>
            <div style={{ width: 34, height: 34, borderRadius: 8, background: 'rgba(239, 68, 68, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#EF4444', flexShrink: 0 }}>
              <TrendingUp size={18} />
            </div>
          </div>
          <div className="kpi-value" style={{ marginTop: 8, color: totalOutstanding > 0 ? '#EF4444' : '#10B981' }}>
            {currencyService.format(totalOutstanding)}
          </div>
          <div className="kpi-desc-wrap" style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
            Net balance (Total Spends minus Bill Payments)
          </div>
        </div>

        {/* Available Credit Limit */}
        <div className="kpi-card" style={{ position: 'relative', overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span className="kpi-title">AVAILABLE CREDIT</span>
            <div style={{ width: 34, height: 34, borderRadius: 8, background: 'rgba(16, 185, 129, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10B981' }}>
              <DollarSign size={18} />
            </div>
          </div>
          <div className="kpi-value" style={{ marginTop: 8, color: '#10B981' }}>
            {currencyService.format(availableCredit)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
            Safe for further purchases
          </div>
        </div>

        {/* Credit Utilization Gauge */}
        <div className="kpi-card" style={{ position: 'relative', overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span className="kpi-title kpi-title-wrap">CREDIT UTILIZATION</span>
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: '2px 6px',
                borderRadius: 999,
                background: utilizationRatio <= 30 ? 'rgba(16, 185, 129, 0.15)' : utilizationRatio <= 50 ? 'rgba(245, 158, 11, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                color: utilizationRatio <= 30 ? '#10B981' : utilizationRatio <= 50 ? '#F59E0B' : '#EF4444',
                flexShrink: 0
              }}
            >
              {utilizationRatio <= 30 ? 'EXCELLENT' : utilizationRatio <= 50 ? 'MODERATE' : 'HIGH'}
            </span>
          </div>
          <div className="kpi-value" style={{ marginTop: 8 }}>
            {utilizationRatio.toFixed(1)}%
          </div>
          <div style={{ width: '100%', height: 6, background: 'var(--border-color)', borderRadius: 999, marginTop: 8, overflow: 'hidden' }}>
            <div
              style={{
                width: `${Math.min(100, utilizationRatio)}%`,
                height: '100%',
                background: utilizationRatio <= 30 ? '#10B981' : utilizationRatio <= 50 ? '#F59E0B' : '#EF4444',
                borderRadius: 999
              }}
            />
          </div>
          <div className="kpi-desc-wrap kpi-util-footer" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Recommended: &lt;30%</span>
            <span style={{ color: includeLoansInUtilization ? '#A78BFA' : '#60A5FA', fontWeight: 700 }}>
              {includeLoansInUtilization ? '• Mode: With Loans & EMI' : '• Mode: Card Only'}
            </span>
          </div>
        </div>
      </div>

      {/* 2. Section Header: Title */}
      <div className="page-header credit-cards-page-header" style={{ marginBottom: 10, padding: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: 'rgba(99, 102, 241, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6366F1' }}>
            <CreditCard size={19} />
          </div>
          <div>
            <h1 className="page-title" style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>Credit Cards &amp; Statements</h1>
            <p className="page-subtitle hide-on-mobile" style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
              Track real credit expenditures, utilization %, statements &amp; live payments in real-time
            </p>
          </div>
        </div>
      </div>

      {/* Dedicated Single Row: Current Year, Add Card, Add Spend */}
      <div className="credit-cards-actions-container" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, width: '100%', marginBottom: 12 }}>
        <button
          type="button"
          className="btn-secondary credit-cards-current-year-btn"
          onClick={() => changeYear(new Date().getFullYear())}
          title={`Go to current year (${new Date().getFullYear()})`}
          style={{ width: '100%', justifyContent: 'center', padding: '7px 4px', fontSize: 10.5, whiteSpace: 'nowrap' }}
        >
          <CalendarDays size={13} />
          <span>Current Year</span>
        </button>

        <button
          type="button"
          className="btn-secondary credit-cards-add-card-btn"
          onClick={() => {
            if (!isEnterprise && cards.length >= cardLimit) {
              setIsCardLimitModalOpen(true);
            } else {
              setIsAddCardOpen(true);
            }
          }}
          style={{ display: isViewOnly ? 'none' : 'inline-flex', width: '100%', justifyContent: 'center', padding: '7px 4px', fontSize: 10.5, whiteSpace: 'nowrap' }}
          title={!isEnterprise && cards.length >= cardLimit ? `Card limit reached (${cards.length}/${cardLimit}). Click to request increase.` : 'Add new credit card'}
        >
          <Plus size={14} />
          <span>Add Card</span>
        </button>

        <button
          type="button"
          className="btn-primary credit-cards-add-spend-btn"
          onClick={() => {
            if (cards.length === 0) {
              setBannerMsg({ type: 'error', text: 'Please add a credit card first before recording card expenses.' });
              setTimeout(() => setBannerMsg(null), 3500);
              setIsAddCardOpen(true);
              return;
            }
            setSpendCard(cards[0]?.name || '');
            setIsAddSpendOpen(true);
          }}
          style={{ display: isViewOnly ? 'none' : 'inline-flex', width: '100%', justifyContent: 'center', padding: '7px 4px', fontSize: 10.5, whiteSpace: 'nowrap' }}
        >
          <Plus size={14} />
          <span>Add Spend</span>
        </button>
      </div>

      {/* 3. Year & Month Selection (Both heights increased equally as requested) */}
      <div className="credit-cards-year-month-row" style={{ display: 'flex', gap: 8, alignItems: 'stretch', marginBottom: 14 }}>
        {/* Left: Smooth Scrolling Wheel Year Picker */}
        <YearWheelPicker selectedYear={selectedYear} onYearChange={changeYear} />

        {/* Right: Month Selector Grid (6x2 with Active Spend and Full Year) */}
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
              <span className="hide-on-mobile" style={{ fontSize: 10, fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Month:
              </span>
              <span className="cc-month-active-text" style={{ fontSize: 10, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                Active: <strong style={{ color: 'var(--text-primary)' }}>{activeMonthStatusText}</strong>
              </span>
            </div>

            <div className="cc-month-spend-group" style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
              <div className="cc-month-spend-text" style={{ fontSize: 10, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                Spend: <strong style={{ color: 'var(--accent-indigo)' }}>{currencyService.format(activePeriodSpend)}</strong> ({activePeriodUsagePct.toFixed(0)}%)
              </div>

              {(() => {
                const annualUsagePct = totalCreditLimit > 0 ? (annualTotalSpent / totalCreditLimit) * 100 : 0;
                const isFullYear = selectedMonths.length === 12;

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
                      padding: '2px 6px',
                      borderRadius: 5,
                      cursor: 'pointer',
                      fontSize: 10,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3
                    }}
                    title={`Full Year ${selectedYear}: ${currencyService.format(annualTotalSpent)} (${annualUsagePct.toFixed(1)}%)`}
                  >
                    <span>Full Year</span>
                    {isFullYear && <span style={{ color: 'var(--accent-indigo)', fontWeight: 800 }}>✓</span>}
                    <span style={{ fontSize: 8.5, color: annualTotalSpent > 0 ? '#EF4444' : 'var(--text-muted)', fontWeight: 700 }}>
                      {annualTotalSpent > 0 ? `${currencyService.getActiveCurrencyConfig().symbol}${Math.round(annualTotalSpent / 1000)}k` : '0'}
                    </span>
                  </button>
                );
              })()}
            </div>
          </div>

          <div className="dashboard-months-grid no-scrollbar">
            {MONTH_NAMES.map((mName, idx) => {
              const isSelected = selectedMonths.includes(idx);
              const monthSpend = monthlySpendingValues[idx] || 0;
              const monthUsagePct = totalCreditLimit > 0 ? (monthSpend / totalCreditLimit) * 100 : 0;
              const utilColor = monthUsagePct > 50 ? '#EF4444' : monthUsagePct > 30 ? '#F59E0B' : '#10B981';
              const compactSpend = monthSpend > 0 ? `${currencyService.getActiveCurrencyConfig().symbol}${Math.round(monthSpend / 1000)}k` : '—';

              return (
                <button
                  key={mName}
                  type="button"
                  className="dashboard-month-btn"
                  onMouseDown={(e) => handleMonthMouseDown(idx, e)}
                  onMouseEnter={() => handleMonthMouseEnter(idx)}
                  onClick={(e) => e.preventDefault()}
                  style={{
                    background: isSelected ? 'rgba(99, 102, 241, 0.18)' : 'rgba(255, 255, 255, 0.02)',
                    border: isSelected ? '1px solid rgba(99, 102, 241, 0.5)' : '1px solid var(--border-color)',
                    color: isSelected ? 'var(--accent-indigo)' : 'var(--text-secondary)',
                    fontWeight: isSelected ? 700 : 500,
                    cursor: 'pointer',
                    transition: 'all 0.18s ease'
                  }}
                  title={`${mName} ${selectedYear}: ${currencyService.format(monthSpend)} (${monthUsagePct.toFixed(1)}%)`}
                >
                  <div className="month-name-row" style={{ fontWeight: isSelected ? 800 : 600 }}>
                    {mName}
                  </div>
                  <div className="month-net-row" style={{ color: utilColor, fontWeight: 700 }}>
                    {compactSpend}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. Calculation Mode Bar (No background, title & toggle side-by-side in single line) */}
      <div
        className="credit-cards-calc-mode-bar"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          padding: '2px 0',
          background: 'transparent',
          border: 'none',
          marginBottom: 12,
          width: '100%',
          boxSizing: 'border-box'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <CreditCard size={13} style={{ color: 'var(--accent-indigo)' }} />
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
            Calculation Mode:
          </div>
        </div>

        <div
          className="credit-cards-calc-mode-buttons"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            background: 'transparent',
            padding: 0,
            border: 'none',
            flexShrink: 0
          }}
        >
          <button
            type="button"
            onClick={() => handleToggleLoansUtilization(false)}
            style={{
              padding: '4px 8px',
              borderRadius: 6,
              border: !includeLoansInUtilization ? '1px solid var(--accent-indigo)' : '1px solid var(--border-color)',
              background: !includeLoansInUtilization ? 'var(--accent-indigo)' : 'transparent',
              color: !includeLoansInUtilization ? '#FFFFFF' : 'var(--text-secondary)',
              fontSize: 10,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              whiteSpace: 'nowrap',
              transition: 'all 0.15s ease'
            }}
          >
            <span>💳 Spends Only</span>
          </button>

          <button
            type="button"
            onClick={() => handleToggleLoansUtilization(true)}
            style={{
              padding: '4px 8px',
              borderRadius: 6,
              border: includeLoansInUtilization ? '1px solid var(--accent-indigo)' : '1px solid var(--border-color)',
              background: includeLoansInUtilization ? 'var(--accent-indigo)' : 'transparent',
              color: includeLoansInUtilization ? '#FFFFFF' : 'var(--text-secondary)',
              fontSize: 10,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              whiteSpace: 'nowrap',
              transition: 'all 0.15s ease'
            }}
          >
            <span>🏦 With Loans &amp; EMI</span>
          </button>
        </div>
      </div>

      {/* 4. Visual Credit Cards Section with Expandable Details & Category Usage Tray */}
      <div style={{ marginBottom: 32 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div>
            <h2 style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
              Your Active Cards ({cards.length})
            </h2>
            <span className="hide-on-mobile" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Front shows available limit, used %, due & bill dates • Hover over any card to view category spending & total limits
            </span>
          </div>

          {cards.length > 0 && (
          <div className="no-scrollbar hide-on-mobile" style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4, maxWidth: '100%' }}>
            <button
              type="button"
              onClick={() => setSelectedCardId('all')}
              style={{
                padding: '6px 14px',
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                background: selectedCardId === 'all' ? 'var(--accent-indigo)' : 'var(--bg-secondary)',
                color: selectedCardId === 'all' ? '#FFF' : 'var(--text-secondary)',
                border: '1px solid var(--border-color)',
                whiteSpace: 'nowrap',
                flexShrink: 0
              }}
            >
              All Cards
            </button>
            {cards.map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCardId(c.id)}
                style={{
                  padding: '6px 14px',
                  borderRadius: 8,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  background: selectedCardId === c.id ? 'var(--accent-indigo)' : 'var(--bg-secondary)',
                  color: selectedCardId === c.id ? '#FFF' : 'var(--text-secondary)',
                  border: '1px solid var(--border-color)',
                  whiteSpace: 'nowrap',
                  flexShrink: 0
                }}
              >
                {c.name}
              </button>
            ))}
          </div>
          )}
        </div>

        {cards.length > 0 && (
          <div className="hide-on-desktop" style={{ marginBottom: 12 }}>
            <select
              value={selectedCardId}
              onChange={e => setSelectedCardId(e.target.value)}
              className="modal-select"
              style={{
                width: '100%',
                padding: '7px 10px',
                fontSize: 12,
                fontWeight: 600,
                borderRadius: 8,
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)'
              }}
            >
              <option value="all">💳 All Cards ({cards.length})</option>
              {cards.map(c => (
                <option key={c.id} value={c.id}>
                  {c.bank} - {c.name} (•• {c.last4})
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          {/* Cards Grid */}
          {cards.length === 0 ? (
          <div
            className="summary-card"
            style={{
              padding: '48px 24px',
              textAlign: 'center',
              borderRadius: 16,
              border: '1px dashed var(--border-color)',
              background: 'var(--card-bg)',
              marginBottom: 30
            }}
          >
            <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'rgba(99, 102, 241, 0.12)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
              <CreditCard size={28} style={{ color: 'var(--accent-indigo)' }} />
            </div>
            <h3 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>
              No Credit Cards Added Yet
            </h3>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', maxWidth: 460, margin: '0 auto 20px', lineHeight: 1.5 }}>
              Add your first credit card to monitor credit limits, billing statements, payment due dates, and track card transactions in real time.
            </p>
            <button
              type="button"
              onClick={() => setIsAddCardOpen(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 22px',
                background: 'linear-gradient(135deg, #6366F1 0%, #4F46E5 100%)',
                color: '#FFF',
                border: 'none',
                borderRadius: 10,
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(99, 102, 241, 0.35)'
              }}
            >
              <Plus size={16} />
              Add Your First Credit Card
            </button>
          </div>
        ) : (
          <div className="credit-cards-grid">
          {cards.map((c, idx) => {
            const isCardLocked = !isEnterprise && idx >= cardLimit;
            const cardStats = cardBalancesMap[c.name] || { purchases: 0, payments: 0, netOutstanding: 0, avail: c.limit, util: 0 };
            const availOnCard = cardStats.avail;
            const cardUtil = cardStats.util;
            const isSelected = selectedCardId === c.id;
            const isRevealed = Boolean(revealedCards[c.id]);
            const isExpanded = expandedCardId === c.id || hoveredCardId === c.id;

            // Sensitive data formatting
            let displayedNumber = `•••• •••• •••• ${c.last4}`;
            if (isRevealed) {
              if (c.cardNumber && c.cardNumber.length >= 12) {
                displayedNumber = c.cardNumber.replace(/(\d{4})/g, '$1 ').trim();
              } else {
                displayedNumber = `•••• •••• •••• ${c.last4}`;
              }
            }

            const displayedExpiry = isRevealed
              ? `${c.expiryMonth ? String(c.expiryMonth).padStart(2, '0') : '12'}/${c.expiryYear || '28'}`
              : '••/••';

            const displayedCvv = isRevealed ? (c.cvv || '742') : '•••';

            // Category usage for this card
            const cardCatData = getCardCategoryBreakdown(c);

            const linkedAddons = cards.filter(a => a.isAddon && a.primaryCardId === c.id);
            const cardArtwork = getCardArtwork(c);

            return (
              <div key={c.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div
                data-credit-card-id={c.id}
                className={`credit-card-container ${isExpanded ? 'is-hovered' : ''}`}
                onClick={() => {
                  setSelectedCardId(prev => (prev === c.id ? 'all' : c.id));
                  setExpandedCardId(prev => (prev === c.id ? null : c.id));
                }}
                onMouseEnter={() => handleCardMouseEnter(c.id)}
                onMouseLeave={() => handleCardMouseLeave(c.id)}
                style={{
                  position: 'relative',
                  overflow: cardArtwork.hasCustomFlip ? 'visible' : 'hidden',
                  borderRadius: 16,
                  cursor: 'pointer',
                  boxShadow: isSelected ? '0 14px 34px rgba(99, 102, 241, 0.45)' : '0 8px 24px rgba(0, 0, 0, 0.35)',
                  border: isSelected ? '2px solid #818CF8' : `1px solid ${cardArtwork.borderColor || 'rgba(255, 255, 255, 0.14)'}`
                }}
              >
                {isCardLocked && (
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsCardLimitModalOpen(true);
                    }}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: 'rgba(15, 23, 42, 0.85)',
                      backdropFilter: 'blur(8px)',
                      borderRadius: 'inherit',
                      zIndex: 30,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 24,
                      textAlign: 'center',
                      cursor: 'pointer'
                    }}
                  >
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: '50%',
                        background: 'rgba(239, 68, 68, 0.2)',
                        border: '1px solid #EF4444',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#EF4444',
                        marginBottom: 10
                      }}
                    >
                      <Lock size={20} />
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 800, color: '#FFF', marginBottom: 4 }}>
                      Card Locked (Quota Limit)
                    </div>
                    <p style={{ fontSize: 12, color: '#94A3B8', lineHeight: 1.5, maxWidth: 260, margin: '0 0 14px' }}>
                      Your plan quota allows {cardLimit} active card{cardLimit > 1 ? 's' : ''}. Upgrade or request quota increase.
                    </p>
                    <button
                      type="button"
                      style={{
                        background: 'linear-gradient(135deg, #3B82F6 0%, #2563EB 100%)',
                        color: '#FFF',
                        border: 'none',
                        borderRadius: 8,
                        padding: '8px 16px',
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                        boxShadow: '0 4px 12px rgba(37, 99, 235, 0.4)'
                      }}
                    >
                      Request Quota Increase
                    </button>
                  </div>
                )}
                {/* Physical Card Front Frame (with 3D Pick-Up & Flip Back for IDFC FIRST SWYP) */}
                {(cardArtwork.hasCustomFlip && cardArtwork.frontImage) ? (
                  <div className="cc-flip-scene">
                    {/* Fixed non-flipping action icons overlay — stays visible & clickable even on hover/flip */}
                    <div
                      className="cc-front-actions"
                      style={{
                        position: 'absolute',
                        top: 14,
                        right: 16,
                        zIndex: 12,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                        pointerEvents: 'auto'
                      }}
                    >
                      <button
                        type="button"
                        onClick={(e) => toggleCardVisibility(c.id, e)}
                        title={isRevealed ? 'Hide sensitive card details' : 'Reveal card number, CVV & expiry'}
                        className="cc-action-btn"
                        style={{ background: 'rgba(15, 23, 42, 0.55)', border: '1px solid rgba(255, 255, 255, 0.35)', color: isRevealed ? '#FDE047' : '#FFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)' }}
                      >
                        {isRevealed ? <EyeOff size={13} /> : <Eye size={13} />}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setShareCopied(false); setShareCard(c); }}
                        title="Share or print card details"
                        className="cc-action-btn"
                        style={{ background: 'rgba(15, 23, 42, 0.55)', border: '1px solid rgba(255, 255, 255, 0.35)', color: '#FFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)' }}
                      >
                        <Share2 size={13} />
                      </button>
                      {!isViewOnly && (
                        <button
                          type="button"
                          onClick={(e) => handleOpenEditCard(c, e)}
                          title="Edit card details"
                          className="cc-action-btn"
                          style={{ background: 'rgba(15, 23, 42, 0.55)', border: '1px solid rgba(255, 255, 255, 0.35)', color: '#FFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)' }}
                        >
                          <Edit3 size={13} />
                        </button>
                      )}
                      {!isViewOnly && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setCardToDelete(c); }}
                          title="Delete card"
                          className="cc-action-btn"
                          style={{ background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(255, 255, 255, 0.2)', color: 'rgba(255,255,255,0.9)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)' }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>

                    <div className="cc-flip-inner">
                      {/* FRONT FACE */}
                      <div
                        className="credit-card-front-frame cc-flip-face cc-flip-front"
                        onClick={() => {
                          setSelectedCardId(isSelected ? 'all' : c.id);
                          setExpandedCardId(prev => (prev === c.id ? null : c.id));
                        }}
                        style={{
                          backgroundImage: `linear-gradient(180deg, rgba(15, 23, 42, 0.10) 0%, rgba(15, 23, 42, 0.04) 48%, rgba(15, 23, 42, 0.62) 100%), url('${c.frontImage || cardArtwork.frontImage}')`,
                          backgroundSize: 'cover',
                          backgroundPosition: 'center 35%',
                          color: '#FFFFFF',
                          borderRadius: 16,
                          overflow: 'hidden',
                          boxSizing: 'border-box'
                        }}
                      >
                        {/* Top row: IDFC F logo mark + Mastercard circles (action icons sit in non-flipping overlay above) */}
                        <div className="cc-front-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', paddingRight: 118 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div style={{ width: 26, height: 26, border: '2px solid #1E293B', borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,0.22)', backdropFilter: 'blur(2px)', color: '#1E293B', fontWeight: 900, fontSize: 15, lineHeight: 1 }}>
                              F
                            </div>
                            <div style={{ textShadow: '0 1px 4px rgba(255,255,255,0.65)' }}>
                              <div style={{ fontSize: 10, fontWeight: 900, color: '#1E293B', letterSpacing: '0.06em', textTransform: 'uppercase' }}>{c.bank}</div>
                              <div style={{ fontSize: 10.5, fontWeight: 800, color: '#0F172A' }}>{c.name}</div>
                            </div>
                          </div>

                          <div style={{ display: 'inline-flex', alignItems: 'center', marginTop: 2 }} title={c.network}>
                            <span style={{ width: 18, height: 18, borderRadius: '50%', background: '#EB001B', display: 'inline-block' }} />
                            <span style={{ width: 18, height: 18, borderRadius: '50%', background: '#F79E1B', display: 'inline-block', marginLeft: -7, opacity: 0.9 }} />
                          </div>
                        </div>

                        {/* Middle row: Cardholder name on teal stripe + Chip */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '4px 0' }}>
                          <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: '0.1em', color: '#0F172A', textTransform: 'uppercase', textShadow: '0 1px 0 rgba(255,255,255,0.35)' }}>
                            {user?.name || 'CARDMEMBER'}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div className="cc-sim-chip" style={{ borderRadius: 4, background: 'linear-gradient(135deg, #FDE68A 0%, #D97706 100%)', border: '1px solid #B45309', position: 'relative', overflow: 'hidden', flexShrink: 0 }}>
                              <div style={{ position: 'absolute', top: '25%', left: 0, right: 0, height: 1, background: 'rgba(0,0,0,0.3)' }} />
                              <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1, background: 'rgba(0,0,0,0.3)' }} />
                              <div style={{ position: 'absolute', top: '75%', left: 0, right: 0, height: 1, background: 'rgba(0,0,0,0.3)' }} />
                            </div>
                            <span style={{ fontSize: 10.5, fontWeight: 800, color: '#0F172A', background: 'rgba(255,255,255,0.42)', padding: '2px 7px', borderRadius: 999, backdropFilter: 'blur(3px)' }}>
                              •••• {c.last4}
                            </span>
                          </div>
                        </div>

                        {/* Bottom row: First SWYP wordmark + Avail + Pay Bill */}
                        <div className="cc-front-stats-wrap" style={{ position: 'relative', zIndex: 2 }}>
                          <div className="cc-limit-line" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <span className="cc-avail-limit-text" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, textShadow: '0 1px 4px rgba(0,0,0,0.7)' }}>
                              <span>
                                Avail: <strong style={{ color: '#6EE7B7' }}>{currencyService.format(availOnCard)}</strong>
                              </span>
                              {!isViewOnly && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const target = c.isAddon && c.primaryCardId ? (cards.find(p => p.id === c.primaryCardId) || c) : c;
                                    setBalanceEditCard(target);
                                    setBalanceEditValue(String(Math.round(availOnCard)));
                                  }}
                                  title="Manually update available balance"
                                  style={{ background: 'rgba(16, 185, 129, 0.25)', border: '1px solid rgba(110, 231, 183, 0.5)', color: '#A7F3D0', borderRadius: 6, padding: '1px 5px', fontSize: 9.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3, backdropFilter: 'blur(4px)' }}
                                >
                                  <Edit3 size={9} />
                                  <span>Edit</span>
                                </button>
                              )}
                            </span>
                            <span className="cc-used-badge" style={{ fontWeight: 800, borderRadius: 999, background: cardUtil <= 30 ? 'rgba(16, 185, 129, 0.35)' : cardUtil <= 50 ? 'rgba(245, 158, 11, 0.35)' : 'rgba(239, 68, 68, 0.35)', color: '#FFFFFF', backdropFilter: 'blur(4px)' }}>
                              {cardUtil.toFixed(1)}% used
                            </span>
                          </div>
                          <div style={{ width: '100%', height: 4, background: 'rgba(255,255,255,0.28)', borderRadius: 999, overflow: 'hidden', marginBottom: 6 }}>
                            <div style={{ width: `${Math.min(100, cardUtil)}%`, height: '100%', background: cardUtil <= 30 ? '#10B981' : cardUtil <= 50 ? '#F59E0B' : '#EF4444', borderRadius: 999 }} />
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}>
                            <div style={{ lineHeight: 0.9, textShadow: '0 2px 6px rgba(0,0,0,0.65)' }}>
                              <div style={{ fontSize: 9, fontWeight: 700, fontStyle: 'italic', color: '#FDE68A' }}>First</div>
                              <div style={{ fontSize: 16, fontWeight: 900, letterSpacing: '0.12em', color: '#FFFFFF' }}>SWYP</div>
                            </div>
                            <span style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.04em', color: 'rgba(255,255,255,0.88)', background: 'rgba(15,23,42,0.42)', padding: '2px 6px', borderRadius: 999, backdropFilter: 'blur(4px)', whiteSpace: 'nowrap' }}>
                              Hover to flip ↻
                            </span>
                            <button
                              type="button"
                              className="cc-pay-bill-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPayCardName(c.name);
                                setPayAmount(cardStats.billedOutstanding > 0 ? String(cardStats.billedOutstanding) : '');
                                setIsPayBillOpen(true);
                              }}
                              style={{ background: 'rgba(15, 23, 42, 0.55)', border: '1px solid rgba(255, 255, 255, 0.45)', color: '#FFF', cursor: 'pointer', backdropFilter: 'blur(4px)', whiteSpace: 'nowrap' }}
                            >
                              Pay Bill
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* BACK FACE (Matte Teal Simply EMIfy! design OR uploaded custom back photo) */}
                      <div
                        className="cc-flip-face cc-flip-back"
                        onClick={() => {
                          setSelectedCardId(isSelected ? 'all' : c.id);
                          setExpandedCardId(prev => (prev === c.id ? null : c.id));
                        }}
                        style={
                          c.backImage
                            ? {
                                borderRadius: 16,
                                backgroundImage: `url('${c.backImage}')`,
                                backgroundSize: 'cover',
                                backgroundPosition: 'center',
                                padding: 0
                              }
                            : { borderRadius: 16 }
                        }
                      >
                        {!c.backImage && (
                        <>
                        <div className="cc-flip-magstripe" />
                        <div style={{ position: 'absolute', left: 20, top: 3, fontSize: 7.5, letterSpacing: '0.06em', color: 'rgba(255,255,255,0.72)' }}>
                          We are all ears • 1800 10 888
                        </div>

                        {/* Top: Dynamic Card Number */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                          <div>
                            <div style={{ fontSize: 15, fontFamily: 'monospace', fontWeight: 800, letterSpacing: '0.12em', color: '#F8FAFC', textShadow: '0 1px 2px rgba(0,0,0,0.28)' }}>
                              {displayedNumber}
                            </div>
                            <div style={{ display: 'flex', gap: 18, marginTop: 8 }}>
                              <div>
                                <div style={{ fontSize: 7.5, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.75)', fontWeight: 700 }}>VALID THRU</div>
                                <div style={{ fontSize: 12.5, fontFamily: 'monospace', fontWeight: 800 }}>{displayedExpiry}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: 7.5, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.75)', fontWeight: 700 }}>CVC</div>
                                <div style={{ fontSize: 12.5, fontFamily: 'monospace', fontWeight: 800 }}>{displayedCvv}</div>
                              </div>
                            </div>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                            <div className="cc-flip-hologram" />
                          </div>
                        </div>

                        {/* Middle: First SWYP + Simply EMIfy! Orange Brush Banner */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ lineHeight: 0.9 }}>
                            <div style={{ fontSize: 9, fontWeight: 700, fontStyle: 'italic', color: 'rgba(255,255,255,0.9)' }}>First</div>
                            <div style={{ fontSize: 17, fontWeight: 900, letterSpacing: '0.14em', color: '#FFFFFF' }}>SWYP</div>
                          </div>
                          <div>
                            <span className="cc-flip-emify-banner">
                              <span>Simply EMIfy!</span>
                            </span>
                          </div>
                        </div>

                        {/* Bottom: IDFC FIRST Bank mark + subtle metadata */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px solid rgba(255,255,255,0.45)', borderRadius: 4, padding: '3px 7px' }}>
                            <span style={{ fontWeight: 900, fontSize: 11, border: '1px solid rgba(255,255,255,0.7)', padding: '0 3px', borderRadius: 2 }}>F</span>
                            <span style={{ fontSize: 8.5, fontWeight: 800, letterSpacing: '0.04em' }}>IDFC FIRST Bank</span>
                          </div>
                          <span style={{ fontSize: 9.5, fontWeight: 700, color: 'rgba(255,255,255,0.85)', letterSpacing: '0.06em' }}>
                            world • Credit
                          </span>
                        </div>
                        </>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                <div className="cc-flip-scene">
                  {/* Fixed non-flipping action icons overlay — stays visible & clickable even on hover/flip */}
                  <div
                    className="cc-front-actions"
                    style={{
                      position: 'absolute',
                      top: 14,
                      right: 16,
                      zIndex: 12,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      pointerEvents: 'auto'
                    }}
                  >
                    <button
                      type="button"
                      onClick={(e) => toggleCardVisibility(c.id, e)}
                      title={isRevealed ? 'Hide sensitive card details' : 'Reveal card number, CVV & expiry'}
                      className="cc-action-btn"
                      style={{ background: 'rgba(15, 23, 42, 0.45)', border: '1px solid rgba(255, 255, 255, 0.25)', color: isRevealed ? '#FDE047' : 'rgba(255, 255, 255, 0.85)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)' }}
                    >
                      {isRevealed ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setShareCopied(false); setShareCard(c); }}
                      title="Share or print card details"
                      className="cc-action-btn"
                      style={{ background: 'rgba(15, 23, 42, 0.45)', border: '1px solid rgba(255, 255, 255, 0.25)', color: 'rgba(255, 255, 255, 0.9)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)' }}
                    >
                      <Share2 size={13} />
                    </button>
                    {!isViewOnly && (
                      <button
                        type="button"
                        onClick={(e) => handleOpenEditCard(c, e)}
                        title="Edit card details"
                        className="cc-action-btn"
                        style={{ background: 'rgba(15, 23, 42, 0.45)', border: '1px solid rgba(255, 255, 255, 0.25)', color: 'rgba(255, 255, 255, 0.9)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)' }}
                      >
                        <Edit3 size={13} />
                      </button>
                    )}
                    {!isViewOnly && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setCardToDelete(c); }}
                        title="Delete card"
                        className="cc-action-btn"
                        style={{ background: 'rgba(15, 23, 42, 0.4)', border: '1px solid rgba(255, 255, 255, 0.15)', color: 'rgba(255, 255, 255, 0.75)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>

                  <div className="cc-flip-inner">
                    <div
                      className="credit-card-front-frame cc-flip-face cc-flip-front"
                      onClick={() => {
                        setSelectedCardId(isSelected ? 'all' : c.id);
                        setExpandedCardId(prev => (prev === c.id ? null : c.id));
                      }}
                      style={{
                        background: c.frontImage
                          ? `linear-gradient(180deg, rgba(15, 23, 42, 0.18) 0%, rgba(15, 23, 42, 0.10) 48%, rgba(15, 23, 42, 0.68) 100%), url('${c.frontImage}') center / cover no-repeat`
                          : cardArtwork.overlayPattern
                          ? `${cardArtwork.overlayPattern}, ${cardArtwork.background}`
                          : cardArtwork.background,
                        backgroundSize: c.frontImage ? 'cover' : cardArtwork.overlayPattern ? 'cover, cover' : undefined,
                        color: '#FFFFFF',
                        position: 'relative',
                        cursor: 'pointer',
                        boxSizing: 'border-box',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between'
                      }}
                    >
                  {/* Authentic Card Top Accent Strip & Variant Watermark */}
                  {cardArtwork.accentBarGradient && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        right: 0,
                        height: 3,
                        background: cardArtwork.accentBarGradient,
                        opacity: 0.9,
                        pointerEvents: 'none'
                      }}
                    />
                  )}
                  {cardArtwork.motifText && (
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        right: 16,
                        bottom: 42,
                        textAlign: 'right',
                        pointerEvents: 'none',
                        userSelect: 'none',
                        lineHeight: 0.95
                      }}
                    >
                      <div
                        style={{
                          fontSize: 28,
                          fontWeight: 900,
                          letterSpacing: cardArtwork.id === 'onecard-metal' ? '0.2em' : '0.06em',
                          color: cardArtwork.motifColor || 'rgba(255, 255, 255, 0.14)',
                          fontStyle: cardArtwork.id === 'airtel-axis' ? 'italic' : 'normal'
                        }}
                      >
                        {cardArtwork.motifText}
                      </div>
                      {cardArtwork.motifSubtext && (
                        <div
                          style={{
                            fontSize: 8.5,
                            fontWeight: 800,
                            letterSpacing: '0.22em',
                            color: cardArtwork.motifColor || 'rgba(255, 255, 255, 0.14)',
                            marginTop: 2
                          }}
                        >
                          {cardArtwork.motifSubtext}
                        </div>
                      )}
                    </div>
                  )}
                  {/* Decorative circles */}
                  <div style={{ position: 'absolute', top: -30, right: -30, width: 140, height: 140, borderRadius: '50%', background: 'rgba(255, 255, 255, 0.05)', pointerEvents: 'none' }} />
                  <div style={{ position: 'absolute', bottom: -40, right: 30, width: 120, height: 120, borderRadius: '50%', background: 'rgba(255, 255, 255, 0.03)', pointerEvents: 'none' }} />

                  {/* 1. Card Top: Bank & Network (action icons sit in fixed non-flipping overlay above) */}
                  <div className="cc-front-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', paddingRight: 118 }}>
                    <div className="cc-front-brand">
                      <span className="credit-card-bank-label">
                        {c.bank}
                      </span>
                      <div className="credit-card-name-label">
                        {c.name}
                      </div>
                    </div>

                    <span className="credit-card-network-logo" style={{ marginTop: 2 }}>
                      {c.network}
                    </span>
                  </div>

                      <div className="cc-front-holder-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div className="cc-sim-chip" style={{ borderRadius: 4, background: 'linear-gradient(135deg, #FDE68A 0%, #D97706 100%)', border: '1px solid #B45309', position: 'relative', overflow: 'hidden', flexShrink: 0 }}>
                            <div style={{ position: 'absolute', top: '25%', left: 0, right: 0, height: 1, background: 'rgba(0,0,0,0.3)' }} />
                            <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1, background: 'rgba(0,0,0,0.3)' }} />
                            <div style={{ position: 'absolute', top: '75%', left: 0, right: 0, height: 1, background: 'rgba(0,0,0,0.3)' }} />
                          </div>
                          <div className="cc-contactless-wave" style={{ color: 'rgba(255, 255, 255, 0.75)' }}>
                            <span style={{ transform: 'rotate(90deg)', display: 'inline-block' }}>)))</span>
                          </div>
                        </div>
                        <span style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 800, letterSpacing: '0.08em', color: '#FFFFFF', background: 'rgba(15,23,42,0.32)', padding: '3px 9px', borderRadius: 999, backdropFilter: 'blur(3px)' }}>
                          ••••••••••••{c.last4}
                        </span>
                      </div>

                  {/* 4 & 5. Front-of-Card Stats: Available Limit, Used Percentage & Progress Bar */}
                  <div className="cc-front-stats-wrap">
                    <div className="cc-limit-line" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="cc-avail-limit-text" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span>
                          Avail: <strong style={{ color: '#10B981' }}>{currencyService.format(availOnCard)}</strong>
                        </span>
                        {!isViewOnly && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const target = c.isAddon && c.primaryCardId ? (cards.find(p => p.id === c.primaryCardId) || c) : c;
                              setBalanceEditCard(target);
                              setBalanceEditValue(String(Math.round(availOnCard)));
                            }}
                            title="Manually update available balance"
                            style={{
                              background: 'rgba(16, 185, 129, 0.18)',
                              border: '1px solid rgba(16, 185, 129, 0.35)',
                              color: '#34D399',
                              borderRadius: 6,
                              padding: '2px 5px',
                              fontSize: 10,
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3
                            }}
                          >
                            <Edit3 size={10} />
                            <span>Edit</span>
                          </button>
                        )}
                      </span>
                      <span
                        className="cc-used-badge"
                        style={{
                          fontWeight: 800,
                          borderRadius: 999,
                          background: cardUtil <= 30 ? 'rgba(16, 185, 129, 0.25)' : cardUtil <= 50 ? 'rgba(245, 158, 11, 0.25)' : 'rgba(239, 68, 68, 0.25)',
                          color: cardUtil <= 30 ? '#34D399' : cardUtil <= 50 ? '#FBBF24' : '#F87171'
                        }}
                      >
                        {cardUtil.toFixed(1)}% used
                      </span>
                    </div>

                    {/* Utilization Progress bar */}
                    <div className="cc-progress-bar-track" style={{ width: '100%', background: 'rgba(255, 255, 255, 0.2)', borderRadius: 999, overflow: 'hidden' }}>
                      <div
                        className="cc-progress-bar-fill"
                        style={{
                          width: `${Math.min(100, cardUtil)}%`,
                          height: '100%',
                          background: cardUtil <= 30 ? '#10B981' : cardUtil <= 50 ? '#F59E0B' : '#EF4444',
                          transition: 'width 0.3s ease'
                        }}
                      />
                    </div>
                  </div>

                  {/* 6. Pay Bill Action */}
                  <div className="cc-front-due-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.04em', color: 'rgba(255,255,255,0.88)', background: 'rgba(15,23,42,0.42)', padding: '2px 6px', borderRadius: 999, backdropFilter: 'blur(4px)', whiteSpace: 'nowrap' }}>
                      Hover to flip ↻
                    </span>
                    <button
                      type="button"
                      className="cc-pay-bill-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPayCardName(c.name);
                        setPayAmount(cardStats.netOutstanding > 0 ? String(cardStats.netOutstanding) : '');
                        setIsPayBillOpen(true);
                      }}
                      style={{
                        background: 'rgba(255, 255, 255, 0.22)',
                        border: '1px solid rgba(255, 255, 255, 0.35)',
                        color: '#FFF',
                        cursor: 'pointer',
                        letterSpacing: '0.02em',
                        whiteSpace: 'nowrap',
                        transition: 'all 0.2s'
                      }}
                    >
                      Pay Bill
                    </button>
                  </div>
                    </div>

                    {/* BACK FACE: Clean AI-generated graphic artwork + dynamic card details entered by you */}
                    <div
                      className="cc-flip-face cc-flip-back"
                      onClick={() => {
                        setSelectedCardId(isSelected ? 'all' : c.id);
                        setExpandedCardId(prev => (prev === c.id ? null : c.id));
                      }}
                      style={{
                        borderRadius: 16,
                        background: c.backImage
                          ? `url('${c.backImage}') center / cover no-repeat`
                          : cardArtwork.overlayPattern
                          ? `${cardArtwork.overlayPattern}, ${cardArtwork.background}`
                          : cardArtwork.background,
                        backgroundSize: c.backImage ? 'cover' : cardArtwork.overlayPattern ? 'cover, cover' : undefined
                      }}
                    >
                      <div className="cc-flip-magstripe" />
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                        <div>
                          <div style={{ fontSize: 15, fontFamily: 'monospace', fontWeight: 800, letterSpacing: '0.1em', color: '#F8FAFC', textShadow: '0 1px 2px rgba(0,0,0,0.35)' }}>
                            {displayedNumber}
                          </div>
                          <div style={{ display: 'flex', gap: 20, marginTop: 10 }}>
                            <div>
                              <div style={{ fontSize: 7.5, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.75)', fontWeight: 700 }}>VALID THRU</div>
                              <div style={{ fontSize: 13, fontFamily: 'monospace', fontWeight: 800 }}>{displayedExpiry}</div>
                            </div>
                            <div>
                              <div style={{ fontSize: 7.5, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.75)', fontWeight: 700 }}>CVC</div>
                              <div style={{ fontSize: 13, fontFamily: 'monospace', fontWeight: 800 }}>{displayedCvv}</div>
                            </div>
                          </div>
                        </div>
                        <div className="cc-flip-hologram" />
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                        <div>
                          <div style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: '0.06em', color: 'rgba(255,255,255,0.7)', textTransform: 'uppercase' }}>
                            {c.bank}
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 800, color: '#FFFFFF' }}>
                            {c.name}
                          </div>
                        </div>
                        <span style={{ fontSize: 10, fontWeight: 800, color: 'rgba(255,255,255,0.88)', letterSpacing: '0.06em' }}>
                          {c.network}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
                )}

                {/* Expandable Tray: Hardware-Accelerated Fluid CSS Drawer */}
                <div
                  className={`credit-card-drawer ${isExpanded ? 'is-open' : ''}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="credit-card-drawer-inner">
                    <div className="credit-card-drawer-content" style={{ padding: '16px 20px', fontSize: 12 }}>
                      {/* Header Limits Strip */}
                      <div className="cc-drawer-limits-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 10, borderBottom: '1px dashed var(--border-color)', marginBottom: 10 }}>
                        <div>
                          <span className="cc-drawer-micro-label" style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' }}>
                            Total Limit
                          </span>
                          <strong className="cc-drawer-limit-value" style={{ fontSize: 14, color: 'var(--text-primary)' }}>
                            {currencyService.format(c.limit)}
                          </strong>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <span className="cc-drawer-micro-label" style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' }}>
                            Card Outstanding
                          </span>
                          <strong className="cc-drawer-spent-value" style={{ fontSize: 14, color: cardStats.billedOutstanding > 0 ? '#EF4444' : '#10B981' }}>
                            {currencyService.format(cardStats.billedOutstanding)}
                          </strong>
                        </div>
                      </div>

                      {/* Outstanding Breakdown: Real Txns + Manual Outstanding + Billed Loan EMI */}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'space-between', alignItems: 'center', padding: '6px 8px', borderRadius: 8, background: 'rgba(99, 102, 241, 0.06)', border: '1px solid rgba(99, 102, 241, 0.16)', marginBottom: 10, fontSize: 10.5 }}>
                        <span style={{ color: 'var(--text-secondary)' }}>
                          Txns: <strong style={{ color: 'var(--text-primary)' }}>{currencyService.format(cardStats.purchases)}</strong>
                        </span>
                        <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          Manual: <strong style={{ color: cardStats.manualOutstanding > 0 ? '#F59E0B' : 'var(--text-primary)' }}>{currencyService.format(cardStats.manualOutstanding)}</strong>
                          {!isViewOnly && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const target = c.isAddon && c.primaryCardId ? (cards.find(p => p.id === c.primaryCardId) || c) : c;
                                setManualOutstandingEditCard(target);
                                setManualOutstandingEditValue(cardStats.manualOutstanding > 0 ? String(cardStats.manualOutstanding) : '');
                              }}
                              title="Manually add/update card outstanding (without logging transactions)"
                              style={{
                                background: 'rgba(99, 102, 241, 0.14)',
                                border: '1px solid rgba(99, 102, 241, 0.35)',
                                color: '#6366F1',
                                borderRadius: 4,
                                padding: '1px 5px',
                                fontSize: 9.5,
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 2
                              }}
                            >
                              <Edit3 size={9} />
                              Edit
                            </button>
                          )}
                        </span>
                        {cardStats.unbilledLoanPrincipal > 0 && (
                          <span style={{ color: 'var(--text-secondary)' }}>
                            Loan Blocked: <strong style={{ color: '#8B5CF6' }}>{currencyService.format(cardStats.unbilledLoanPrincipal)}</strong>
                          </span>
                        )}
                      </div>

                      {/* Billing Cycle, Due Date & EMI/Due Details (Visible on Hover) */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, paddingBottom: 10, borderBottom: '1px dashed var(--border-color)', marginBottom: 12 }}>
                        <div>
                          <span className="cc-drawer-micro-label" style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block' }}>Bill Date</span>
                          <strong style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>{c.billingDay}th</strong>
                        </div>
                        <div>
                          <span className="cc-drawer-micro-label" style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block' }}>Due Date</span>
                          <strong style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>{c.dueDay}th</strong>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <span className="cc-drawer-micro-label" style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block' }}>
                            {cardStats.activeLoanEmis > 0 ? 'Monthly EMI' : 'Due Amount'}
                          </span>
                          <strong style={{ fontSize: 12.5, color: cardStats.activeLoanEmis > 0 ? '#38BDF8' : 'var(--text-primary)' }}>
                            {currencyService.format(cardStats.activeLoanEmis > 0 ? cardStats.activeLoanEmis : cardStats.netOutstanding)}
                          </strong>
                        </div>
                      </div>

                      {/* Category Usage Breakdown for this card */}
                      <div>
                        <div className="cc-drawer-cat-title" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>
                          Category Spending Breakdown ({cardCatData.categories.length})
                        </div>

                        {cardCatData.categories.length === 0 ? (
                          c.isAddon ? (
                            <div className="cc-drawer-empty-addon" style={{ padding: '12px 14px', background: 'rgba(99, 102, 241, 0.08)', borderRadius: 10, border: '1px solid rgba(99, 102, 241, 0.25)', fontSize: 11, color: 'var(--text-secondary)' }}>
                              <div style={{ fontWeight: 800, color: '#818CF8', marginBottom: 3 }}>🔗 Independent Add-on Card Activity</div>
                              <div>No direct spending recorded on this add-on card. Transactions from the parent card do not mix here — only purchases made with this add-on card appear in its breakdown.</div>
                            </div>
                          ) : (
                            <div className="cc-drawer-empty" style={{ padding: '8px 0', color: 'var(--text-muted)', fontStyle: 'italic', fontSize: 11 }}>
                              No spending recorded on this card for the selected period.
                            </div>
                          )
                        ) : (
                          <div className="cc-drawer-cat-list" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            {cardCatData.categories.map(cat => (
                              <div key={cat.name} className="cc-drawer-cat-item">
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                                  <span className="cc-drawer-cat-name" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                    {cat.name}
                                  </span>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <span className="cc-drawer-cat-amount" style={{ fontWeight: 700, color: '#EF4444' }}>
                                      {currencyService.format(cat.amount)}
                                    </span>
                                    <span className="cc-drawer-cat-pct" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                                      ({cat.percentage.toFixed(1)}%)
                                    </span>
                                  </div>
                                </div>
                                <div className="cc-drawer-cat-bar" style={{ width: '100%', height: 4, background: 'var(--border-color)', borderRadius: 999, overflow: 'hidden' }}>
                                  <div
                                    style={{
                                      width: `${Math.min(100, cat.percentage)}%`,
                                      height: '100%',
                                      background: 'linear-gradient(90deg, #6366F1 0%, #8B5CF6 100%)',
                                      borderRadius: 999
                                    }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Simplified Linked Add-on Card Indicator with Animated Bridging Chain */}
              {linkedAddons.length > 0 && (
                <div className="credit-card-addon-linked-strip">
                  <div className="cc-addon-chain-bridge" aria-hidden="true">
                    <svg
                      className="cc-addon-chain-svg"
                      viewBox="0 0 24 34"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <g className="cc-addon-chain-swing">
                        {/* Upper link anchored on the card bottom edge */}
                        <rect
                          x="6.5"
                          y="2.5"
                          width="11"
                          height="16.5"
                          rx="5.5"
                          stroke="rgba(49, 46, 129, 0.35)"
                          strokeWidth="4.6"
                        />
                        <rect
                          x="6.5"
                          y="2.5"
                          width="11"
                          height="16.5"
                          rx="5.5"
                          stroke="#6366F1"
                          strokeWidth="3.2"
                        />
                        <rect
                          x="6.5"
                          y="2.5"
                          width="11"
                          height="16.5"
                          rx="5.5"
                          stroke="rgba(224, 231, 255, 0.85)"
                          strokeWidth="0.9"
                          strokeDasharray="11 28"
                          strokeDashoffset="-1"
                        />

                        {/* Lower link overlapping onto the linked badge below */}
                        <g className="cc-addon-chain-lower">
                          <rect
                            x="6.5"
                            y="15"
                            width="11"
                            height="16.5"
                            rx="5.5"
                            stroke="rgba(49, 46, 129, 0.35)"
                            strokeWidth="4.6"
                          />
                          <rect
                            x="6.5"
                            y="15"
                            width="11"
                            height="16.5"
                            rx="5.5"
                            stroke="#818CF8"
                            strokeWidth="3.2"
                          />
                          <rect
                            x="6.5"
                            y="15"
                            width="11"
                            height="16.5"
                            rx="5.5"
                            stroke="rgba(255, 255, 255, 0.88)"
                            strokeWidth="0.9"
                            strokeDasharray="10 30"
                            strokeDashoffset="-17"
                          />
                        </g>

                        {/* Center interlock crossover highlight (creates realistic 3D chain weave) */}
                        <path
                          d="M17.5 13.2V16.8"
                          stroke="#6366F1"
                          strokeWidth="3.2"
                          strokeLinecap="round"
                        />
                        <path
                          d="M17.5 13.2V16.2"
                          stroke="rgba(224, 231, 255, 0.7)"
                          strokeWidth="0.8"
                          strokeLinecap="round"
                        />
                      </g>
                    </svg>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
                    {linkedAddons.map(addon => {
                      const isAddonSelected = selectedCardId === addon.id;
                      return (
                        <button
                          key={addon.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedCardId(addon.id);
                            setExpandedCardId(addon.id);
                            const el = document.querySelector<HTMLElement>(`[data-credit-card-id="${addon.id}"]`);
                            if (el) {
                              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              const prevShadow = el.style.boxShadow;
                              el.style.boxShadow = '0 0 0 3px #6366F1, 0 12px 32px rgba(99, 102, 241, 0.35)';
                              window.setTimeout(() => {
                                el.style.boxShadow = prevShadow;
                              }, 1400);
                            }
                          }}
                          title={`Jump to ${addon.name} (${addon.network})`}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '3px 9px',
                            borderRadius: 999,
                            background: isAddonSelected ? 'rgba(99, 102, 241, 0.24)' : 'rgba(99, 102, 241, 0.12)',
                            border: isAddonSelected ? '1px solid #6366F1' : '1px solid rgba(99, 102, 241, 0.3)',
                            color: 'var(--text-primary)',
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <span>{addon.name}</span>
                          <span style={{ color: '#6366F1', fontWeight: 800, fontSize: 10 }}>{addon.network}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              </div>
            );
          })}
        </div>
        )}
        </div>
      </div>

      {/* 6. Expandable Category Breakdown Card (Dashboard Style) */}
      <div className="summary-card" style={{ padding: '20px 26px', marginBottom: 28, borderRadius: 16 }}>
        <div
          onClick={() => setIsCategorySectionExpanded(prev => !prev)}
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', userSelect: 'none' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: 'rgba(139, 92, 246, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8B5CF6' }}>
              <PieChart size={16} />
            </div>
            <div>
              <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>Category Breakdown</span>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', background: 'var(--bg-secondary)', padding: '2px 8px', borderRadius: 999 }}>
                  {isCategorySectionExpanded ? 'Click to Collapse' : 'Click to Expand'}
                </span>
              </h3>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 600 }}>
              {creditTransactions.length} transaction{creditTransactions.length === 1 ? '' : 's'}
            </span>
            <ChevronDown
              size={18}
              style={{
                color: 'var(--text-secondary)',
                transform: isCategorySectionExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 0.25s ease'
              }}
            />
          </div>
        </div>

        {isCategorySectionExpanded && (
          <div style={{ marginTop: 18, animation: 'fadeIn 0.2s ease' }}>
            {categoryBreakdown.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-muted)', fontSize: 13 }}>
                0 transactions recorded for the selected period.
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
                {categoryBreakdown.map(cat => (
                  <div
                    key={cat.name}
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 12,
                      padding: '12px 16px'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                        {cat.name}
                      </span>
                      <span style={{ fontSize: 13, fontWeight: 700, color: cat.name === 'Bill Payments' ? '#10B981' : '#EF4444' }}>
                        {cat.name === 'Bill Payments' ? '+' : '-'}{currencyService.format(cat.total)}
                      </span>
                    </div>
                    <div style={{ width: '100%', height: 6, background: 'var(--border-color)', borderRadius: 999, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.min(100, cat.percentage)}%`,
                          height: '100%',
                          background: cat.name === 'Bill Payments'
                            ? 'linear-gradient(90deg, #10B981 0%, #059669 100%)'
                            : 'linear-gradient(90deg, #6366F1 0%, #8B5CF6 100%)',
                          borderRadius: 999
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                      <span>{cat.count} spend{cat.count === 1 ? '' : 's'}</span>
                      <span>{cat.percentage.toFixed(1)}% of total</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal: Add Credit Card Spend */}
      {/* 7. Actual Credit Card Transactions Ledger (moved to Transactions tab) */}
      <div className="summary-card cc-ledger-card" style={{ display: 'none', padding: 24, borderRadius: 16, marginBottom: 28 }}>
        {/* Table Controls & Header */}
        <div className="cc-ledger-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
              Credit Card Transactions Ledger ({creditTransactions.length})
            </h3>
            <span className="hide-on-mobile" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Search, filter, and track credit card spends & bill payments with bounded scroll & pagination
            </span>
          </div>

          <div className="cc-ledger-top-actions" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="segmented-control cc-ledger-segmented hide-on-mobile">
              <button
                type="button"
                className={`segmented-btn ${ccFilterType === 'all' ? 'active' : ''}`}
                onClick={() => setCcFilterType('all')}
              >
                All
              </button>
              <button
                type="button"
                className={`segmented-btn ${ccFilterType === 'spends' ? 'active' : ''}`}
                onClick={() => setCcFilterType('spends')}
              >
                Card Spends
              </button>
              <button
                type="button"
                className={`segmented-btn ${ccFilterType === 'bills' ? 'active' : ''}`}
                onClick={() => setCcFilterType('bills')}
              >
                Bill Payments
              </button>
            </div>

            {/* Mobile Filter Button (Click to open filter popup) */}
            <button
              type="button"
              className="btn-secondary cc-ledger-filter-btn hide-on-desktop"
              onClick={() => setIsMobileFilterOpen(true)}
              title="Filter Credit Spends"
              aria-label="Filter Spends"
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
              {hasActiveCcFilters && (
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

            <button
              type="button"
              className="btn-primary cc-ledger-add-spend-btn"
              style={{
                width: 32,
                height: 32,
                minWidth: 32,
                padding: 0,
                borderRadius: 8,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer'
              }}
              title="Add Credit Spend"
              aria-label="Add Credit Spend"
              onClick={() => {
                if (cards.length === 0) {
                  setBannerMsg({ type: 'error', text: 'Please add a credit card first before recording card expenses.' });
                  setTimeout(() => setBannerMsg(null), 3500);
                  setIsAddCardOpen(true);
                  return;
                }
                setSpendCard(cards[0]?.name || '');
                setIsAddSpendOpen(true);
              }}
            >
              <Plus size={16} />
            </button>
          </div>
        </div>

        {/* Mobile-only Segmented Control Row */}
        <div className="hide-on-desktop" style={{ width: '100%', marginBottom: 10 }}>
          <div className="segmented-control cc-ledger-segmented" style={{ width: '100%', display: 'flex' }}>
            <button
              type="button"
              className={`segmented-btn ${ccFilterType === 'all' ? 'active' : ''}`}
              onClick={() => setCcFilterType('all')}
              style={{ flex: 1, textAlign: 'center', padding: '6px 4px', fontSize: 11 }}
            >
              All
            </button>
            <button
              type="button"
              className={`segmented-btn ${ccFilterType === 'spends' ? 'active' : ''}`}
              onClick={() => setCcFilterType('spends')}
              style={{ flex: 1, textAlign: 'center', padding: '6px 4px', fontSize: 11 }}
            >
              Card Spends
            </button>
            <button
              type="button"
              className={`segmented-btn ${ccFilterType === 'bills' ? 'active' : ''}`}
              onClick={() => setCcFilterType('bills')}
              style={{ flex: 1, textAlign: 'center', padding: '6px 4px', fontSize: 11 }}
            >
              Bill Payments
            </button>
          </div>
        </div>

        {/* Filter Toolbar (Search, Card, Category, Date Popover, Amount Popover, Reset) */}
        <div
          className="transactions-filter-toolbar cc-ledger-filter-toolbar hide-on-mobile"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            marginBottom: 16
          }}
        >
          {/* Search Input */}
          <div
            className="cc-ledger-search-box"
            style={{
              width: 260,
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              background: 'var(--bg-input, var(--bg-secondary))',
              border: '1px solid var(--border-color)',
              borderRadius: 10,
              padding: '8px 12px',
              gap: 8,
              boxSizing: 'border-box'
            }}
          >
            <Search size={15} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
            <input
              type="text"
              placeholder="Search card, category, merchant..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{
                border: 'none',
                background: 'transparent',
                outline: 'none',
                color: 'var(--text-primary)',
                width: '100%',
                fontSize: 12
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  padding: 2
                }}
                title="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="cc-ledger-dropdown-row">
            {/* Card Filter Dropdown */}
            <div className="cc-ledger-select-wrapper" style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <CreditCard size={14} style={{ color: 'var(--text-secondary)' }} />
              <select
                value={selectedCardId}
                onChange={e => setSelectedCardId(e.target.value)}
                style={{
                  background: 'var(--bg-input, var(--bg-secondary))',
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
                <option value="all">All Cards ({cards.length})</option>
                {cards.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name} (•••• {c.last4})
                  </option>
                ))}
              </select>
            </div>

            {/* Category Filter Dropdown */}
            <div className="cc-ledger-select-wrapper" style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <Filter size={14} style={{ color: 'var(--text-secondary)' }} />
              <select
                value={categoryFilter}
                onChange={e => setCategoryFilter(e.target.value)}
                style={{
                  background: 'var(--bg-input, var(--bg-secondary))',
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
                <option value="all">All Categories</option>
                {Object.keys(CREDIT_CATEGORIES).map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Date & Amount Filter Popovers in 2-Column Row on Mobile */}
          <div className="cc-ledger-popover-row">
            {/* Date Filter Popover */}
            <div style={{ position: 'relative', flexShrink: 0 }} ref={ccDateFilterRef}>
            <button
              type="button"
              onClick={() => {
                setShowCcDatePopover(open => !open);
                setShowCcAmountPopover(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                background: ccFromDate || ccToDate ? 'rgba(99, 102, 241, 0.15)' : 'var(--bg-input, var(--bg-secondary))',
                border: ccFromDate || ccToDate ? '1px solid var(--accent-indigo)' : '1px solid var(--border-color)',
                color: ccFromDate || ccToDate ? 'var(--accent-indigo)' : 'var(--text-primary)',
                padding: '8px 12px',
                borderRadius: 12,
                fontSize: 12,
                fontWeight: ccFromDate || ccToDate ? 600 : 500,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                minWidth: 120,
                whiteSpace: 'nowrap'
              }}
              title="Filter by date range"
            >
              <Calendar size={14} />
              <span>{getCcDateFilterLabel()}</span>
              {(ccFromDate || ccToDate) && (
                <span
                  onClick={e => {
                    e.stopPropagation();
                    setCcFromDate('');
                    setCcToDate('');
                  }}
                  style={{
                    marginLeft: 2,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    background: 'rgba(99, 102, 241, 0.25)',
                    fontSize: 10,
                    lineHeight: 1
                  }}
                  title="Clear date filter"
                >
                  ✕
                </span>
              )}
            </button>

            {showCcDatePopover && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  left: 0,
                  width: 300,
                  background: 'var(--bg-card, #0d1527)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 14,
                  padding: 14,
                  boxShadow: '0 16px 36px rgba(0, 0, 0, 0.65)',
                  zIndex: 100,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>
                  QUICK PRESETS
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
                      onClick={() => applyCcDatePreset(p.key as any)}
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
                      value={ccFromDate}
                      onChange={e => setCcFromDate(e.target.value)}
                      style={{
                        flex: 1,
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                        borderRadius: 6,
                        padding: '4px 8px',
                        color: 'var(--text-primary)',
                        fontSize: 12
                      }}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', width: 34 }}>To:</span>
                    <input
                      type="date"
                      value={ccToDate}
                      onChange={e => setCcToDate(e.target.value)}
                      style={{
                        flex: 1,
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                        borderRadius: 6,
                        padding: '4px 8px',
                        color: 'var(--text-primary)',
                        fontSize: 12
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: '1px solid var(--border-color)' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setCcFromDate('');
                      setCcToDate('');
                    }}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-muted)',
                      fontSize: 11,
                      cursor: 'pointer'
                    }}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCcDatePopover(false)}
                    style={{
                      background: 'var(--accent-indigo)',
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

          {/* Amount Filter Popover */}
          <div style={{ position: 'relative', flexShrink: 0 }} ref={ccAmountFilterRef}>
            <button
              type="button"
              onClick={() => {
                setShowCcAmountPopover(open => !open);
                setShowCcDatePopover(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                background: ccMinAmount || ccMaxAmount ? 'rgba(99, 102, 241, 0.15)' : 'var(--bg-input, var(--bg-secondary))',
                border: ccMinAmount || ccMaxAmount ? '1px solid var(--accent-indigo)' : '1px solid var(--border-color)',
                color: ccMinAmount || ccMaxAmount ? 'var(--accent-indigo)' : 'var(--text-primary)',
                padding: '8px 12px',
                borderRadius: 12,
                fontSize: 12,
                fontWeight: ccMinAmount || ccMaxAmount ? 600 : 500,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                minWidth: 120,
                whiteSpace: 'nowrap'
              }}
              title="Filter by amount range"
            >
              <DollarSign size={14} />
              <span>{getCcAmountFilterLabel()}</span>
              {(ccMinAmount || ccMaxAmount) && (
                <span
                  onClick={e => {
                    e.stopPropagation();
                    setCcMinAmount('');
                    setCcMaxAmount('');
                  }}
                  style={{
                    marginLeft: 2,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    background: 'rgba(99, 102, 241, 0.25)',
                    fontSize: 10,
                    lineHeight: 1
                  }}
                  title="Clear amount filter"
                >
                  ✕
                </span>
              )}
            </button>

            {showCcAmountPopover && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  left: 0,
                  width: 300,
                  background: 'var(--bg-card, #0d1527)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 14,
                  padding: 14,
                  boxShadow: '0 16px 36px rgba(0, 0, 0, 0.65)',
                  zIndex: 100,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>
                  QUICK PRESETS
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {[
                    { key: 'all', label: 'All' },
                    { key: 'under_1k', label: `< ${currencyService.getActiveCurrencyConfig().symbol}1,000` },
                    { key: '1k_5k', label: `${currencyService.getActiveCurrencyConfig().symbol}1k - 5k` },
                    { key: '5k_20k', label: `${currencyService.getActiveCurrencyConfig().symbol}5k - 20k` },
                    { key: 'above_20k', label: `> ${currencyService.getActiveCurrencyConfig().symbol}20,000` }
                  ].map(p => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyCcAmountPreset(p.key as any)}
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
                    value={ccMinAmount}
                    onChange={e => setCcMinAmount(e.target.value)}
                    style={{
                      width: '50%',
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 6,
                      padding: '4px 8px',
                      color: 'var(--text-primary)',
                      fontSize: 12
                    }}
                  />
                  <span style={{ color: 'var(--text-muted)' }}>—</span>
                  <input
                    type="number"
                    placeholder="Max"
                    value={ccMaxAmount}
                    onChange={e => setCcMaxAmount(e.target.value)}
                    style={{
                      width: '50%',
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 6,
                      padding: '4px 8px',
                      color: 'var(--text-primary)',
                      fontSize: 12
                    }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: '1px solid var(--border-color)' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setCcMinAmount('');
                      setCcMaxAmount('');
                    }}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-muted)',
                      fontSize: 11,
                      cursor: 'pointer'
                    }}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCcAmountPopover(false)}
                    style={{
                      background: 'var(--accent-indigo)',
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
          </div>

          {/* Right Actions: Reset & Count Badge */}
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {hasActiveCcFilters && (
              <button
                type="button"
                onClick={handleResetCcFilters}
                style={{
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  color: '#EF4444',
                  padding: '7px 12px',
                  borderRadius: 10,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5
                }}
                title="Clear all active filters"
              >
                <RotateCcw size={12} />
                <span>Clear Filters</span>
              </button>
            )}

            <div
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--text-secondary)',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                padding: '7px 11px',
                borderRadius: 8,
                whiteSpace: 'nowrap'
              }}
            >
              Showing {creditTransactions.length} of {yearCreditTransactions.length} items
            </div>
          </div>
        </div>

        {/* Transactions Table with Min-Height (doesn't collapse) & Max-Height (bounded scroll) */}
        {loading && creditTransactions.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '60px 0', minHeight: 280, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
            Loading credit card transactions from database...
          </div>
        ) : creditTransactions.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '48px 20px', minHeight: 280, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', border: '1px dashed var(--border-color)', borderRadius: 12, background: 'var(--bg-secondary)' }}>
            <div style={{ width: 48, height: 48, borderRadius: 12, background: 'rgba(99, 102, 241, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px', color: '#6366F1' }}>
              <CreditCard size={24} />
            </div>
            <h4 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 6px' }}>
              No Credit Card Transactions Found
            </h4>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 16px', maxWidth: 450, marginLeft: 'auto', marginRight: 'auto' }}>
              {searchQuery || categoryFilter !== 'all' || selectedCardId !== 'all'
                ? 'No transactions match your current filters. Try resetting the search, month, or card filter.'
                : 'Transactions recorded with Payment Mode "Credit Card" will automatically appear here and sync in real-time.'}
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
              if (cards.length === 0) {
                setBannerMsg({ type: 'error', text: 'Please add a credit card first before recording card expenses.' });
                setTimeout(() => setBannerMsg(null), 3500);
                setIsAddCardOpen(true);
                return;
              }
              setSpendCard(cards[0]?.name || '');
              setIsAddSpendOpen(true);
            }}
            >
              <Plus size={16} />
              <span>Record First Credit Card Expense</span>
            </button>
          </div>
        ) : (
          <div>
            {/* Scrollable table container with strict minHeight (no collapse on 1-2 lines) and maxHeight */}
            <div style={{ overflowX: 'auto', minHeight: 280, maxHeight: 460, overflowY: 'auto' }}>
              <table className="cc-ledger-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 12 }}>
                <thead className="sticky-table-header">
                  <tr>
                    <th className="cc-th cc-th-date" style={{ padding: '9px 12px', textAlign: 'center' }}>Date</th>
                    <th className="cc-th cc-th-desc" style={{ padding: '9px 12px', textAlign: 'center' }}>Description / Merchant</th>
                    <th className="cc-th cc-th-card" style={{ padding: '9px 12px', textAlign: 'center' }}>Card Used</th>
                    <th className="cc-th cc-th-cat" style={{ padding: '9px 12px', textAlign: 'center' }}>Category</th>
                    <th className="cc-th cc-th-subcat" style={{ padding: '9px 12px', textAlign: 'center' }}>Subcategory</th>
                    <th className="cc-th cc-th-mode" style={{ padding: '9px 12px', textAlign: 'center' }}>Payment Mode</th>
                    <th className="cc-th cc-th-amount" style={{ padding: '9px 12px', textAlign: 'center' }}>Amount</th>
                    <th className="cc-th cc-th-action" style={{ padding: '9px 12px', textAlign: 'center' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedTransactions.map(tx => {
                    const amt = Number(tx.amount) || 0;
                    const cardLabel = tx.card || cards[0]?.name || 'Credit Card';
                    const isPayment = isBillPaymentTx(tx);

                    return (
                      <tr
                        key={tx.id}
                        style={{
                          borderBottom: '1px solid var(--border-color)',
                          transition: 'background 0.15s'
                        }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-secondary)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                      >
                        <td className="cc-td cc-td-date" style={{ padding: '12px 14px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                          {tx.date}
                        </td>
                        <td className="cc-td cc-td-desc" style={{ padding: '12px 14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                          <div className="cc-desc-wrapper" style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', minWidth: 0 }}>
                            <span
                              className="cc-desc-text"
                              title={tx.description || tx.details || (isPayment ? 'Bill Payment' : 'Card Spend')}
                            >
                              {tx.description || tx.details || (isPayment ? 'Bill Payment' : 'Card Spend')}
                            </span>
                            {isPayment && (
                              <span className="cc-badge cc-badge-paid" style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 4, background: 'rgba(16, 185, 129, 0.18)', color: '#10B981', flexShrink: 0 }}>
                                Bill Paid ✓
                              </span>
                            )}
                            {tx.isEmiTx && (
                              <span className={`cc-badge ${tx.emiStatus === 'paid' ? 'cc-badge-paid' : 'cc-badge-emi'}`} style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 4, background: tx.emiStatus === 'paid' ? 'rgba(16, 185, 129, 0.18)' : 'rgba(139, 92, 246, 0.18)', color: tx.emiStatus === 'paid' ? '#10B981' : '#8B5CF6', flexShrink: 0 }}>
                                {tx.emiStatus === 'paid' ? 'EMI Paid ✓' : 'Card EMI'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="cc-td cc-td-card" style={{ padding: '12px 14px' }}>
                          <span className="cc-badge cc-badge-card" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 8px', borderRadius: 6, background: 'rgba(99, 102, 241, 0.12)', color: 'var(--accent-indigo)', fontSize: 11, fontWeight: 700 }}>
                            <CreditCard size={12} />
                            {cardLabel}
                          </span>
                        </td>
                        <td className="cc-td cc-td-cat" style={{ padding: '12px 14px', color: 'var(--text-secondary)' }}>
                          {tx.category || (isPayment ? 'Utilities & Bills' : 'General')}
                        </td>
                        <td className="cc-td cc-td-subcat" style={{ padding: '12px 14px', color: 'var(--text-muted)' }}>
                          {tx.subcategory || (isPayment ? 'Credit Card Bill Payment' : '--')}
                        </td>
                        <td className="cc-td cc-td-mode" style={{ padding: '12px 14px' }}>
                          <span className="cc-badge cc-badge-mode" style={{ padding: '2px 8px', borderRadius: 6, background: isPayment ? 'rgba(16, 185, 129, 0.12)' : 'rgba(139, 92, 246, 0.12)', color: isPayment ? '#10B981' : '#8B5CF6', fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>
                            {tx.paymentMode || (isPayment ? 'UPI' : 'CREDIT')}
                          </span>
                        </td>
                        <td className="cc-td cc-td-amount" style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 700, color: isPayment ? '#10B981' : '#EF4444', whiteSpace: 'nowrap' }}>
                          <span className="cc-amount-val">{isPayment ? `+${currencyService.format(amt)}` : `-${currencyService.format(amt)}`}</span>
                        </td>
                        <td className="cc-td cc-td-action" style={{ padding: '12px 14px', textAlign: 'center' }}>
                          {!isViewOnly ? (
                            tx.isEmiTx ? (
                              <span className="cc-badge-linked" style={{ fontSize: 11, color: '#8B5CF6', fontWeight: 600 }} title="Linked from Loan & EMI">
                                Linked EMI
                              </span>
                            ) : (
                            <button
                              type="button"
                              onClick={() => handleDeleteTransaction(tx.id)}
                              title="Delete transaction"
                              className="cc-action-delete-btn"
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
                          )
                          ) : (
                            <span style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>View only</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {/* Minimum 5 rows placeholder so height is always stable */}
                  {paginatedTransactions.length < 5 &&
                    Array.from({ length: 5 - paginatedTransactions.length }).map((_, emptyIdx) => (
                      <tr key={`empty-cc-row-${emptyIdx}`} className="empty-placeholder-row">
                        <td style={{ height: 49, padding: '12px 14px' }}>&nbsp;</td>
                        <td>&nbsp;</td>
                        <td>&nbsp;</td>
                        <td>&nbsp;</td>
                        <td>&nbsp;</td>
                        <td>&nbsp;</td>
                        <td>&nbsp;</td>
                        <td>&nbsp;</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer Controls (Budget & Transactions style) */}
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
                  {(safeCurrentPage - 1) * pageSize + 1}
                </strong>{' '}
                to{' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  {Math.min(safeCurrentPage * pageSize, creditTransactions.length)}
                </strong>{' '}
                of{' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  {creditTransactions.length}
                </strong>{' '}
                transactions
              </div>

              {/* Rows Per Page & Page Navigation */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>Rows:</span>
                  <select
                    value={pageSize}
                    onChange={e => {
                      setPageSize(Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    style={{
                      background: 'var(--bg-input, var(--bg-secondary))',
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
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={safeCurrentPage === 1}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color)',
                      background: safeCurrentPage === 1 ? 'transparent' : 'var(--bg-secondary)',
                      color: safeCurrentPage === 1 ? 'var(--text-muted)' : 'var(--text-primary)',
                      cursor: safeCurrentPage === 1 ? 'not-allowed' : 'pointer',
                      fontSize: 12,
                      fontWeight: 600
                    }}
                  >
                    Prev
                  </button>

                  {Array.from({ length: totalPages }, (_, i) => i + 1)
                    .filter(page => page === 1 || page === totalPages || Math.abs(page - safeCurrentPage) <= 1)
                    .map((page, idx, arr) => {
                      const prev = arr[idx - 1];
                      const showEllipsis = prev && page - prev > 1;

                      return (
                        <React.Fragment key={page}>
                          {showEllipsis && <span style={{ padding: '0 4px', color: 'var(--text-muted)' }}>...</span>}
                          <button
                            type="button"
                            onClick={() => setCurrentPage(page)}
                            style={{
                              width: 30,
                              height: 30,
                              borderRadius: 6,
                              border: '1px solid',
                              borderColor: page === safeCurrentPage ? 'var(--accent-indigo)' : 'var(--border-color)',
                              background: page === safeCurrentPage ? 'var(--accent-indigo)' : 'var(--bg-secondary)',
                              color: page === safeCurrentPage ? '#FFF' : 'var(--text-primary)',
                              fontWeight: page === safeCurrentPage ? 700 : 500,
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
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={safeCurrentPage === totalPages}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 6,
                      border: '1px solid var(--border-color)',
                      background: safeCurrentPage === totalPages ? 'transparent' : 'var(--bg-secondary)',
                      color: safeCurrentPage === totalPages ? 'var(--text-muted)' : 'var(--text-primary)',
                      cursor: safeCurrentPage === totalPages ? 'not-allowed' : 'pointer',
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

      
      {/* 5. Monthly Spending Graph (TradeChart Flow like Dashboard) */}
      <div className="summary-card cc-monthly-flow-card" style={{ padding: '24px 28px', marginTop: 24, marginBottom: 24, borderRadius: 16 }}>
        {/* Chart Header with View Toggle (Flow Trend vs Bars) */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 34, height: 34, borderRadius: 8, background: 'rgba(99, 102, 241, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#818CF8' }}>
              <Activity size={18} />
            </div>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                {chartCardTitle}
              </h3>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Jan to Dec monthly spending trajectory for {selectedYear}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Avg: <strong style={{ color: '#818CF8' }}>{currencyService.format(monthlyAverageSpent)}/mo</strong>
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Peak: <strong style={{ color: '#10B981' }}>{peakMonthData.month} ({currencyService.format(peakMonthData.val)})</strong>
            </div>

            {/* View Mode Toggle: Flow Curve vs Bars */}
            <div style={{ display: 'flex', background: 'var(--bg-secondary)', borderRadius: 8, padding: 3, border: '1px solid var(--border-color)' }}>
              <button
                type="button"
                onClick={() => setChartMode('flow')}
                style={{
                  padding: '4px 10px',
                  borderRadius: 6,
                  fontSize: 11,
                  fontWeight: 600,
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  background: chartMode === 'flow' ? 'var(--accent-indigo)' : 'transparent',
                  color: chartMode === 'flow' ? '#FFF' : 'var(--text-secondary)'
                }}
                title="TradeChart Flow Curve"
              >
                <Activity size={13} />
                <span>Flow Curve</span>
              </button>
              <button
                type="button"
                onClick={() => setChartMode('bars')}
                style={{
                  padding: '4px 10px',
                  borderRadius: 6,
                  fontSize: 11,
                  fontWeight: 600,
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  background: chartMode === 'bars' ? 'var(--accent-indigo)' : 'transparent',
                  color: chartMode === 'bars' ? '#FFF' : 'var(--text-secondary)'
                }}
                title="Monthly Bars"
              >
                <BarChart2 size={13} />
                <span>Monthly Bars</span>
              </button>
            </div>
          </div>
        </div>

        {/* Chart Canvas */}
        <div style={{ height: 260, width: '100%', position: 'relative' }}>
          {chartMode === 'flow' ? (
            <Line data={tradeChartData} options={chartOptions} />
          ) : (
            <Bar data={barChartData} options={chartOptions} />
          )}
        </div>
      </div>

      {isAddSpendOpen && (
        <div className="modal-overlay">
          <div className="modal-container" style={{ width: '100%', maxWidth: 480 }}>
            <div className="modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: 14, marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 36, height: 36, borderRadius: 8, background: 'rgba(239, 68, 68, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#EF4444' }}>
                  <CreditCard size={18} />
                </div>
                <div>
                  <h3 className="modal-title" style={{ margin: 0, fontSize: 17 }}>Record Credit Card Spend</h3>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    Directly saves to ledger as credit card expense
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddSpendOpen(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 18 }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddSpendSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {spendError && (
                <div style={{ padding: '8px 12px', borderRadius: 8, background: 'rgba(239, 68, 68, 0.15)', color: '#EF4444', fontSize: 12 }}>
                  {spendError}
                </div>
              )}

              {/* Select Active Credit Card */}
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  SELECT ACTIVE CREDIT CARD
                </label>
                <select
                  value={spendCard}
                  onChange={e => setSpendCard(e.target.value)}
                  className="modal-select"
                  required
                >
                  {cards.map(c => (
                    <option key={c.id} value={c.name}>{c.name} (•••• {c.last4})</option>
                  ))}
                </select>
              </div>

              {/* Amount with Calculator Math & Date */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 12 }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      AMOUNT ({currencyService.getActiveCurrencyCode()})
                    </label>
                    <span style={{ fontSize: 11, color: '#10B981', fontWeight: 600 }}>
                      Calculator ready
                    </span>
                  </div>

                  <div style={{ position: 'relative' }}>
                    <input
                      type="text"
                      placeholder="e.g. 1500 or 1200+300"
                      value={spendAmount}
                      onChange={e => setSpendAmount(e.target.value)}
                      onBlur={handleSpendAmountBlur}
                      onKeyDown={handleSpendAmountKeyDown}
                      className="modal-input"
                      required
                    />
                    {evaluatedSpendAmount != null && (
                      <span
                        style={{
                          position: 'absolute',
                          right: 10,
                          top: '50%',
                          transform: 'translateY(-50%)',
                          fontSize: 11,
                          fontWeight: 700,
                          color: '#10B981',
                          background: 'rgba(16, 185, 129, 0.18)',
                          padding: '2px 7px',
                          borderRadius: 5,
                          pointerEvents: 'none'
                        }}
                      >
                        = {currencyService.getActiveCurrencyConfig().symbol}{evaluatedSpendAmount}
                      </span>
                    )}
                  </div>

                  {/* Quick Add Buttons */}
                  <div style={{ display: 'flex', gap: 5, marginTop: 6 }}>
                    {[100, 500, 1000, 5000].map(amt => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => handleQuickAddSpend(amt)}
                        style={{
                          padding: '2px 7px',
                          fontSize: 10,
                          fontWeight: 600,
                          borderRadius: 4,
                          background: 'rgba(255, 255, 255, 0.04)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-secondary)',
                          cursor: 'pointer'
                        }}
                      >
                        +{amt}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    DATE
                  </label>
                  <input
                    type="date"
                    value={spendDate}
                    onChange={e => setSpendDate(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
              </div>

              {/* Merchant / Description */}
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  MERCHANT / DESCRIPTION
                </label>
                <input
                  type="text"
                  placeholder="e.g. Amazon, Starbucks, Apple Store, Shell Fuel"
                  value={spendDesc}
                  onChange={e => setSpendDesc(e.target.value)}
                  className="modal-input"
                  required
                />
              </div>

              {/* Category & Subcategory */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    CATEGORY
                  </label>
                  <select
                    value={spendCategory}
                    onChange={e => {
                      const newCat = e.target.value;
                      setSpendCategory(newCat);
                      setSpendSubcategory(CREDIT_CATEGORIES[newCat]?.[0] || 'General');
                    }}
                    className="modal-select"
                  >
                    {Object.keys(CREDIT_CATEGORIES).map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    SUBCATEGORY
                  </label>
                  <select
                    value={spendSubcategory}
                    onChange={e => setSpendSubcategory(e.target.value)}
                    className="modal-select"
                  >
                    {(CREDIT_CATEGORIES[spendCategory] || ['General']).map(sub => (
                      <option key={sub} value={sub}>{sub}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ background: 'transparent', border: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}
                  onClick={() => setIsAddSpendOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={spendSaving}
                >
                  {spendSaving ? 'Recording...' : 'Record Spend'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Existing Card (Spacious, Well-Organized Layout) */}
      {editingCard && (
        <div className="modal-overlay">
          <div className="modal-container" style={{ width: '100%', maxWidth: 520, padding: 26, borderRadius: 18 }}>
            <div className="modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: 14, marginBottom: 18 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 38, height: 38, borderRadius: 10, background: 'rgba(99, 102, 241, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6366F1' }}>
                  <Edit3 size={18} />
                </div>
                <div>
                  <h3 className="modal-title" style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>Edit Credit Card Details</h3>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Update card numbers, limit, statement cycle and style</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingCard(null)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 18 }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleEditCardSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Row 1: Card Name & Issuing Bank */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    CARD NAME
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. SBI Cashback"
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      ISSUING BANK
                    </label>
                    {editingCard.isAddon && (
                      <span style={{ fontSize: 10.5, color: '#10B981', fontWeight: 600 }}>
                        Linked to Primary Card
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    placeholder="e.g. SBI Card"
                    value={editingCard.isAddon && editingCard.primaryCardId ? (cards.find(c => c.id === editingCard.primaryCardId)?.bank || editBank) : editBank}
                    onChange={e => !editingCard.isAddon && setEditBank(e.target.value)}
                    readOnly={editingCard.isAddon}
                    className="modal-input"
                    style={editingCard.isAddon ? { background: 'rgba(255, 255, 255, 0.04)', opacity: 0.85, cursor: 'not-allowed' } : undefined}
                    required
                  />
                </div>
              </div>

              {/* Row 2: Card Network */}
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  CARD NETWORK
                </label>
                <select
                  value={editNetwork}
                  onChange={e => setEditNetwork(e.target.value as any)}
                  className="modal-select"
                >
                  <option value="Visa">Visa</option>
                  <option value="Mastercard">Mastercard</option>
                  <option value="RuPay">RuPay</option>
                  <option value="Amex">American Express (Amex)</option>
                </select>
              </div>

              {/* Section 2: Numbers & Security */}
              <div style={{ background: 'rgba(255, 255, 255, 0.02)', border: '1px solid var(--border-color)', borderRadius: 12, padding: '14px 16px' }}>
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      FULL 16-DIGIT CARD NUMBER <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>(Optional)</span>
                    </label>
                    <span style={{ fontSize: 11, color: 'var(--accent-indigo)', fontWeight: 600 }}>
                      Protected & masked by default
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength={19}
                    placeholder="e.g. 4281 7392 8192 4281 (or leave blank if just using last 4)"
                    value={editFullNumber}
                    onChange={e => {
                      const raw = e.target.value.replace(/\D/g, '').slice(0, 16);
                      setEditFullNumber(raw);
                      if (raw.length >= 4) {
                        setEditLast4(raw.slice(-4));
                      }
                    }}
                    className="modal-input"
                    style={{ fontFamily: 'monospace', letterSpacing: '0.08em' }}
                  />
                </div>

                {/* Last 4 Digits, Expiry (Clean MM & YY), and CVV */}
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.25fr) minmax(0, 0.85fr)', gap: 12 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                      LAST 4 DIGITS
                    </label>
                    <input
                      type="text"
                      maxLength={4}
                      placeholder="4281"
                      value={editLast4}
                      onChange={e => setEditLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      className="modal-input"
                      style={{ fontFamily: 'monospace', textAlign: 'center', width: '100%', boxSizing: 'border-box' }}
                      required
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                      EXPIRY (MM / YY)
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', minWidth: 0 }}>
                      <input
                        type="number"
                        min={1}
                        max={12}
                        placeholder="MM"
                        value={editExpiryMonth}
                        onChange={e => setEditExpiryMonth(Number(e.target.value))}
                        className="modal-input"
                        style={{ textAlign: 'center', width: '100%', minWidth: 0, flex: 1, padding: '10px 4px' }}
                        required
                      />
                      <span style={{ color: 'var(--text-muted)', fontWeight: 700 }}>/</span>
                      <input
                        type="number"
                        min={24}
                        max={45}
                        placeholder="YY"
                        value={editExpiryYear}
                        onChange={e => setEditExpiryYear(Number(e.target.value))}
                        className="modal-input"
                        style={{ textAlign: 'center', width: '100%', minWidth: 0, flex: 1, padding: '10px 4px' }}
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                      CVV <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>(Opt)</span>
                    </label>
                    <input
                      type="text"
                      maxLength={4}
                      placeholder="742"
                      value={editCvv}
                      onChange={e => setEditCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      className="modal-input"
                      style={{ fontFamily: 'monospace', textAlign: 'center', width: '100%', boxSizing: 'border-box' }}
                    />
                  </div>
                </div>
              </div>

              {/* Add-on Card Option (Requirement 4) */}
              <div style={{ padding: '12px 14px', background: 'rgba(99, 102, 241, 0.08)', borderRadius: 10, border: '1px solid rgba(99, 102, 241, 0.25)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                  <input
                    type="checkbox"
                    checked={newIsAddon}
                    onChange={e => {
                      const checked = e.target.checked;
                      setNewIsAddon(checked);
                      if (checked) {
                        const primCards = cards.filter(c => !c.isAddon);
                        if (primCards.length > 0) {
                          setNewPrimaryCardId(primCards[0].id);
                          setNewCardLimit(String(primCards[0].limit));
                        }
                      }
                    }}
                    style={{ width: 16, height: 16, accentColor: '#6366F1', cursor: 'pointer' }}
                  />
                  <span>🔗 This is an Add-on / Supplementary Card</span>
                </label>

                {newIsAddon && (
                  <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                        LINK TO PRIMARY CREDIT CARD *
                      </label>
                      <select
                        value={newPrimaryCardId}
                        onChange={e => {
                          setNewPrimaryCardId(e.target.value);
                          const parent = cards.find(c => c.id === e.target.value);
                          if (parent) setNewCardLimit(String(parent.limit));
                        }}
                        className="modal-select"
                        required
                      >
                        {cards.filter(c => !c.isAddon).map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.bank} •••• {c.last4}) — Limit: {currencyService.format(c.limit)}
                          </option>
                        ))}
                      </select>
                      <span style={{ fontSize: 11, color: '#10B981', marginTop: 4, display: 'block' }}>
                        ✓ Add-on card shares the primary card's credit limit. Does NOT duplicate your total limit!
                      </span>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                        ADD-ON CARDHOLDER NAME (e.g. Spouse / Family Member)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Sarah Connor"
                        value={newAddonHolderName}
                        onChange={e => setNewAddonHolderName(e.target.value)}
                        className="modal-input"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Section 3: Credit Limit & Billing Cycle */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    LIMIT ({currencyService.getActiveCurrencyCode()})
                  </label>
                  <input
                    type="number"
                    placeholder="150000"
                    value={editLimit}
                    onChange={e => setEditLimit(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    AVAIL. BAL <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>(Opt)</span>
                  </label>
                  <input
                    type="number"
                    placeholder="Auto"
                    value={editAvailableBalance}
                    onChange={e => setEditAvailableBalance(e.target.value)}
                    className="modal-input"
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    BILLING DAY
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={editBillingDay}
                    onChange={e => setEditBillingDay(Number(e.target.value))}
                    className="modal-input"
                    required
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    DUE DAY
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={editDueDay}
                    onChange={e => setEditDueDay(Number(e.target.value))}
                    className="modal-input"
                    required
                  />
                </div>
              </div>

              {/* Section 4: Card Color Theme */}
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                  CARD COLOR GRADIENT
                </label>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {CARD_GRADIENTS.map((g, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setEditGradient(g.gradient);
                        setEditAccent(g.accent);
                      }}
                      style={{
                        width: 46,
                        height: 30,
                        borderRadius: 8,
                        background: g.gradient,
                        border: editGradient === g.gradient ? '2px solid #FFF' : '1px solid rgba(255,255,255,0.2)',
                        boxShadow: editGradient === g.gradient ? '0 0 12px rgba(99,102,241,0.6)' : 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#FFF'
                      }}
                      title={g.label}
                    >
                      {editGradient === g.gradient && <Check size={14} />}
                    </button>
                  ))}
                </div>
              </div>

              {/* Section 5: Card Front & Back Photo Upload with Auto-Crop */}
              <div style={{ padding: '12px 14px', background: 'rgba(99, 102, 241, 0.06)', borderRadius: 12, border: '1px solid rgba(99, 102, 241, 0.22)' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
                  Card Photos (Front &amp; Back) — Auto Analyze &amp; Crop
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 10, lineHeight: 1.45 }}>
                  <strong>Acceptance Criteria:</strong> JPG / PNG / WebP • Max 5 MB • Any orientation (auto-rotated if portrait). Unwanted outer margins are automatically trimmed &amp; cropped to standard card ratio (<strong>1.586:1</strong>).
                </div>

                {editPhotoError && (
                  <div style={{ marginBottom: 8, padding: '7px 10px', borderRadius: 8, background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.3)', color: '#EF4444', fontSize: 11, fontWeight: 600 }}>
                    {editPhotoError}
                  </div>
                )}
                {editPhotoInfo && (
                  <div style={{ marginBottom: 8, padding: '7px 10px', borderRadius: 8, background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.3)', color: '#10B981', fontSize: 11, fontWeight: 600 }}>
                    {editPhotoInfo}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {(['front', 'back'] as const).map(side => {
                    const imgVal = side === 'front' ? editFrontImage : editBackImage;
                    const busy = editPhotoBusy === side;
                    return (
                      <div key={side} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                          {side === 'front' ? 'Front Photo' : 'Back Photo'}
                        </div>
                        <div
                          style={{
                            width: '100%',
                            aspectRatio: '1.586 / 1',
                            borderRadius: 10,
                            border: imgVal ? '1px solid rgba(99, 102, 241, 0.4)' : '1px dashed var(--border-color)',
                            background: imgVal ? `url('${imgVal}') center / cover no-repeat` : 'var(--bg-secondary)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 10.5,
                            color: 'var(--text-muted)',
                            overflow: 'hidden'
                          }}
                        >
                          {!imgVal && (busy ? 'Analyzing & cropping...' : `No ${side} photo`)}
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <label
                            style={{
                              flex: 1,
                              textAlign: 'center',
                              padding: '5px 8px',
                              borderRadius: 7,
                              background: 'rgba(99, 102, 241, 0.14)',
                              border: '1px solid rgba(99, 102, 241, 0.35)',
                              color: '#6366F1',
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: busy ? 'wait' : 'pointer'
                            }}
                          >
                            {busy ? 'Processing...' : imgVal ? 'Replace' : 'Upload'}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              style={{ display: 'none' }}
                              disabled={Boolean(editPhotoBusy)}
                              onChange={e => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                handleCardPhotoUpload(side, f);
                              }}
                            />
                          </label>
                          {imgVal && (
                            <button
                              type="button"
                              onClick={() => {
                                if (side === 'front') setEditFrontImage('');
                                else setEditBackImage('');
                                setEditPhotoInfo(`${side === 'front' ? 'Front' : 'Back'} photo removed. Click Save Changes to apply.`);
                              }}
                              style={{
                                padding: '5px 8px',
                                borderRadius: 7,
                                background: 'rgba(239, 68, 68, 0.1)',
                                border: '1px solid rgba(239, 68, 68, 0.25)',
                                color: '#EF4444',
                                fontSize: 11,
                                fontWeight: 700,
                                cursor: 'pointer'
                              }}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ background: 'transparent', border: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}
                  onClick={() => setEditingCard(null)}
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

      {/* Modal: Add New Card */}
      {isAddCardOpen && (
        <div className="modal-overlay">
          <div className="modal-container" style={{ width: '100%', maxWidth: 520, padding: 26, borderRadius: 18 }}>
            <div className="modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: 14, marginBottom: 18 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 38, height: 38, borderRadius: 10, background: 'rgba(99, 102, 241, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6366F1' }}>
                  <Plus size={18} />
                </div>
                <div>
                  <h3 className="modal-title" style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>Add New Credit Card</h3>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Configure credit limit, statement cycle & card security</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddCardOpen(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 18 }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddCardSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Primary vs Add-on Card Selector at Top */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: 4, background: 'rgba(255, 255, 255, 0.05)', borderRadius: 12, border: '1px solid var(--border-color)' }}>
                <button
                  type="button"
                  onClick={() => setNewIsAddon(false)}
                  style={{
                    padding: '9px 12px',
                    borderRadius: 8,
                    border: 'none',
                    fontWeight: 700,
                    fontSize: 12.5,
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    background: !newIsAddon ? 'var(--accent-indigo, #6366F1)' : 'transparent',
                    color: !newIsAddon ? '#FFFFFF' : 'var(--text-secondary)'
                  }}
                >
                  💳 Primary Card
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewIsAddon(true);
                    const primCards = cards.filter(c => !c.isAddon);
                    if (primCards.length > 0) {
                      const selId = newPrimaryCardId || primCards[0].id;
                      setNewPrimaryCardId(selId);
                      const parent = cards.find(c => c.id === selId);
                      if (parent) {
                        setNewCardLimit(String(parent.limit));
                        setNewCardBank(parent.bank);
                      }
                    }
                  }}
                  style={{
                    padding: '9px 12px',
                    borderRadius: 8,
                    border: 'none',
                    fontWeight: 700,
                    fontSize: 12.5,
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    background: newIsAddon ? 'var(--accent-indigo, #6366F1)' : 'transparent',
                    color: newIsAddon ? '#FFFFFF' : 'var(--text-secondary)'
                  }}
                >
                  🔗 Add-on / Supplementary Card
                </button>
              </div>

              {newIsAddon && (
                <div style={{ padding: '12px 14px', background: 'rgba(99, 102, 241, 0.08)', borderRadius: 10, border: '1px solid rgba(99, 102, 241, 0.25)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                      LINK TO PRIMARY CREDIT CARD *
                    </label>
                    <select
                      value={newPrimaryCardId}
                      onChange={e => {
                        const targetId = e.target.value;
                        setNewPrimaryCardId(targetId);
                        const parent = cards.find(c => c.id === targetId);
                        if (parent) {
                          setNewCardLimit(String(parent.limit));
                          setNewCardBank(parent.bank);
                        }
                      }}
                      className="modal-select"
                      required
                    >
                      {cards.filter(c => !c.isAddon).map(c => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.bank} •••• {c.last4}) — Limit: {currencyService.format(c.limit)}
                        </option>
                      ))}
                    </select>
                    <span style={{ fontSize: 11, color: '#10B981', marginTop: 4, display: 'block' }}>
                      ✓ Add-on card shares the primary card's credit limit and issuing bank. Does NOT duplicate your total credit limit!
                    </span>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                      ADD-ON CARDHOLDER NAME (e.g. Spouse / Family Member)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Sarah Connor"
                      value={newAddonHolderName}
                      onChange={e => setNewAddonHolderName(e.target.value)}
                      className="modal-input"
                    />
                  </div>
                </div>
              )}
              {/* Row 1: Card Name & Issuing Bank */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    CARD NAME
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Axis Magnus, HDFC Infinia"
                    value={newCardName}
                    onChange={e => setNewCardName(e.target.value)}
                    className="modal-input"
                    required
                  />
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      ISSUING BANK
                    </label>
                    {newIsAddon && (
                      <span style={{ fontSize: 10.5, color: '#10B981', fontWeight: 600 }}>
                        Linked to Primary Card
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    placeholder="e.g. Axis Bank, HDFC"
                    value={newIsAddon ? (cards.find(c => c.id === newPrimaryCardId)?.bank || newCardBank) : newCardBank}
                    onChange={e => !newIsAddon && setNewCardBank(e.target.value)}
                    readOnly={newIsAddon}
                    className="modal-input"
                    style={newIsAddon ? { background: 'rgba(255, 255, 255, 0.04)', opacity: 0.85, cursor: 'not-allowed' } : undefined}
                    required
                  />
                </div>
              </div>

              {/* Row 2: Card Network */}
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  CARD NETWORK
                </label>
                <select
                  value={newCardNetwork}
                  onChange={e => setNewCardNetwork(e.target.value as any)}
                  className="modal-select"
                >
                  <option value="Visa">Visa</option>
                  <option value="Mastercard">Mastercard</option>
                  <option value="RuPay">RuPay</option>
                  <option value="Amex">American Express (Amex)</option>
                </select>
              </div>

              {/* Section 2: Numbers & Security */}
              <div style={{ background: 'rgba(255, 255, 255, 0.02)', border: '1px solid var(--border-color)', borderRadius: 12, padding: '14px 16px' }}>
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      FULL 16-DIGIT CARD NUMBER <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>(Optional)</span>
                    </label>
                    <span style={{ fontSize: 11, color: 'var(--accent-indigo)', fontWeight: 600 }}>
                      Masked with eye toggle
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength={19}
                    placeholder="e.g. 4532 8192 3847 4281 (or leave blank if just using last 4)"
                    value={newCardFullNumber}
                    onChange={e => {
                      const raw = e.target.value.replace(/\D/g, '').slice(0, 16);
                      setNewCardFullNumber(raw);
                      if (raw.length >= 4) {
                        setNewCardLast4(raw.slice(-4));
                      }
                    }}
                    className="modal-input"
                    style={{ fontFamily: 'monospace', letterSpacing: '0.08em' }}
                  />
                </div>

                {/* Last 4 Digits, Expiry (Clean MM & YY), and CVV */}
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.25fr) minmax(0, 0.85fr)', gap: 12 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                      LAST 4 DIGITS
                    </label>
                    <input
                      type="text"
                      maxLength={4}
                      placeholder="4242"
                      value={newCardLast4}
                      onChange={e => setNewCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      className="modal-input"
                      style={{ fontFamily: 'monospace', textAlign: 'center', width: '100%', boxSizing: 'border-box' }}
                      required
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                      EXPIRY (MM / YY)
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', minWidth: 0 }}>
                      <input
                        type="number"
                        min={1}
                        max={12}
                        placeholder="MM"
                        value={newCardExpiryMonth}
                        onChange={e => setNewCardExpiryMonth(Number(e.target.value))}
                        className="modal-input"
                        style={{ textAlign: 'center', width: '100%', minWidth: 0, flex: 1, padding: '10px 4px' }}
                        required
                      />
                      <span style={{ color: 'var(--text-muted)', fontWeight: 700 }}>/</span>
                      <input
                        type="number"
                        min={24}
                        max={45}
                        placeholder="YY"
                        value={newCardExpiryYear}
                        onChange={e => setNewCardExpiryYear(Number(e.target.value))}
                        className="modal-input"
                        style={{ textAlign: 'center', width: '100%', minWidth: 0, flex: 1, padding: '10px 4px' }}
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                      CVV <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>(Opt)</span>
                    </label>
                    <input
                      type="text"
                      maxLength={4}
                      placeholder="358"
                      value={newCardCvv}
                      onChange={e => setNewCardCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      className="modal-input"
                      style={{ fontFamily: 'monospace', textAlign: 'center', width: '100%', boxSizing: 'border-box' }}
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Credit Limit & Billing Cycle */}
              <div style={{ display: 'grid', gridTemplateColumns: newIsAddon ? '1fr 1fr' : '1.2fr 1fr 1fr', gap: 12 }}>
                {!newIsAddon && (
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                      CREDIT LIMIT ({currencyService.getActiveCurrencyCode()})
                    </label>
                    <input
                      type="number"
                      placeholder="250000"
                      value={newCardLimit}
                      onChange={e => setNewCardLimit(e.target.value)}
                      className="modal-input"
                      required={!newIsAddon}
                    />
                  </div>
                )}
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    BILLING DAY
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={newCardBillingDay}
                    onChange={e => setNewCardBillingDay(Number(e.target.value))}
                    className="modal-input"
                    required
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    DUE DAY
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={newCardDueDay}
                    onChange={e => setNewCardDueDay(Number(e.target.value))}
                    className="modal-input"
                    required
                  />
                </div>
              </div>

              {/* Section 4: Card Color Theme */}
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                  CHOOSE CARD GRADIENT
                </label>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {CARD_GRADIENTS.map((g, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setNewCardGradientIdx(idx)}
                      style={{
                        width: 46,
                        height: 30,
                        borderRadius: 8,
                        background: g.gradient,
                        border: newCardGradientIdx === idx ? '2px solid #FFF' : '1px solid rgba(255,255,255,0.2)',
                        boxShadow: newCardGradientIdx === idx ? '0 0 12px rgba(99,102,241,0.6)' : 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#FFF'
                      }}
                      title={g.label}
                    >
                      {newCardGradientIdx === idx && <Check size={14} />}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ background: 'transparent', border: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}
                  onClick={() => setIsAddCardOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Save Card
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Pay Card Bill */}
      {isPayBillOpen && (
        <div className="modal-overlay">
          <div className="modal-container" style={{ width: '100%', maxWidth: 440 }}>
            <div className="modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: 14, marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 36, height: 36, borderRadius: 8, background: 'rgba(16, 185, 129, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10B981' }}>
                  <DollarSign size={18} />
                </div>
                <div>
                  <h3 className="modal-title" style={{ margin: 0, fontSize: 17 }}>Record Bill Payment</h3>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>For {payCardName} • Reduces card balance</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPayBillOpen(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 18 }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handlePayBillSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    AMOUNT TO PAY ({currencyService.getActiveCurrencyCode()})
                  </label>
                  <span style={{ fontSize: 11, color: '#10B981', fontWeight: 600 }}>
                    Calculator ready
                  </span>
                </div>

                {cardBalancesMap[payCardName]?.activeLoanEmis > 0 && (
                <div style={{ padding: '10px 12px', background: 'rgba(99, 102, 241, 0.08)', borderRadius: 8, border: '1px solid rgba(99, 102, 241, 0.2)', fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Card Regular Spends:</span>
                    <span style={{ fontWeight: 600 }}>{currencyService.format(cardBalancesMap[payCardName]?.purchases || 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#6366F1' }}>
                    <span>Active Loan EMI ({cardBalancesMap[payCardName]?.linkedLoans?.[0]?.name || 'EMI'}):</span>
                    <span style={{ fontWeight: 600 }}>+{currencyService.format(cardBalancesMap[payCardName]?.activeLoanEmis || 0)}</span>
                  </div>
                  <div style={{ borderTop: '1px dashed rgba(99, 102, 241, 0.2)', paddingTop: 4, display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                    <span>Total Outstanding:</span>
                    <span style={{ color: '#EF4444' }}>{currencyService.format(cardBalancesMap[payCardName]?.netOutstanding || 0)}</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#10B981', marginTop: 2 }}>
                    ✓ Paying this bill automatically marks the loan EMI as Paid with ZERO duplicate bank debit!
                  </div>
                </div>
              )}

              <div style={{ position: 'relative' }}>
                  <input
                    type="text"
                    placeholder="Enter payment amount (e.g. 8000 or 5000+3000)"
                    value={payAmount}
                    onChange={e => setPayAmount(e.target.value)}
                    onBlur={handlePayAmountBlur}
                    onKeyDown={handlePayAmountKeyDown}
                    className="modal-input"
                    required
                  />
                  {evaluatedPayAmount != null && (
                    <span
                      style={{
                        position: 'absolute',
                        right: 10,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        fontSize: 11,
                        fontWeight: 700,
                        color: '#10B981',
                        background: 'rgba(16, 185, 129, 0.18)',
                        padding: '2px 7px',
                        borderRadius: 5,
                        pointerEvents: 'none'
                      }}
                    >
                      = {currencyService.getActiveCurrencyConfig().symbol}{evaluatedPayAmount}
                    </span>
                  )}
                </div>

                {/* Quick Add Buttons */}
                <div style={{ display: 'flex', gap: 5, marginTop: 6 }}>
                  {[500, 1000, 2000, 5000].map(amt => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => handleQuickAddPay(amt)}
                      style={{
                        padding: '2px 7px',
                        fontSize: 10,
                        fontWeight: 600,
                        borderRadius: 4,
                        background: 'rgba(255, 255, 255, 0.04)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer'
                      }}
                    >
                      +{amt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  PAID VIA
                </label>
                <select
                  value={payMode}
                  onChange={e => setPayMode(e.target.value)}
                  className="modal-select"
                >
                  <option value="upi">UPI / GPay / PhonePe</option>
                  <option value="netbanking">Net Banking / NEFT</option>
                  <option value="bank_transfer">Bank Auto-Debit</option>
                  <option value="debit">Debit Card</option>
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ background: 'transparent', border: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}
                  onClick={() => setIsPayBillOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={paySaving}
                >
                  {paySaving ? 'Recording...' : 'Confirm Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Center Display Custom Confirmation for Card Deletion */}
      {cardToDelete && (
        <div className="modal-overlay" onClick={() => setCardToDelete(null)}>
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
              Remove Credit Card?
            </h3>

            <div
              style={{
                background: cardToDelete.gradient,
                borderRadius: 12,
                padding: '12px 16px',
                color: '#FFFFFF',
                margin: '14px 0',
                textAlign: 'left',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{cardToDelete.name}</div>
                <div style={{ fontSize: 11, opacity: 0.8 }}>{cardToDelete.bank} • •••• {cardToDelete.last4}</div>
              </div>
              <div style={{ fontSize: 13, fontWeight: 800 }}>{currencyService.format(cardToDelete.limit)}</div>
            </div>

            <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 22px', lineHeight: 1.5 }}>
              Are you sure you want to remove <strong>{cardToDelete.name}</strong>?
              Past transactions linked to this card will remain safely recorded in your ledger.
            </p>

            <div style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
              <button
                type="button"
                className="btn-secondary"
                style={{ flex: 1, padding: '10px 18px', borderRadius: 10 }}
                onClick={() => setCardToDelete(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                style={{
                  flex: 1,
                  padding: '10px 18px',
                  borderRadius: 10,
                  background: 'linear-gradient(135deg, #EF4444 0%, #DC2626 100%)',
                  color: '#FFFFFF',
                  border: 'none',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  boxShadow: '0 4px 14px rgba(239, 68, 68, 0.35)'
                }}
                onClick={() => {
                  confirmDeleteCard(cardToDelete.id, cardToDelete.name);
                  setCardToDelete(null);
                }}
              >
                <Trash2 size={15} />
                <span>Yes, Remove</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Card Limit Exceeded & Request Access Modal */}
      {isCardLimitModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.75)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            zIndex: 1100
          }}
        >
          <div
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-color)',
              borderRadius: 16,
              padding: 28,
              maxWidth: 460,
              width: '100%',
              textAlign: 'center',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.6)'
            }}
          >
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: '50%',
                background: 'rgba(59, 130, 246, 0.15)',
                color: '#3B82F6',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 16px'
              }}
            >
              <CreditCard size={26} />
            </div>

            <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 800, color: 'var(--text-primary)' }}>
              Credit Card Limit Reached
            </h3>

            <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 20 }}>
              Your account ({user?.subscriptionTier || 'FREE'} Tier) is limited to <strong>{cardLimit} credit cards</strong>. You currently have {cards.length} active cards. To add more cards, request an upgrade to {user?.subscriptionTier === 'FREE' ? 'PRO Plan (5 Cards)' : 'ENTERPRISE Plan (Unlimited Cards)'}.
            </p>

            {limitRequestSuccess ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
                <div
                  style={{
                    background: 'rgba(16, 185, 129, 0.15)',
                    border: '1px solid rgba(16, 185, 129, 0.3)',
                    color: '#10B981',
                    padding: '12px 14px',
                    borderRadius: 10,
                    fontSize: 13,
                    fontWeight: 700,
                    lineHeight: 1.5
                  }}
                >
                  <div>✓ Upgrade request has been sent, approval is pending</div>
                  <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-secondary)', marginTop: 4 }}>
                    Your subscription upgrade request is pending administrator review. You will receive an in-app and email notification once approved.
                  </div>
                </div>

                <button
                  type="button"
                  disabled
                  style={{
                    width: '100%',
                    padding: '12px',
                    borderRadius: 10,
                    border: '1px solid rgba(100, 116, 139, 0.3)',
                    background: 'rgba(100, 116, 139, 0.15)',
                    color: 'var(--text-secondary)',
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: 'not-allowed',
                    marginBottom: 6
                  }}
                >
                  Pending Administrator Approval
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={requestingLimit}
                onClick={async () => {
                  setRequestingLimit(true);
                  try {
                    const targetTier = user?.subscriptionTier === 'FREE' ? 'PRO' : 'ENTERPRISE';
                    await api.post('/access-requests', {
                      requestType: `PLAN_UPGRADE_${targetTier}`,
                      details: `User on ${user?.subscriptionTier || 'FREE'} requesting upgrade to ${targetTier} for card capacity increase (Current cards: ${cards.length}/${cardLimit})`
                    });
                    setLimitRequestSuccess(true);
                    localStorage.setItem(`fintrack_pending_cc_limit_${user?.email}`, 'true');
                  } catch {
                    alert('Could not submit upgrade request. Please try again.');
                  } finally {
                    setRequestingLimit(false);
                  }
                }}
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: 10,
                  border: 'none',
                  background: 'linear-gradient(135deg, #7C3AED 0%, #6366F1 100%)',
                  color: '#FFF',
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: 'pointer',
                  marginBottom: 10,
                  boxShadow: '0 4px 14px rgba(124, 58, 237, 0.4)'
                }}
              >
                {requestingLimit ? 'Submitting Upgrade Request...' : `Request Upgrade to ${user?.subscriptionTier === 'FREE' ? 'PRO Plan' : 'ENTERPRISE Plan'}`}
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsCardLimitModalOpen(false)}
              style={{
                width: '100%',
                padding: '10px',
                borderRadius: 8,
                border: '1px solid var(--border-color)',
                background: 'transparent',
                color: 'var(--text-secondary)',
                fontSize: 13,
                cursor: 'pointer'
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Mobile Filter Modal Popup for Credit Card Spends */}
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
                  Filter Credit Spends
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
                  Search Card, Category, Merchant
                </label>
                <div style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-input)', border: '1px solid var(--border-color)', borderRadius: 8, padding: '7px 10px', gap: 6 }}>
                  <Search size={14} style={{ color: 'var(--text-muted)' }} />
                  <input
                    type="text"
                    placeholder="Search spends & bills..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    style={{ border: 'none', background: 'transparent', outline: 'none', color: 'var(--text-primary)', width: '100%', fontSize: 12 }}
                  />
                  {searchQuery && (
                    <button type="button" onClick={() => setSearchQuery('')} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>

              {/* Card Used Dropdown */}
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Card Used
                </label>
                <select
                  value={selectedCardId}
                  onChange={e => setSelectedCardId(e.target.value)}
                  style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '7px 10px', borderRadius: 8, fontSize: 12 }}
                >
                  <option value="all">All Cards</option>
                  {cards.map(c => (
                    <option key={c.id} value={c.id}>{c.name} ({c.bank})</option>
                  ))}
                </select>
              </div>

              {/* Category Dropdown */}
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Category
                </label>
                <select
                  value={categoryFilter}
                  onChange={e => setCategoryFilter(e.target.value)}
                  style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '7px 10px', borderRadius: 8, fontSize: 12 }}
                >
                  <option value="all">All Categories</option>
                  {Object.keys(CREDIT_CATEGORIES).map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              {/* Date Presets & Range */}
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Date Range
                </label>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
                  <button type="button" onClick={() => applyCcDatePreset('all')} style={{ padding: '3px 8px', fontSize: 10, borderRadius: 5, border: '1px solid var(--border-color)', background: !ccFromDate && !ccToDate ? 'var(--accent-indigo)' : 'var(--bg-secondary)', color: !ccFromDate && !ccToDate ? '#fff' : 'var(--text-secondary)', cursor: 'pointer' }}>All Time</button>
                  <button type="button" onClick={() => applyCcDatePreset('this_month')} style={{ padding: '3px 8px', fontSize: 10, borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}>This Month</button>
                  <button type="button" onClick={() => applyCcDatePreset('last_month')} style={{ padding: '3px 8px', fontSize: 10, borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}>Last Month</button>
                  <button type="button" onClick={() => applyCcDatePreset('last_30')} style={{ padding: '3px 8px', fontSize: 10, borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}>Last 30 Days</button>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    type="date"
                    value={ccFromDate}
                    onChange={e => setCcFromDate(e.target.value)}
                    style={{ flex: 1, background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '6px 8px', borderRadius: 6, fontSize: 11 }}
                  />
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>to</span>
                  <input
                    type="date"
                    value={ccToDate}
                    onChange={e => setCcToDate(e.target.value)}
                    style={{ flex: 1, background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '6px 8px', borderRadius: 6, fontSize: 11 }}
                  />
                </div>
              </div>

              {/* Amount Range */}
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  Amount Range
                </label>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
                  <button type="button" onClick={() => applyCcAmountPreset('all')} style={{ padding: '3px 8px', fontSize: 10, borderRadius: 5, border: '1px solid var(--border-color)', background: !ccMinAmount && !ccMaxAmount ? 'var(--accent-indigo)' : 'var(--bg-secondary)', color: !ccMinAmount && !ccMaxAmount ? '#fff' : 'var(--text-secondary)', cursor: 'pointer' }}>Any</button>
                  <button type="button" onClick={() => applyCcAmountPreset('under_1k')} style={{ padding: '3px 8px', fontSize: 10, borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}>&lt; ₹1k</button>
                  <button type="button" onClick={() => applyCcAmountPreset('1k_5k')} style={{ padding: '3px 8px', fontSize: 10, borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}>₹1k - 5k</button>
                  <button type="button" onClick={() => applyCcAmountPreset('5k_20k')} style={{ padding: '3px 8px', fontSize: 10, borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}>₹5k - 20k</button>
                  <button type="button" onClick={() => applyCcAmountPreset('above_20k')} style={{ padding: '3px 8px', fontSize: 10, borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}>&gt; ₹20k</button>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    type="number"
                    placeholder="Min ₹"
                    value={ccMinAmount}
                    onChange={e => setCcMinAmount(e.target.value)}
                    style={{ flex: 1, background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '6px 8px', borderRadius: 6, fontSize: 11 }}
                  />
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>to</span>
                  <input
                    type="number"
                    placeholder="Max ₹"
                    value={ccMaxAmount}
                    onChange={e => setCcMaxAmount(e.target.value)}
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
                  handleResetCcFilters();
                }}
                disabled={!hasActiveCcFilters}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: hasActiveCcFilters ? '#EF4444' : 'var(--text-muted)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: hasActiveCcFilters ? 'pointer' : 'default'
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

      {/* Modal: Share / Print Credit Card Details */}
      {shareCard && (() => {
        const fullNumber = shareCard.cardNumber && shareCard.cardNumber.length >= 12
          ? shareCard.cardNumber.replace(/(\d{4})/g, '$1 ').trim()
          : `•••• •••• •••• ${shareCard.last4}`;
        const maskedNumber = `•••• •••• •••• ${shareCard.last4}`;
        const displayNum = shareIncludeSensitive ? fullNumber : maskedNumber;
        const expiryStr = shareCard.expiryMonth && shareCard.expiryYear
          ? `${String(shareCard.expiryMonth).padStart(2, '0')}/${String(shareCard.expiryYear).padStart(2, '0')}`
          : '--/--';
        const cvvStr = shareIncludeSensitive ? (shareCard.cvv || '---') : '•••';
        const holder = shareCard.holderName || user?.name || 'Cardholder';
        const availBal = cardBalancesMap[shareCard.name]?.avail ?? Math.max(0, shareCard.limit);

        const shareText = [
          `Credit Card Payment Details`,
          `Card: ${shareCard.name} (${shareCard.bank})`,
          `Network: ${shareCard.network}`,
          `Cardholder: ${holder}`,
          `Card Number: ${displayNum}`,
          `Expiry: ${expiryStr}`,
          ...(shareIncludeSensitive && shareCard.cvv ? [`CVV: ${shareCard.cvv}`] : []),
          `Available Limit: ${currencyService.format(availBal)}`
        ].join('\n');

        const handleCopyShare = async () => {
          try {
            await navigator.clipboard.writeText(shareText);
            setShareCopied(true);
            setTimeout(() => setShareCopied(false), 2500);
          } catch {}
        };

        const handleNativeShare = async () => {
          if (navigator.share) {
            try {
              await navigator.share({ title: `${shareCard.name} Details`, text: shareText });
              return;
            } catch {}
          }
          await handleCopyShare();
        };

        const handlePrintCard = () => {
          const printWin = window.open('', '_blank', 'width=640,height=720');
          if (!printWin) return;
          printWin.document.write(`
            <!DOCTYPE html>
            <html>
              <head>
                <title>${shareCard.name} - Card Details</title>
                <style>
                  body { font-family: system-ui, -apple-system, sans-serif; padding: 32px; color: #0f172a; background: #fff; }
                  .card-box { border: 2px solid #cbd5e1; border-radius: 16px; padding: 24px; max-width: 480px; margin: 0 auto; }
                  .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e2e8f0; padding-bottom: 12px; margin-bottom: 16px; }
                  .title { font-size: 20px; font-weight: 800; margin: 0; }
                  .sub { font-size: 13px; color: #64748b; }
                  .row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px dashed #e2e8f0; font-size: 14px; }
                  .label { color: #64748b; font-weight: 600; }
                  .val { font-weight: 700; font-family: monospace; }
                  .footer { margin-top: 16px; font-size: 11px; color: #94a3b8; text-align: center; }
                  @media print { body { padding: 0; } }
                </style>
              </head>
              <body>
                <div class="card-box">
                  <div class="header">
                    <div>
                      <h1 class="title">${shareCard.name}</h1>
                      <div class="sub">${shareCard.bank} • ${shareCard.network}</div>
                    </div>
                  </div>
                  <div class="row"><span class="label">Cardholder</span><span class="val">${holder}</span></div>
                  <div class="row"><span class="label">Card Number</span><span class="val">${displayNum}</span></div>
                  <div class="row"><span class="label">Expiry (MM/YY)</span><span class="val">${expiryStr}</span></div>
                  ${shareIncludeSensitive && shareCard.cvv ? `<div class="row"><span class="label">CVV</span><span class="val">${shareCard.cvv}</span></div>` : ''}
                  <div class="row"><span class="label">Credit Limit</span><span class="val">${currencyService.format(shareCard.limit)}</span></div>
                  <div class="row"><span class="label">Available Balance</span><span class="val">${currencyService.format(availBal)}</span></div>
                  <div class="row"><span class="label">Billing / Due Day</span><span class="val">${shareCard.billingDay}th / ${shareCard.dueDay}th</span></div>
                  <div class="footer">Generated via FinTrack • ${new Date().toLocaleString()}</div>
                </div>
                <script>window.onload = () => { window.print(); };</script>
              </body>
            </html>
          `);
          printWin.document.close();
        };

        return (
          <div className="modal-overlay" style={{ zIndex: 1200 }} onClick={() => setShareCard(null)}>
            <div className="modal-content" style={{ maxWidth: 460 }} onClick={e => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ width: 38, height: 38, borderRadius: 10, background: 'rgba(99, 102, 241, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#818CF8' }}>
                    <Share2 size={18} />
                  </div>
                  <div>
                    <h3 className="modal-title" style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Share or Print Card Details</h3>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{shareCard.name} • {shareCard.bank}</span>
                  </div>
                </div>
                <button type="button" onClick={() => setShareCard(null)} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                  <X size={18} />
                </button>
              </div>

              <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 14, marginBottom: 14, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border-color)' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Cardholder</span>
                  <strong style={{ color: 'var(--text-primary)' }}>{holder}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border-color)' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Card Number</span>
                  <strong style={{ color: 'var(--text-primary)', fontFamily: 'monospace' }}>{displayNum}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border-color)' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Expiry / CVV</span>
                  <strong style={{ color: 'var(--text-primary)', fontFamily: 'monospace' }}>{expiryStr} • CVV: {cvvStr}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Available Balance</span>
                  <strong style={{ color: '#10B981' }}>{currencyService.format(availBal)}</strong>
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)', marginBottom: 16, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={shareIncludeSensitive}
                  onChange={e => setShareIncludeSensitive(e.target.checked)}
                />
                <span>Include full card number &amp; CVV when sharing/printing</span>
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                <button
                  type="button"
                  onClick={handleCopyShare}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                    padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-color)',
                    background: shareCopied ? 'rgba(16, 185, 129, 0.15)' : 'var(--bg-secondary)',
                    color: shareCopied ? '#10B981' : 'var(--text-primary)', fontWeight: 700, fontSize: 12, cursor: 'pointer'
                  }}
                >
                  <Copy size={14} />
                  <span>{shareCopied ? 'Copied!' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleNativeShare}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                    padding: '10px 12px', borderRadius: 10, border: 'none',
                    background: 'linear-gradient(135deg, #6366F1 0%, #4F46E5 100%)',
                    color: '#FFF', fontWeight: 700, fontSize: 12, cursor: 'pointer'
                  }}
                >
                  <Share2 size={14} />
                  <span>Share</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintCard}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                    padding: '10px 12px', borderRadius: 10, border: '1px solid rgba(16, 185, 129, 0.35)',
                    background: 'rgba(16, 185, 129, 0.14)',
                    color: '#10B981', fontWeight: 700, fontSize: 12, cursor: 'pointer'
                  }}
                >
                  <Printer size={14} />
                  <span>Print</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal: Manual Available Balance Update */}
      {balanceEditCard && (
        <div className="modal-overlay" style={{ zIndex: 1200 }} onClick={() => setBalanceEditCard(null)}>
          <div className="modal-content" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h3 className="modal-title" style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Update Available Balance</h3>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{balanceEditCard.name} • Limit: {currencyService.format(balanceEditCard.limit)}</span>
              </div>
              <button type="button" onClick={() => setBalanceEditCard(null)} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = Number(balanceEditValue);
                if (isNaN(parsed) || parsed < 0) return;
                const clamped = Math.min(balanceEditCard.limit || parsed, parsed);
                cardService.updateCard(balanceEditCard.id, { availableBalance: clamped }, user?.email);
                setCards(cardService.getCards(user?.email));
                setBannerMsg({ type: 'success', text: `Available balance for ${balanceEditCard.name} updated to ${currencyService.format(clamped)}. Future CC transactions will update it automatically.` });
                setTimeout(() => setBannerMsg(null), 4000);
                setBalanceEditCard(null);
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  AVAILABLE BALANCE ({currencyService.getActiveCurrencyCode()})
                </label>
                <input
                  type="number"
                  min={0}
                  max={balanceEditCard.limit || undefined}
                  step="any"
                  value={balanceEditValue}
                  onChange={e => setBalanceEditValue(e.target.value)}
                  className="modal-input"
                  autoFocus
                  required
                />
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
                  Once set, any new Credit Card spend or Bill Payment will automatically adjust this balance.
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => {
                    cardService.updateCard(balanceEditCard.id, { availableBalance: null }, user?.email);
                    setCards(cardService.getCards(user?.email));
                    setBannerMsg({ type: 'success', text: `${balanceEditCard.name} reset to auto-calculated balance from transactions.` });
                    setTimeout(() => setBannerMsg(null), 3500);
                    setBalanceEditCard(null);
                  }}
                  style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                >
                  Reset to Auto
                </button>
                <button type="submit" className="btn-primary" style={{ padding: '9px 18px', borderRadius: 8, fontSize: 12, fontWeight: 700 }}>
                  Save Balance
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {manualOutstandingEditCard && (
        <div className="modal-overlay" style={{ zIndex: 1200 }} onClick={() => setManualOutstandingEditCard(null)}>
          <div className="modal-card" style={{ maxWidth: 380, width: '92%', padding: 22 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Update Manual Outstanding</h3>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {manualOutstandingEditCard.name} • Combined with Txns &amp; Loan EMI
                </span>
              </div>
              <button
                type="button"
                onClick={() => setManualOutstandingEditCard(null)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 18 }}
              >
                ×
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = parseFloat(manualOutstandingEditValue || '0');
                if (isNaN(parsed) || parsed < 0) return;
                saveManualOutstanding(manualOutstandingEditCard.id, parsed);
                setBannerMsg({
                  type: 'success',
                  text: `Manual outstanding for ${manualOutstandingEditCard.name} updated to ${currencyService.format(parsed)}.`
                });
                setTimeout(() => setBannerMsg(null), 3500);
                setManualOutstandingEditCard(null);
              }}
            >
              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 6, color: 'var(--text-secondary)' }}>
                  Unlogged Card Spend / Manual Outstanding (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={manualOutstandingEditValue}
                  onChange={e => setManualOutstandingEditValue(e.target.value)}
                  placeholder="0"
                  style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', fontSize: 15, fontWeight: 700, boxSizing: 'border-box' }}
                  autoFocus
                />
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
                  Use this when you have card spends not yet entered in Transactions. It adds to Card Outstanding and reduces Available Limit automatically.
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => {
                    saveManualOutstanding(manualOutstandingEditCard.id, 0);
                    setBannerMsg({
                      type: 'success',
                      text: `Manual outstanding cleared for ${manualOutstandingEditCard.name}.`
                    });
                    setTimeout(() => setBannerMsg(null), 3500);
                    setManualOutstandingEditCard(null);
                  }}
                  style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                >
                  Clear (₹0)
                </button>
                <button type="submit" className="btn-primary" style={{ padding: '9px 18px', borderRadius: 8, fontSize: 12, fontWeight: 700 }}>
                  Save Outstanding
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>

  );
};
