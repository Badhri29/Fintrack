import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarRange, List } from 'lucide-react';
import type { LoanModel } from '../services/loanService';
import { calculateLoanEMIs } from '../services/loanService';
import { currencyService } from '../services/currencyService';

interface LoanDurationTimelineProps {
  loans: LoanModel[];
  section?: 'all' | 'timeline' | 'details';
}

type TimelineRange = '1Y' | '2Y' | '3Y' | '5Y' | 'ALL';

const ROW_HEIGHT = 36;

const LOAN_COLORS = [
  '#2563EB', // Blue
  '#10B981', // Emerald Green
  '#F97316', // Orange
  '#7C3AED', // Purple
  '#EC4899', // Rose Pink
  '#06B6D4', // Cyan
  '#EAB308', // Amber Gold
  '#14B8A6', // Teal
  '#6366F1', // Indigo
  '#EF4444', // Red
  '#84CC16', // Lime
  '#0EA5E9'  // Sky Blue
];

function parseIsoDate(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const parts = dateStr.trim().split(/[-/]/);
  if (parts.length === 3) {
    const a = Number(parts[0]);
    const b = Number(parts[1]);
    const c = Number(parts[2]);
    if (a > 1900 && b >= 1 && b <= 12 && c >= 1 && c <= 31) {
      return new Date(a, b - 1, c);
    }
    if (c > 1900 && b >= 1 && b <= 12 && a >= 1 && a <= 31) {
      return new Date(c, b - 1, a);
    }
  }
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? null : d;
}

