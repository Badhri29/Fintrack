import React, { useMemo, useState, useEffect } from 'react';
import { CreditCard, Landmark, ChevronRight, CheckCircle2 } from 'lucide-react';
import { loanService, calculateLoanEMIs, generateEmiSchedule, type LoanModel } from '../services/loanService';
import { cardService, type CardModel } from '../services/cardService';
import api from '../services/api';

interface GlobalDueTickerProps {
  userEmail?: string;
  onNavigateToTab?: (tab: string, detailId?: string) => void;
}

interface TickerDueItem {
  id: string;
  type: 'loan' | 'card';
  title: string;
  subtext: string;
  amount: number;
  dueDay: number;
  dueDateStr: string;
  isOverdue: boolean;
  isDueToday: boolean;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const GlobalDueTicker: React.FC<GlobalDueTickerProps> = ({ userEmail, onNavigateToTab }) => {
  const [loans, setLoans] = useState<LoanModel[]>([]);
  const [cards, setCards] = useState<CardModel[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [isPaused, setIsPaused] = useState<boolean>(false);

  const now = useMemo(() => new Date(), []);
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const currentDay = now.getDate();

  const loadData = () => {
    setLoans(loanService.getLoans(userEmail));
    setCards(cardService.getCards(userEmail));
    api.get('/transactions').then(res => {
      if (res.data?.success && Array.isArray(res.data.data)) {
        setTransactions(res.data.data);
      }
    }).catch(() => {});
  };

  useEffect(() => {
    loadData();
    const handleLoans = () => setLoans(loanService.getLoans(userEmail));
    const handleCards = () => setCards(cardService.getCards(userEmail));
    const handleTx = () => {
      api.get('/transactions').then(res => {
        if (res.data?.success && Array.isArray(res.data.data)) {
          setTransactions(res.data.data);
        }
      }).catch(() => {});
    };

    window.addEventListener('fintrack-loans-changed', handleLoans);
    window.addEventListener('fintrack-cards-updated', handleCards);
    window.addEventListener('fintrack-transactions-changed', handleTx);

    return () => {
      window.removeEventListener('fintrack-loans-changed', handleLoans);
      window.removeEventListener('fintrack-cards-updated', handleCards);
      window.removeEventListener('fintrack-transactions-changed', handleTx);
    };
  }, [userEmail]);

  // Compute all unpaid upcoming dues using each card's real billingDay cycle window
  const activeDues = useMemo<TickerDueItem[]>(() => {
    const list: TickerDueItem[] = [];
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const fmtYmd = (y: number, m: number, d: number) => {
      const dt = new Date(y, m, d);
      return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
    };
    const isBillPayTx = (t: any): boolean => {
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
    const todayYmd = fmtYmd(currentYear, currentMonth, currentDay);

    // 1. Direct bank Loans & EMI dues (check current month first; if paid/passed, check next upcoming month)
    loans.forEach(loan => {
      if (loan.status === 'closed') return;
      if (loan.repaymentSource === 'credit_card') return; // Handled under credit card bill

      const dueDay = Number(loan.dueDay) || 5;
      const metrics = calculateLoanEMIs(loan);
      const schedule = generateEmiSchedule(loan, metrics);
      const curSch = schedule.find(s => s.year === currentYear && s.month === currentMonth);

      if (curSch && curSch.status !== 'paid' && curSch.emiAmount > 0) {
        const isOverdue = dueDay < currentDay;
        const isDueToday = dueDay === currentDay;
        list.push({
          id: loan.id,
          type: 'loan',
          title: `${loan.name} (${loan.lender})`,
          subtext: `${loan.type || 'Loan EMI'} • Inst #${curSch.index}`,
          amount: curSch.emiAmount,
          dueDay,
          dueDateStr: `${MONTH_SHORT[currentMonth]} ${String(dueDay).padStart(2, '0')}`,
          isOverdue,
          isDueToday
        });
      }
    });

    // 2. Credit Cards bills (strictly mapped by billingDay cycle -> next upcoming unpaid due date)
    cards.forEach(card => {
      if (!card.isActive) return;
      const dueDay = Number(card.dueDay) || 5;
      const billingDay = Number(card.billingDay) || 1;
      const cleanCardName = (card.name || '').toLowerCase().trim();
      const cleanBank = (card.bank || '').toLowerCase().trim();
      const cleanLast4 = card.last4 ? String(card.last4).trim() : '';

      const matchesCard = (t: any): boolean => {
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

      // Strictly check ONLY the current month's due date (never upcoming months)
      const curPeriodVal = currentYear * 12 + currentMonth;
      const dueCandidates = [curPeriodVal];

      for (const pv of dueCandidates) {
        const dy = Math.floor(pv / 12);
        const dm = pv % 12;
        const stmtOffset = dueDay < billingDay ? -1 : 0;
        const stmtEnd = new Date(dy, dm + stmtOffset, billingDay);
        const stmtStart = new Date(stmtEnd.getFullYear(), stmtEnd.getMonth() - 1, billingDay);
        const cycleStartYmd = fmtYmd(stmtStart.getFullYear(), stmtStart.getMonth(), stmtStart.getDate());
        const cycleEndYmd = fmtYmd(stmtEnd.getFullYear(), stmtEnd.getMonth(), stmtEnd.getDate());
        const dueDateYmd = fmtYmd(dy, dm, dueDay);

        const isPaidStmt = transactions.some(t => {
          if (!t.date || !isBillPayTx(t) || !matchesCard(t)) return false;
          const tDate = String(t.date).slice(0, 10);
          return tDate > cycleEndYmd && tDate <= (dueDateYmd > todayYmd ? dueDateYmd : todayYmd);
        });
        if (isPaidStmt) continue;

        let cycleSpend = 0;
        transactions.forEach(t => {
          if (!t.date || t.type === 'income' || isBillPayTx(t) || !matchesCard(t)) return;
          const tDate = String(t.date).slice(0, 10);
          if (tDate > cycleStartYmd && tDate <= cycleEndYmd) {
            cycleSpend += Number(t.amount) || 0;
          }
        });

        let cycleEmis = 0;
        const isFutureDueMonth = dy > currentYear || (dy === currentYear && dm > currentMonth);
        const candidateYms = [
          { y: dy, m: dm },
          { y: dm === 0 ? dy - 1 : dy, m: dm === 0 ? 11 : dm - 1 },
          { y: dm === 1 ? dy - 1 : dy, m: (dm + 10) % 12 }
        ];
        const seenKeys = new Set<string>();
        loans.forEach(l => {
          if (l.status === 'closed' || l.repaymentSource !== 'credit_card') return;
          const linked = l.linkedCardId === card.id ||
            (l.linkedCardName && l.linkedCardName.toLowerCase().trim() === cleanCardName) ||
            (l.lender && cleanCardName.includes(l.lender.toLowerCase().trim()));
          if (!linked) return;
          const loanDueDay = Number(l.dueDay) || 5;
          const metrics = calculateLoanEMIs(l);
          const sch = generateEmiSchedule(l, metrics);
          candidateYms.forEach(({ y, m }) => {
            const item = sch.find(s => s.year === y && s.month === m);
            if (!item || (item.emiAmount || 0) <= 0) return;
            if (!isFutureDueMonth && item.status === 'paid') return;
            const emiYmd = fmtYmd(y, m, loanDueDay);
            if (emiYmd > cycleStartYmd && emiYmd <= cycleEndYmd) {
              const key = `${l.id}-${item.index}`;
              if (seenKeys.has(key)) return;
              seenKeys.add(key);
              cycleEmis += item.emiAmount || 0;
            }
          });
        });

        const netDue = Math.round((cycleSpend + cycleEmis) * 100) / 100;
        if (netDue > 0) {
          const isOverdue = dueDateYmd < todayYmd;
          const isDueToday = dueDateYmd === todayYmd;
          list.push({
            id: card.id,
            type: 'card',
            title: `${card.name} Bill`,
            subtext: `•••• ${card.last4}`,
            amount: netDue,
            dueDay,
            dueDateStr: `${MONTH_SHORT[dm]} ${String(dueDay).padStart(2, '0')}`,
            isOverdue,
            isDueToday
          });
          break; // show only this card's single next upcoming due
        }
      }
    });

    // Sort chronologically by dueDay
    return list.sort((a, b) => a.dueDay - b.dueDay);
  }, [loans, cards, transactions, currentYear, currentMonth, currentDay]);

  const durationSeconds = useMemo(() => {
    return Math.max(22, activeDues.length * 10);
  }, [activeDues.length]);

  return (
    <div
      className="global-due-ticker-container"
      style={{
        position: 'sticky',
        top: 58,
        zIndex: 90,
        height: 32,
        minHeight: 32,
        maxHeight: 32,
        width: '100%',
        maxWidth: '100vw',
        background: 'var(--bg-secondary)',
        borderBottom: '1px solid var(--border-color)',
        display: 'flex',
        alignItems: 'center',
        overflow: 'hidden',
        boxSizing: 'border-box'
      }}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <style>{`
        @keyframes globalTickerScroll {
          0% {
            transform: translateX(0%);
          }
          100% {
            transform: translateX(-100%);
          }
        }

        .global-ticker-track {
          display: flex;
          align-items: center;
          white-space: nowrap;
          width: max-content;
          padding-left: 100%;
          animation: globalTickerScroll ${durationSeconds}s linear infinite;
        }

        .global-ticker-track.paused {
          animation-play-state: paused !important;
        }

        .global-ticker-item {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 4px 12px;
          margin-right: 18px;
          border-radius: 20px;
          cursor: pointer;
          transition: all 0.15s ease;
          user-select: none;
        }

        .global-ticker-item:hover {
          transform: translateY(-1px);
          filter: brightness(1.15);
        }

        @media (max-width: 768px) {
          .global-due-ticker-container {
            height: 28px !important;
            min-height: 28px !important;
            max-height: 28px !important;
          }

          /* Left badge reduction so it takes only ~15% of screen instead of 40% */
          .global-due-ticker-badge {
            padding: 0 8px !important;
            gap: 5px !important;
          }

          .global-due-ticker-dot {
            width: 5px !important;
            height: 5px !important;
          }

          .global-due-ticker-title-desktop {
            display: none !important;
          }

          .global-due-ticker-title-mobile {
            display: inline !important;
            font-size: 8px !important;
            font-weight: 800 !important;
            letter-spacing: 0.4px !important;
          }

          /* Ticker items font reduction */
          .global-ticker-item {
            gap: 5px !important;
            padding: 2px 7px !important;
            margin-right: 12px !important;
            border-radius: 14px !important;
          }

          .global-ticker-due-date {
            font-size: 8px !important;
            padding: 1px 4px !important;
            letter-spacing: 0.3px !important;
          }

          .global-ticker-due-title span {
            font-size: 9.5px !important;
          }

          .global-ticker-due-title .global-ticker-icon {
            width: 10px !important;
            height: 10px !important;
          }

          .global-ticker-due-amount {
            font-size: 9.5px !important;
          }

          .global-ticker-due-tag {
            font-size: 7.5px !important;
          }

          .global-ticker-chevron {
            display: none !important;
          }
        }

        @media (max-width: 480px) {
          .global-due-ticker-badge {
            padding: 0 6px !important;
            gap: 4px !important;
          }

          .global-due-ticker-title-mobile {
            font-size: 7.5px !important;
            letter-spacing: 0.2px !important;
          }

          .global-ticker-item {
            gap: 4px !important;
            padding: 1.5px 6px !important;
            margin-right: 10px !important;
          }

          .global-ticker-due-date {
            font-size: 7.5px !important;
            padding: 1px 3px !important;
          }

          .global-ticker-due-title span {
            font-size: 8.5px !important;
          }

          .global-ticker-due-amount {
            font-size: 9px !important;
          }

          .global-ticker-due-tag {
            font-size: 7px !important;
          }
        }
      `}</style>

      {/* Left Fixed Badge */}
      <div
        className="global-due-ticker-badge"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          background: 'var(--bg-secondary)',
          padding: '0 14px',
          height: '100%',
          zIndex: 3,
          flexShrink: 0,
          borderRight: '1px solid var(--border-color)',
          boxShadow: '4px 0 12px rgba(0, 0, 0, 0.12)'
        }}
      >
        <span
          className="global-due-ticker-dot"
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: activeDues.length > 0 ? (activeDues.some(d => d.isOverdue) ? '#EF4444' : '#F59E0B') : '#10B981',
            boxShadow: activeDues.length > 0 ? '0 0 8px #F59E0B' : '0 0 8px #10B981',
            animation: activeDues.some(d => d.isOverdue || d.isDueToday) ? 'pulse 1.5s infinite' : 'none'
          }}
        />
        <span
          className="global-due-ticker-title-desktop"
          style={{
            fontSize: 10,
            fontWeight: 900,
            color: 'var(--text-primary)',
            letterSpacing: 1,
            textTransform: 'uppercase'
          }}
        >
          {activeDues.length > 0 ? `Upcoming Dues (${activeDues.length})` : 'Dues Cleared'}
        </span>
        <span
          className="global-due-ticker-title-mobile"
          style={{
            display: 'none',
            fontSize: 8.5,
            fontWeight: 900,
            color: 'var(--text-primary)',
            letterSpacing: 0.5,
            textTransform: 'uppercase'
          }}
        >
          {activeDues.length > 0 ? `Dues (${activeDues.length})` : 'Cleared'}
        </span>
      </div>

      {/* Marquee Scrolling Area */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          overflow: 'hidden',
          flex: 1,
          height: '100%',
          position: 'relative'
        }}
      >
        {activeDues.length === 0 ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: typeof window !== 'undefined' && window.innerWidth <= 768 ? 4 : 8,
              paddingLeft: typeof window !== 'undefined' && window.innerWidth <= 768 ? 8 : 18,
              paddingRight: 8,
              fontSize: typeof window !== 'undefined' && window.innerWidth <= 768 ? 9 : 11,
              fontWeight: 600,
              color: '#10B981',
              minWidth: 0,
              flex: 1
            }}
          >
            <CheckCircle2 size={typeof window !== 'undefined' && window.innerWidth <= 768 ? 11 : 14} style={{ flexShrink: 0 }} />
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block', minWidth: 0, flex: 1, fontSize: 'inherit' }}>
            All credit card and loan payments for {MONTH_SHORT[currentMonth]} {currentYear} are completely cleared!
          </span>
          </div>
        ) : (
          <div className={`global-ticker-track ${isPaused ? 'paused' : ''}`}>
            {/* Single clean non-duplicated pass scrolling smoothly from full right edge to full left edge */}
            {activeDues.map((item, idx) => {
              const overdue = item.isOverdue;
              const dueToday = item.isDueToday;
              const badgeBg = overdue ? '#EF4444' : dueToday ? '#3B82F6' : '#F59E0B';
              const cardBorder = overdue ? 'rgba(239, 68, 68, 0.35)' : dueToday ? 'rgba(59, 130, 246, 0.35)' : 'rgba(245, 158, 11, 0.25)';
              const cardBg = overdue ? 'rgba(239, 68, 68, 0.08)' : dueToday ? 'rgba(59, 130, 246, 0.08)' : 'rgba(245, 158, 11, 0.06)';

              return (
                <div
                  key={`${item.id}-${idx}`}
                  className="global-ticker-item"
                  onClick={() => onNavigateToTab?.(item.type === 'loan' ? 'Loans & EMI' : 'Credit Cards', item.id)}
                  style={{
                    background: cardBg,
                    border: `1px solid ${cardBorder}`
                  }}
                  title={`Click to view ${item.title}`}
                >
                  <span
                    className="global-ticker-due-date"
                    style={{
                      fontSize: 9.5,
                      fontWeight: 800,
                      padding: '1.5px 6px',
                      borderRadius: 4,
                      background: badgeBg,
                      color: overdue ? '#FFFFFF' : '#000000',
                      letterSpacing: 0.5
                    }}
                  >
                    {item.dueDateStr}
                  </span>

                  <span className="global-ticker-due-title" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    {item.type === 'card' ? (
                      <CreditCard size={12} className="global-ticker-icon" style={{ color: '#38BDF8' }} />
                    ) : (
                      <Landmark size={12} className="global-ticker-icon" style={{ color: '#D97706' }} />
                    )}
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-primary)' }}>
                      {item.title}
                    </span>
                  </span>

                  <span
                    className="global-ticker-due-amount"
                    style={{
                      fontSize: 11.5,
                      fontWeight: 900,
                      color: overdue ? '#EF4444' : '#F59E0B'
                    }}
                  >
                    -₹{item.amount.toLocaleString('en-IN')}
                  </span>

                  <span
                    className="global-ticker-due-tag"
                    style={{
                      fontSize: 8.5,
                      fontWeight: 800,
                      color: overdue ? '#EF4444' : dueToday ? '#60A5FA' : '#94A3B8',
                      textTransform: 'uppercase',
                      letterSpacing: 0.5
                    }}
                  >
                    {overdue ? '• Overdue' : dueToday ? '• Due Today' : '• Due'}
                  </span>

                  <ChevronRight size={11} className="global-ticker-chevron" style={{ color: '#64748B' }} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
