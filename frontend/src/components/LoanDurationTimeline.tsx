import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarRange, List } from 'lucide-react';
import type { LoanModel } from '../services/loanService';
import { currencyService } from '../services/currencyService';

interface LoanDurationTimelineProps {
  loans: LoanModel[];
}

type TimelineRange = '1Y' | '2Y' | '3Y' | '5Y' | 'ALL';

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

export const LoanDurationTimeline: React.FC<LoanDurationTimelineProps> = ({ loans }) => {
  const [range, setRange] = useState<TimelineRange>('ALL');
  const [hoveredLoanId, setHoveredLoanId] = useState<string | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const [animVisible, setAnimVisible] = useState<boolean>(false);
  const [animKey, setAnimKey] = useState<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);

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
        return {
          loan,
          start,
          end,
          startDec: toMonthDecimal(start),
          endDec: Math.max(toMonthDecimal(start) + 0.6, toMonthDecimal(end)),
          isClosed,
          color,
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
        yearTicks: [{ year: now.getFullYear(), dec: toMonthDecimal(s) }, { year: now.getFullYear() + 1, dec: toMonthDecimal(new Date(now.getFullYear() + 1, 0, 1)) }, { year: now.getFullYear() + 2, dec: toMonthDecimal(new Date(now.getFullYear() + 2, 0, 1)) }],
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
      // Snap cleanly to Jan of start year and Jan of year after max end (small padding)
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

    // Dynamic smooth horizontal width for long timelines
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

  if (loans.length === 0) return null;

  return (
    <div ref={containerRef} className="ldt-wrapper" style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 28, width: '100%' }}>
      {/* 1. Loan Duration Timeline (Gantt-style Straight Horizontal Lines) */}
      <div className="summary-card ldt-card" style={{ padding: '20px 22px', borderRadius: 16, width: '100%', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 11, background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.16), rgba(139, 92, 246, 0.12))', border: '1px solid rgba(99, 102, 241, 0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6366F1', flexShrink: 0 }}>
              <CalendarRange size={20} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
                Loan Duration Timeline
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>
                Track when each loan started and ended
              </p>
            </div>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: 3, borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
            {(['1Y', '2Y', '3Y', '5Y', 'ALL'] as TimelineRange[]).map(opt => {
              const active = range === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => handleRangeChange(opt)}
                  style={{
                    padding: '5px 12px',
                    borderRadius: 7,
                    border: 'none',
                    background: active ? 'linear-gradient(135deg, #6366F1 0%, #7C3AED 100%)' : 'transparent',
                    color: active ? '#FFFFFF' : 'var(--text-secondary)',
                    fontSize: 11.5,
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

        {/* Sticky Y-Axis + Horizontally Scrollable Gantt Plot */}
        <div style={{ display: 'flex', width: '100%', position: 'relative' }}>
          {/* Sticky Y-Axis Loan Names Column */}
          <div style={{ width: 170, minWidth: 145, flexShrink: 0, paddingTop: 18, paddingBottom: 30, paddingRight: 10, borderRight: '1px solid var(--border-color)', zIndex: 3 }}>
            {timelineItems.map(item => {
              const isHighlighted = hoveredLoanId === item.loan.id;
              const isDimmed = hoveredLoanId !== null && !isHighlighted;
              return (
                <div
                  key={item.loan.id}
                  onMouseEnter={() => setHoveredLoanId(item.loan.id)}
                  onMouseLeave={() => { setHoveredLoanId(null); setTooltipPos(null); }}
                  style={{
                    height: 54,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    cursor: 'pointer',
                    opacity: isDimmed ? 0.42 : 1,
                    transition: 'opacity 0.2s ease'
                  }}
                  title={item.loan.name}
                >
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: item.color, flexShrink: 0, boxShadow: `0 0 0 3px ${hexToRgba(item.color, 0.18)}` }} />
                  <span style={{ fontSize: 12, fontWeight: isHighlighted ? 800 : 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {item.loan.name}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Scrollable Timeline Canvas */}
          <div
            className="ldt-scroll-area"
            style={{ flex: 1, minWidth: 0, overflowX: 'auto', overflowY: 'hidden', scrollBehavior: 'smooth', paddingLeft: 18, paddingRight: 28 }}
          >
            <div style={{ position: 'relative', width: chartWidthPx, minWidth: '100%', paddingTop: 18, paddingBottom: 30 }}>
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
                      bottom: 24,
                      left: `${leftPct}%`,
                      borderLeft: '1px dashed rgba(148, 163, 184, 0.32)',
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
                    bottom: 24,
                    left: `${nowPct}%`,
                    borderLeft: '1.5px dashed rgba(99, 102, 241, 0.55)',
                    pointerEvents: 'none',
                    zIndex: 2
                  }}
                >
                  <span style={{ position: 'absolute', top: -15, left: '50%', transform: 'translateX(-50%)', fontSize: 9, fontWeight: 800, color: '#6366F1', background: 'rgba(99, 102, 241, 0.12)', padding: '1px 5px', borderRadius: 999, whiteSpace: 'nowrap' }}>
                    Today
                  </span>
                </div>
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

                  const isHighlighted = hoveredLoanId === item.loan.id;
                  const isDimmed = hoveredLoanId !== null && !isHighlighted;
                  const delaySec = Math.min(rowIdx * 0.12, 1.2);

                  return (
                    <div
                      key={item.loan.id}
                      style={{
                        height: 54,
                        position: 'relative',
                        display: 'flex',
                        alignItems: 'center',
                        opacity: isOutOfRange ? 0.15 : isDimmed ? 0.35 : 1,
                        transition: 'opacity 0.2s ease'
                      }}
                    >
                      {!isOutOfRange && (
                        <div
                          className={`ldt-bar-wrap${animVisible ? ' is-drawn' : ''}`}
                          onMouseEnter={(e) => {
                            setHoveredLoanId(item.loan.id);
                            setTooltipPos({ x: e.clientX, y: e.clientY });
                          }}
                          onMouseMove={(e) => {
                            setTooltipPos({ x: e.clientX, y: e.clientY });
                          }}
                          onMouseLeave={() => {
                            setHoveredLoanId(null);
                            setTooltipPos(null);
                          }}
                          style={{
                            position: 'absolute',
                            left: `${visibleStartPct}%`,
                            width: `${barWidthPct}%`,
                            height: 28,
                            display: 'flex',
                            alignItems: 'center',
                            cursor: 'pointer',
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
                              height: 16,
                              background: `linear-gradient(180deg, ${hexToRgba(item.color, isHighlighted ? 0.32 : 0.2)} 0%, transparent 100%)`,
                              borderRadius: '0 0 8px 8px',
                              pointerEvents: 'none'
                            }}
                          />

                          {/* Straight Horizontal Coloured Line (Smoothly Draws Left -> Right) */}
                          <div
                            className="ldt-bar-line"
                            style={{
                              width: '100%',
                              height: isHighlighted ? 6.5 : 5,
                              borderRadius: 999,
                              background: item.color,
                              boxShadow: isHighlighted
                                ? `0 3px 14px ${hexToRgba(item.color, 0.55)}`
                                : `0 2px 8px ${hexToRgba(item.color, 0.35)}`,
                              transition: 'height 0.18s ease, box-shadow 0.18s ease'
                            }}
                          />

                          {/* Start Endpoint Dot (Filled Circle) */}
                          <div
                            className="ldt-dot-start"
                            style={{
                              position: 'absolute',
                              left: -5,
                              width: isHighlighted ? 13 : 11,
                              height: isHighlighted ? 13 : 11,
                              borderRadius: '50%',
                              background: item.color,
                              boxShadow: `0 0 0 3px ${hexToRgba(item.color, 0.24)}`,
                              transition: 'width 0.18s ease, height 0.18s ease'
                            }}
                          />

                          {/* End Endpoint Dot (White Center + Coloured Ring) */}
                          <div
                            className="ldt-dot-end"
                            style={{
                              position: 'absolute',
                              right: -5,
                              width: isHighlighted ? 13 : 11,
                              height: isHighlighted ? 13 : 11,
                              borderRadius: '50%',
                              background: '#FFFFFF',
                              border: `3px solid ${item.color}`,
                              boxSizing: 'border-box',
                              boxShadow: `0 2px 6px ${hexToRgba(item.color, 0.35)}`,
                              transition: 'width 0.18s ease, height 0.18s ease'
                            }}
                          />

                          {/* Start Month/Year Pill */}
                          <span
                            className="ldt-pill ldt-pill-start"
                            style={{
                              position: 'absolute',
                              top: -15,
                              left: 0,
                              transform: 'translateX(-15%)',
                              fontSize: 9.5,
                              fontWeight: 700,
                              color: item.color,
                              background: hexToRgba(item.color, 0.14),
                              padding: '1.5px 6px',
                              borderRadius: 6,
                              whiteSpace: 'nowrap',
                              pointerEvents: 'none'
                            }}
                          >
                            {formatMonthYear(item.start)}
                          </span>

                          {/* End Month/Year Pill (hidden if bar is super narrow to prevent overlap) */}
                          {barWidthPct >= 5 && (
                            <span
                              className="ldt-pill ldt-pill-end"
                              style={{
                                position: 'absolute',
                                top: -15,
                                right: 0,
                                transform: 'translateX(15%)',
                                fontSize: 9.5,
                                fontWeight: 700,
                                color: item.color,
                                background: hexToRgba(item.color, 0.14),
                                padding: '1.5px 6px',
                                borderRadius: 6,
                                whiteSpace: 'nowrap',
                                pointerEvents: 'none'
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
              <div style={{ position: 'absolute', left: 0, right: 0, bottom: 24, height: 1, background: 'var(--border-color)' }} />
              <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 22 }}>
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
                        fontSize: 10.5,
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
      </div>

      {/* Floating Hover Tooltip */}
      {hoveredItem && tooltipPos && (
        <div
          style={{
            position: 'fixed',
            left: Math.min(window.innerWidth - 230, tooltipPos.x + 14),
            top: Math.max(12, tooltipPos.y - 96),
            zIndex: 1400,
            pointerEvents: 'none',
            minWidth: 205,
            padding: '10px 13px',
            borderRadius: 11,
            background: 'var(--bg-card, #0F172A)',
            border: `1.5px solid ${hoveredItem.color}`,
            boxShadow: '0 10px 28px rgba(15, 23, 42, 0.28)',
            color: 'var(--text-primary)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 6 }}>
            <span style={{ width: 9, height: 9, borderRadius: '50%', background: hoveredItem.color }} />
            <strong style={{ fontSize: 12.5 }}>{hoveredItem.loan.name}</strong>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, color: 'var(--text-secondary)' }}>
            <div>Start Date: <strong style={{ color: 'var(--text-primary)' }}>{formatFullDate(hoveredItem.start)}</strong></div>
            <div>End Date: <strong style={{ color: 'var(--text-primary)' }}>{formatFullDate(hoveredItem.end)}</strong></div>
            <div>Duration: <strong style={{ color: hoveredItem.color }}>{hoveredItem.durationText}</strong></div>
            <div>Status: <strong style={{ color: hoveredItem.isClosed ? '#64748B' : '#10B981' }}>{hoveredItem.isClosed ? 'Closed' : 'Active'}</strong></div>
          </div>
        </div>
      )}

      {/* 2. Compact Full-Width Loan Details Summary Table */}
      <div className="summary-card ldt-card" style={{ padding: '18px 22px', borderRadius: 16, width: '100%', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <div style={{ width: 34, height: 34, borderRadius: 9, background: 'rgba(99, 102, 241, 0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6366F1' }}>
            <List size={18} />
          </div>
          <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 800, color: 'var(--text-primary)' }}>
            Loan Details ({timelineItems.length})
          </h3>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-color)', textAlign: 'left' }}>
                <th style={{ padding: '10px 12px', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Loan</th>
                <th style={{ padding: '10px 12px', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Lender</th>
                <th style={{ padding: '10px 12px', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Start Date</th>
                <th style={{ padding: '10px 12px', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>End Date</th>
                <th style={{ padding: '10px 12px', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Principal Amount</th>
                <th style={{ padding: '10px 12px', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', textAlign: 'right' }}>Status</th>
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
                    <td style={{ padding: '11px 12px', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                        <span style={{ width: 9, height: 9, borderRadius: '50%', background: item.color, flexShrink: 0 }} />
                        <span>{item.loan.name}</span>
                      </span>
                    </td>
                    <td style={{ padding: '11px 12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                      {item.loan.lender || '—'}
                    </td>
                    <td style={{ padding: '11px 12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                      {formatMonthYear(item.start)}
                    </td>
                    <td style={{ padding: '11px 12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                      {formatMonthYear(item.end)}
                    </td>
                    <td style={{ padding: '11px 12px', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                      {currencyService.format(item.loan.principal || 0)}
                    </td>
                    <td style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '3px 10px',
                          borderRadius: 999,
                          fontSize: 11,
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
    </div>
  );
};
