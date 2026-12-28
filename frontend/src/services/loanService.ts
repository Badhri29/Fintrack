/// <reference types="vite/client" />
import api from './api';
import { getUserStorageKey } from './storageHelper';
import * as pdfjsLib from 'pdfjs-dist';
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&inline';

let workerInitialized = false;
function ensurePdfWorker() {
  if (workerInitialized) return;
  workerInitialized = true;
  try {
    pdfjsLib.GlobalWorkerOptions.workerPort = new PdfWorker();
  } catch {
    // Fallback: let pdfjs-dist handle main-thread if Worker construction is restricted
  }
}

export interface PdfLoanAnalysis {
  needsPassword?: boolean;
  error?: string;
  loanName?: string;
  loanNumber?: string;
  principal?: number;
  emiAmount?: number;
  tenureMonths?: number;
  startDate?: string;
  endDate?: string;
  dueDay?: number;
  rows: { index: number; emi: number; principal: number; interest: number }[];
  rawText?: string;
}

export interface LoanModel {
  id: string;
  name: string; // Loan/Account Name
  loanNumber?: string; // Loan / Account Number
  lender: string; // Lender / Bank Name
  principal: number; // Loan Amount
  emiAmount: number; // EMI Amount
  remainingAmount: number; // Remaining Amount
  startDate: string; // Start date
  endDate: string; // End date
  includeInNetWorth?: boolean; // Calculate to net worth or not (default: true)
  type?: 'Home Loan' | 'Auto Loan' | 'Personal Loan' | 'Education Loan' | 'Consumer Durable' | 'Credit Card EMI' | 'Other';
  interestRate?: number; // Optional Annual %
  tenureMonths?: number;
  paidMonths?: number;
  paidScheduleIndices?: number[]; // Specific month indices (1, 2, ...) marked paid to bank
  dueDay?: number; // Monthly EMI Due Day (1-31, default: 5)
  description?: string; // Description / Purpose
  status?: 'active' | 'closed'; // Active or Closed status
  repaymentSource?: 'bank' | 'credit_card'; // Payment method: direct bank debit or through credit card
  linkedCardId?: string; // ID of the Credit Card that bills this EMI
  linkedCardName?: string; // Display name of the Credit Card
  creditCardLoanType?: 'instant' | 'transaction_emi'; // 'instant' does not block card limit; 'transaction_emi' blocks unbilled principal & restores principal on repayment
  amortizationBreakdown?: { index: number; emi: number; principal: number; interest: number }[];
  pdfScheduleFileName?: string;
  gstPercent?: number; // GST % applied on interest (e.g., 18% for Credit Card EMIs)

  // Proxy / Third-Party Loan Fields (Loan taken on behalf of someone else)
  isForSomeoneElse?: boolean;
  borrowerName?: string;
  borrowerPhone?: string;
  borrowerNotes?: string;
  receivedScheduleIndices?: number[]; // Specific month indices where EMI was received from the borrower
  partialReceivedMap?: Record<number, number>; // Map of month index -> partial amount received from borrower
}

export interface MonthEmiScheduleItem {
  index: number;
  monthStr: string;
  monthName: string;
  year: number;
  month?: number;
  dateStr: string;
  emiAmount: number;
  principalAmount?: number;
  interestAmount?: number;
  gstAmount?: number;
  totalInstallment?: number;
  remainingPrincipalBefore?: number;
  foreclosureAmount?: number;
  status: 'paid' | 'pending' | 'upcoming';
  isCurrentMonth: boolean;
  isNextMonth: boolean;

  // Third-party receipt status
  isReceived?: boolean;
  isPartialReceived?: boolean;
  receivedAmount?: number;
  receivedStatus?: 'received' | 'partial' | 'pending' | 'upcoming';
}

export const calculateEMI = (principal: number, annualRate: number, tenureMonths: number): number => {
  if (principal <= 0 || tenureMonths <= 0) return 0;
  if (annualRate <= 0) return Math.round(principal / tenureMonths);
  const r = annualRate / 12 / 100;
  const emi = (principal * r * Math.pow(1 + r, tenureMonths)) / (Math.pow(1 + r, tenureMonths) - 1);
  return Math.round(emi);
};

export const calculateLoanTenureMonths = (startDateStr: string, endDateStr: string, fallbackTenure?: number): number => {
  if (startDateStr && endDateStr) {
    const s = new Date(startDateStr);
    const e = new Date(endDateStr);
    if (!isNaN(s.getTime()) && !isNaN(e.getTime())) {
      const diff = (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth());
      if (diff > 0) return diff;
    }
  }
  return fallbackTenure && fallbackTenure > 0 ? fallbackTenure : 12;
};

export const calculateLoanInterestAmount = (principal: number, emi: number, tenureMonths: number): number => {
  if (principal <= 0 || emi <= 0 || tenureMonths <= 0) return 0;
  const totalPayable = emi * tenureMonths;
  return Math.max(0, Math.round(totalPayable - principal));
};

export const buildReducingBalanceBreakdown = (
  principal: number,
  annualRate: number,
  tenureMonths: number,
  baseEmi?: number
): { index: number; emi: number; principal: number; interest: number }[] => {
  const P = Math.max(0, Number(principal) || 0);
  const n = Math.max(0, Math.round(Number(tenureMonths) || 0));
  if (P <= 0 || n <= 0) return [];

  const monthlyRate = Math.max(0, Number(annualRate) || 0) / 12 / 100;
  let exactEmi = 0;
  if (monthlyRate > 0) {
    exactEmi = (P * monthlyRate * Math.pow(1 + monthlyRate, n)) / (Math.pow(1 + monthlyRate, n) - 1);
  } else {
    exactEmi = P / n;
  }
  const emiVal = (typeof baseEmi === 'number' && !isNaN(baseEmi) && baseEmi > 0) ? baseEmi : exactEmi;

  const rows: { index: number; emi: number; principal: number; interest: number }[] = [];
  let remBalance = P;
  for (let i = 1; i <= n; i++) {
    const intr = monthlyRate > 0 ? Math.round(remBalance * monthlyRate * 100) / 100 : 0;
    const isLast = i === n;
    const prin = isLast
      ? Math.round(remBalance * 100) / 100
      : Math.round(Math.max(0, Math.min(remBalance, emiVal - intr)) * 100) / 100;
    remBalance = Math.max(0, Math.round((remBalance - prin) * 100) / 100);
    rows.push({
      index: i,
      emi: Math.round((prin + intr) * 100) / 100,
      principal: prin,
      interest: intr
    });
  }
  return rows;
};