function formatMonthYear(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function formatMonthYearFromDec(dec: number): string {
  const yr = Math.floor(dec / 12);
  const mo = Math.max(0, Math.min(11, Math.floor(dec % 12)));
  return new Date(yr, mo, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function formatFullDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDuration(start: Date, end: Date): string {
  const totalMonths = Math.max(
    1,
    (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()) + (end.getDate() >= start.getDate() ? 0 : -1) + 1
  );
  const yrs = Math.floor(totalMonths / 12);
  const mos = totalMonths % 12;
  if (yrs > 0 && mos > 0) return `${yrs} yr${yrs > 1 ? 's' : ''} ${mos} mo${mos > 1 ? 's' : ''} (${totalMonths} mo)`;
  if (yrs > 0) return `${yrs} yr${yrs > 1 ? 's' : ''} (${totalMonths} mo)`;
  return `${totalMonths} mo${totalMonths > 1 ? 's' : ''}`;
}

function toMonthDecimal(d: Date): number {
  return d.getFullYear() * 12 + d.getMonth() + (d.getDate() - 1) / 31;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const LoanDurationTimeline: React.FC<LoanDurationTimelineProps> = ({ loans, section = 'all' }) => {
  const showTimeline = section === 'all' || section === 'timeline';
  const showDetails = section === 'all' || section === 'details';
  const [range, setRange] = useState<TimelineRange>('ALL');
  // Hovering a loan name (Y-axis or details table) highlights that loan & shows its coloured details box
  const [hoveredLoanId, setHoveredLoanId] = useState<string | null>(null);
  const [nameTooltipPos, setNameTooltipPos] = useState<{ x: number; y: number } | null>(null);
  // Hovering inside the timeline chart shows a vertical crosshair line + summed EMI of all crossing loans
  const [crosshair, setCrosshair] = useState<{ pct: number; dec: number; clientX: number; clientY: number } | null>(null);
  const [animVisible, setAnimVisible] = useState<boolean>(false);
  const [animKey, setAnimKey] = useState<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<HTMLDivElement>(null);

  // Trigger smooth left->right line-draw animation once the chart scrolls into view
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some(e => e.isIntersecting)) {
          setAnimVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Replay smooth drawing animation whenever filtered loans list actually changes
  const loansSignature = useMemo(() => loans.map(l => l.id).join('|'), [loans]);
  const prevSigRef = useRef<string>(loansSignature);
  useEffect(() => {
    if (prevSigRef.current === loansSignature) return;
    prevSigRef.current = loansSignature;
    if (!animVisible) return;
    setAnimKey(k => k + 1);
    setAnimVisible(false);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => setAnimVisible(true));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loansSignature]);

  const handleRangeChange = (next: TimelineRange) => {
    setRange(next);
    setCrosshair(null);
    setAnimVisible(false);
    requestAnimationFrame(() => {
      setAnimKey(k => k + 1);
      requestAnimationFrame(() => setAnimVisible(true));
    });
  };

  const timelineItems = useMemo(() => {
    return loans
      .map((loan, idx) => {
        const start = parseIsoDate(loan.startDate);
        let end = parseIsoDate(loan.endDate);
        if (!start) return null;
        if (!end || end < start) {
          const months = Math.max(1, Number(loan.tenureMonths) || 12);
          end = new Date(start.getFullYear(), start.getMonth() + months - 1, start.getDate());
        }
        const isClosed = loan.status === 'closed';
        const color = LOAN_COLORS[idx % LOAN_COLORS.length];
        const emiMetrics = calculateLoanEMIs(loan);
        return {
          loan,
          start,
          end,
          startDec: toMonthDecimal(start),
          endDec: Math.max(toMonthDecimal(start) + 0.6, toMonthDecimal(end)),
          isClosed,
          color,
          emi: Math.max(0, Number(emiMetrics.emi) || 0),
          durationText: formatDuration(start, end)
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => a.start.getTime() - b.start.getTime());
  }, [loans]);

  // Compute X-axis window based on selected range filter
  const { minDec, maxDec, yearTicks, monthTicks, chartWidthPx, showMonthlyTicks } = useMemo(() => {
    const now = new Date();
    const nowDec = toMonthDecimal(now);

    if (timelineItems.length === 0) {
      const s = new Date(now.getFullYear(), 0, 1);
      const e = new Date(now.getFullYear() + 2, 11, 31);
      return {
        minDec: toMonthDecimal(s),
        maxDec: toMonthDecimal(e),
        yearTicks: [
          { year: now.getFullYear(), dec: toMonthDecimal(s) },
          { year: now.getFullYear() + 1, dec: toMonthDecimal(new Date(now.getFullYear() + 1, 0, 1)) },
          { year: now.getFullYear() + 2, dec: toMonthDecimal(new Date(now.getFullYear() + 2, 0, 1)) }
        ],
        monthTicks: [] as { label: string; dec: number }[],
        chartWidthPx: 900,
        showMonthlyTicks: false
      };
    }

    let minVal = Math.min(...timelineItems.map(i => i.startDec));
    let maxVal = Math.max(...timelineItems.map(i => i.endDec));

    if (range !== 'ALL') {
      const yearsMap: Record<Exclude<TimelineRange, 'ALL'>, number> = {
        '1Y': 1,
        '2Y': 2,
        '3Y': 3,
        '5Y': 5
      };
      const spanMonths = yearsMap[range] * 12;
      if (range === '1Y') {
        minVal = Math.floor(nowDec) - 6;
        maxVal = minVal + spanMonths;
      } else if (range === '2Y') {
        minVal = Math.floor(nowDec) - 10;
        maxVal = minVal + spanMonths;
      } else {
        minVal = Math.floor(nowDec) - 12;
        maxVal = minVal + spanMonths;
      }
    } else {
      minVal = Math.floor(minVal / 12) * 12;
      maxVal = (Math.floor(maxVal / 12) + 1) * 12;
    }

    const totalMonths = Math.max(12, maxVal - minVal);
    const startYear = Math.floor(minVal / 12);
    const endYear = Math.ceil(maxVal / 12);

    const yTicks: { year: number; dec: number }[] = [];
    for (let y = startYear; y <= endYear; y++) {
      const d = y * 12;
      if (d >= minVal - 0.1 && d <= maxVal + 0.1) {
        yTicks.push({ year: y, dec: d });
      }
    }

    const showMonthly = range === '1Y' || range === '2Y';
    const mTicks: { label: string; dec: number }[] = [];
    if (showMonthly) {
      const step = range === '1Y' ? 1 : 2;
      for (let m = Math.ceil(minVal); m <= Math.floor(maxVal); m += step) {
        const yr = Math.floor(m / 12);
        const mo = m % 12;
        const dt = new Date(yr, mo, 1);
        mTicks.push({
          label: dt.toLocaleDateString('en-US', { month: 'short', year: mo === 0 ? '2-digit' : undefined }),
          dec: m
        });
      }
    }

    const pxPerMonth = range === '1Y' ? 76 : range === '2Y' ? 42 : range === '3Y' ? 28 : range === '5Y' ? 18 : Math.max(16, Math.min(28, 1080 / totalMonths));
    const widthPx = Math.max(760, Math.round(totalMonths * pxPerMonth));

    return {
      minDec: minVal,
      maxDec: maxVal,
      yearTicks: yTicks,
      monthTicks: mTicks,
      chartWidthPx: widthPx,
      showMonthlyTicks: showMonthly
    };
  }, [timelineItems, range]);

  const totalDecSpan = Math.max(1, maxDec - minDec);
  const toPct = (dec: number) => ((dec - minDec) / totalDecSpan) * 100;
  const nowPct = toPct(toMonthDecimal(new Date()));
  const hoveredItem = hoveredLoanId ? timelineItems.find(i => i.loan.id === hoveredLoanId) || null : null;

  // Loans crossed by the vertical crosshair line + their combined monthly EMI
  const crosshairSummary = useMemo(() => {
    if (!crosshair) return null;
    const crossing = timelineItems.filter(i => crosshair.dec >= i.startDec && crosshair.dec <= i.endDec);
    const totalEmi = Math.round(crossing.reduce((sum, i) => sum + i.emi, 0));
    return {
      dateLabel: formatMonthYearFromDec(crosshair.dec),
      count: crossing.length,
      totalEmi,
      crossingIds: new Set(crossing.map(c => c.loan.id))
    };
  }, [crosshair, timelineItems]);

  const handlePlotMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = plotRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const relX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const pct = rect.width > 0 ? (relX / rect.width) * 100 : 0;
    const dec = minDec + (pct / 100) * totalDecSpan;
    setCrosshair({ pct, dec, clientX: e.clientX, clientY: e.clientY });
  };

  if (loans.length === 0) return null;

  return (
    <div ref={containerRef} className="ldt-wrapper" style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: section === 'timeline' ? 0 : 24, marginBottom: section === 'timeline' ? 20 : 0, width: '100%' }}>
      {/* 1. Loan Duration Timeline (Compact Gantt-style Straight Horizontal Lines) */}
      {showTimeline && (
      <div className="summary-card ldt-card" style={{ padding: '16px 20px', borderRadius: 16, width: '100%', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: typeof window !== 'undefined' && window.innerWidth <= 768 ? 'nowrap' : 'wrap', gap: typeof window !== 'undefined' && window.innerWidth <= 768 ? 6 : 10, marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: typeof window !== 'undefined' && window.innerWidth <= 768 ? 6 : 10, minWidth: 0, flex: 1 }}>
            <div className="ldt-icon-box" style={{ width: typeof window !== 'undefined' && window.innerWidth <= 768 ? 24 : 34, height: typeof window !== 'undefined' && window.innerWidth <= 768 ? 24 : 34, borderRadius: 8, background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.16), rgba(139, 92, 246, 0.12))', border: '1px solid rgba(99, 102, 241, 0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6366F1', flexShrink: 0 }}>
              <CalendarRange size={typeof window !== 'undefined' && window.innerWidth <= 768 ? 13 : 17} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <h3 className="ldt-title" style={{ margin: 0, fontSize: typeof window !== 'undefined' && window.innerWidth <= 768 ? 11.5 : 15, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Loan Duration Timeline
              </h3>
              <p className="ldt-subtitle" style={{ margin: '1px 0 0', fontSize: 11, color: 'var(--text-muted)' }}>
                Hover a loan name for details • Move across chart for combined monthly EMI
              </p>
            </div>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: typeof window !== 'undefined' && window.innerWidth <= 768 ? 2 : 3, padding: 2, borderRadius: 9, background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', flexShrink: 0 }}>
            {(['1Y', '2Y', '3Y', '5Y', 'ALL'] as TimelineRange[]).map(opt => {
              const active = range === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => handleRangeChange(opt)}
                  style={{
                    padding: typeof window !== 'undefined' && window.innerWidth <= 768 ? '3px 6px' : '4px 10px',
                    fontSize: typeof window !== 'undefined' && window.innerWidth <= 768 ? 9.5 : 11,
                    borderRadius: 6,
                    border: 'none',
                    background: active ? 'linear-gradient(135deg, #6366F1 0%, #7C3AED 100%)' : 'transparent',
                    color: active ? '#FFFFFF' : 'var(--text-secondary)',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: active ? '0 3px 10px rgba(99, 102, 241, 0.35)' : 'none',
                    transition: 'all 0.2s ease'
                  }}
                >
                  {opt === 'ALL' ? 'All' : opt}
                </button>
              );
            })}
          </div>
        </div>

        {/* Desktop Horizontal Gantt Chart (Sticky Y-Axis + Horizontally Scrollable Plot) */}
        <div className="ldt-chart-body ldt-desktop-chart" style={{ display: 'flex', width: '100%', position: 'relative' }}>
          {/* Sticky Y-Axis Loan Names Column (Compact Font so full names fit clearly) */}
          <div className="ldt-yaxis-col" style={{ width: 195, minWidth: 160, flexShrink: 0, paddingTop: 14, paddingBottom: 24, paddingRight: 10, borderRight: '1px solid var(--border-color)', zIndex: 3 }}>
            {timelineItems.map(item => {
              const isHighlighted = hoveredLoanId === item.loan.id;
              const isDimmed = hoveredLoanId !== null && !isHighlighted;
              return (
                <div
                  key={item.loan.id}
                  onMouseEnter={(e) => {
                    setHoveredLoanId(item.loan.id);
                    setNameTooltipPos({ x: e.clientX, y: e.clientY });
                  }}
                  onMouseMove={(e) => {
                    setNameTooltipPos({ x: e.clientX, y: e.clientY });
                  }}
                  onMouseLeave={() => {
                    setHoveredLoanId(null);
                    setNameTooltipPos(null);
                  }}
                  style={{
                    height: ROW_HEIGHT,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    padding: '0 6px',
                    borderRadius: 6,
                    cursor: 'pointer',
                    background: isHighlighted ? hexToRgba(item.color, 0.14) : 'transparent',
                    opacity: isDimmed ? 0.42 : 1,
                    transition: 'opacity 0.2s ease, background 0.18s ease'
                  }}
                >
                  <span style={{ width: 7.5, height: 7.5, borderRadius: '50%', background: item.color, flexShrink: 0, boxShadow: `0 0 0 2.5px ${hexToRgba(item.color, 0.2)}` }} />
                  <span style={{ fontSize: 9.5, lineHeight: 1.15, fontWeight: isHighlighted ? 800 : 600, color: isHighlighted ? item.color : 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {item.loan.name}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Scrollable Timeline Canvas */}
          <div
            className="ldt-scroll-area"
            style={{ flex: 1, minWidth: 0, overflowX: 'auto', overflowY: 'hidden', scrollBehavior: 'smooth', paddingLeft: 16, paddingRight: 24 }}
          >
            <div
              ref={plotRef}
              onMouseMove={handlePlotMouseMove}
              onMouseLeave={() => setCrosshair(null)}
              style={{ position: 'relative', width: chartWidthPx, minWidth: '100%', paddingTop: 14, paddingBottom: 24, cursor: 'crosshair' }}
            >
              {/* Vertical Dashed Gridlines */}
              {(showMonthlyTicks ? monthTicks : yearTicks.map(t => ({ label: String(t.year), dec: t.dec }))).map((tick, idx) => {
                const leftPct = toPct(tick.dec);
                if (leftPct < 0 || leftPct > 100) return null;
                return (
                  <div
                    key={idx}
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 20,
                      left: `${leftPct}%`,
                      borderLeft: '1px dashed rgba(148, 163, 184, 0.3)',
                      pointerEvents: 'none'
                    }}
                  />
                );
              })}

              {/* Subtle "Today" Marker Line */}
              {nowPct >= 0 && nowPct <= 100 && (
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 20,
                    left: `${nowPct}%`,
                    borderLeft: '1.5px dashed rgba(99, 102, 241, 0.45)',
                    pointerEvents: 'none',
                    zIndex: 2
                  }}
                >
                  <span style={{ position: 'absolute', top: -13, left: '50%', transform: 'translateX(-50%)', fontSize: 8.5, fontWeight: 800, color: '#6366F1', background: 'rgba(99, 102, 241, 0.12)', padding: '1px 5px', borderRadius: 999, whiteSpace: 'nowrap' }}>
                    Today
                  </span>
                </div>
              )}

              {/* Interactive Vertical Crosshair Line Following Cursor */}
              {crosshair && (
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 20,
                    left: `${crosshair.pct}%`,
                    borderLeft: '1.5px solid rgba(99, 102, 241, 0.85)',
                    boxShadow: '0 0 8px rgba(99, 102, 241, 0.35)',
                    pointerEvents: 'none',
                    zIndex: 4
                  }}
                />
              )}

              {/* Straight Horizontal Loan Duration Lines */}
              <div key={animKey} style={{ position: 'relative', zIndex: 2 }}>
                {timelineItems.map((item, rowIdx) => {
                  const rawStartPct = toPct(item.startDec);
                  const rawEndPct = toPct(item.endDec);
                  const visibleStartPct = Math.max(0, Math.min(100, rawStartPct));
                  const visibleEndPct = Math.max(0, Math.min(100, rawEndPct));
                  const isOutOfRange = rawEndPct < 0 || rawStartPct > 100;
                  const barWidthPct = Math.max(isOutOfRange ? 0 : 1.2, visibleEndPct - visibleStartPct);

                  const isNameHighlighted = hoveredLoanId === item.loan.id;
                  const isCrossed = Boolean(crosshairSummary && crosshairSummary.crossingIds.has(item.loan.id));
                  const isHighlighted = isNameHighlighted || isCrossed;
                  const isDimmed = hoveredLoanId !== null
                    ? !isNameHighlighted
                    : (crosshairSummary !== null && crosshairSummary.count > 0 && !isCrossed);
                  const delaySec = Math.min(rowIdx * 0.1, 1.0);

                  return (
                    <div
                      key={item.loan.id}
                      style={{
                        height: ROW_HEIGHT,
                        position: 'relative',
                        display: 'flex',
                        alignItems: 'center',
                        opacity: isOutOfRange ? 0.15 : isDimmed ? 0.32 : 1,
                        transition: 'opacity 0.16s ease'
                      }}
                    >
                      {!isOutOfRange && (
                        <div
                          className={`ldt-bar-wrap${animVisible ? ' is-drawn' : ''}`}
                          style={{
                            position: 'absolute',
                            left: `${visibleStartPct}%`,
                            width: `${barWidthPct}%`,
                            height: 22,
                            display: 'flex',
                            alignItems: 'center',
                            pointerEvents: 'none',
                            ['--ldt-delay' as any]: `${delaySec}s`
                          }}
                        >
                          {/* Subtle Soft Gradient Glow Underneath Straight Line */}
                          <div
                            className="ldt-bar-glow"
                            style={{
                              position: 'absolute',
                              left: 0,
                              right: 0,
                              top: '50%',
                              height: 11,
                              background: `linear-gradient(180deg, ${hexToRgba(item.color, isHighlighted ? 0.3 : 0.16)} 0%, transparent 100%)`,
                              borderRadius: '0 0 6px 6px'
                            }}
                          />

                          {/* Straight Horizontal Coloured Line (Smoothly Draws Left -> Right) */}
                          <div
                            className="ldt-bar-line"
                            style={{
                              width: '100%',
                              height: isHighlighted ? 5.5 : 4,
                              borderRadius: 999,
                              background: item.color,
                              boxShadow: isHighlighted
                                ? `0 2px 12px ${hexToRgba(item.color, 0.55)}`
                                : `0 1px 6px ${hexToRgba(item.color, 0.32)}`,
                              transition: 'height 0.15s ease, box-shadow 0.15s ease'
                            }}
                          />

                          {/* Start Endpoint Dot (Filled Circle) */}
                          <div
                            className="ldt-dot-start"
                            style={{
                              position: 'absolute',
                              left: -4,
                              width: isHighlighted ? 11 : 9,
                              height: isHighlighted ? 11 : 9,
                              borderRadius: '50%',
                              background: item.color,
                              boxShadow: `0 0 0 2.5px ${hexToRgba(item.color, 0.24)}`
                            }}
                          />

                          {/* End Endpoint Dot (White Center + Coloured Ring) */}
                          <div
                            className="ldt-dot-end"
                            style={{
                              position: 'absolute',
                              right: -4,
                              width: isHighlighted ? 11 : 9,
                              height: isHighlighted ? 11 : 9,
                              borderRadius: '50%',
                              background: '#FFFFFF',
                              border: `2.5px solid ${item.color}`,
                              boxSizing: 'border-box',
                              boxShadow: `0 1px 5px ${hexToRgba(item.color, 0.35)}`
                            }}
                          />

                          {/* Start Month/Year Pill */}
                          <span
                            className="ldt-pill ldt-pill-start"
                            style={{
                              position: 'absolute',
                              top: -11,
                              left: 0,
                              transform: 'translateX(-15%)',
                              fontSize: 8.5,
                              fontWeight: 700,
                              color: item.color,
                              background: hexToRgba(item.color, 0.14),
                              padding: '1px 5px',
                              borderRadius: 5,
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {formatMonthYear(item.start)}
                          </span>

                          {/* End Month/Year Pill */}
                          {barWidthPct >= 5 && (
                            <span
                              className="ldt-pill ldt-pill-end"
                              style={{
                                position: 'absolute',
                                top: -11,
                                right: 0,
                                transform: 'translateX(15%)',
                                fontSize: 8.5,
                                fontWeight: 700,
                                color: item.color,
                                background: hexToRgba(item.color, 0.14),
                                padding: '1px 5px',
                                borderRadius: 5,
                                whiteSpace: 'nowrap'
                              }}
                            >
                              {formatMonthYear(item.end)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* X-Axis Bottom Line + Year / Month Labels */}
              <div style={{ position: 'absolute', left: 0, right: 0, bottom: 20, height: 1, background: 'var(--border-color)' }} />
              <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 18 }}>
                {(showMonthlyTicks ? monthTicks : yearTicks.map(t => ({ label: String(t.year), dec: t.dec }))).map((tick, idx) => {
                  const leftPct = toPct(tick.dec);
                  if (leftPct < 0 || leftPct > 100) return null;
                  return (
                    <span
                      key={idx}
                      style={{
                        position: 'absolute',
                        left: `${leftPct}%`,
                        transform: 'translateX(-50%)',
                        fontSize: 10,
                        fontWeight: 600,
                        color: 'var(--text-muted)',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {tick.label}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Mobile Vertical Timeline (Years on Left Y-axis, Straight Vertical Coloured Lines Top -> Bottom, No Left Names) */}
        <div className="ldt-mobile-vertical-chart">
          <div style={{ display: 'flex', position: 'relative', height: Math.max(240, Math.min(360, yearTicks.length * 56)), width: '100%', paddingTop: 10, paddingBottom: 10 }}>
            {/* Years along left axis */}
            <div style={{ width: 38, flexShrink: 0, position: 'relative', borderRight: '1px solid var(--border-color)' }}>
              {yearTicks.map((tick, idx) => {
                const topPct = toPct(tick.dec);
                if (topPct < 0 || topPct > 100) return null;
                return (
                  <span
                    key={idx}
                    style={{
                      position: 'absolute',
                      top: `${topPct}%`,
                      right: 6,
                      transform: 'translateY(-50%)',
                      fontSize: 9,
                      fontWeight: 700,
                      color: 'var(--text-muted)',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {tick.year}
                  </span>
                );
              })}
            </div>

            {/* Vertical Lines Plot */}
            <div style={{ flex: 1, minWidth: 0, position: 'relative', display: 'flex', justifyContent: 'space-evenly', alignItems: 'stretch', paddingLeft: 6, paddingRight: 6 }}>
              {/* Horizontal dashed year gridlines */}
              {yearTicks.map((tick, idx) => {
                const topPct = toPct(tick.dec);
                if (topPct < 0 || topPct > 100) return null;
                return (
                  <div
                    key={idx}
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      top: `${topPct}%`,
                      borderTop: '1px dashed rgba(148, 163, 184, 0.28)',
                      pointerEvents: 'none'
                    }}
                  />
                );
              })}

              {/* Today horizontal line */}
              {nowPct >= 0 && nowPct <= 100 && (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: `${nowPct}%`,
                    borderTop: '1.5px dashed rgba(99, 102, 241, 0.55)',
                    pointerEvents: 'none',
                    zIndex: 2
                  }}
                />
              )}

              {/* One straight vertical coloured line per loan */}
              {timelineItems.map((item, idx) => {
                const rawTop = toPct(item.startDec);
                const rawBot = toPct(item.endDec);
                const topPct = Math.max(0, Math.min(100, rawTop));
                const botPct = Math.max(0, Math.min(100, rawBot));
                const hPct = Math.max(4, botPct - topPct);
                const isSelected = hoveredLoanId === item.loan.id;
                const delaySec = Math.min(idx * 0.08, 0.8);
                return (
                  <div
                    key={item.loan.id}
                    onClick={() => setHoveredLoanId(prev => prev === item.loan.id ? null : item.loan.id)}
                    style={{ flex: 1, maxWidth: 26, position: 'relative', height: '100%', cursor: 'pointer', zIndex: 3 }}
                  >
                    <div
                      className="ldt-vbar-line"
                      style={{
                        position: 'absolute',
                        top: `${topPct}%`,
                        height: `${hPct}%`,
                        left: '50%',
                        width: isSelected ? 6 : 4,
                        transform: 'translateX(-50%)',
                        borderRadius: 999,
                        background: item.color,
                        boxShadow: isSelected ? `0 0 10px ${hexToRgba(item.color, 0.65)}` : `0 1px 4px ${hexToRgba(item.color, 0.35)}`,
                        ['--ldt-delay' as any]: `${delaySec}s`
                      }}
                    >
                      <span style={{ position: 'absolute', top: -4, left: '50%', transform: 'translateX(-50%)', width: 9, height: 9, borderRadius: '50%', background: item.color }} />
                      <span style={{ position: 'absolute', bottom: -4, left: '50%', transform: 'translateX(-50%)', width: 9, height: 9, borderRadius: '50%', background: '#FFF', border: `2.5px solid ${item.color}`, boxSizing: 'border-box' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Tapped loan quick info strip on mobile */}
          {hoveredItem && (
            <div style={{ marginTop: 8, padding: '7px 10px', borderRadius: 9, background: hexToRgba(hoveredItem.color, 0.12), border: `1px solid ${hoveredItem.color}`, fontSize: 10.5, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span style={{ fontWeight: 800, color: hoveredItem.color }}>{hoveredItem.loan.name}</span>
              <span style={{ color: 'var(--text-secondary)' }}>{formatMonthYear(hoveredItem.start)} → {formatMonthYear(hoveredItem.end)}</span>
              <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{currencyService.format(hoveredItem.emi)}/mo</span>
            </div>
          )}
        </div>
      </div>
      )}

      {/* Tooltip 1: Vertical Crosshair Combined Monthly EMI (inside graph hover) */}
      {crosshair && crosshairSummary && crosshairSummary.count > 0 && (
        <div
          style={{
            position: 'fixed',
            left: Math.min(window.innerWidth - 210, crosshair.clientX + 14),
            top: Math.max(12, crosshair.clientY - 76),
            zIndex: 1400,
            pointerEvents: 'none',
            minWidth: 182,
            padding: '9px 12px',
            borderRadius: 11,
            background: 'var(--bg-card, #0F172A)',
            border: '1.5px solid #6366F1',
            boxShadow: '0 10px 26px rgba(99, 102, 241, 0.28)',
            color: 'var(--text-primary)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 4 }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: '#6366F1' }}>{crosshairSummary.dateLabel}</span>
            <span style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--text-muted)', background: 'rgba(99, 102, 241, 0.12)', padding: '1px 6px', borderRadius: 999 }}>
              {crosshairSummary.count} loan{crosshairSummary.count > 1 ? 's' : ''}
            </span>
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-secondary)', marginBottom: 1 }}>
            {crosshairSummary.count > 1 ? 'Combined Monthly EMI' : 'Monthly EMI'}
          </div>
          <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>
            {currencyService.format(crosshairSummary.totalEmi)}
            <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)' }}> / mo</span>
          </div>
        </div>
      )}

      {/* Tooltip 2: Individual Loan Details Box (hovering left Y-axis loan name) */}
      {hoveredItem && nameTooltipPos && (
        <div
          style={{
            position: 'fixed',
            left: Math.min(window.innerWidth - 235, nameTooltipPos.x + 14),
            top: Math.max(12, nameTooltipPos.y - 60),
            zIndex: 1450,
            pointerEvents: 'none',
            minWidth: 210,
            padding: '10px 13px',
            borderRadius: 12,
            background: `linear-gradient(145deg, ${hexToRgba(hoveredItem.color, 0.18)} 0%, var(--bg-card, #0F172A) 72%)`,
            backdropFilter: 'blur(10px)',
            border: `1.5px solid ${hoveredItem.color}`,
            boxShadow: `0 12px 28px ${hexToRgba(hoveredItem.color, 0.25)}`,
            color: 'var(--text-primary)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 6 }}>
            <span style={{ width: 9, height: 9, borderRadius: '50%', background: hoveredItem.color, boxShadow: `0 0 0 3px ${hexToRgba(hoveredItem.color, 0.22)}` }} />
            <strong style={{ fontSize: 12 }}>{hoveredItem.loan.name}</strong>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2.5, fontSize: 10.5, color: 'var(--text-secondary)' }}>
            <div>Start Date: <strong style={{ color: 'var(--text-primary)' }}>{formatFullDate(hoveredItem.start)}</strong></div>
            <div>End Date: <strong style={{ color: 'var(--text-primary)' }}>{formatFullDate(hoveredItem.end)}</strong></div>
            <div>Duration: <strong style={{ color: hoveredItem.color }}>{hoveredItem.durationText}</strong></div>
            <div>Loan Amount: <strong style={{ color: 'var(--text-primary)' }}>{currencyService.format(Number(hoveredItem.loan.principal) || 0)}</strong></div>
            <div>Monthly EMI: <strong style={{ color: 'var(--text-primary)' }}>{currencyService.format(hoveredItem.emi)}</strong></div>
            <div>Status: <strong style={{ color: hoveredItem.isClosed ? '#64748B' : '#10B981' }}>{hoveredItem.isClosed ? 'Closed' : 'Active'}</strong></div>
          </div>
        </div>
      )}

      {/* 2. Compact Full-Width Loan Details Summary Table */}
      {showDetails && (
      <div className="summary-card ldt-card" style={{ padding: '16px 20px', borderRadius: 16, width: '100%', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <div style={{ width: 32, height: 32, borderRadius: 9, background: 'rgba(99, 102, 241, 0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6366F1' }}>
            <List size={17} />
          </div>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: 'var(--text-primary)' }}>
            Loan Details ({timelineItems.length})
          </h3>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-color)', textAlign: 'left' }}>
                <th style={{ padding: '9px 12px', fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Loan</th>
                <th style={{ padding: '9px 12px', fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Lender</th>
                <th style={{ padding: '9px 12px', fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Start Date</th>
                <th style={{ padding: '9px 12px', fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>End Date</th>
                <th style={{ padding: '9px 12px', fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Principal Amount</th>
                <th style={{ padding: '9px 12px', fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>EMI</th>
                <th style={{ padding: '9px 12px', fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', textAlign: 'right' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {timelineItems.map(item => {
                const isHighlighted = hoveredLoanId === item.loan.id;
                return (
                  <tr
                    key={item.loan.id}
                    onMouseEnter={() => setHoveredLoanId(item.loan.id)}
                    onMouseLeave={() => setHoveredLoanId(null)}
                    style={{
                      borderBottom: '1px solid var(--border-color)',
                      background: isHighlighted ? hexToRgba(item.color, 0.08) : 'transparent',
                      transition: 'background 0.18s ease',
                      cursor: 'pointer'
                    }}
                  >
                    <td style={{ padding: '10px 12px', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ width: 8.5, height: 8.5, borderRadius: '50%', background: item.color, flexShrink: 0 }} />
                        <span>{item.loan.name}</span>
                      </span>
                    </td>
                    <td style={{ padding: '10px 12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                      {item.loan.lender || '—'}
                    </td>
                    <td style={{ padding: '10px 12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                      {formatMonthYear(item.start)}
                    </td>
                    <td style={{ padding: '10px 12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                      {formatMonthYear(item.end)}
                    </td>
                    <td style={{ padding: '10px 12px', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                      {currencyService.format(item.loan.principal || 0)}
                    </td>
                    <td style={{ padding: '10px 12px', fontWeight: 700, color: '#6366F1', whiteSpace: 'nowrap' }}>
                      {currencyService.format(item.emi)}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '2.5px 9px',
                          borderRadius: 999,
                          fontSize: 10.5,
                          fontWeight: 700,
                          background: item.isClosed ? 'rgba(100, 116, 139, 0.14)' : 'rgba(16, 185, 129, 0.14)',
                          color: item.isClosed ? '#64748B' : '#059669'
                        }}
                      >
                        {item.isClosed ? 'Closed' : 'Active'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}
    </div>
  );
};
