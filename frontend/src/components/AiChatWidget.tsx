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
  'This month spending?',
  'My active loans?',
  'Spent 250 on lunch via UPI'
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
  }, [messages, busy, open]);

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

    txs.forEach(t => {
      const d = String(t.date || '').slice(0, 10);
      const [y, m] = d.split('-').map(Number);
      const amt = Number(t.amount) || 0;
      if (y === curYear && m === curMonth) {
        if (t.type === 'income') monthIncome += amt;
        else if (t.type === 'savings') monthSavings += amt;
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

    const cards = cardService.getCards(user?.email).map(c => ({
      id: c.id,
      name: c.name,
      bank: c.bank,
      limit: c.limit,
      dueDay: c.dueDay,
      billingDay: c.billingDay,
      last4: c.last4
    }));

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
    const cashInHand = Math.round((Number(bankAccountService.getCashBalance(user?.email)?.balance) || 0) * 100) / 100;
    const totalBankBalance = Math.round(bankAccounts.reduce((s, a) => s + a.balance, 0) * 100) / 100;

    return {
      today,
      liquidFunds: {
        totalBankBalance,
        cashInHand,
        totalLiquidFunds: Math.round((totalBankBalance + cashInHand) * 100) / 100,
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

    const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

    if (action.type === 'add_expected_budget') {
      const items = Array.isArray(action.items) ? action.items : [action];
      const validItems = items.filter((it: any) => (Number(it?.amount) || 0) > 0);
      if (validItems.length === 0) return undefined;

      const year = Number(action.year) || new Date().getFullYear();

      // Load categories & subcategories from backend to resolve exact sub:<id> keys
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

      // Ensure existing server budgets for that year are hydrated first so we don't overwrite them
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
        const cleanKey = matchedSub?.id
          ? `sub:${matchedSub.id}`
          : `${txType}:${resolvedCatName}:${resolvedSubName}`;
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
        const res = await api.get('/transactions');
        if (res.data?.success && Array.isArray(res.data.data)) existingTxs = res.data.data;
      } catch {}
      const match = existingTxs.find(t => String(t.id) === String(targetId));
      if (!match) return 'Matching transaction not found.';

      const updatedPayload = {
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(action.date || '')) ? String(action.date) : String(match.date || '').slice(0, 10),
        type: action.txType || match.type || 'expense',
        category: action.category ? String(action.category).trim() : match.category,
        subcategory: action.subcategory ? String(action.subcategory).trim() : match.subcategory,
        amount: Number(action.amount) > 0 ? Math.round(Number(action.amount) * 100) / 100 : Number(match.amount),
        paymentMode: action.paymentMode ? String(action.paymentMode).toLowerCase() : match.paymentMode,
        card: action.card !== undefined ? action.card : (match.card || null),
        description: action.description !== undefined && action.description !== null ? String(action.description).trim() : (match.description || '')
      };

      bankAccountService.applyTransactionImpact(match, true, user?.email);
      cardService.applyTransactionImpact(match, true, user?.email);
      await api.put(`/transactions/${encodeURIComponent(String(targetId))}`, updatedPayload);
      bankAccountService.applyTransactionImpact(updatedPayload, false, user?.email);
      cardService.applyTransactionImpact(updatedPayload, false, user?.email);
      window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
      return `Updated: ${updatedPayload.description || updatedPayload.subcategory} (${currencyService.format(updatedPayload.amount)})`;
    }

    if (action.type === 'delete_transactions') {
      const ids: (number | string)[] = Array.isArray(action.ids) ? action.ids : [];
      if (ids.length === 0) return 'No matching transaction IDs provided.';

      let existingTxs: any[] = [];
      try {
        const res = await api.get('/transactions');
        if (res.data?.success && Array.isArray(res.data.data)) existingTxs = res.data.data;
      } catch {}

      let deletedCount = 0;
      for (const rawId of ids) {
        const match = existingTxs.find(t => String(t.id) === String(rawId));
        try {
          await api.delete(`/transactions/${encodeURIComponent(String(rawId))}`);
          if (match) {
            bankAccountService.applyTransactionImpact(match, true, user?.email);
            cardService.applyTransactionImpact(match, true, user?.email);
          }
          deletedCount++;
        } catch (delErr) {
          console.debug('Failed to delete transaction:', rawId, delErr);
        }
      }
      if (deletedCount > 0) {
        window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
        return `Deleted ${deletedCount} transaction${deletedCount > 1 ? 's' : ''}`;
      }
      return 'Could not delete those transactions.';
    }

    if (action.type === 'pay_loan_emi') {
      const allLoans = loanService.getLoans(user?.email);
      const loan =
        allLoans.find(l => l.id === action.loanId) ||
        allLoans.find(l => action.loanName && norm(l.name) === norm(String(action.loanName)));
      if (!loan) return 'Matching loan not found.';

      const metrics = calculateLoanEMIs(loan);
      const schedule = generateEmiSchedule(loan, metrics);
      const next = schedule.find(s => s.status !== 'paid');
      const amount = Number(action.amount) > 0 ? Number(action.amount) : (next?.emiAmount || metrics.emi);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(action.date || '')) ? String(action.date) : getTodayLocalIso();
      const rawPm = String(action.paymentMode || 'upi').toLowerCase();
      const paymentMode = rawPm === 'credit' || rawPm === 'credit_card' ? 'upi' : rawPm;

      // Resolve "Loan & Emi" category (case-insensitive) and lender subcategory
      const expenseCats = categoryService.getCachedCategoriesByType(user?.email)?.expense || {};
      let resolvedCategory = Object.keys(expenseCats).find(k => {
        const nk = norm(k);
        return nk === 'loan & emi' || nk === 'loan and emi' || nk === 'loans & emis' || nk === 'loans & emi' || nk === 'loan & emis';
      });
      if (!resolvedCategory) {
        resolvedCategory = 'Loan & Emi';
        try {
          await categoryService.addCategory(resolvedCategory, 'expense', user?.email);
        } catch {}
      }

      const lenderName = (loan.lender || loan.name || 'Loan EMI').trim();
      const existingSubs = expenseCats[resolvedCategory] || [];
      let resolvedSubcategory = existingSubs.find(s => norm(s) === norm(lenderName));
      if (!resolvedSubcategory) {
        resolvedSubcategory = lenderName;
        try {
          await categoryService.addSubcategory(undefined, resolvedCategory, resolvedSubcategory, 'expense', user?.email);
        } catch {}
      }

      const payload = {
        date,
        type: 'expense',
        category: resolvedCategory,
        subcategory: resolvedSubcategory,
        amount: Math.round(amount * 100) / 100,
        paymentMode,
        description: `EMI payment for ${loan.name} (${loan.lender})`
      };

      const res = await api.post('/transactions', payload);
      if (res.data?.success) {
        bankAccountService.applyTransactionImpact(payload, false, user?.email);
        loanService.markNextEmiPaid(loan.id, user?.email);
        window.dispatchEvent(new CustomEvent('fintrack-transactions-changed'));
        return `EMI Paid: ${loan.name} • ${currencyService.format(payload.amount)} (${resolvedCategory} → ${resolvedSubcategory})`;
      }
    }

    return undefined;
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
                {voiceLang === 'en-IN' ? 'EN' : 'தமிழ்'}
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
                  Ask or Record in Tamil / English
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 14, lineHeight: 1.45 }}>
                  “Innaiku lunch ku 250 spend pannen”, “KreditBee EMI paid”, or “This month spending?”
                </div>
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