export const calculateLoanEMIs = (loan: LoanModel) => {
  const rawTenure = calculateLoanTenureMonths(loan.startDate, loan.endDate, loan.tenureMonths);
  const breakdownLen = Array.isArray(loan.amortizationBreakdown) ? loan.amortizationBreakdown.length : 0;
  const tenureMonths = breakdownLen > 1 ? Math.max(rawTenure, breakdownLen) : rawTenure;
  const baseEmi = typeof loan.emiAmount === 'number' && !isNaN(loan.emiAmount) && loan.emiAmount > 0
    ? loan.emiAmount
    : calculateEMI(loan.principal, loan.interestRate || 0, tenureMonths);

  const totalEmis = tenureMonths;
  let completedEmis = 0;
  if (Array.isArray(loan.paidScheduleIndices)) {
    completedEmis = loan.paidScheduleIndices.length;
  } else if (loan.paidMonths !== undefined && loan.paidMonths !== null) {
    completedEmis = loan.paidMonths;
  } else if (baseEmi > 0 && typeof loan.remainingAmount === 'number') {
    completedEmis = Math.min(totalEmis, Math.max(0, Math.round((loan.principal - loan.remainingAmount) / baseEmi)));
  }

  const isClosed = loan.status === 'closed' || (typeof loan.remainingAmount === 'number' && loan.remainingAmount <= 0) || (totalEmis > 0 && completedEmis >= totalEmis);

  if (isClosed) {
    completedEmis = totalEmis;
  }

  const remainingEmis = Math.max(0, totalEmis - completedEmis);
  const rawBreakdown = Array.isArray(loan.amortizationBreakdown) ? loan.amortizationBreakdown : [];
  const rawBreakdownPrinSum = rawBreakdown.reduce((s, r) => s + (Number(r.principal) || 0), 0);
  const isRawBreakdownSane = rawBreakdown.length > 0 && (
    (Number(loan.principal) || 0) <= 0 || rawBreakdownPrinSum <= (Number(loan.principal) || 0) * 1.15
  );
  const effectiveBreakdown = isRawBreakdownSane
    ? rawBreakdown
    : ((Number(loan.interestRate) || 0) > 0 && totalEmis > 0 && (Number(loan.principal) || 0) > 0
      ? buildReducingBalanceBreakdown(loan.principal, Number(loan.interestRate) || 0, totalEmis, baseEmi)
      : []);
  const breakdownInterestSum = effectiveBreakdown.length > 0
    ? Math.round(effectiveBreakdown.reduce((s, r) => s + (Number(r.interest) || 0), 0))
    : 0;
  const totalInterest = breakdownInterestSum > 0
    ? breakdownInterestSum
    : calculateLoanInterestAmount(loan.principal, baseEmi, totalEmis);
  const gstPercent = loan.repaymentSource === 'credit_card' && typeof loan.gstPercent === 'number' && !isNaN(loan.gstPercent)
    ? Math.max(0, loan.gstPercent)
    : 0;
  const totalGst = Math.round(totalInterest * (gstPercent / 100));
  const avgMonthlyGst = totalEmis > 0 ? Math.round(totalGst / totalEmis) : 0;

  // Match top EMI display to the current month's actual EMI (including that month's GST)
  let emi = baseEmi + avgMonthlyGst;
  if (effectiveBreakdown.length > 0 && loan.startDate) {
    const sd = new Date(loan.startDate);
    if (!isNaN(sd.getTime())) {
      const now = new Date();
      const curIdx = (now.getFullYear() - sd.getFullYear()) * 12 + (now.getMonth() - sd.getMonth()) + 1;
      const targetRow = effectiveBreakdown.find(r => r.index === curIdx)
        || effectiveBreakdown.find(r => !Array.isArray(loan.paidScheduleIndices) || !loan.paidScheduleIndices.includes(r.index))
        || effectiveBreakdown[0];
      if (targetRow) {
        const rawRowEmi = Number(targetRow.emi) || 0;
        const safeRowEmi = (rawRowEmi > 0 && (baseEmi <= 0 || rawRowEmi <= baseEmi * 2.5))
          ? rawRowEmi
          : baseEmi;
        const rowGst = Math.round((Number(targetRow.interest) || 0) * (gstPercent / 100));
        emi = safeRowEmi + rowGst;
      }
    }
  }
  const totalPayable = loan.principal + totalInterest + totalGst;

  let completedPrincipal = 0;
  let completedInterest = 0;
  let completedGst = 0;
  const paidIndicesSet = Array.isArray(loan.paidScheduleIndices) && loan.paidScheduleIndices.length > 0
    ? new Set(loan.paidScheduleIndices)
    : new Set(Array.from({ length: completedEmis }, (_, idx) => idx + 1));

  if (effectiveBreakdown.length > 0) {
    effectiveBreakdown.forEach(r => {
      if (paidIndicesSet.has(r.index)) {
        const pVal = Number(r.principal) || 0;
        const iVal = Number(r.interest) || 0;
        completedPrincipal += pVal;
        completedInterest += iVal;
        completedGst += Math.round(iVal * (gstPercent / 100));
      }
    });
    completedPrincipal = Math.min(loan.principal, Math.round(completedPrincipal));
    completedInterest = Math.min(totalInterest, Math.round(completedInterest));
    completedGst = Math.min(totalGst, Math.round(completedGst));
  } else if (totalEmis > 0 && completedEmis > 0) {
    completedPrincipal = Math.min(loan.principal, Math.round((completedEmis / totalEmis) * loan.principal));
    completedInterest = Math.min(totalInterest, Math.round((completedEmis / totalEmis) * totalInterest));
    completedGst = Math.min(totalGst, Math.round(completedInterest * (gstPercent / 100)));
  }

  const outstandingPrincipal = Math.max(0, Math.round(loan.principal - completedPrincipal));
  const outstandingInterest = Math.max(0, Math.round(totalInterest - completedInterest));
  const outstandingGst = Math.max(0, Math.round(totalGst - completedGst));
  const remaining = isClosed
    ? 0
    : Math.max(0, outstandingPrincipal + outstandingInterest + outstandingGst);
  const paidPrincipal = completedPrincipal > 0 ? completedPrincipal : Math.max(0, loan.principal - remaining);
  const paidPct = totalEmis > 0 && completedEmis > 0
    ? Math.min(100, Math.max(0, Math.round((completedEmis / totalEmis) * 100)))
    : (loan.principal > 0 ? Math.min(100, Math.max(0, Math.round((paidPrincipal / loan.principal) * 100))) : 100);

  // Third-party / Proxy loan metrics
  const receivedEmisCount = Array.isArray(loan.receivedScheduleIndices) ? loan.receivedScheduleIndices.length : 0;
  const totalReceivedAmount = receivedEmisCount * emi;
  // What user paid to the bank that borrower hasn't reimbursed yet:
  const pendingFromBorrower = Math.max(0, (completedEmis - receivedEmisCount) * emi);
  // Total principal not yet received from borrower across the whole loan:
  const totalUnreceivedAmount = Math.max(0, loan.principal - totalReceivedAmount);

  return {
    tenureMonths,
    baseEmi,
    emi,
    remaining,
    totalEmis,
    completedEmis,
    remainingEmis,
    totalInterest,
    totalPayable,
    paidPrincipal,
    completedPrincipal,
    outstandingPrincipal,
    completedInterest,
    outstandingInterest,
    gstPercent,
    totalGst,
    completedGst,
    outstandingGst,
    paidPct,
    isClosed,
    isForSomeoneElse: Boolean(loan.isForSomeoneElse),
    borrowerName: loan.borrowerName || 'Borrower',
    receivedEmisCount,
    totalReceivedAmount,
    pendingFromBorrower,
    totalUnreceivedAmount
  };
};

export const generateEmiSchedule = (loan: LoanModel, emiMetrics: ReturnType<typeof calculateLoanEMIs>): MonthEmiScheduleItem[] => {
  const schedule: MonthEmiScheduleItem[] = [];
  const sDate = loan.startDate ? new Date(loan.startDate) : new Date();
  const totalMonths = Math.max(1, emiMetrics.totalEmis);
  const dueDay = loan.dueDay || 5;

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();

  // Precompute month-by-month principal & interest breakdown (from uploaded PDF or standard amortization)
  const breakdownMap = new Map<number, { emi: number; principal: number; interest: number }>();
  const rawSchBreakdown = Array.isArray(loan.amortizationBreakdown) ? loan.amortizationBreakdown : [];
  const rawSchPrinSum = rawSchBreakdown.reduce((s, r) => s + (Number(r.principal) || 0), 0);
  const isSchBreakdownSane = rawSchBreakdown.length > 0 && (
    (Number(loan.principal) || 0) <= 0 || rawSchPrinSum <= (Number(loan.principal) || 0) * 1.15
  );
  if (isSchBreakdownSane) {
    rawSchBreakdown.forEach((b) => {
      breakdownMap.set(b.index, b);
    });
  } else {
    let remPrincipal = Math.max(0, Number(loan.principal) || 0);
    const monthlyRate = (Number(loan.interestRate) || 0) / 12 / 100;
    const emiVal = emiMetrics.baseEmi || emiMetrics.emi || 0;
    for (let j = 1; j <= totalMonths; j++) {
      let prin = 0;
      let intr = 0;
      if (monthlyRate > 0 && emiVal > 0) {
        intr = Math.round(remPrincipal * monthlyRate * 100) / 100;
        prin = j === totalMonths
          ? Math.round(remPrincipal * 100) / 100
          : Math.round(Math.max(0, Math.min(remPrincipal, emiVal - intr)) * 100) / 100;
      } else {
        prin = j === totalMonths
          ? Math.round(remPrincipal * 100) / 100
          : Math.round(((Number(loan.principal) || 0) / totalMonths) * 100) / 100;
        intr = Math.round(Math.max(0, emiVal - prin) * 100) / 100;
      }
      remPrincipal = Math.max(0, Math.round((remPrincipal - prin) * 100) / 100);
      breakdownMap.set(j, { emi: Math.round((prin + intr) * 100) / 100, principal: prin, interest: intr });
    }
  }

  let runningPrincipal = Math.max(0, Number(loan.principal) || 0);
  for (let i = 0; i < totalMonths; i++) {
    const itemDate = new Date(sDate.getFullYear(), sDate.getMonth() + i, dueDay);
    const itemYear = itemDate.getFullYear();
    const itemMonth = itemDate.getMonth();
    const index = i + 1;

    const isCurrent = itemYear === currentYear && itemMonth === currentMonth;
    const isPast = (itemYear < currentYear) || (itemYear === currentYear && itemMonth < currentMonth);
    const isNext = (itemYear === currentYear && itemMonth === currentMonth + 1) ||
                   (itemMonth === 0 && itemYear === currentYear + 1 && currentMonth === 11);

    let isMonthPaid = false;
    if (emiMetrics.isClosed) {
      isMonthPaid = true;
    } else if (Array.isArray(loan.paidScheduleIndices) && loan.paidScheduleIndices.length > 0) {
      isMonthPaid = loan.paidScheduleIndices.includes(index);
    } else if (typeof loan.paidMonths === 'number' && loan.paidMonths > 0) {
      isMonthPaid = index <= loan.paidMonths;
    } else if (index <= emiMetrics.completedEmis) {
      isMonthPaid = true;
    }

    const monthStr = itemDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    const monthName = itemDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    // Local date string format to avoid UTC timezone off-by-one shifts
    const mm = String(itemMonth + 1).padStart(2, '0');
    const dd = String(dueDay).padStart(2, '0');
    const dateStr = `${itemYear}-${mm}-${dd}`;

    let status: 'paid' | 'pending' | 'upcoming' = 'upcoming';
    if (isMonthPaid) {
      status = 'paid';
    } else if (isCurrent) {
      status = 'pending';
    } else if (isPast) {
      status = 'pending';
    } else {
      status = 'upcoming';
    }

    // Third-party receipt status from the person
    let isMonthReceived = false;
    let partialAmt = 0;
    if (loan.isForSomeoneElse) {
      if (Array.isArray(loan.receivedScheduleIndices)) {
        isMonthReceived = loan.receivedScheduleIndices.includes(index);
      }
      if (!isMonthReceived && loan.partialReceivedMap && loan.partialReceivedMap[index] != null) {
        partialAmt = Math.max(0, Number(loan.partialReceivedMap[index]) || 0);
      }
    }
    const isPartialReceived = !isMonthReceived && partialAmt > 0;

    let receivedStatus: 'received' | 'partial' | 'pending' | 'upcoming' = 'upcoming';
    if (isMonthReceived) {
      receivedStatus = 'received';
    } else if (isPartialReceived) {
      receivedStatus = 'partial';
    } else if (isCurrent || isPast) {
      receivedStatus = 'pending';
    } else {
      receivedStatus = 'upcoming';
    }

    const split = breakdownMap.get(index);
    const rowBaseEmi = split ? split.emi : (emiMetrics.baseEmi ?? emiMetrics.emi);
    const rowPrincipal = split?.principal ?? rowBaseEmi;
    const rowInterest = split?.interest ?? 0;
    const rowGst = Math.round(rowInterest * ((emiMetrics.gstPercent || 0) / 100) * 100) / 100;
    const rowTotalEmi = Math.round((rowBaseEmi + rowGst) * 100) / 100;
    const remPrincipalBefore = Math.max(0, Math.round(runningPrincipal * 100) / 100);
    const foreclosureAmt = Math.round(remPrincipalBefore * 1.03 * 100) / 100;
    runningPrincipal = Math.max(0, Math.round((runningPrincipal - rowPrincipal) * 100) / 100);

    schedule.push({
      index,
      monthStr,
      monthName,
      year: itemYear,
      month: itemMonth,
      dateStr,
      emiAmount: rowTotalEmi,
      principalAmount: rowPrincipal,
      interestAmount: rowInterest,
      gstAmount: rowGst,
      totalInstallment: rowTotalEmi,
      remainingPrincipalBefore: remPrincipalBefore,
      foreclosureAmount: foreclosureAmt,
      status,
      isCurrentMonth: isCurrent,
      isNextMonth: isNext,
      isReceived: isMonthReceived,
      isPartialReceived,
      receivedAmount: isMonthReceived ? rowTotalEmi : partialAmt,
      receivedStatus
    });
  }

  return schedule;
};

