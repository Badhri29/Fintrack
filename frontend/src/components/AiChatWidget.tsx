import React, { useEffect, useRef, useState } from 'react';
import { Bot, Send, Square, X, Trash2, CheckCircle2, Sparkles, Mic, MicOff, Volume2, VolumeX } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { categoryService } from '../services/categoryService';
import { budgetService } from '../services/budgetService';
import { getUserStorageKey } from '../services/storageHelper';
import { loanService, calculateLoanEMIs, generateEmiSchedule } from '../services/loanService';
import { cardService } from '../services/cardService';
import { bankAccountService } from '../services/bankAccountService';
import { currencyService } from '../services/currencyService';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  badge?: string;
  isError?: boolean;
  optionStep?: 'type' | 'category' | 'subcategory';
  options?: { label: string; value: string; color?: string }[];
}

interface QuotaMetric {
  used: number;
  limit: number;
  pct: number;
}

interface AiUsage {
  rpm: QuotaMetric;
  tpm: QuotaMetric;
  rpd: QuotaMetric;
}

const formatCompactNum = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K` : String(n));

const getTodayLocalIso = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const QUICK_PROMPTS = [
  'What is my Net Worth?',
  'Credit card limits & dues?',
  'My active loans & EMIs?',
  'Bank & cash balances?'
];

export const AiChatWidget: React.FC = () => {
  const { user } = useAuth();
  const isViewOnly = Boolean((user as any)?.isViewOnly || (user as any)?.accessLevel === 'view_only');
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'ta-IN'>('en-IN');
  const [usage, setUsage] = useState<AiUsage | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const [txWizard, setTxWizard] = useState<{
    step: 'type' | 'category' | 'subcategory' | 'details';
    txType: 'income' | 'expense' | 'savings';
    category: string;
    subcategory: string;
    date: string;
    amount: string;
    description: string;
    paymentMode: 'upi' | 'cash' | 'bank_transfer' | 'debit' | 'credit';
    card: string;
    subAccount: string;
    saving: boolean;
  } | null>(null);
  const wizardCatMapRef = useRef<Record<'income' | 'expense' | 'savings', Record<string, string[]>> | null>(null);

  // Unified drag position so the chat panel and floating robot button ALWAYS move together as one unit
  const [widgetPos, setWidgetPos] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const widgetRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; moved: boolean; fromFab: boolean } | null>(null);

  const startUnifiedDrag = (e: React.PointerEvent<HTMLElement>, fromFab: boolean) => {
    if (!fromFab && (e.target as HTMLElement).closest('button')) return;
    const rect = widgetRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
      moved: false,
      fromFab
    };
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const moveUnifiedDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) d.moved = true;
    if (d.fromFab && !d.moved) return;
    const rect = widgetRef.current?.getBoundingClientRect();
    const w = rect?.width || (open ? 370 : 56);
    const h = rect?.height || (open ? 563 : 56);
    const minX = open ? 8 : -32;
    const maxX = open ? window.innerWidth - w - 8 : window.innerWidth - w + 32;
    const nextX = Math.max(minX, Math.min(maxX, d.origX + dx));
    const nextY = Math.max(8, Math.min(window.innerHeight - h - 8, d.origY + dy));
    setWidgetPos({ x: nextX, y: nextY });
  };

  const endUnifiedDrag = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setIsDragging(false);
    if (d && d.fromFab && d.moved && !open) {
      setWidgetPos(prev => {
        if (!prev) return prev;
        const vw = window.innerWidth;
        const ratio = (prev.x + 41) / Math.max(1, vw);
        if (ratio < 0.25) {
          return { ...prev, x: -28 };
        }
        if (ratio > 0.75) {
          return { ...prev, x: vw - 54 };
        }
        return prev;
      });
    }
    if (d && d.fromFab && !d.moved) {
      setOpen(prev => {
        const nextOpen = !prev;
        // Clamp position when opening so the full chat panel always stays comfortably on screen
        if (nextOpen && widgetPos) {
          const panelW = Math.min(370, window.innerWidth - 24);
          const panelH = Math.min(495 + 68, window.innerHeight - 24);
          const clampedX = Math.max(8, Math.min(window.innerWidth - panelW - 8, widgetPos.x - (panelW - 56)));
          const clampedY = Math.max(8, Math.min(window.innerHeight - panelH - 8, widgetPos.y - (panelH - 56)));
          setWidgetPos({ x: clampedX, y: clampedY });
        }
        return nextOpen;
      });
    }
  };

  const refreshUsage = async () => {
    try {
      const res = await api.get('/ai/status');
      if (res.data?.success && res.data?.usage) {
        setUsage(res.data.usage);
      }
    } catch {}
  };

  // Clear any previously stored chat history and never persist messages
  useEffect(() => {
    try {
      Object.keys(localStorage)
        .filter(k => k.includes('fintrack_ai_chat_history'))
        .forEach(k => localStorage.removeItem(k));
    } catch {}
  }, []);

  // Reset in-memory chat when switching accounts or logging out
  useEffect(() => {
    setMessages([]);
  }, [user?.email]);
  const recognitionRef = useRef<any>(null);
  const wantListeningRef = useRef<boolean>(false);
  const voiceBaseInputRef = useRef<string>('');
  const voiceSessionFinalRef = useRef<string>('');
  const usedVoiceForDraftRef = useRef<boolean>(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const stopVoiceInput = () => {
    wantListeningRef.current = false;
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try { rec.abort(); } catch {}
      try { rec.stop(); } catch {}
    }
    setListening(false);
  };

  const stopAiResponse = () => {
    if (chatAbortRef.current) {
      try { chatAbortRef.current.abort(); } catch {}
      chatAbortRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    setSpeaking(false);
    setBusy(false);
  };

  useEffect(() => {
    return () => {
      wantListeningRef.current = false;
      if (recognitionRef.current) {
        const rec = recognitionRef.current;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try { rec.abort(); } catch {}
      }
      if (chatAbortRef.current) {
        try { chatAbortRef.current.abort(); } catch {}
      }
    };
  }, []);

  // Preload browser speech voices so Chrome selects the natural Google Tamil voice on the first reply
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.getVoices();
    const onVoices = () => window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', onVoices);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
  }, []);

  const speakReply = (text: string) => {
    if (!voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const clean = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, '').replace(/[*_`#]/g, '').trim();
      if (!clean) return;
      const hasTamilScript = /[\u0B80-\u0BFF]/.test(clean);
      const effectiveLang: 'ta-IN' | 'en-IN' = hasTamilScript ? 'ta-IN' : 'en-IN';
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = effectiveLang;
      utter.rate = effectiveLang === 'ta-IN' ? 1.24 : 1.08;
      utter.pitch = 1.02;
      const voices = window.speechSynthesis.getVoices();
      const langPrefix = effectiveLang.slice(0, 2).toLowerCase();
      const matchingVoices = voices.filter(v => v.lang.toLowerCase().startsWith(langPrefix));
      const bestVoice =
        matchingVoices.find(v => /google|natural|neural|online/i.test(v.name)) ||
        matchingVoices[0];
      if (bestVoice) utter.voice = bestVoice;
      utter.onstart = () => setSpeaking(true);
      utter.onend = () => setSpeaking(false);
      utter.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(utter);
    } catch {
      setSpeaking(false);
    }
  };

  const toggleVoiceInput = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setMessages(prev => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'model', text: 'Voice input is supported in Chrome / Edge browsers.', isError: true }
      ]);
      return;
    }

    if (listening || wantListeningRef.current) {
      stopVoiceInput();
      return;
    }

    wantListeningRef.current = true;
    usedVoiceForDraftRef.current = true;
    voiceBaseInputRef.current = input.trim();
    voiceSessionFinalRef.current = '';
    setListening(true);

    const startSpeechSession = () => {
      if (!wantListeningRef.current) return;
      try {
        const rec = new SpeechRec();
        rec.lang = voiceLang;
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        recognitionRef.current = rec;

        rec.onresult = (event: any) => {
          if (!wantListeningRef.current) return;
          let sessionFinal = '';
          let interim = '';
          for (let i = 0; i < event.results.length; i++) {
            const res = event.results[i];
            const txt = res?.[0]?.transcript || '';
            if (res.isFinal) {
              sessionFinal += txt + ' ';
            } else {
              interim += txt;
            }
          }
          voiceSessionFinalRef.current = sessionFinal.trim();
          const combined = [voiceBaseInputRef.current, voiceSessionFinalRef.current, interim.trim()]
            .filter(Boolean)
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          setInput(combined);
        };

        rec.onerror = (event: any) => {
          const errCode = event?.error;
          if (errCode === 'not-allowed' || errCode === 'service-not-allowed' || errCode === 'audio-capture') {
            stopVoiceInput();
          }
        };

        rec.onend = () => {
          if (voiceSessionFinalRef.current) {
            voiceBaseInputRef.current = [voiceBaseInputRef.current, voiceSessionFinalRef.current]
              .filter(Boolean)
              .join(' ')
              .trim();
            voiceSessionFinalRef.current = '';
          }
          if (wantListeningRef.current) {
            setTimeout(() => {
              if (wantListeningRef.current) startSpeechSession();
            }, 120);
          } else {
            recognitionRef.current = null;
            setListening(false);
          }
        };

        rec.start();
      } catch {
        stopVoiceInput();
      }
    };

    startSpeechSession();
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, busy, open, txWizard]);

  useEffect(() => {
    if (open) {
      refreshUsage();
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [open]);

  const buildLiveContext = async () => {
    const today = getTodayLocalIso();
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;

    let txs: any[] = [];
    try {
      const res = await api.get('/transactions');
      if (res.data?.success && Array.isArray(res.data.data)) {
        txs = res.data.data;
      }
    } catch {}

    let monthIncome = 0;
    let monthExpense = 0;
    let monthSavings = 0;
    const monthExpenseByCategory: Record<string, number> = {};
    let transactionCashDelta = 0;
    let totalInvestments = 0;
    let peerDebts = 0;
    let ccOutstandingCurMonth = 0;

    txs.forEach(t => {
      const d = String(t.date || '').slice(0, 10);
      const [y, m] = d.split('-').map(Number);
      const amt = Number(t.amount) || 0;
      const type = String(t.type || '').toLowerCase();
      const catLow = String(t.category || '').toLowerCase();
      const subLow = String(t.subcategory || '').toLowerCase();
      const descLow = String(t.description || '').toLowerCase();

      if (type === 'income' || catLow.includes('salary') || catLow.includes('income')) {
        transactionCashDelta += amt;
      } else if (type === 'expense') {
        transactionCashDelta -= amt;
      } else if (type === 'savings' || catLow.includes('invest') || catLow.includes('mutual') || catLow.includes('emergency')) {
        totalInvestments += amt;
      }
      if (catLow.includes('borrow') || subLow.includes('borrow') || descLow.includes('borrow') || catLow.includes('debt taken')) {
        peerDebts += amt;
      }

      if (y === curYear && m === curMonth) {
        if (String(t.paymentMode || '').toLowerCase() === 'credit') {
          ccOutstandingCurMonth += amt;
        }
        if (type === 'income') monthIncome += amt;
        else if (type === 'savings') monthSavings += amt;
        else {
          monthExpense += amt;
          const cat = String(t.category || 'Other');
          monthExpenseByCategory[cat] = (monthExpenseByCategory[cat] || 0) + amt;
        }
      }
    });

    const recentTransactions = [...txs]
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || Number(b.id || 0) - Number(a.id || 0))
      .slice(0, 25)
      .map(t => ({
        id: t.id,
        date: String(t.date || '').slice(0, 10),
        type: t.type,
        category: t.category,
        subcategory: t.subcategory,
        amount: Number(t.amount) || 0,
        paymentMode: t.paymentMode,
        card: t.card || undefined,
        description: t.description || ''
      }));

    const categories = categoryService.getCachedCategoriesByType(user?.email);
    const loans = loanService.getLoans(user?.email)
      .filter(l => l.status !== 'closed')
      .map(l => {
        const m = calculateLoanEMIs(l);
        const sch = generateEmiSchedule(l, m);
        const cur = sch.find(s => s.isCurrentMonth);
        const nextUnpaid = sch.find(s => s.status !== 'paid');
        const nextDueMonth = nextUnpaid ? `${nextUnpaid.monthName} ${nextUnpaid.year}` : null;
        return {
          id: l.id,
          name: l.name,
          lender: l.lender,
          isMyLoan: l.includeInNetWorth !== false,
          isForSomeoneElse: Boolean(l.isForSomeoneElse),
          borrowerName: l.borrowerName || null,
          repaymentSource: l.repaymentSource || 'bank',
          linkedCardName: l.linkedCardName || null,
          dueDay: l.dueDay || 5,
          currentMonthLabel: cur ? `${cur.monthName} ${cur.year}` : null,
          currentMonthEmiStatus: cur ? cur.status : 'none',
          currentMonthEmiAmount: cur ? (cur.emiAmount || m.emi) : 0,
          currentMonthReceivedStatus: cur?.receivedStatus || null,
          nextUnpaidDate: nextUnpaid?.dateStr || null,
          nextUnpaidMonth: nextDueMonth,
          nextEmi: nextUnpaid ? (nextUnpaid.emiAmount || m.emi) : 0,
          nextEmiIndex: nextUnpaid?.index ?? null,
          completedEmis: m.completedEmis,
          totalEmis: m.totalEmis,
          remainingAmount: m.remaining,
          remainingEmis: m.remainingEmis
        };
      });

    const allLoansRaw = loanService.getLoans(user?.email);
    let totalLoanDebt = 0;
    let physicalAssets = 0;
    allLoansRaw.forEach((l: any) => {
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
      if (l.type === 'Home Loan') physicalAssets += p * 1.35;
      else if (l.type === 'Auto Loan') physicalAssets += p * 1.1;
    });

    let manualOutstandingMap: Record<string, number> = {};
    try {
      const raw = localStorage.getItem(`fintrack_card_manual_outstanding_${user?.email || ''}`);
      if (raw) manualOutstandingMap = JSON.parse(raw);
    } catch {}

    const cards = cardService.getCards(user?.email).map(c => {
      const outstanding = Math.max(0, Number(manualOutstandingMap[c.id] ?? c.manualOutstanding ?? 0) || 0);
      const blockedPrincipal = allLoansRaw
        .filter(l => l.status !== 'closed' && l.repaymentSource === 'credit_card' && l.creditCardLoanType === 'transaction_emi' && (l.linkedCardId === c.id || (l.linkedCardName || '').toLowerCase() === c.name.toLowerCase()))
        .reduce((s, l) => s + (Number(l.remainingAmount) || 0), 0);
      const limit = Number(c.limit) || 0;
      const availableLimit = Math.max(0, Math.round((limit - outstanding - blockedPrincipal) * 100) / 100);
      return {
        id: c.id,
        name: c.name,
        bank: c.bank,
        limit,
        outstanding,
        availableLimit,
        dueDay: c.dueDay,
        billingDay: c.billingDay,
        last4: c.last4
      };
    });

    let categoryHierarchy: { id: any; type: string; name: string; subcategories: { id: any; name: string }[] }[] = [];
    try {
      const [catRes, subRes] = await Promise.all([
        api.get('/categories').catch(() => null),
        api.get('/subcategories').catch(() => null)
      ]);
      const apiCats = catRes?.data?.success && Array.isArray(catRes.data.data) ? catRes.data.data : [];
      const apiSubs = subRes?.data?.success && Array.isArray(subRes.data.data) ? subRes.data.data : [];
      categoryHierarchy = apiCats.map((c: any) => ({
        id: c.id,
        type: c.type,
        name: c.name,
        subcategories: apiSubs
          .filter((s: any) => String(s.categoryId) === String(c.id))
          .map((s: any) => ({ id: s.id, name: s.name }))
      }));
    } catch {}

    const bankAccounts = bankAccountService.getActiveAccounts(user?.email).map(a => ({
      bankName: a.bankName,
      accountType: a.accountType,
      last4: a.accountNumberLast4,
      balance: Math.round((Number(a.balance) || 0) * 100) / 100
    }));
    const cashInHand = Math.round(bankAccountService.getActiveCashBalance(user?.email) * 100) / 100;
    const totalBankBalance = Math.round(bankAccounts.reduce((s, a) => s + a.balance, 0) * 100) / 100;
    const totalLiquidFunds = Math.round((totalBankBalance + cashInHand) * 100) / 100;

    const totalCashAssets = totalLiquidFunds > 0 ? totalLiquidFunds : Math.max(0, transactionCashDelta);
    const totalAssets = Math.round(totalCashAssets + totalInvestments + physicalAssets);
    const totalLiabilities = Math.round(totalLoanDebt + ccOutstandingCurMonth + peerDebts);
    const totalNetWorth = Math.round(totalAssets - totalLiabilities);

    return {
      today,
      netWorth: {
        totalNetWorth,
        totalAssets,
        totalLiabilities,
        totalCashAssets: Math.round(totalCashAssets),
        totalInvestments: Math.round(totalInvestments),
        physicalAssets: Math.round(physicalAssets),
        totalLoanDebt: Math.round(totalLoanDebt),
        ccOutstanding: Math.round(ccOutstandingCurMonth),
        peerDebts: Math.round(peerDebts)
      },
      liquidFunds: {
        totalBankBalance,
        cashInHand,
        totalLiquidFunds,
        bankAccounts
      },
      currentMonthSummary: {
        year: curYear,
        month: curMonth,
        income: Math.round(monthIncome),
        expense: Math.round(monthExpense),
        savings: Math.round(monthSavings),
        expenseByCategory: monthExpenseByCategory
      },
      categories,
      categoryHierarchy,
      loans,
      cards,
      recentTransactions
    };
  };


  const executeAction = async (action: any): Promise<string | undefined> => {
    if (!action || typeof action !== 'object') return undefined;
    if (isViewOnly) {
      return 'View-only mode: action not saved.';
    }
    if (action.type === 'delete_transactions') {
      return 'Delete action is disabled for FinTrack AI.';
    }
    if (action.type === 'start_transaction_wizard') {
      const pre = action.txType === 'income' || action.txType === 'expense' || action.txType === 'savings'
        ? action.txType
        : undefined;
      void startTxWizard(pre);
      return undefined;
    }

    const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

    if (action.type === 'add_expected_budget') {
      const items = Array.isArray(action.items) ? action.items : [action];
      const validItems = items.filter((it: any) => (Number(it?.amount) || 0) > 0);
      if (validItems.length === 0) return undefined;

      const year = Number(action.year) || new Date().getFullYear();
      let apiCats: any[] = [];
      let apiSubs: any[] = [];
      try {
        const [catRes, subRes] = await Promise.all([
          api.get('/categories').catch(() => null),
          api.get('/subcategories').catch(() => null)
        ]);
        apiCats = catRes?.data?.success && Array.isArray(catRes.data.data) ? catRes.data.data : [];
        apiSubs = subRes?.data?.success && Array.isArray(subRes.data.data) ? subRes.data.data : [];
      } catch {}

      let currentTxMap = budgetService.getBudgetTransactionsMap(year, user?.email);
      if (Object.keys(currentTxMap).length === 0) {
        try {
          const serverBudgets = await budgetService.fetchBudgetFromServer(year, user?.email);
          currentTxMap = budgetService.splitServerBudgets(serverBudgets).serverTxs;
        } catch {}
      }

      const nextTxMap: Record<string, any[]> = { ...currentTxMap };
      const syncedKeys = new Set<string>();
      const savedSummaries: string[] = [];

      const findBestMatch = (target: string, candidates: any[]) => {
        const nt = norm(target);
        return (
          candidates.find(c => norm(c.name) === nt) ||
          candidates.find(c => norm(c.name).includes(nt) || nt.includes(norm(c.name))) ||
          candidates.find(c => nt.replace(/ies$/, 'y') === norm(c.name) || norm(c.name).replace(/ies$/, 'y') === nt)
        );
      };

      for (const item of validItems) {
        const txType: 'income' | 'expense' | 'savings' =
          item.txType === 'income' || item.txType === 'savings' ? item.txType : 'expense';
        const amt = Math.round((Number(item.amount) || 0) * 100) / 100;
        const monthIdx = Math.max(0, Math.min(11, (Number(item.month) || 1) - 1));
        const dayNum = Math.max(1, Math.min(31, Number(item.day) || 1));
        const dayStr = String(dayNum).padStart(2, '0');
        const itemName = String(item.name || item.description || 'Planned Item').trim();
        const reqCat = String(item.category || (txType === 'income' ? 'Salary' : 'General')).trim();
        const reqSub = String(item.subcategory || 'General').trim();

        const catsOfType = apiCats.filter(c => norm(c.type || 'expense') === txType);
        let matchedCat = findBestMatch(reqCat, catsOfType) || findBestMatch(reqCat, apiCats);
        if (!matchedCat) {
          try {
            await categoryService.addCategory(reqCat, txType, user?.email);
            const refreshed = await api.get('/categories').catch(() => null);
            if (refreshed?.data?.success && Array.isArray(refreshed.data.data)) {
              apiCats = refreshed.data.data;
              matchedCat = findBestMatch(reqCat, apiCats);
            }
          } catch {}
        }

        const catId = matchedCat?.id;
        const resolvedCatName = matchedCat?.name || reqCat;
        const subsOfCat = catId ? apiSubs.filter(s => String(s.categoryId) === String(catId)) : apiSubs;
        let matchedSub = findBestMatch(reqSub, subsOfCat);
        if (!matchedSub && catId) {
          try {
            await categoryService.addSubcategory(catId, resolvedCatName, reqSub, txType, user?.email);
            const refreshedSubs = await api.get('/subcategories').catch(() => null);
            if (refreshedSubs?.data?.success && Array.isArray(refreshedSubs.data.data)) {
              apiSubs = refreshedSubs.data.data;
              matchedSub = findBestMatch(reqSub, apiSubs.filter(s => String(s.categoryId) === String(catId)));
            }
          } catch {}
        }

        const resolvedSubName = matchedSub?.name || reqSub;
        const cleanKey = matchedSub?.id ? `sub:${matchedSub.id}` : `${txType}:${resolvedCatName}:${resolvedSubName}`;
        const bareKey = matchedSub?.id ? String(matchedSub.id) : cleanKey;

        const existingList = nextTxMap[cleanKey] || nextTxMap[bareKey] || [];
        const existingIdx = existingList.findIndex((t: any) => norm(String(t.name || '')) === norm(itemName));

        const nextList = [...existingList];
        if (existingIdx >= 0) {
          const prev = nextList[existingIdx];
          const values = Array.isArray(prev.values) && prev.values.length === 12 ? [...prev.values] : new Array(12).fill(0);
          const monthPaymentModes = Array.isArray(prev.monthPaymentModes) && prev.monthPaymentModes.length === 12
            ? [...prev.monthPaymentModes]
            : new Array(12).fill('');
          values[monthIdx] = amt;
          monthPaymentModes[monthIdx] = dayStr;
          nextList[existingIdx] = {
            ...prev,
            name: itemName,
            date: `${year}-${String(monthIdx + 1).padStart(2, '0')}-${dayStr}`,
            paymentMode: dayStr,
            monthPaymentModes,
            values
          };
        } else {
          const values = new Array(12).fill(0);
          const monthPaymentModes = new Array(12).fill('');
          values[monthIdx] = amt;
          monthPaymentModes[monthIdx] = dayStr;
          nextList.push({
            id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: itemName,
            date: `${year}-${String(monthIdx + 1).padStart(2, '0')}-${dayStr}`,
            type: txType,
            category: resolvedCatName,
            subcategory: resolvedSubName,
            paymentMode: dayStr,
            monthPaymentModes,
            values
          });
        }

        nextTxMap[cleanKey] = nextList;
        nextTxMap[bareKey] = nextList;
        syncedKeys.add(cleanKey);
        budgetService.syncLocalBudgetEntry(year, cleanKey, [bareKey], nextList, user?.email);
        savedSummaries.push(`${itemName}: ${currencyService.format(amt)} (${dayStr}/${String(monthIdx + 1).padStart(2, '0')}/${year})`);
      }

      try {
        localStorage.setItem(getUserStorageKey(`fintrack-budget-transactions-${year}`, user?.email), JSON.stringify(nextTxMap));
        window.dispatchEvent(new CustomEvent('fintrack-budget-transactions-changed', { detail: { year, source: 'local-tx' } }));
        window.dispatchEvent(new CustomEvent('fintrack-budget-changed', { detail: { year, source: 'local-tx' } }));
      } catch {}

      await Promise.all(
        Array.from(syncedKeys).map(key =>
          api.post('/budgets', {
            year,
            categoryKey: key,
            monthlyAmounts: nextTxMap[key]
          }).catch(() => null)
        )
      );

      return `Expected Budget (${year}): ${savedSummaries.join(' • ')}`;
    }

    if (action.type === 'add_transaction') {
      const items = Array.isArray(action.items) ? action.items : [action];
      const savedSummaries: string[] = [];

      for (const item of items) {
        const amount = Number(item?.amount) || 0;
        if (amount <= 0) continue;

        const txType: 'expense' | 'income' | 'savings' =
          item.txType === 'income' || item.txType === 'savings' ? item.txType : 'expense';
        const date = /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || '')) ? String(item.date) : getTodayLocalIso();
        const paymentMode = String(item.paymentMode || 'upi').toLowerCase();
        const category = String(item.category || 'Other').trim();
        const subcategory = String(item.subcategory || 'General').trim();
        const description = String(item.description || `${category} - ${subcategory}`).trim();

        const payload = {
          date,
          type: txType,
          category,
          subcategory,
          amount: Math.round(amount * 100) / 100,
          paymentMode,
          card: paymentMode === 'credit' ? (item.card || null) : null,
          description
        };

        const res = await api.post('/transactions', payload);
        if (res.data?.success) {
          bankAccountService.applyTransactionImpact(payload, false, user?.email);
          cardService.applyTransactionImpact(payload, false, user?.email);
          savedSummaries.push(`${txType.toUpperCase()}: ${currencyService.format(payload.amount)} • ${description}`);
        }
      }

      if (savedSummaries.length > 0) {
        window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
        return `Saved ${savedSummaries.join(' | ')}`;
      }
    }

    if (action.type === 'update_transaction') {
      const targetId = action.id;
      if (targetId === undefined || targetId === null || String(targetId).trim() === '') {
        return 'Missing transaction ID to update.';
      }
      let existingTxs: any[] = [];
      try {
        const listRes = await api.get('/transactions');
        if (listRes.data?.success && Array.isArray(listRes.data.data)) {
          existingTxs = listRes.data.data;
        }
      } catch {}

      const match = existingTxs.find(t => String(t.id) === String(targetId));
      if (!match) return 'Could not find that transaction to update.';

      const updatedPayload = {
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(action.date || '')) ? String(action.date) : match.date,
        type: action.txType || match.type,
        category: action.category ? String(action.category).trim() : match.category,
        subcategory: action.subcategory ? String(action.subcategory).trim() : match.subcategory,
        amount: Number(action.amount) > 0 ? Math.round(Number(action.amount) * 100) / 100 : Number(match.amount),
        paymentMode: action.paymentMode ? String(action.paymentMode).toLowerCase() : match.paymentMode,
        card: match.card || null,
        description: action.description ? String(action.description).trim() : (match.description || '')
      };

      bankAccountService.applyTransactionImpact(match, true, user?.email);
      cardService.applyTransactionImpact(match, true, user?.email);
      const updRes = await api.put(`/transactions/${match.id}`, updatedPayload);
      if (updRes.data?.success) {
        bankAccountService.applyTransactionImpact(updatedPayload, false, user?.email);
        cardService.applyTransactionImpact(updatedPayload, false, user?.email);
        window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
        return `Updated: ${updatedPayload.description || updatedPayload.category} • ${currencyService.format(updatedPayload.amount)}`;
      }
      return 'Could not update transaction.';
    }

    return undefined;
  };

  const loadWizardCategories = async () => {
    const map: Record<'income' | 'expense' | 'savings', Record<string, string[]>> = {
      income: {},
      expense: {},
      savings: {}
    };
    const cached = categoryService.getCachedCategoriesByType(user?.email);
    (['income', 'expense', 'savings'] as const).forEach(t => {
      if (cached?.[t]) {
        Object.entries(cached[t]).forEach(([cat, subs]) => {
          map[t][cat] = Array.isArray(subs) ? [...subs] : [];
        });
      }
    });
    try {
      const [catRes, subRes] = await Promise.all([
        api.get('/categories').catch(() => null),
        api.get('/subcategories').catch(() => null)
      ]);
      const apiCats = catRes?.data?.success && Array.isArray(catRes.data.data) ? catRes.data.data : [];
      const apiSubs = subRes?.data?.success && Array.isArray(subRes.data.data) ? subRes.data.data : [];
      apiCats.forEach((c: any) => {
        const t: 'income' | 'expense' | 'savings' =
          c.type === 'income' || c.type === 'savings' ? c.type : 'expense';
        if (!map[t][c.name]) map[t][c.name] = [];
        apiSubs
          .filter((s: any) => String(s.categoryId) === String(c.id))
          .forEach((s: any) => {
            if (!map[t][c.name].includes(s.name)) map[t][c.name].push(s.name);
          });
      });
    } catch {}
    wizardCatMapRef.current = map;
    return map;
  };

  const startTxWizard = async (preselectedType?: 'income' | 'expense' | 'savings') => {
    if (isViewOnly) {
      setMessages(prev => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'model', text: 'View-only mode: cannot add transactions.', isError: true }
      ]);
      return;
    }
    const map = await loadWizardCategories();
    if (!preselectedType) {
      setTxWizard({
        step: 'type',
        txType: 'expense',
        category: '',
        subcategory: '',
        date: getTodayLocalIso(),
        amount: '',
        description: '',
        paymentMode: 'upi',
        card: cardService.getActiveCards()[0]?.name || '',
        subAccount: '',
        saving: false
      });
      setMessages(prev => [
        ...prev,
        {
          id: `wiz-type-${Date.now()}`,
          role: 'model',
          text: 'Select the transaction type:',
          optionStep: 'type',
          options: [
            { label: 'Income', value: 'income', color: '#10B981' },
            { label: 'Expense', value: 'expense', color: '#EF4444' },
            { label: 'Savings', value: 'savings', color: '#8B5CF6' }
          ]
        }
      ]);
      return;
    }

    const cats = Object.keys(map[preselectedType] || {});
    setTxWizard({
      step: 'category',
      txType: preselectedType,
      category: '',
      subcategory: '',
      date: getTodayLocalIso(),
      amount: '',
      description: '',
      paymentMode: 'upi',
      card: cardService.getActiveCards()[0]?.name || '',
      subAccount: '',
      saving: false
    });
    const typeLabel = preselectedType.charAt(0).toUpperCase() + preselectedType.slice(1);
    setMessages(prev => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: typeLabel },
      {
        id: `wiz-cat-${Date.now() + 1}`,
        role: 'model',
        text: `Select a ${typeLabel} category:`,
        optionStep: 'category',
        options: cats.map(c => ({ label: c, value: c }))
      }
    ]);
  };

  const handleWizardOptionClick = async (step: 'type' | 'category' | 'subcategory', value: string) => {
    const map = wizardCatMapRef.current || (await loadWizardCategories());
    if (step === 'type') {
      const txType: 'income' | 'expense' | 'savings' =
        value === 'income' || value === 'savings' ? value : 'expense';
      const cats = Object.keys(map[txType] || {});
      const typeLabel = txType.charAt(0).toUpperCase() + txType.slice(1);
      setTxWizard(prev => ({
        ...(prev || {
          date: getTodayLocalIso(),
          amount: '',
          description: '',
          paymentMode: 'upi',
          card: cardService.getActiveCards()[0]?.name || '',
          subAccount: '',
          saving: false
        }),
        step: 'category',
        txType,
        category: '',
        subcategory: ''
      }));
      setMessages(prev => [
        ...prev,
        { id: `u-${Date.now()}`, role: 'user', text: typeLabel },
        {
          id: `wiz-cat-${Date.now() + 1}`,
          role: 'model',
          text: `Select a ${typeLabel} category:`,
          optionStep: 'category',
          options: cats.map(c => ({ label: c, value: c }))
        }
      ]);
      return;
    }

    if (step === 'category') {
      const curType = txWizard?.txType || 'expense';
      const subs = map[curType]?.[value] || [];
      if (subs.length > 0) {
        setTxWizard(prev => prev ? { ...prev, step: 'subcategory', category: value, subcategory: '' } : null);
        setMessages(prev => [
          ...prev,
          { id: `u-${Date.now()}`, role: 'user', text: value },
          {
            id: `wiz-sub-${Date.now() + 1}`,
            role: 'model',
            text: `Select a subcategory under ${value}:`,
            optionStep: 'subcategory',
            options: subs.map(s => ({ label: s, value: s }))
          }
        ]);
      } else {
        setTxWizard(prev => prev ? { ...prev, step: 'details', category: value, subcategory: 'General' } : null);
        setMessages(prev => [
          ...prev,
          { id: `u-${Date.now()}`, role: 'user', text: value },
          {
            id: `wiz-det-${Date.now() + 1}`,
            role: 'model',
            text: `Enter Date, Amount, Description (optional), and Payment Mode for ${value}:`
          }
        ]);
      }
      return;
    }

    if (step === 'subcategory') {
      const cat = txWizard?.category || 'Other';
      setTxWizard(prev => prev ? { ...prev, step: 'details', subcategory: value } : null);
      setMessages(prev => [
        ...prev,
        { id: `u-${Date.now()}`, role: 'user', text: value },
        {
          id: `wiz-det-${Date.now() + 1}`,
          role: 'model',
          text: `Enter Date, Amount, Description (optional), and Payment Mode for ${cat} → ${value}:`
        }
      ]);
    }
  };

  const handleSaveWizardTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txWizard || txWizard.saving) return;
    const amt = Number(txWizard.amount);
    if (isNaN(amt) || amt <= 0) return;

    setTxWizard(prev => prev ? { ...prev, saving: true } : null);
    const activeCardsList = cardService.getActiveCards();
    const chosenCard = txWizard.paymentMode === 'credit'
      ? (txWizard.card || activeCardsList[0]?.name || '')
      : null;

    const payload = {
      date: txWizard.date || getTodayLocalIso(),
      type: txWizard.txType,
      category: txWizard.category,
      subcategory: txWizard.subcategory || 'General',
      amount: Math.round(amt * 100) / 100,
      paymentMode: txWizard.subAccount || txWizard.paymentMode,
      card: chosenCard,
      description: txWizard.description.trim()
    };

    try {
      const res = await api.post('/transactions', payload);
      if (res.data?.success) {
        bankAccountService.applyTransactionImpact(payload, false, user?.email);
        cardService.applyTransactionImpact(payload, false, user?.email);
        window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
        const badge = `Saved ${txWizard.txType.toUpperCase()}: ${currencyService.format(payload.amount)} • ${txWizard.category} (${payload.subcategory})`;
        setTxWizard(null);
        setMessages(prev => [
          ...prev,
          {
            id: `m-${Date.now()}`,
            role: 'model',
            text: `Recorded ${txWizard.txType} of ${currencyService.format(payload.amount)} under ${txWizard.category} → ${payload.subcategory} on ${payload.date}.`,
            badge
          }
        ]);
      } else {
        setTxWizard(prev => prev ? { ...prev, saving: false } : null);
      }
    } catch (err: any) {
      setTxWizard(prev => prev ? { ...prev, saving: false } : null);
      setMessages(prev => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'model', text: err?.response?.data?.message || 'Failed to save transaction.', isError: true }
      ]);
    }
  };

  const handleSend = async (rawText?: string, fromVoice = false) => {
    const text = (rawText ?? input).trim();
    if (!text || busy) return;

    const voiceModeActive = fromVoice || usedVoiceForDraftRef.current;
    if (listening || wantListeningRef.current) {
      stopVoiceInput();
    }
    voiceBaseInputRef.current = '';
    voiceSessionFinalRef.current = '';
    usedVoiceForDraftRef.current = false;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text
    };
    const prevHistory = messages.slice(-8).map(m => ({ role: m.role, text: m.text }));
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setBusy(true);

    const controller = new AbortController();
    chatAbortRef.current = controller;

    try {
      const context = await buildLiveContext();
      const res = await api.post('/ai/chat', {
        message: text,
        history: prevHistory,
        context: {
          ...context,
          voiceMode: voiceModeActive,
          voiceLang: voiceModeActive ? voiceLang : null
        }
      }, { timeout: 30000, signal: controller.signal });

      const data = res.data?.data;
      if (data?.usage) {
        setUsage(data.usage);
      }
      const reply = String(data?.reply || 'Done!').trim();
      let badge: string | undefined;

      if (data?.action) {
        badge = await executeAction(data.action);
      }

      setMessages(prev => [
        ...prev,
        { id: `m-${Date.now()}`, role: 'model', text: reply, badge }
      ]);
      if (voiceModeActive) {
        speakReply(reply);
      }
    } catch (err: any) {
      if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED' || controller.signal.aborted) {
        return;
      }
      const msg = err?.response?.data?.message || err?.message || 'AI chat failed. Please try again.';
      setMessages(prev => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'model', text: msg, isError: true }
      ]);
    } finally {
      if (chatAbortRef.current === controller) {
        chatAbortRef.current = null;
      }
      setBusy(false);
    }
  };

  if (!user) return null;

  // Determine robot pose from horizontal screen position: 'left' | 'center' | 'right'
  const robotZone: 'left' | 'center' | 'right' = (() => {
    if (!widgetPos || typeof window === 'undefined') return 'right';
    const ratio = (widgetPos.x + 41) / Math.max(1, window.innerWidth);
    if (ratio < 0.28) return 'left';
    if (ratio > 0.72) return 'right';
    return 'center';
  })();

  return (
    <div
      ref={widgetRef}
      style={{
        position: 'fixed',
        ...(widgetPos
          ? { left: widgetPos.x, top: widgetPos.y }
          : { right: open ? 22 : -14, bottom: open ? 22 : 28 }),
        display: 'flex',
        flexDirection: 'column',
        alignItems: robotZone === 'left' ? 'flex-start' : 'flex-end',
        gap: 12,
        zIndex: 960,
        userSelect: isDragging ? 'none' : 'auto'
      }}
    >
      <style>{`
        @keyframes ftRoboPeekRight {
          0%, 100% { transform: translateX(0px) rotate(-3deg); }
          50% { transform: translateX(-7px) rotate(-8deg); }
        }
        @keyframes ftRoboPeekLeft {
          0%, 100% { transform: scaleX(-1) translateX(0px) rotate(-3deg); }
          50% { transform: scaleX(-1) translateX(-7px) rotate(-8deg); }
        }
        @keyframes ftRoboCenterStand {
          0%, 100% { transform: translateY(0px) scale(1) rotate(0deg); }
          50% { transform: translateY(-6px) scale(1.04) rotate(0deg); }
        }
        .ft-ai-peek-right {
          animation: ftRoboPeekRight 3.4s ease-in-out infinite;
          transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), filter 0.22s ease;
        }
        .ft-ai-peek-right:hover {
          animation-play-state: paused;
          transform: translateX(-28px) scale(1.1) rotate(-3deg) !important;
          filter: drop-shadow(0 12px 24px rgba(56, 189, 248, 0.45)) !important;
        }
        .ft-ai-peek-left {
          animation: ftRoboPeekLeft 3.4s ease-in-out infinite;
          transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), filter 0.22s ease;
        }
        .ft-ai-peek-left:hover {
          animation-play-state: paused;
          transform: scaleX(-1) translateX(-28px) scale(1.1) rotate(-3deg) !important;
          filter: drop-shadow(0 12px 24px rgba(56, 189, 248, 0.45)) !important;
        }
        .ft-ai-center-stand {
          animation: ftRoboCenterStand 2.6s ease-in-out infinite;
          transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), filter 0.22s ease;
        }
        .ft-ai-center-stand:hover {
          animation-play-state: paused;
          transform: translateY(-6px) scale(1.1) !important;
          filter: drop-shadow(0 12px 24px rgba(56, 189, 248, 0.45)) !important;
        }
      `}</style>
      {/* Chat Panel (Moves together with floating button as one unit) */}
      {open && (
        <div
          style={{
            width: 370,
            maxWidth: 'calc(100vw - 24px)',
            height: 495,
            maxHeight: 'calc(100vh - 115px)',
            borderRadius: 20,
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            boxShadow: isDragging ? '0 28px 70px rgba(79, 70, 229, 0.35)' : '0 22px 60px rgba(0, 0, 0, 0.38)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          {/* Draggable Header */}
          <div
            onPointerDown={e => startUnifiedDrag(e, false)}
            onPointerMove={moveUnifiedDrag}
            onPointerUp={endUnifiedDrag}
            onPointerCancel={endUnifiedDrag}
            title="Drag to move FinTrack AI anywhere"
            style={{
              padding: '12px 14px',
              background: 'linear-gradient(135deg, #4F46E5 0%, #7C3AED 100%)',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexShrink: 0,
              cursor: isDragging ? 'grabbing' : 'grab',
              touchAction: 'none'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  background: 'rgba(255, 255, 255, 0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <Bot size={19} />
              </div>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 800, lineHeight: 1.1 }}>FinTrack AI</div>
                <div style={{ fontSize: 10.5, opacity: 0.9, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#34D399' }} />
                  Live • Gemini Assistant
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                onClick={() => setVoiceLang(prev => (prev === 'en-IN' ? 'ta-IN' : 'en-IN'))}
                title={voiceLang === 'en-IN' ? 'Voice language: English (click to switch to Tamil)' : 'Voice language: Tamil (click to switch to English)'}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: '1px solid rgba(255,255,255,0.28)',
                  color: '#FFFFFF',
                  height: 28,
                  padding: '0 7px',
                  borderRadius: 8,
                  fontSize: 10,
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                {voiceLang === 'en-IN' ? 'EN' : 'à®¤à®®à®¿à®´à¯'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (voiceEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                    window.speechSynthesis.cancel();
                  }
                  setVoiceEnabled(prev => !prev);
                }}
                title={voiceEnabled ? 'Mute voice replies' : 'Enable voice replies'}
                style={{
                  background: 'rgba(255,255,255,0.16)',
                  border: 'none',
                  color: voiceEnabled ? '#A7F3D0' : '#FFF',
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                {voiceEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              </button>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  title="Clear chat"
                  style={{
                    background: 'rgba(255,255,255,0.16)',
                    border: 'none',
                    color: '#FFF',
                    width: 28,
                    height: 28,
                    borderRadius: 8,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  <Trash2 size={14} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Close"
                style={{
                  background: 'rgba(255,255,255,0.16)',
                  border: 'none',
                  color: '#FFF',
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Live AI Rate Limit / Token Quota Bar (%) */}
          {usage && (
            <div
              style={{
                padding: '7px 12px',
                borderBottom: '1px solid var(--border-color)',
                background: 'var(--bg-secondary)',
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 8,
                flexShrink: 0
              }}
            >
              {([
                { key: 'RPM', m: usage.rpm },
                { key: 'TPM', m: usage.tpm },
                { key: 'RPD', m: usage.rpd }
              ] as const).map(({ key, m }) => {
                const color = m.pct >= 85 ? '#EF4444' : m.pct >= 60 ? '#F59E0B' : '#10B981';
                return (
                  <div key={key} title={`${key}: ${m.used} / ${m.limit}`}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 9.5, fontWeight: 700, marginBottom: 3 }}>
                      <span style={{ color: 'var(--text-muted)' }}>{key}</span>
                      <span style={{ color }}>{m.pct}%</span>
                    </div>
                    <div style={{ width: '100%', height: 4, borderRadius: 999, background: 'rgba(148, 163, 184, 0.25)', overflow: 'hidden' }}>
                      <div style={{ width: `${Math.min(100, Math.max(m.used > 0 ? 3 : 0, m.pct))}%`, height: '100%', borderRadius: 999, background: color, transition: 'width 0.25s ease' }} />
                    </div>
                    <div style={{ fontSize: 8.5, color: 'var(--text-muted)', marginTop: 2, textAlign: 'right' }}>
                      {formatCompactNum(m.used)}/{formatCompactNum(m.limit)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Messages Body */}
          <div
            ref={scrollRef}
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              background: 'var(--bg-primary)'
            }}
          >
            {messages.length === 0 ? (
              <div style={{ margin: 'auto 0', textAlign: 'center', padding: '12px 8px' }}>
                <div
                  style={{
                    width: 50,
                    height: 50,
                    borderRadius: '50%',
                    background: 'rgba(99, 102, 241, 0.14)',
                    color: '#6366F1',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: 10
                  }}
                >
                  <Sparkles size={22} />
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4 }}>
                  Ask, Add, or Edit in Tamil / English
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 12, lineHeight: 1.45 }}>
                  Tap a quick type to record with guided options, or ask anything about your finances.
                </div>
                {!isViewOnly && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center', marginBottom: 10 }}>
                    {[
                      { label: '+ Income', type: 'income' as const, color: '#10B981', bg: 'rgba(16, 185, 129, 0.14)' },
                      { label: '+ Expense', type: 'expense' as const, color: '#EF4444', bg: 'rgba(239, 68, 68, 0.14)' },
                      { label: '+ Savings', type: 'savings' as const, color: '#8B5CF6', bg: 'rgba(139, 92, 246, 0.14)' }
                    ].map(btn => (
                      <button
                        key={btn.type}
                        type="button"
                        onClick={() => void startTxWizard(btn.type)}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 999,
                          fontSize: 11.5,
                          fontWeight: 800,
                          background: btn.bg,
                          border: `1px solid ${btn.color}55`,
                          color: btn.color,
                          cursor: 'pointer'
                        }}
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
                  {QUICK_PROMPTS.map(p => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleSend(p)}
                      style={{
                        padding: '5px 10px',
                        borderRadius: 999,
                        fontSize: 11,
                        fontWeight: 600,
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                        cursor: 'pointer'
                      }}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map(m => (
                <div
                  key={m.id}
                  style={{
                    alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: '86%',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4
                  }}
                >
                  <div
                    style={{
                      padding: '9px 12px',
                      borderRadius: m.role === 'user' ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                      background: m.role === 'user'
                        ? 'linear-gradient(135deg, #4F46E5 0%, #7C3AED 100%)'
                        : m.isError
                        ? 'rgba(239, 68, 68, 0.12)'
                        : 'var(--bg-card)',
                      color: m.role === 'user' ? '#FFFFFF' : m.isError ? '#EF4444' : 'var(--text-primary)',
                      border: m.role === 'user'
                        ? 'none'
                        : m.isError
                        ? '1px solid rgba(239, 68, 68, 0.35)'
                        : '1px solid var(--border-color)',
                      fontSize: 12.5,
                      lineHeight: 1.45,
                      whiteSpace: 'pre-wrap'
                    }}
                  >
                    {m.text}
                  </div>
                  {m.options && m.options.length > 0 && m.optionStep && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                      {m.options.map(opt => (
                        <button
                          key={`${m.id}-${opt.value}`}
                          type="button"
                          onClick={() => void handleWizardOptionClick(m.optionStep!, opt.value)}
                          style={{
                            padding: '5px 10px',
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 700,
                            background: opt.color ? `${opt.color}1F` : 'var(--bg-secondary)',
                            border: `1px solid ${opt.color ? `${opt.color}66` : 'var(--border-color)'}`,
                            color: opt.color || 'var(--text-primary)',
                            cursor: 'pointer'
                          }}
                        >
                          {opt.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => { setTxWizard(null); setMessages([]); }}
                        style={{
                          padding: '5px 10px',
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 700,
                          background: 'transparent',
                          border: '1px dashed var(--border-color)',
                          color: 'var(--text-muted)',
                          cursor: 'pointer'
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  {m.badge && (
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '4px 8px',
                        borderRadius: 8,
                        background: 'rgba(16, 185, 129, 0.12)',
                        border: '1px solid rgba(16, 185, 129, 0.3)',
                        color: '#10B981',
                        fontSize: 10.5,
                        fontWeight: 700
                      }}
                    >
                      <CheckCircle2 size={12} />
                      <span>{m.badge}</span>
                    </div>
                  )}
                </div>
              ))
            )}
            {txWizard && txWizard.step === 'details' && (
              <form
                onSubmit={handleSaveWizardTx}
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid rgba(99, 102, 241, 0.4)',
                  borderRadius: 14,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 11, fontWeight: 800, color: '#6366F1', textTransform: 'uppercase' }}>
                    {txWizard.txType} • {txWizard.category} → {txWizard.subcategory}
                  </span>
                  <button
                    type="button"
                    onClick={() => { setTxWizard(null); setMessages([]); }}
                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 11, fontWeight: 700 }}
                  >
                    Cancel
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <input
                    type="date"
                    value={txWizard.date}
                    onChange={e => setTxWizard(prev => prev ? { ...prev, date: e.target.value } : null)}
                    required
                    style={{
                      padding: '6px 8px',
                      borderRadius: 8,
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-secondary)',
                      color: 'var(--text-primary)',
                      fontSize: 11.5
                    }}
                  />
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    placeholder="Amount (₹)"
                    value={txWizard.amount}
                    onChange={e => setTxWizard(prev => prev ? { ...prev, amount: e.target.value } : null)}
                    autoFocus
                    required
                    style={{
                      padding: '6px 8px',
                      borderRadius: 8,
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-secondary)',
                      color: 'var(--text-primary)',
                      fontSize: 12,
                      fontWeight: 700
                    }}
                  />
                </div>

                <input
                  type="text"
                  placeholder="Description (optional)"
                  value={txWizard.description}
                  onChange={e => setTxWizard(prev => prev ? { ...prev, description: e.target.value } : null)}
                  style={{
                    padding: '6px 8px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-secondary)',
                    color: 'var(--text-primary)',
                    fontSize: 11.5
                  }}
                />

                <div>
                  <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
                    PAYMENT MODE
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {([
                      { id: 'upi', label: 'UPI' },
                      ...(bankAccountService.isCashFrozen(user?.email) ? [] : [{ id: 'cash', label: 'Cash' }]),
                      { id: 'bank_transfer', label: 'Bank' },
                      { id: 'debit', label: 'Debit Card' },
                      { id: 'credit', label: 'Credit Card' }
                    ] as { id: 'upi' | 'cash' | 'bank_transfer' | 'debit' | 'credit'; label: string }[]).map(pm => (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => setTxWizard(prev => prev ? {
                          ...prev,
                          paymentMode: pm.id,
                          subAccount: '',
                          card: pm.id === 'credit' ? (prev.card || cardService.getActiveCards()[0]?.name || '') : ''
                        } : null)}
                        style={{
                          padding: '4px 9px',
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 700,
                          border: `1px solid ${txWizard.paymentMode === pm.id ? '#6366F1' : 'var(--border-color)'}`,
                          background: txWizard.paymentMode === pm.id ? 'rgba(99, 102, 241, 0.16)' : 'var(--bg-secondary)',
                          color: txWizard.paymentMode === pm.id ? '#6366F1' : 'var(--text-secondary)',
                          cursor: 'pointer'
                        }}
                      >
                        {pm.label}
                      </button>
                    ))}
                  </div>
                </div>

                {txWizard.paymentMode === 'credit' && (
                  <div>
                    <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
                      SELECT CREDIT CARD
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {cardService.getActiveCards().map(c => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setTxWizard(prev => prev ? { ...prev, card: c.name } : null)}
                          style={{
                            padding: '4px 9px',
                            borderRadius: 8,
                            fontSize: 11,
                            fontWeight: 700,
                            border: `1px solid ${txWizard.card === c.name ? '#F59E0B' : 'var(--border-color)'}`,
                            background: txWizard.card === c.name ? 'rgba(245, 158, 11, 0.16)' : 'var(--bg-secondary)',
                            color: txWizard.card === c.name ? '#F59E0B' : 'var(--text-primary)',
                            cursor: 'pointer'
                          }}
                        >
                          {c.name} ••{c.last4}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {txWizard.paymentMode === 'bank_transfer' && bankAccountService.getActiveAccounts(user?.email).length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {bankAccountService.getActiveAccounts(user?.email).map(acc => {
                      const val = `bank_${acc.bankName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${acc.accountNumberLast4}`;
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() => setTxWizard(prev => prev ? { ...prev, subAccount: val } : null)}
                          style={{
                            padding: '4px 9px',
                            borderRadius: 8,
                            fontSize: 11,
                            fontWeight: 700,
                            border: `1px solid ${txWizard.subAccount === val ? '#3B82F6' : 'var(--border-color)'}`,
                            background: txWizard.subAccount === val ? 'rgba(59, 130, 246, 0.16)' : 'var(--bg-secondary)',
                            color: txWizard.subAccount === val ? '#3B82F6' : 'var(--text-primary)',
                            cursor: 'pointer'
                          }}
                        >
                          {acc.bankName} ••{acc.accountNumberLast4}
                        </button>
                      );
                    })}
                  </div>
                )}

                {txWizard.paymentMode === 'debit' && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {bankAccountService.getActiveAccounts(user?.email).flatMap(acc =>
                      (acc.debitCards || []).map(dc => {
                        const val = `debit_${acc.bankName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${dc.last4}`;
                        return (
                          <button
                            key={dc.id}
                            type="button"
                            onClick={() => setTxWizard(prev => prev ? { ...prev, subAccount: val } : null)}
                            style={{
                              padding: '4px 9px',
                              borderRadius: 8,
                              fontSize: 11,
                              fontWeight: 700,
                              border: `1px solid ${txWizard.subAccount === val ? '#3B82F6' : 'var(--border-color)'}`,
                              background: txWizard.subAccount === val ? 'rgba(59, 130, 246, 0.16)' : 'var(--bg-secondary)',
                              color: txWizard.subAccount === val ? '#3B82F6' : 'var(--text-primary)',
                              cursor: 'pointer'
                            }}
                          >
                            {dc.name} ••{dc.last4}
                          </button>
                        );
                      })
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={txWizard.saving || !(Number(txWizard.amount) > 0)}
                  style={{
                    padding: '7px 12px',
                    borderRadius: 8,
                    border: 'none',
                    background: 'linear-gradient(135deg, #4F46E5 0%, #7C3AED 100%)',
                    color: '#FFFFFF',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: txWizard.saving || !(Number(txWizard.amount) > 0) ? 'not-allowed' : 'pointer'
                  }}
                >
                  {txWizard.saving ? 'Saving...' : 'Save Transaction'}
                </button>
              </form>
            )}
            {busy && (
              <div
                style={{
                  alignSelf: 'flex-start',
                  padding: '8px 12px',
                  borderRadius: '14px 14px 14px 4px',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-muted)',
                  fontSize: 11.5,
                  fontWeight: 600
                }}
              >
                Thinking...
              </div>
            )}
          </div>

          {/* Persistent Quick Options Bar (visible after transactions & across ongoing chats) */}
          {messages.length > 0 && !busy && !txWizard && (
            <div
              style={{
                padding: '7px 10px',
                borderTop: '1px solid var(--border-color)',
                background: 'var(--bg-card)',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                overflowX: 'auto',
                flexShrink: 0
              }}
            >
              {!isViewOnly && [
                { label: '+ Income', type: 'income' as const, color: '#10B981', bg: 'rgba(16, 185, 129, 0.14)' },
                { label: '+ Expense', type: 'expense' as const, color: '#EF4444', bg: 'rgba(239, 68, 68, 0.14)' },
                { label: '+ Savings', type: 'savings' as const, color: '#8B5CF6', bg: 'rgba(139, 92, 246, 0.14)' }
              ].map(btn => (
                <button
                  key={`bar-${btn.type}`}
                  type="button"
                  onClick={() => void startTxWizard(btn.type)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    fontSize: 10.5,
                    fontWeight: 800,
                    background: btn.bg,
                    border: `1px solid ${btn.color}55`,
                    color: btn.color,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}
                >
                  {btn.label}
                </button>
              ))}
              {QUICK_PROMPTS.map(p => (
                <button
                  key={`bar-${p}`}
                  type="button"
                  onClick={() => handleSend(p)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    fontSize: 10.5,
                    fontWeight: 600,
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}
                >
                  {p}
                </button>
              ))}
            </div>
          )}

          {/* Input Footer */}
          <form
            onSubmit={e => {
              e.preventDefault();
              handleSend();
            }}
            style={{
              padding: '10px 12px',
              borderTop: '1px solid var(--border-color)',
              background: 'var(--bg-card)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexShrink: 0
            }}
          >
            <input
              ref={inputRef}
              type="text"
              placeholder={
                listening
                  ? (voiceLang === 'ta-IN' ? 'Listening in Tamil...' : 'Listening in English...')
                  : (voiceLang === 'ta-IN' ? 'Message or speak in Tamil...' : 'Message or speak in English...')
              }
              value={input}
              onChange={e => {
                const v = e.target.value;
                setInput(v);
                if (!listening) {
                  voiceBaseInputRef.current = v.trim();
                  if (!v.trim()) usedVoiceForDraftRef.current = false;
                }
              }}
              disabled={busy}
              style={{
                flex: 1,
                minWidth: 0,
                padding: '9px 12px',
                borderRadius: 999,
                border: listening ? '1.5px solid #EF4444' : '1px solid var(--border-color)',
                background: 'var(--bg-secondary)',
                color: 'var(--text-primary)',
                fontSize: 12.5,
                outline: 'none'
              }}
            />
            <button
              type="button"
              onClick={toggleVoiceInput}
              disabled={busy}
              title={listening ? 'Stop mic (press Send when ready)' : 'Start voice input (press Send manually)'}
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                border: 'none',
                background: listening
                  ? '#EF4444'
                  : 'rgba(99, 102, 241, 0.16)',
                color: listening ? '#FFFFFF' : '#6366F1',
                cursor: busy ? 'not-allowed' : 'pointer',
                boxShadow: listening ? '0 0 0 4px rgba(239, 68, 68, 0.25)' : 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                transition: 'all 0.15s ease'
              }}
            >
              {listening ? <MicOff size={15} /> : <Mic size={16} />}
            </button>
            {busy || speaking ? (
              <button
                type="button"
                onClick={stopAiResponse}
                title="Stop AI"
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: '50%',
                  border: 'none',
                  background: '#EF4444',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  boxShadow: '0 0 0 3px rgba(239, 68, 68, 0.22)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}
              >
                <Square size={14} fill="currentColor" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                title="Send"
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: '50%',
                  border: 'none',
                  background: !input.trim()
                    ? 'var(--bg-secondary)'
                    : 'linear-gradient(135deg, #4F46E5 0%, #7C3AED 100%)',
                  color: !input.trim() ? 'var(--text-muted)' : '#FFFFFF',
                  cursor: !input.trim() ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}
              >
                <Send size={15} />
              </button>
            )}
          </form>
        </div>
      )}

      {/* Peeking 3D Robot Mascot when closed / Close button when open (Always moves together with chat panel) */}
      {open ? (
        <button
          type="button"
          onPointerDown={e => startUnifiedDrag(e, true)}
          onPointerMove={moveUnifiedDrag}
          onPointerUp={endUnifiedDrag}
          onPointerCancel={endUnifiedDrag}
          title="Close or drag FinTrack AI"
          aria-label="Close FinTrack AI chat"
          style={{
            width: 52,
            height: 52,
            borderRadius: '50%',
            border: '2px solid rgba(255, 255, 255, 0.25)',
            background: 'linear-gradient(135deg, #4F46E5 0%, #7C3AED 100%)',
            color: '#FFFFFF',
            boxShadow: '0 10px 28px rgba(79, 70, 229, 0.45)',
            cursor: isDragging ? 'grabbing' : 'grab',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            touchAction: 'none',
            transition: 'transform 0.18s ease, box-shadow 0.18s ease'
          }}
          onMouseEnter={e => { e.currentTarget.style.transform = 'scale(1.07)'; }}
          onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)'; }}
        >
          <X size={23} />
        </button>
      ) : (
        <button
          type="button"
          className={
            robotZone === 'left'
              ? 'ft-ai-peek-left'
              : robotZone === 'center'
                ? 'ft-ai-center-stand'
                : 'ft-ai-peek-right'
          }
          onPointerDown={e => startUnifiedDrag(e, true)}
          onPointerMove={moveUnifiedDrag}
          onPointerUp={endUnifiedDrag}
          onPointerCancel={endUnifiedDrag}
          aria-label="Open FinTrack AI chat"
          style={{
            width: 82,
            height: 82,
            padding: 0,
            border: 'none',
            background: 'transparent',
            cursor: isDragging ? 'grabbing' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            touchAction: 'none',
            filter: 'drop-shadow(0 8px 16px rgba(15, 23, 42, 0.32))'
          }}
        >
          <img
            src={robotZone === 'center' ? '/fintrack-ai-mascot-center.png' : '/fintrack-ai-mascot.png'}
            alt="FinTrack AI"
            draggable={false}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              pointerEvents: 'none',
              userSelect: 'none'
            }}
          />
        </button>
      )}
    </div>
  );
};