export const DEFAULT_LOANS: LoanModel[] = [
  {
    id: 'loan-1',
    name: 'HDFC Home Loan',
    loanNumber: 'HL-74928103',
    lender: 'HDFC Bank',
    principal: 3500000,
    emiAmount: 30375,
    remainingAmount: 2650000,
    startDate: '2021-08-01',
    endDate: '2041-08-01',
    includeInNetWorth: true,
    type: 'Home Loan',
    interestRate: 8.5,
    tenureMonths: 240,
    paidMonths: 58,
    dueDay: 5,
    description: 'Residential property mortgage for Palm Heights Apartment',
    status: 'active',
    repaymentSource: 'bank'
  },
  {
    id: 'loan-2',
    name: 'SBI Car Loan',
    loanNumber: 'AL-55829140',
    lender: 'State Bank of India',
    principal: 800000,
    emiAmount: 16568,
    remainingAmount: 373333,
    startDate: '2023-11-01',
    endDate: '2028-11-01',
    includeInNetWorth: true,
    type: 'Auto Loan',
    interestRate: 8.9,
    tenureMonths: 60,
    paidMonths: 32,
    dueDay: 10,
    description: 'Electric SUV auto financing with 5-year fixed repayment tenure',
    status: 'active',
    repaymentSource: 'bank'
  },
  {
    id: 'loan-3',
    name: 'Apple iPhone 16 Pro EMI',
    loanNumber: 'CD-99238411',
    lender: 'HDFC SmartEMI',
    principal: 119900,
    emiAmount: 19983,
    remainingAmount: 39967,
    startDate: '2024-06-15',
    endDate: '2024-12-15',
    includeInNetWorth: true,
    type: 'Consumer Durable',
    interestRate: 0,
    tenureMonths: 6,
    paidMonths: 4,
    dueDay: 15,
    description: 'No-cost EMI 6-month consumer electronics installment plan',
    status: 'active',
    repaymentSource: 'credit_card',
    linkedCardId: 'card-1',
    linkedCardName: 'HDFC Regalia Gold'
  }
];

const normalizeLoanTitle = (name?: string): string => {
  const trimmed = (name || '').trim();
  if (trimmed.toLowerCase() === 'cc trans convert to emi') {
    return 'CC Transactions convert to EMI';
  }
  return name || '';
};

const isOneCardDeepaLoan = (l: LoanModel): boolean => {
  const n = (l.name || '').trim().toLowerCase();
  const lender = (l.lender || '').trim().toLowerCase();
  const card = (l.linkedCardName || '').trim().toLowerCase();
  const isNameMatch = n.includes('onecard') && n.includes('deepa');
  const isCardMatch = lender.includes('federal') || card.includes('one card') || card.includes('onecard');
  const isPrincipalMatch = Math.abs((Number(l.principal) || 0) - 16646.94) < 5;
  return isNameMatch && isCardMatch && isPrincipalMatch;
};

const buildOneCardDeepaExactBreakdown = (): { index: number; emi: number; principal: number; interest: number }[] => {
  const rows = buildReducingBalanceBreakdown(16646.94, 18, 24, 831.08);
  return rows.map(r => {
    if (r.index === 6) {
      return { index: 6, emi: 831.14, principal: 626.37, interest: 204.77 };
    }
    if (r.index === 7) {
      return { index: 7, emi: 831.08, principal: 635.70, interest: 195.38 };
    }
    return r;
  });
};

const KREDITBEE_KB260428RJFDB_ROWS: [number, number, number, number][] = [
  [1, 12817, 8609, 4208],
  [2, 11765, 8790, 2975],
  [3, 11765, 8975, 2790],
  [4, 11765, 9164, 2601],
  [5, 11765, 9357, 2408],
  [6, 11765, 9553, 2212],
  [7, 11765, 9754, 2011],
  [8, 11765, 9960, 1805],
  [9, 11765, 10169, 1596],
  [10, 11765, 10383, 1382],
  [11, 11765, 10602, 1163],
  [12, 11765, 10825, 940],
  [13, 11765, 11053, 712],
  [14, 11765, 11285, 480],
  [15, 11763, 11521, 242]
];

const getKreditBeeSplitShare = (l: LoanModel): 'twoThirds' | 'oneThird' | null => {
  const num = (l.loanNumber || '').replace(/\s+/g, '').toUpperCase();
  const lender = (l.lender || '').trim().toLowerCase();
  const desc = (l.description || '').trim().toLowerCase();
  const matchesLoan = num === 'KB260428RJFDB' || lender.includes('kreditbee') || desc.includes('1.5lakh');
  if (!matchesLoan) return null;
  const p = Number(l.principal) || 0;
  if (Math.abs(p - 100000) < 5) return 'twoThirds';
  if (Math.abs(p - 50000) < 5) return 'oneThird';
  return null;
};

const buildKreditBeeSplitBreakdown = (
  share: 'twoThirds' | 'oneThird'
): { index: number; emi: number; principal: number; interest: number }[] => {
  return KREDITBEE_KB260428RJFDB_ROWS.map(([index, _e, p, intr]) => {
    const pTwo = Math.round((p * 2) / 3);
    const iTwo = Math.round((intr * 2) / 3);
    if (share === 'twoThirds') {
      return { index, emi: pTwo + iTwo, principal: pTwo, interest: iTwo };
    }
    const pOne = p - pTwo;
    const iOne = intr - iTwo;
    return { index, emi: pOne + iOne, principal: pOne, interest: iOne };
  });
};

const isKirubaFirstSwypLoan = (l: LoanModel): boolean => {
  const num = (l.loanNumber || '').trim().toUpperCase();
  const n = (l.name || '').trim().toLowerCase();
  const lender = (l.lender || '').trim().toLowerCase();
  const card = (l.linkedCardName || '').trim().toLowerCase();
  return num === 'LN-292816' || (n.includes('kiruba') && (lender.includes('swyp') || card.includes('swyp')));
};

const buildKirubaFirstSwypExactBreakdown = (): { index: number; emi: number; principal: number; interest: number }[] => {
  const rows: { index: number; emi: number; principal: number; interest: number }[] = [];
  for (let i = 1; i <= 36; i++) {
    const principal = i === 36 ? 1659.60 : 1659.44;
    const interest = 699.00;
    const emi = i === 36 ? 2358.60 : 2358.44;
    rows.push({ index: i, emi, principal, interest });
  }
  return rows;
};

const isIdfcLoan183478814 = (l: LoanModel): boolean => {
  const num = (l.loanNumber || '').replace(/\s+/g, '');
  return num === '183478814';
};

const buildIdfcLoan183478814ExactBreakdown = (): { index: number; emi: number; principal: number; interest: number }[] => {
  // Rows 1 & 2 from the PDF both occurred on 04/03/2026 with ₹0 interest (₹8,552 + ₹6,099 = ₹14,651).
  // Combine them into Month #1 (Mar 2026) so Apr 2026 starts with interest (#2) and Dec 2029 is the exact final month (#46).
  const rows: [number, number, number, number][] = [
    [1, 14651, 14651, 0],
    [2, 9436, 5072, 4364], [3, 9436, 5142, 4294], [4, 9436, 5074, 4362], [5, 9436, 5285, 4151], [6, 9436, 5223, 4213],
    [7, 9436, 5299, 4137], [8, 9436, 5506, 3930], [9, 9436, 5455, 3981], [10, 9436, 5659, 3777],
    [11, 9436, 5615, 3821], [12, 9436, 5696, 3740], [13, 9436, 6132, 3304], [14, 9436, 5867, 3569], [15, 9436, 6064, 3372],
    [16, 9436, 6039, 3397], [17, 9436, 6233, 3203], [18, 9436, 6216, 3220], [19, 9436, 6306, 3130], [20, 9436, 6495, 2941],
    [21, 9436, 6491, 2945], [22, 9436, 6677, 2759], [23, 9436, 6681, 2755], [24, 9436, 6785, 2651], [25, 9436, 7047, 2389],
    [26, 9436, 6984, 2452], [27, 9436, 7160, 2276], [28, 9436, 7188, 2248], [29, 9436, 7360, 2076], [30, 9436, 7397, 2039],
    [31, 9436, 7504, 1932], [32, 9436, 7670, 1766], [33, 9436, 7722, 1714], [34, 9436, 7885, 1551], [35, 9436, 7947, 1489],
    [36, 9436, 8057, 1379], [37, 9436, 8296, 1140], [38, 9436, 8294, 1142], [39, 9436, 8446, 990], [40, 9436, 8535, 901],
    [41, 9436, 8684, 752], [42, 9436, 8784, 652], [43, 9436, 8911, 525], [44, 9436, 9052, 384], [45, 9436, 9170, 266],
    [46, 9379, 9250, 129]
  ];
  return rows.map(([index, emi, principal, interest]) => ({ index, emi, principal, interest }));
};

const remapIndicesFrom47To46 = (indices?: number[]): number[] => {
  if (!Array.isArray(indices) || indices.length === 0) return [];
  const mapped = new Set<number>();
  indices.forEach(idx => {
    if (idx <= 2) mapped.add(1);
    else mapped.add(idx - 1);
  });
  return Array.from(mapped).sort((a, b) => a - b);
};

const normalizeLoanRecord = (l: LoanModel): { loan: LoanModel; changed: boolean } => {
  let changed = false;
  let next: LoanModel = l;

  const fixedName = normalizeLoanTitle(l.name);
  if (fixedName !== l.name) {
    next = { ...next, name: fixedName };
    changed = true;
  }

  const kbShare = getKreditBeeSplitShare(next);
  if (kbShare) {
    const expectedPrin = kbShare === 'twoThirds' ? 100000 : 50000;
    const expectedInt = kbShare === 'twoThirds' ? 18349 : 9176;
    const expectedEmi = kbShare === 'twoThirds' ? 7843 : 3922;
    const bd = Array.isArray(next.amortizationBreakdown) ? next.amortizationBreakdown : [];
    const bdPrinSum = Math.round(bd.reduce((s, r) => s + (Number(r.principal) || 0), 0));
    const bdIntSum = Math.round(bd.reduce((s, r) => s + (Number(r.interest) || 0), 0));
    const needsFix =
      bd.length !== 15 ||
      bdPrinSum !== expectedPrin ||
      bdIntSum !== expectedInt ||
      next.tenureMonths !== 15 ||
      next.startDate !== '2026-06-08' ||
      next.endDate !== '2027-08-08' ||
      next.dueDay !== 8 ||
      next.interestRate !== 25.25;

    if (needsFix) {
      const exactBd = buildKreditBeeSplitBreakdown(kbShare);
      const paidIndices = Array.isArray(next.paidScheduleIndices) && next.paidScheduleIndices.length > 0
        ? next.paidScheduleIndices
        : [1, 2, 3, 4, 5, 6, 7];
      next = {
        ...next,
        principal: expectedPrin,
        emiAmount: expectedEmi,
        tenureMonths: 15,
        startDate: '2026-06-08',
        endDate: '2027-08-08',
        dueDay: 8,
        interestRate: 25.25,
        paidMonths: paidIndices.length,
        paidScheduleIndices: paidIndices,
        amortizationBreakdown: exactBd
      };
      changed = true;
    }
  }

  if (isKirubaFirstSwypLoan(next)) {
    const bd = Array.isArray(next.amortizationBreakdown) ? next.amortizationBreakdown : [];
    const bdPrinSum = Math.round(bd.reduce((s, r) => s + (Number(r.principal) || 0), 0) * 100) / 100;
    const bdIntSum = Math.round(bd.reduce((s, r) => s + (Number(r.interest) || 0), 0) * 100) / 100;
    const needsFix =
      bd.length !== 36 ||
      Math.abs(bdPrinSum - 59740) > 0.05 ||
      Math.abs(bdIntSum - 25164) > 0.05 ||
      next.tenureMonths !== 36 ||
      next.startDate !== '2026-05-23' ||
      next.endDate !== '2029-04-23' ||
      next.dueDay !== 23 ||
      next.interestRate !== 23.94 ||
      next.gstPercent !== 18 ||
      next.repaymentSource !== 'credit_card' ||
      next.creditCardLoanType !== 'transaction_emi' ||
      Math.abs((Number(next.principal) || 0) - 59740) > 0.01 ||
      Math.abs((Number(next.emiAmount) || 0) - 2358.44) > 0.01;

    if (needsFix) {
      const exactBd = buildKirubaFirstSwypExactBreakdown();
      const paidIndices = Array.isArray(next.paidScheduleIndices) && next.paidScheduleIndices.length > 0
        ? next.paidScheduleIndices
        : [1, 2, 3, 4, 5, 6, 7, 8];
      next = {
        ...next,
        principal: 59740,
        emiAmount: 2358.44,
        tenureMonths: 36,
        startDate: '2026-05-23',
        endDate: '2029-04-23',
        dueDay: 23,
        interestRate: 23.94,
        gstPercent: 18,
        repaymentSource: 'credit_card',
        creditCardLoanType: 'transaction_emi',
        paidMonths: paidIndices.length,
        paidScheduleIndices: paidIndices,
        amortizationBreakdown: exactBd
      };
      changed = true;
    }
  }

  if (isIdfcLoan183478814(next)) {
    const bd = Array.isArray(next.amortizationBreakdown) ? next.amortizationBreakdown : [];
    const was47Rows = bd.length === 47 || next.tenureMonths === 47;
    const bdPrinSum = Math.round(bd.reduce((s, r) => s + (Number(r.principal) || 0), 0));
    const bdIntSum = Math.round(bd.reduce((s, r) => s + (Number(r.interest) || 0), 0));
    const bdEmiSum = Math.round(bd.reduce((s, r) => s + (Number(r.emi) || 0), 0));
    const needsFix =
      bd.length !== 46 ||
      bdPrinSum !== 327006 ||
      bdIntSum !== 112208 ||
      bdEmiSum !== 439214 ||
      next.tenureMonths !== 46 ||
      next.startDate !== '2026-03-04' ||
      next.endDate !== '2029-12-03' ||
      next.dueDay !== 3 ||
      next.interestRate !== 17 ||
      next.lender !== 'IDFC FIRST Bank' ||
      Math.abs((Number(next.principal) || 0) - 327006) > 0.01 ||
      Math.abs((Number(next.emiAmount) || 0) - 9436) > 0.01;

    if (needsFix) {
      const exactBd = buildIdfcLoan183478814ExactBreakdown();
      const paidIndices = was47Rows
        ? remapIndicesFrom47To46(next.paidScheduleIndices)
        : (Array.isArray(next.paidScheduleIndices) && next.paidScheduleIndices.length >= 10
          ? next.paidScheduleIndices
          : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      const receivedIndices = was47Rows
        ? remapIndicesFrom47To46(next.receivedScheduleIndices)
        : (next.receivedScheduleIndices || []);
      next = {
        ...next,
        lender: 'IDFC FIRST Bank',
        principal: 327006,
        emiAmount: 9436,
        remainingAmount: 339639,
        tenureMonths: 46,
        startDate: '2026-03-04',
        endDate: '2029-12-03',
        dueDay: 3,
        interestRate: 17,
        paidMonths: paidIndices.length,
        paidScheduleIndices: paidIndices,
        receivedScheduleIndices: receivedIndices,
        amortizationBreakdown: exactBd,
        pdfScheduleFileName: next.pdfScheduleFileName || 'Repayment Schedule_202222426.pdf'
      };
      changed = true;
    }
  }

  if (isOneCardDeepaLoan(next)) {
    const bd = Array.isArray(next.amortizationBreakdown) ? next.amortizationBreakdown : [];
    const row7 = bd.find(r => r.index === 7);
    const needsFix =
      bd.length !== 24 ||
      next.tenureMonths !== 24 ||
      next.interestRate !== 18 ||
      next.gstPercent !== 18 ||
      next.dueDay !== 21 ||
      next.creditCardLoanType !== 'transaction_emi' ||
      next.repaymentSource !== 'credit_card' ||
      Math.abs((Number(next.principal) || 0) - 16646.94) > 0.01 ||
      Math.abs((Number(next.emiAmount) || 0) - 831.08) > 0.01 ||
      !row7 ||
      Math.abs((Number(row7.principal) || 0) - 635.70) > 0.01 ||
      Math.abs((Number(row7.interest) || 0) - 195.38) > 0.01;

    if (needsFix) {
      const exactBd = buildOneCardDeepaExactBreakdown();
      const paidIndices = Array.isArray(next.paidScheduleIndices) && next.paidScheduleIndices.length > 0
        ? next.paidScheduleIndices
        : [1, 2, 3, 4, 5, 6, 7];
      next = {
        ...next,
        principal: 16646.94,
        emiAmount: 831.08,
        tenureMonths: 24,
        startDate: '2026-06-21',
        endDate: '2028-05-21',
        dueDay: 21,
        interestRate: 18,
        gstPercent: 18,
        repaymentSource: 'credit_card',
        creditCardLoanType: 'transaction_emi',
        paidScheduleIndices: paidIndices,
        amortizationBreakdown: exactBd
      };
      changed = true;
    }
  }

  return { loan: next, changed };
};

const CLEAN_SEED_EMAIL = 'badhrinarayanan79@gmail.com';
const CLEAN_SEED_ID_PREFIX = 'seed-v1-';
const CHIT_FUND_SEED_ID = `${CLEAN_SEED_ID_PREFIX}chit-fund`;

const buildChitFundExactBreakdown = (): { index: number; emi: number; principal: number; interest: number }[] => {
  const rows: { index: number; emi: number; principal: number; interest: number }[] = [];
  // Indices 1..5: May 2025 - Sep 2025 (Interest-only ₹3,000/month)
  for (let i = 1; i <= 5; i++) {
    rows.push({ index: i, emi: 3000, principal: 0, interest: 3000 });
  }
  // Index 6: Oct 2025 (Short principal payment ₹3,000)
  rows.push({ index: 6, emi: 3000, principal: 3000, interest: 0 });
  // Index 7: Nov 2025 (Catch-up principal payment ₹12,000)
  rows.push({ index: 7, emi: 12000, principal: 12000, interest: 0 });
  // Indices 8..29: Dec 2025 - Sep 2027 (Regular principal ₹7,500/month)
  for (let i = 8; i <= 29; i++) {
    rows.push({ index: i, emi: 7500, principal: 7500, interest: 0 });
  }
  return rows;
};

const buildChitFundLoan = (): LoanModel => ({
  id: CHIT_FUND_SEED_ID,
  name: 'Chit Fund',
  lender: 'Chit Fund',
  principal: 180000,
  emiAmount: 7500,
  remainingAmount: 67500,
  startDate: '2025-05-03',
  endDate: '2027-09-03',
  includeInNetWorth: true,
  type: 'Other',
  interestRate: 0,
  tenureMonths: 29,
  paidMonths: 20,
  paidScheduleIndices: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
  dueDay: 3,
  description: 'May-Sep 2025: ₹3,000/mo interest only (₹15,000 total). Oct 2025: ₹3,000 + Nov 2025: ₹12,000 catch-up. From Dec 2025 to Sep 2027: ₹7,500/mo principal. Total principal: ₹1,80,000.',
  status: 'active',
  repaymentSource: 'bank',
  amortizationBreakdown: buildChitFundExactBreakdown(),
  gstPercent: 0,
  isForSomeoneElse: false,
  receivedScheduleIndices: [],
  partialReceivedMap: {}
});

const buildCleanSeedLoansV1 = (): LoanModel[] => {
  const oneCardBd = buildOneCardDeepaExactBreakdown();
  const idfc46Bd = buildIdfcLoan183478814ExactBreakdown();
  const kirubaBd = buildKirubaFirstSwypExactBreakdown();
  const kbTwoThirdsBd = buildKreditBeeSplitBreakdown('twoThirds');
  const kbOneThirdBd = buildKreditBeeSplitBreakdown('oneThird');

  return [
    {
      id: `${CLEAN_SEED_ID_PREFIX}onecard-deepa`,
      name: 'OneCard (Deepa)',
      lender: 'Federal Bank',
      principal: 16646.94,
      emiAmount: 831.08,
      remainingAmount: 12389.52,
      startDate: '2026-06-21',
      endDate: '2028-05-21',
      includeInNetWorth: false,
      type: 'Credit Card EMI',
      interestRate: 18,
      tenureMonths: 24,
      paidMonths: 7,
      paidScheduleIndices: [1, 2, 3, 4, 5, 6, 7],
      dueDay: 21,
      description: 'I took out a loan to help my sister without informing my brother-in-law.',
      status: 'active',
      repaymentSource: 'credit_card',
      linkedCardName: 'One Card',
      creditCardLoanType: 'transaction_emi',
      amortizationBreakdown: oneCardBd,
      gstPercent: 18,
      isForSomeoneElse: true,
      borrowerName: 'Deepa',
      receivedScheduleIndices: [1, 2, 3, 4, 5, 6],
      partialReceivedMap: {}
    },
    {
      id: `${CLEAN_SEED_ID_PREFIX}idfc-183478814`,
      name: 'Personal Loan (ND)',
      loanNumber: '183478814',
      lender: 'IDFC FIRST Bank',
      principal: 327006,
      emiAmount: 9436,
      remainingAmount: 339639,
      startDate: '2026-03-04',
      endDate: '2029-12-03',
      includeInNetWorth: false,
      type: 'Personal Loan',
      interestRate: 17,
      tenureMonths: 46,
      paidMonths: 10,
      paidScheduleIndices: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      dueDay: 3,
      description: 'IDFC FIRST Bank personal loan (rows #1 & #2 zero-interest part payments combined into Mar 2026).',
      status: 'active',
      repaymentSource: 'bank',
      amortizationBreakdown: idfc46Bd,
      pdfScheduleFileName: 'Repayment Schedule_202222426.pdf',
      gstPercent: 0,
      isForSomeoneElse: true,
      borrowerName: 'Nethaji',
      receivedScheduleIndices: [1, 2, 3, 4, 5, 6, 7, 8, 9],
      partialReceivedMap: {}
    },
    {
      id: `${CLEAN_SEED_ID_PREFIX}idfc-kiruba`,
      name: 'Credit Card Loan(Kiruba)',
      loanNumber: 'LN-292816',
      lender: 'First SWYP (EMI)',
      principal: 59740,
      emiAmount: 2358.44,
      remainingAmount: 69559.44,
      startDate: '2026-05-23',
      endDate: '2029-04-23',
      includeInNetWorth: false,
      type: 'Credit Card EMI',
      interestRate: 23.94,
      tenureMonths: 36,
      paidMonths: 8,
      paidScheduleIndices: [1, 2, 3, 4, 5, 6, 7, 8],
      dueDay: 23,
      description: "I took a loan in my name to settle all of Kiruba's outstanding loans",
      status: 'active',
      repaymentSource: 'credit_card',
      linkedCardName: 'First SWYP',
      creditCardLoanType: 'transaction_emi',
      amortizationBreakdown: kirubaBd,
      gstPercent: 18,
      isForSomeoneElse: true,
      borrowerName: 'Kiruba',
      receivedScheduleIndices: [1, 2, 3, 4, 5, 6, 7, 8],
      partialReceivedMap: {}
    },
    {
      id: `${CLEAN_SEED_ID_PREFIX}kb-nd-1l`,
      name: 'Personal Loan (ND)',
      loanNumber: 'KB260428RJFDB',
      lender: 'KreditBee',
      principal: 100000,
      emiAmount: 7843,
      remainingAmount: 62745,
      startDate: '2026-06-08',
      endDate: '2027-08-08',
      includeInNetWorth: false,
      type: 'Personal Loan',
      interestRate: 25.25,
      tenureMonths: 15,
      paidMonths: 7,
      paidScheduleIndices: [1, 2, 3, 4, 5, 6, 7],
      dueDay: 8,
      description: '1.5lakh loan(1 Lakh Akka ku, 50k enaku) split panitom',
      status: 'active',
      repaymentSource: 'bank',
      amortizationBreakdown: kbTwoThirdsBd,
      gstPercent: 0,
      isForSomeoneElse: true,
      borrowerName: 'Nethaji',
      receivedScheduleIndices: [1, 2, 3, 4, 5, 6, 7],
      partialReceivedMap: {}
    },
    {
      id: `${CLEAN_SEED_ID_PREFIX}kb-amma-50k`,
      name: 'Personal Loan (Amma)',
      loanNumber: 'KB260428RJFDB',
      lender: 'KreditBee',
      principal: 50000,
      emiAmount: 3922,
      remainingAmount: 31373,
      startDate: '2026-06-08',
      endDate: '2027-08-08',
      includeInNetWorth: true,
      type: 'Personal Loan',
      interestRate: 25.25,
      tenureMonths: 15,
      paidMonths: 7,
      paidScheduleIndices: [1, 2, 3, 4, 5, 6, 7],
      dueDay: 8,
      description: "I gave the money to my mother for the baby's function.",
      status: 'active',
      repaymentSource: 'bank',
      amortizationBreakdown: kbOneThirdBd,
      gstPercent: 0,
      isForSomeoneElse: false,
      receivedScheduleIndices: [],
      partialReceivedMap: {}
    }
  ];
};

const toSyncPayload = (loans: LoanModel[]) =>
  loans.map(l => ({
    id: l.id,
    name: l.name,
    loanNumber: l.loanNumber,
    lender: l.lender,
    principal: l.principal,
    emiAmount: l.emiAmount,
    remainingAmount: l.remainingAmount,
    startDate: l.startDate,
    endDate: l.endDate,
    includeInNetWorth: l.includeInNetWorth,
    type: l.type,
    interestRate: l.interestRate,
    tenureMonths: l.tenureMonths,
    paidMonths: l.paidMonths,
    paidScheduleIndicesJson: l.paidScheduleIndices ? JSON.stringify(l.paidScheduleIndices) : null,
    dueDay: l.dueDay,
    description: l.description,
    status: l.status,
    repaymentSource: l.repaymentSource,
    linkedCardId: l.linkedCardId,
    linkedCardName: l.linkedCardName,
    creditCardLoanType: l.creditCardLoanType || null,
    amortizationBreakdownJson: l.amortizationBreakdown ? JSON.stringify(l.amortizationBreakdown) : null,
    pdfScheduleFileName: l.pdfScheduleFileName || null,
    gstPercent: typeof l.gstPercent === 'number' ? l.gstPercent : 0,
    isForSomeoneElse: Boolean(l.isForSomeoneElse),
    borrowerName: l.borrowerName || null,
    borrowerPhone: l.borrowerPhone || null,
    borrowerNotes: l.borrowerNotes || null,
    receivedScheduleIndicesJson: l.receivedScheduleIndices ? JSON.stringify(l.receivedScheduleIndices) : null,
    partialReceivedMapJson: l.partialReceivedMap ? JSON.stringify(l.partialReceivedMap) : null
  }));

export const loanService = {
  getLoans(email?: string): LoanModel[] {
    const key = getUserStorageKey('fintrack_loans_list', email);
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((l: LoanModel) => normalizeLoanRecord(l).loan);
        }
      }
    } catch (err) {
      console.error('Failed to get loans from storage:', err);
    }
    if (email === 'demo@fintrack.io') {
      return DEFAULT_LOANS;
    }
    return [];
  },

  saveLoans(loans: LoanModel[], email?: string): void {
    const key = getUserStorageKey('fintrack_loans_list', email);
    try {
      localStorage.setItem(key, JSON.stringify(loans));
      window.dispatchEvent(new CustomEvent('fintrack-loans-changed', { detail: loans }));
    } catch (err) {
      console.error('Failed to save loans to storage:', err);
    }

    // Persist to backend database asynchronously
    const payload = loans.map(l => ({
      id: l.id,
      name: l.name,
      loanNumber: l.loanNumber,
      lender: l.lender,
      principal: l.principal,
      emiAmount: l.emiAmount,
      remainingAmount: l.remainingAmount,
      startDate: l.startDate,
      endDate: l.endDate,
      includeInNetWorth: l.includeInNetWorth,
      type: l.type,
      interestRate: l.interestRate,
      tenureMonths: l.tenureMonths,
      paidMonths: l.paidMonths,
      paidScheduleIndicesJson: l.paidScheduleIndices ? JSON.stringify(l.paidScheduleIndices) : null,
      dueDay: l.dueDay,
      description: l.description,
      status: l.status,
      repaymentSource: l.repaymentSource,
      linkedCardId: l.linkedCardId,
      linkedCardName: l.linkedCardName,
      creditCardLoanType: l.creditCardLoanType || null,
      amortizationBreakdownJson: l.amortizationBreakdown ? JSON.stringify(l.amortizationBreakdown) : null,
      pdfScheduleFileName: l.pdfScheduleFileName || null,
      gstPercent: typeof l.gstPercent === 'number' ? l.gstPercent : 0,
      isForSomeoneElse: Boolean(l.isForSomeoneElse),
      borrowerName: l.borrowerName || null,
      borrowerPhone: l.borrowerPhone || null,
      borrowerNotes: l.borrowerNotes || null,
      receivedScheduleIndicesJson: l.receivedScheduleIndices ? JSON.stringify(l.receivedScheduleIndices) : null,
      partialReceivedMapJson: l.partialReceivedMap ? JSON.stringify(l.partialReceivedMap) : null
    }));
    api.post('/loans/sync', payload).catch(err => {
      console.error('Failed to sync loans to backend DB:', err?.response?.status, err?.response?.data || err?.message);
    });
  },

  deleteLoan(loanId: string, email?: string): void {
    const remaining = this.getLoans(email).filter(l => l.id !== loanId);
    this.saveLoans(remaining, email);
    api.delete(`/loans/${encodeURIComponent(loanId)}`).catch(err => {
      console.debug('Async loan delete notice:', err?.message);
    });
  },

  async fetchLoansFromServer(email?: string): Promise<LoanModel[]> {
    try {
      const res = await api.get('/loans');
      if (res.data?.success && Array.isArray(res.data.data)) {
        let serverLoans: LoanModel[] = res.data.data.map((l: any) => {
          let paidScheduleIndices: number[] = [];
          try {
            if (l.paidScheduleIndicesJson) paidScheduleIndices = JSON.parse(l.paidScheduleIndicesJson);
          } catch {}

          let receivedScheduleIndices: number[] = [];
          try {
            if (l.receivedScheduleIndicesJson) receivedScheduleIndices = JSON.parse(l.receivedScheduleIndicesJson);
          } catch {}

          let partialReceivedMap: Record<number, number> = {};
          try {
            if (l.partialReceivedMapJson) partialReceivedMap = JSON.parse(l.partialReceivedMapJson);
          } catch {}

          return {
            id: l.id,
            name: l.name,
            loanNumber: l.loanNumber,
            lender: l.lender,
            principal: l.principal,
            emiAmount: l.emiAmount,
            remainingAmount: l.remainingAmount,
            startDate: l.startDate,
            endDate: l.endDate,
            includeInNetWorth: l.includeInNetWorth !== false,
            type: l.type,
            interestRate: l.interestRate,
            tenureMonths: l.tenureMonths,
            paidMonths: l.paidMonths,
            paidScheduleIndices,
            dueDay: l.dueDay,
            description: l.description,
            status: l.status,
            repaymentSource: l.repaymentSource,
            linkedCardId: l.linkedCardId,
            linkedCardName: l.linkedCardName,
            creditCardLoanType: l.creditCardLoanType || undefined,
            amortizationBreakdown: (() => {
              try {
                if (l.amortizationBreakdownJson) return JSON.parse(l.amortizationBreakdownJson);
              } catch {}
              return undefined;
            })(),
            pdfScheduleFileName: l.pdfScheduleFileName || undefined,
            gstPercent: typeof l.gstPercent === 'number' ? l.gstPercent : 0,
            isForSomeoneElse: Boolean(l.isForSomeoneElse),
            borrowerName: l.borrowerName,
            borrowerPhone: l.borrowerPhone,
            borrowerNotes: l.borrowerNotes,
            receivedScheduleIndices,
            partialReceivedMap
          };
        });

        const emailLower = (email || '').trim().toLowerCase();
        const hasCleanSeedOnServer = serverLoans.some(sl => (sl.id || '').startsWith(CLEAN_SEED_ID_PREFIX));

        // One-time clean reset for badhrinarayanan79@gmail.com to wipe stale/duplicate DB rows
        // and seed ONLY the 5 PDF-verified loans straight into MySQL DB (cross-device single source of truth).
        // Once any `seed-v1-*` row exists on the server, this NEVER runs again.
        if (emailLower === CLEAN_SEED_EMAIL && !hasCleanSeedOnServer) {
          const cleanLoans = [...buildCleanSeedLoansV1(), buildChitFundLoan()];
          const key = getUserStorageKey('fintrack_loans_list', email);
          const backupKey = getUserStorageKey('fintrack_loans_backup', email);
          try {
            const prevRaw = localStorage.getItem(key);
            if (prevRaw) localStorage.setItem(backupKey, prevRaw);
            localStorage.setItem(key, JSON.stringify(cleanLoans));
          } catch {}
          window.dispatchEvent(new CustomEvent('fintrack-loans-changed', { detail: cleanLoans }));
          try {
            await api.post('/loans/sync', toSyncPayload(cleanLoans));
          } catch (syncErr: any) {
            console.error('Failed to sync clean seed loans to backend DB:', syncErr?.response?.status, syncErr?.response?.data || syncErr?.message);
          }
          return cleanLoans;
        }

        // One-time additive seed for Chit Fund loan card (preserves all existing server loans untouched).
        // Once `seed-v1-chit-fund` exists on the server, this NEVER runs again.
        const hasChitFundOnServer = serverLoans.some(sl => sl.id === CHIT_FUND_SEED_ID);
        if (emailLower === CLEAN_SEED_EMAIL && !hasChitFundOnServer && serverLoans.length > 0) {
          const mergedLoans = [...serverLoans, buildChitFundLoan()];
          const key = getUserStorageKey('fintrack_loans_list', email);
          try {
            localStorage.setItem(key, JSON.stringify(mergedLoans));
          } catch {}
          window.dispatchEvent(new CustomEvent('fintrack-loans-changed', { detail: mergedLoans }));
          try {
            await api.post('/loans/sync', toSyncPayload(mergedLoans));
          } catch (syncErr: any) {
            console.error('Failed to sync Chit Fund loan to backend DB:', syncErr?.response?.status, syncErr?.response?.data || syncErr?.message);
          }
          serverLoans = mergedLoans;
        }

        let didNormalize = false;
        const normalizedServerLoans = serverLoans.map(sl => {
          const resNorm = normalizeLoanRecord(sl);
          if (resNorm.changed) didNormalize = true;
          return resNorm.loan;
        });

        const key = getUserStorageKey('fintrack_loans_list', email);
        const backupKey = getUserStorageKey('fintrack_loans_backup', email);
        const local = this.getLoans(email);
        if (normalizedServerLoans.length > 0) {
          try {
            const prevRaw = localStorage.getItem(key);
            if (prevRaw) localStorage.setItem(backupKey, prevRaw);
          } catch {}
          if (didNormalize) {
            this.saveLoans(normalizedServerLoans, email);
          } else {
            localStorage.setItem(key, JSON.stringify(normalizedServerLoans));
            window.dispatchEvent(new CustomEvent('fintrack-loans-changed', { detail: normalizedServerLoans }));
          }
          return normalizedServerLoans;
        } else if (local.length > 0) {
          this.saveLoans(local, email);
          return local;
        }
      }
    } catch (err) {
      console.debug('Could not fetch loans from server:', err);
    }
    return this.getLoans(email);
  },

  /**
   * Get all active loans linked to a specific credit card
   */
  getLinkedLoansForCard(cardId: string, cardName?: string, email?: string): LoanModel[] {
    const loans = this.getLoans(email);
    const cleanCardName = (cardName || '').trim().toLowerCase();

    return loans.filter(l => {
      if (l.status === 'closed') return false;
      const isCardRepayment = l.repaymentSource === 'credit_card';
      const matchesId = l.linkedCardId === cardId;
      const matchesName = cleanCardName && l.linkedCardName && l.linkedCardName.trim().toLowerCase() === cleanCardName;
      const matchesLender = cleanCardName && l.lender && cleanCardName.includes(l.lender.trim().toLowerCase());

      return (isCardRepayment && (matchesId || matchesName)) || matchesId || (isCardRepayment && matchesLender);
    });
  },

  /**
   * Calculate total active unpaid monthly EMI amount for a card's current billing cycle
   */
  getCardActiveEmiAmount(cardId: string, cardName?: string, email?: string): number {
    const linkedLoans = this.getLinkedLoansForCard(cardId, cardName, email);
    let totalEmi = 0;

    linkedLoans.forEach(l => {
      const metrics = calculateLoanEMIs(l);
      if (metrics.isClosed) return;
      const schedule = generateEmiSchedule(l, metrics);
      // Check if there is an unpaid EMI pending
      const hasPendingEmi = schedule.some(s => s.status !== 'paid');
      if (hasPendingEmi) {
        totalEmi += metrics.emi;
      }
    });

    return totalEmi;
  },

  /**
   * Calculate unbilled principal blocked on a credit card ONLY by 'transaction_emi' loans.
   * 'instant' loans do NOT reduce credit card available limit.
   * As EMIs are paid, unpaid principal drops by that month's principalAmount (topping up available limit).
   */
  getCardBlockedPrincipal(cardId: string, cardName?: string, email?: string): number {
    const linkedLoans = this.getLinkedLoansForCard(cardId, cardName, email);
    let blocked = 0;
    linkedLoans.forEach(l => {
      if (l.creditCardLoanType !== 'transaction_emi') return;
      const metrics = calculateLoanEMIs(l);
      if (metrics.isClosed) return;
      const schedule = generateEmiSchedule(l, metrics);
      schedule.forEach(item => {
        if (item.status !== 'paid') {
          blocked += Number(item.principalAmount) || 0;
        }
      });
    });
    return Math.max(0, Math.round(blocked));
  },

  /**
   * Analyze a credit card EMI / amortization PDF (including password-protected PDFs)
   * and extract loan name, loan number, principal, EMI, dates, due day, and month-by-month rows.
   */
  async analyzeLoanPdf(file: File, password?: string): Promise<PdfLoanAnalysis> {
    ensurePdfWorker();
    const buffer = await file.arrayBuffer();
    try {
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(buffer),
        password: password || undefined
      });
      const pdf = await loadingTask.promise;

      const allLines: string[] = [];
      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const textContent = await page.getTextContent();
        const items = (textContent.items || []) as Array<{ str: string; transform?: number[] }>;

        // Group text items by Y coordinate so table rows stay on single lines
        const lineBuckets: { y: number; items: { x: number; str: string }[] }[] = [];
        for (const item of items) {
          const str = (item.str || '').trim();
          if (!str) continue;
          const x = item.transform ? item.transform[4] : 0;
          const y = item.transform ? item.transform[5] : 0;
          let bucket = lineBuckets.find(b => Math.abs(b.y - y) <= 3.5);
          if (!bucket) {
            bucket = { y, items: [] };
            lineBuckets.push(bucket);
          }
          bucket.items.push({ x, str });
        }
        lineBuckets.sort((a, b) => b.y - a.y);
        for (const bucket of lineBuckets) {
          bucket.items.sort((a, b) => a.x - b.x);
          const line = bucket.items.map(i => i.str).join(' ').replace(/\s+/g, ' ').trim();
          if (line) allLines.push(line);
        }
      }

      const rawText = allLines.join('\n');

      // 1. Extract summary numbers first so row-matching can prefer triplets matching header EMI
      const extractNumberField = (patterns: RegExp[]): number | undefined => {
        for (const p of patterns) {
          const m = rawText.match(p);
          if (m && m[1]) {
            const v = Number(m[1].replace(/,/g, ''));
            if (!isNaN(v) && v > 0) return v;
          }
        }
        return undefined;
      };

      const extractTextField = (patterns: RegExp[]): string | undefined => {
        for (const p of patterns) {
          const m = rawText.match(p);
          if (m && m[1]) {
            const cleaned = m[1].trim();
            if (cleaned.length >= 2) return cleaned;
          }
        }
        return undefined;
      };

      const headerPrincipal = extractNumberField([
        /(?:Loan\s*Amount|Principal\s*Amount|Converted\s*Amount|Sanctioned\s*Amount|Transaction\s*Amount|Total\s*Principal|Amount\s*Financed)\s*[:\-]?\s*(?:₹|INR|Rs\.?)?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i
      ]);
      const headerEmi = extractNumberField([
        /(?:EMI\s*Amount|Monthly\s*EMI|Monthly\s*Installment|Installment\s*Amount|EMI)\s*[:\-]?\s*(?:₹|INR|Rs\.?)?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i
      ]);

      // 2. Extract month-by-month EMI / Principal / Interest rows
      const rows: { index: number; emi: number; principal: number; interest: number }[] = [];
      const rowDates: string[] = [];
      const dateRegex = /\b(\d{4}[-/]\d{2}[-/]\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{1,2}[-\s]+[A-Za-z]{3,9}[-\s,]+\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{2,4})\b/;
      const stripDatesRegex = /\b(\d{4}[-/]\d{2}[-/]\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{1,2}[-\s]+[A-Za-z]{3,9}[-\s,]+\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{2,4})\b/g;

      const parseDateToIso = (raw: string): string | null => {
        const s = raw.trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
        const ymdSlash = s.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
        if (ymdSlash) return `${ymdSlash[1]}-${ymdSlash[2]}-${ymdSlash[3]}`;
        const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
        if (dmy) {
          const yr = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
          return `${yr}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
        }
        const parsed = new Date(s);
        if (!isNaN(parsed.getTime())) {
          const y = parsed.getFullYear();
          const m = String(parsed.getMonth() + 1).padStart(2, '0');
          const d = String(parsed.getDate()).padStart(2, '0');
          return `${y}-${m}-${d}`;
        }
        return null;
      };

      const numRegex = /(?:₹|INR|Rs\.?)?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/g;
      let autoIdx = 1;

      const findBestTriplet = (candidates: number[]): { emi: number; principal: number; interest: number } | null => {
        if (candidates.length < 3) return null;
        let best: { emi: number; principal: number; interest: number; score: number } | null = null;
        for (let i = 0; i < candidates.length; i++) {
          for (let j = i + 1; j < candidates.length; j++) {
            for (let k = j + 1; k < candidates.length; k++) {
              const sorted = [candidates[i], candidates[j], candidates[k]].sort((a, b) => b - a);
              const emi = Math.round(sorted[0]);
              const principal = Math.round(sorted[1]);
              const interest = Math.round(sorted[2]);
              if (emi < 50) continue;
              const diff = Math.abs(principal + interest - emi);
              if (diff <= Math.max(10, emi * 0.05)) {
                let score = diff;
                if (headerEmi && Math.abs(emi - headerEmi) <= Math.max(15, headerEmi * 0.05)) {
                  score -= 1000;
                }
                if (!best || score < best.score) {
                  best = { emi, principal, interest, score };
                }
              }
            }
          }
        }
        return best ? { emi: best.emi, principal: best.principal, interest: best.interest } : null;
      };

      for (const line of allLines) {
        const dm = line.match(dateRegex);
        const lineWithoutDates = line.replace(stripDatesRegex, ' ');
        const nums: number[] = [];
        let nm: RegExpExecArray | null;
        numRegex.lastIndex = 0;
        while ((nm = numRegex.exec(lineWithoutDates)) !== null) {
          const val = Number(nm[1].replace(/,/g, ''));
          if (!isNaN(val) && val >= 0) nums.push(val);
        }

        const hasLeadingIdx = nums.length >= 4 && Number.isInteger(nums[0]) && nums[0] >= 1 && nums[0] <= 360;
        const idx = hasLeadingIdx ? nums[0] : (dm ? autoIdx : -1);
        const candidateNums = hasLeadingIdx ? nums.slice(1) : (dm ? nums : []);
        const triplet = findBestTriplet(candidateNums);

        if (triplet && idx > 0) {
          if (!hasLeadingIdx) autoIdx++;
          rows.push({ index: idx, emi: triplet.emi, principal: triplet.principal, interest: triplet.interest });
          if (dm) {
            const iso = parseDateToIso(dm[1]);
            if (iso) rowDates.push(iso);
          }
        }
      }

      const dedup = new Map<number, { index: number; emi: number; principal: number; interest: number }>();
      rows.forEach(r => dedup.set(r.index, r));
      const sortedRows = Array.from(dedup.values()).sort((a, b) => a.index - b.index);

      const sumRowsPrincipal = sortedRows.reduce((s, r) => s + r.principal, 0);
      const principal = headerPrincipal ?? (sumRowsPrincipal > 0 ? sumRowsPrincipal : undefined);
      const emiAmount = headerEmi ?? (sortedRows.length > 0 ? sortedRows[0].emi : undefined);

      const tenureFromHeader = extractNumberField([
        /(?:Loan\s*Tenure|EMI\s*Tenure|Tenure|No\.?\s*of\s*EMIs|No\.?\s*of\s*Installments|Installments|Duration)\s*(?:\(Months\))?\s*[:\-]?\s*(\d{1,3})\s*(?:Months|EMIs|Installments)?/i,
        /\b(\d{1,3})\s*(?:Months|EMIs)\b/i
      ]);
      const estimatedTenure =
        principal && emiAmount && emiAmount > 0 && principal > emiAmount * 1.1
          ? Math.max(1, Math.round(principal / emiAmount))
          : undefined;
      const tenureMonths = sortedRows.length > 0 ? sortedRows.length : (tenureFromHeader ?? estimatedTenure);

      const loanNumberPatterns = [
        /(?:Loan\s*(?:Account\s*|Ref(?:erence)?\s*)?(?:No\.?|Number|ID|Ref\.?)|Booking\s*(?:Ref(?:erence)?\s*)?(?:No\.?|Number|ID)|EMI\s*(?:Ref(?:erence)?\s*)?(?:No\.?|Number|ID)|Reference\s*(?:No\.?|Number|ID)|Transaction\s*Ref(?:erence)?\s*(?:No\.?|Number|ID)|Service\s*Request\s*(?:No\.?|Number|ID)|SR\s*No\.?|Ref\.?\s*No\.?|Deal\s*ID|ARN|LAN)\s*[:\-#]?\s*([A-Z0-9\/\-_]{4,28})/gi
      ];
      let loanNumber: string | undefined;
      for (const pat of loanNumberPatterns) {
        let m: RegExpExecArray | null;
        while ((m = pat.exec(rawText)) !== null) {
          const candidate = (m[1] || '').trim();
          if (candidate.length >= 4 && /\d/.test(candidate)) {
            loanNumber = candidate;
            break;
          }
        }
        if (loanNumber) break;
      }

      const rawName = extractTextField([
        /(?:Merchant\s*Name|Product\s*Name|Loan\s*Name|Loan\s*Type|Transaction\s*Description|Narration|Description|Particulars)\s*[:\-]?\s*([^\n\r]{3,55})/i
      ]);
      const fallbackFileName = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
      const loanName = rawName || fallbackFileName || 'Credit Card EMI Loan';

      const headerStartRaw = extractTextField([
        /(?:First\s*EMI\s*Date|EMI\s*Start\s*Date|Start\s*Date|Booking\s*Date|Transaction\s*Date|Loan\s*Date|Due\s*Date)\s*[:\-]?\s*(\d{4}[-/]\d{2}[-/]\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{1,2}[-\s]+[A-Za-z]{3,9}[-\s,]+\d{2,4})/i
      ]);
      const headerStartIso = headerStartRaw ? parseDateToIso(headerStartRaw) : null;
      const startDate = rowDates.length > 0 ? rowDates[0] : (headerStartIso || undefined);

      let endDate = rowDates.length > 1 ? rowDates[rowDates.length - 1] : undefined;
      if (!endDate && startDate && tenureMonths && tenureMonths > 0) {
        const sd = new Date(startDate);
        if (!isNaN(sd.getTime())) {
          sd.setMonth(sd.getMonth() + tenureMonths);
          endDate = `${sd.getFullYear()}-${String(sd.getMonth() + 1).padStart(2, '0')}-${String(sd.getDate()).padStart(2, '0')}`;
        }
      }
      const dueDay = startDate ? Math.min(31, Math.max(1, Number(startDate.split('-')[2]) || 5)) : undefined;

      return {
        loanName,
        loanNumber,
        principal,
        emiAmount,
        tenureMonths,
        startDate,
        endDate,
        dueDay,
        rows: sortedRows,
        rawText
      };
    } catch (err: any) {
      if (err?.name === 'PasswordException') {
        const isWrong = err?.code === 2;
        return {
          needsPassword: true,
          error: isWrong
            ? 'Incorrect PDF password. Please check and try again.'
            : 'This PDF is password-protected. Enter the password to unlock and analyze it.',
          rows: []
        };
      }
      return {
        error: err?.message || 'Failed to read PDF file.',
        rows: []
      };
    }
  },

  /**
   * Parse an uploaded EMI amortization schedule PDF to extract month-by-month
   * { index, emi, principal, interest } rows.
   */
  async parseEmiSchedulePdf(
    file: File,
    password?: string
  ): Promise<{ index: number; emi: number; principal: number; interest: number }[]> {
    const analysis = await this.analyzeLoanPdf(file, password);
    return analysis.rows || [];
  },

  /**
   * Settle linked loan EMIs when a credit card bill is paid.
   * This updates the loan schedule without creating any duplicate debit transactions.
   */
  settleCardLoansOnBillPayment(cardId: string, cardName?: string, email?: string): { settledCount: number; settledLoans: string[]; totalSettledAmount: number } {
    const allLoans = this.getLoans(email);
    const cleanCardName = (cardName || '').trim().toLowerCase();

    let settledCount = 0;
    const settledLoans: string[] = [];
    let totalSettledAmount = 0;

    const updatedLoans = allLoans.map(l => {
      if (l.status === 'closed') return l;

      const isCardRepayment = l.repaymentSource === 'credit_card';
      const matchesId = l.linkedCardId === cardId;
      const matchesName = cleanCardName && l.linkedCardName && l.linkedCardName.trim().toLowerCase() === cleanCardName;
      const matchesLender = cleanCardName && l.lender && cleanCardName.includes(l.lender.trim().toLowerCase());

      const isTarget = (isCardRepayment && (matchesId || matchesName)) || matchesId || (isCardRepayment && matchesLender);
      if (!isTarget) return l;

      const metrics = calculateLoanEMIs(l);
      if (metrics.isClosed) return l;

      const schedule = generateEmiSchedule(l, metrics);
      const nextPending = schedule.find(s => s.status !== 'paid');
      if (!nextPending) return l;

      // Mark this index as paid
      let currentIndices: number[] = Array.isArray(l.paidScheduleIndices) ? [...l.paidScheduleIndices] : [];
      if (!currentIndices.includes(nextPending.index)) {
        currentIndices.push(nextPending.index);
        currentIndices.sort((a, b) => a - b);
      }

      const currentRemaining = typeof l.remainingAmount === 'number' && !isNaN(l.remainingAmount)
        ? l.remainingAmount
        : l.principal;
      const newRemaining = Math.max(0, currentRemaining - metrics.emi);
      const isNowClosed = newRemaining <= 0 || currentIndices.length >= metrics.totalEmis;

      settledCount++;
      settledLoans.push(l.name);
      totalSettledAmount += metrics.emi;

      return {
        ...l,
        paidMonths: currentIndices.length,
        paidScheduleIndices: currentIndices,
        remainingAmount: newRemaining,
        status: isNowClosed ? ('closed' as const) : l.status
      };
    });

    if (settledCount > 0) {
      this.saveLoans(updatedLoans, email);
    }

    return {
      settledCount,
      settledLoans,
      totalSettledAmount
    };
  }
};
