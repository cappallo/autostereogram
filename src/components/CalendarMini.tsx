import { useState } from 'react';
import { cn } from '../lib/utils';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { PUZZLE_SOURCES, CROSSWORD_LONG_PRESS_DELAY, CROSSWORD_LONG_PRESS_MOVEMENT_THRESHOLD } from '@/lib/constants';
import { randomColor } from '@/lib/utils';
import { HelpCircle } from 'lucide-react';

// Types
type PuzzleProgressData = {
  currentUserSolved: boolean;
  currentUserProgress: number | null;
  currentUserTime: number | null;
  currentUserCollaborated: boolean;
  otherUsersSolved: boolean;
  otherUsersPartial: boolean;
  solvesCount?: number;
  hasPerfectStar?: boolean;
};

// Helper function to format solve time
function formatSolveTime(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

// Progress wheel component
function ProgressWheel({ percentage, className }: { percentage: number; className?: string }) {
  const radius = 6;
  const circumference = 2 * Math.PI * radius;
  const strokeDasharray = circumference;
  const strokeDashoffset = circumference - (percentage / 100) * circumference;

  return (
    <svg width="16" height="16" className={className}>
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        opacity="0.2"
      />
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        strokeDasharray={strokeDasharray}
        strokeDashoffset={strokeDashoffset}
        transform="rotate(-90 8 8)"
        className="transition-all duration-300"
      />
    </svg>
  );
}

// Cooperation icon component
function CooperationIcon({ className }: { className?: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" className={className} fill="currentColor">
      <path d="M6 1a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM3.5 6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM6 7a3 3 0 0 0-3 3v1h6v-1a3 3 0 0 0-3-3z" />
    </svg>
  );
}

// Smooth, tiny donut using CSS conic-gradient (no extra deps)
function SharesDonut({ segments, size = 20, stroke = 5 }: { segments: Array<{ value: number; color: string }>; size?: number; stroke?: number }) {
  const total = Math.max(0, segments.reduce((sum, s) => sum + Math.max(0, s.value), 0));
  if (!total) return null;
  let acc = 0;
  const stops: string[] = [];
  for (const seg of segments) {
    const pct = (Math.max(0, seg.value) / total) * 100;
    if (pct <= 0) continue;
    const start = acc;
    const end = acc + pct;
    stops.push(`${seg.color} ${start}% ${end}%`);
    acc = end;
  }
  // add subtle track for any leftover
  if (acc < 100) {
    stops.push(`#e5e7eb ${acc}% 100%`);
  }
  const trackMask = `radial-gradient(farthest-side,#0000 calc(50% - ${stroke}px),#000 calc(50% - ${stroke}px))`;
  const style: React.CSSProperties = {
    width: size,
    height: size,
    background: `conic-gradient(${stops.join(',')})`,
    WebkitMask: trackMask,
    mask: trackMask,
    borderRadius: '50%',
    display: 'inline-block',
  };
  return <span style={style} aria-hidden="true" />;
}

// Removed custom palette in favor of global randomColor(seed)

type LongPressButton = HTMLButtonElement & {
  _lpStart?: { x: number; y: number };
  _lpTimer?: number;
  _lpMoved?: boolean;
};

function SolveCard({ solve, totalCells }: { solve: DaySolve; totalCells: number }) {
  const participants = solve.participants;
  const hasCollab = participants.length > 1;
  const [legendOpen, setLegendOpen] = useState(false);
  const shares = participants.map((p) => {
    const c = solve.contributions.find((x) => x.user_id === p.id);
    return { label: p.name, filled: c?.filled || 0, percent: c?.percent || 0, color: randomColor(p.id) };
  });
  const cheatCounts = solve.cheatCounts ?? {};

  // Star awarding logic
  const trackingStartDate = new Date(2025, 8, 14, 0, 0, 0, 0).getTime(); // September 14, 2025
  const isTrackableSolve = typeof solve.at === 'number' && solve.at >= trackingStartDate;
  // Sum 'count_mistakes' actions (any scope variants)
  const countMistakes = Object.entries(cheatCounts).reduce((sum, [k, n]) => sum + (k.startsWith('count_mistakes') ? (Number(n) || 0) : 0), 0);
  const otherHintUses = Object.entries(cheatCounts).reduce((sum, [k, n]) => sum + (!k.startsWith('count_mistakes') ? (Number(n) || 0) : 0), 0);
  let starEl: React.ReactNode = null;
  if (isTrackableSolve) {
    if (otherHintUses === 0) {
      if (countMistakes === 0) {
        // Flashy star for zero hints used
        starEl = (
          <span
            title="Perfect — no hints used"
            className="text-yellow-400 animate-pulse"
            style={{ filter: 'drop-shadow(0 0 6px rgba(250, 204, 21, 0.9))', fontSize: '16px' }}
          >
            🌟
          </span>
        );
      } else if (countMistakes <= 3) {
        // Regular star for up to 3 mistake counts
        starEl = (
          <span title={`${countMistakes} mistake count${countMistakes === 1 ? '' : 's'}`} className="text-yellow-400" style={{ fontSize: '16px' }}>⭐</span>
        );
      } else {
        // Lesser star for >3 mistake counts
        starEl = (
          <span title={`${countMistakes} mistake counts`} className="text-muted-foreground" style={{ fontSize: '16px' }}>☆</span>
        );
      }
    } else {
      // Other hints used: no star
      starEl = null;
    }
  } else {
    // Not applicable for solves before tracking started — leave blank
    starEl = null;
  }

  // Build compact badges for hint/review actions
  const badges: Array<{ key: string; label: string; title?: string }> = [];
  const scopeEmoji = { square: '◻️', word: '🔤', puzzle: '🧩' } as const;
  // Count mistakes (aggregate any scoped variants)
  const cmTotal = Object.entries(cheatCounts).reduce((sum, [k, n]) => sum + (k.startsWith('count_mistakes') ? (Number(n) || 0) : 0), 0);
  if (cmTotal > 0) badges.push({ key: 'count_mistakes', label: `🧮 ${cmTotal}`, title: 'Count mistakes' });
  // Show mistakes toggle
  if ((cheatCounts['toggle_show_mistakes'] || 0) > 0) badges.push({ key: 'toggle_show_mistakes', label: `👁 ${(cheatCounts['toggle_show_mistakes'] || 0)}`, title: 'Show mistakes' });
  // Checks
  const checkScopes: Array<{ key: 'check_square'|'check_word'|'check_puzzle'; label: string; title: string }> = [
    { key: 'check_square', label: `☑️${scopeEmoji.square}`, title: 'Check square' },
    { key: 'check_word',   label: `☑️${scopeEmoji.word}`,   title: 'Check word' },
    { key: 'check_puzzle', label: `☑️${scopeEmoji.puzzle}`, title: 'Check puzzle' },
  ];
  for (const spec of checkScopes) {
    const n = cheatCounts[spec.key] || 0; if (n > 0) badges.push({ key: spec.key, label: `${spec.label} ${n}`, title: spec.title });
  }
  // Reveals
  const revealScopes: Array<{ key: 'reveal_square'|'reveal_word'|'reveal_puzzle'; label: string; title: string }> = [
    { key: 'reveal_square', label: `🪄${scopeEmoji.square}`,   title: 'Reveal square' },
    { key: 'reveal_word',   label: `🪄${scopeEmoji.word}`,     title: 'Reveal word' },
    { key: 'reveal_puzzle', label: `🪄${scopeEmoji.puzzle}`,   title: 'Reveal puzzle' },
  ];
  for (const spec of revealScopes) {
    const n = cheatCounts[spec.key] || 0; if (n > 0) badges.push({ key: spec.key, label: `${spec.label} ${n}`, title: spec.title });
  }
  return (
    <div className="rounded-md border p-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          {hasCollab && <CooperationIcon className="w-4 h-4 text-muted-foreground" />}
          <div className="truncate text-sm font-medium">
            {participants.map(p => p.name).join(' + ')}
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {starEl}
          <span>Solved in {formatSolveTime(solve.seconds || 0)}</span>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-3">
        {hasCollab && (
          <SharesDonut segments={shares.map(s => ({ value: Math.max(0, s.filled), color: s.color }))} />
        )}
        <div className="grow grid grid-cols-1 gap-1">
          {shares.map((s, i) => (
            <div key={i} className="flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="truncate text-sm">{s.label}</span>
              </div>
              <div className="text-right">
                <span className="text-sm font-semibold tabular-nums">{s.percent}%</span>
                <span className="ml-2 text-[10px] text-muted-foreground">{s.filled} / {totalCells}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      {badges.length > 0 && (
        <div className="mt-2 text-[11px]">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {badges.map(b => (
                <span
                  key={b.key}
                  title={b.title || undefined}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-muted text-foreground border border-border"
                >
                  {b.label}
                </span>
              ))}
            </div>
            <button
              type="button"
              className="shrink-0 text-muted-foreground hover:text-foreground px-1"
              title="Hints legend"
              onClick={() => setLegendOpen(true)}
            >
              <HelpCircle className="w-4 h-4" />
            </button>
          </div>

          <Dialog open={legendOpen} onOpenChange={setLegendOpen}>
            <DialogContent className="max-w-sm">
              <DialogHeader>
                <DialogTitle>Hints legend</DialogTitle>
              </DialogHeader>
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between"><span>🧮 Count mistakes</span><span className="text-muted-foreground">Shows how many are wrong</span></div>
                <div className="flex items-center justify-between"><span>👁 Show mistakes</span><span className="text-muted-foreground">Highlights incorrect cells</span></div>
                <div className="flex items-center justify-between"><span>☑️{scopeEmoji.square} Check square</span><span className="text-muted-foreground">Checks current cell</span></div>
                <div className="flex items-center justify-between"><span>☑️{scopeEmoji.word} Check word</span><span className="text-muted-foreground">Checks current word</span></div>
                <div className="flex items-center justify-between"><span>☑️{scopeEmoji.puzzle} Check puzzle</span><span className="text-muted-foreground">Checks every cell</span></div>
                <div className="flex items-center justify-between"><span>🪄{scopeEmoji.square} Reveal square</span><span className="text-muted-foreground">Fills current cell</span></div>
                <div className="flex items-center justify-between"><span>🪄{scopeEmoji.word} Reveal word</span><span className="text-muted-foreground">Fills current word</span></div>
                <div className="flex items-center justify-between"><span>🪄{scopeEmoji.puzzle} Reveal puzzle</span><span className="text-muted-foreground">Fills the whole grid</span></div>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      )}
    </div>
  );
}

interface CalendarMiniProps {
  month: string;
  onMonthChange: (m: string) => void;
  onPickDate: (d: string) => void;
  puzzleProgressData: Record<string, PuzzleProgressData>;
  currentPuzzleDate?: string;
  selectedDate?: string;
  source: string;
}

type SolveParticipant = { id: string; name: string };
type SolveContribution = { user_id: string; display_name: string; filled: number; percent: number };
type DaySolve = { seconds: number; at: number; participants: SolveParticipant[]; contributions: SolveContribution[]; cheatCounts?: Record<string, number> };

export function CalendarMini({
  month,
  onMonthChange,
  onPickDate,
  puzzleProgressData,
  currentPuzzleDate,
  selectedDate,
  source
}: CalendarMiniProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsDate, setDetailsDate] = useState<string | null>(null);
  const [detailsSolves, setDetailsSolves] = useState<DaySolve[]>([]);
  const [detailsTotalCells, setDetailsTotalCells] = useState<number>(0);
  const [detailsError, setDetailsError] = useState<string | null>(null);

  async function fetchDayDetails(src: string, date: string) {
    setDetailsLoading(true);
    setDetailsError(null);
    try {
      const res = await fetch(`/api/puzzle-day-details?source=${encodeURIComponent(src)}&date=${encodeURIComponent(date)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      setDetailsSolves(Array.isArray(j.solves) ? j.solves : []);
      setDetailsTotalCells(Number(j.totalCells || 0));
    } catch (e) {
      setDetailsError('Failed to load details');
      setDetailsSolves([]);
    } finally {
      setDetailsLoading(false);
    }
  }

  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const startDow = (first.getDay() + 6) % 7; // Mon=0
  const daysInMonth = new Date(y, m, 0).getDate();
  const weeks: Array<Array<number | null>> = [];
  let cur = 1 - startDow;
  while (cur <= daysInMonth) {
    const w: Array<number | null> = [];
    for (let d = 0; d < 7; d++) {
      w.push(cur >= 1 && cur <= daysInMonth ? cur : null);
      cur++;
    }
    weeks.push(w);
  }
  const header = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const prevMonth = () => {
    const dt = new Date(y, m - 2, 1);
    onMonthChange(dt.toISOString().slice(0, 7));
  };
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const tomorrowMonth = tomorrow.toISOString().slice(0, 7);

  const nextMonth = () => {
    const dt = new Date(y, m, 1);
    const targetMonth = dt.toISOString().slice(0, 7);
    if (targetMonth <= tomorrowMonth) {
      onMonthChange(targetMonth);
    }
  };
  const prevYear = () => {
    const dt = new Date(y - 1, m - 1, 1);
    onMonthChange(dt.toISOString().slice(0, 7));
  };
  const nextYear = () => {
    const dt = new Date(y + 1, m - 1, 1);
    const targetMonth = dt.toISOString().slice(0, 7);
    if (targetMonth <= tomorrowMonth) {
      onMonthChange(targetMonth);
    } else {
      // If advancing by year would overshoot, go to current month
      onMonthChange(tomorrowMonth);
    }
  };

  // Check if navigation buttons should be enabled
  const canGoNextMonth = new Date(y, m, 1).toISOString().slice(0, 7) <= tomorrowMonth;
  const goToCurrentMonth = () => {
    const today = new Date();
    const currentMonth = today.toISOString().slice(0, 7);
    onMonthChange(currentMonth);
  };
  return (
    <div className="mt-3 rounded-md border">
      <div className="flex items-center justify-between px-3 py-2 text-sm">
        <div className="flex items-center gap-1">
          <button className="h-8 w-8 border border-border dark:border-gray-600 rounded text-lg font-bold flex items-center justify-center hover:bg-accent hover:text-accent-foreground" onClick={prevMonth}>‹</button>
          <button className="h-8 w-8 border border-border dark:border-gray-600 rounded text-lg font-bold flex items-center justify-center hover:bg-accent hover:text-accent-foreground" onClick={prevYear}>‹‹</button>
        </div>
        <button
          className="font-medium hover:bg-accent hover:text-accent-foreground px-2 py-1 rounded transition-colors cursor-pointer flex flex-col items-center"
          onClick={goToCurrentMonth}
          title="Go to current month"
        >
          <div className="text-base font-semibold">{first.toLocaleString(undefined, { month: 'long' })}</div>
          <div className="text-xs text-muted-foreground">{first.getFullYear()}</div>
        </button>
        <div className="flex items-center gap-1">
          <button
            className={`h-8 w-8 border border-border dark:border-gray-600 rounded text-lg font-bold flex items-center justify-center ${canGoNextMonth ? 'hover:bg-accent hover:text-accent-foreground cursor-pointer' : 'opacity-40 cursor-not-allowed'
              }`}
            onClick={canGoNextMonth ? nextYear : undefined}
            disabled={!canGoNextMonth}
          >
            ››
          </button>
          <button
            className={`h-8 w-8 border border-border dark:border-gray-600 rounded text-lg font-bold flex items-center justify-center ${canGoNextMonth ? 'hover:bg-accent hover:text-accent-foreground cursor-pointer' : 'opacity-40 cursor-not-allowed'
              }`}
            onClick={canGoNextMonth ? nextMonth : undefined}
            disabled={!canGoNextMonth}
          >
            ›
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 px-3 pb-2 text-xs text-muted-foreground">
        {header.map(h => <div key={h} className="text-center">{h}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1 px-3 pb-3 min-h-[192px]">
        {Array.from({ length: 42 }, (_, i) => {
          const d = weeks.flat()[i];
          const dateStr = d ? `${month}-${String(d).padStart(2, '0')}` : '';
          const today = new Date().toISOString().slice(0, 10);
          const isFuture = d && dateStr > today;
          const isCurrentPuzzle = d && currentPuzzleDate && dateStr === currentPuzzleDate;
          const isSelected = d && selectedDate && dateStr === selectedDate;

          // Get puzzle progress data for this date
          const progressData = d ? puzzleProgressData[dateStr] : null;
          const solvesCount = progressData?.solvesCount || 0;
          const hasPerfectStar = progressData?.hasPerfectStar || false;

          // Determine what to display based on the new requirements
          let cellContent = '';
          let showCooperationIcon = false;
          let dotColor = "bg-transparent";

          let showProgressWheel = false;
          let progressPercentage = 0;
          let showDayNumber = true;

          if (d && progressData) {
            if (progressData.currentUserSolved) {
              // 4. Current user has solved the puzzle - show completion time
              cellContent = formatSolveTime(progressData.currentUserTime || 0);
              showCooperationIcon = progressData.currentUserCollaborated;
              showDayNumber = false;
            } else if (progressData.currentUserProgress !== null && progressData.currentUserProgress > 0) {
              // 5. Current user has worked on puzzle but not solved - show progress wheel
              showProgressWheel = true;
              progressPercentage = progressData.currentUserProgress;
              showCooperationIcon = progressData.currentUserCollaborated;
              showDayNumber = false;
              cellContent = '';
            } else if (progressData.otherUsersSolved) {
              // 2. Other users have solved it - show blue dot
              dotColor = "bg-blue-500";
            } else if (progressData.otherUsersPartial) {
              // 3. Other users have partially completed - show red dot
              dotColor = "bg-red-500";
            }
            // 1. No data for any user - show nothing (default)
          }

          return (
            <button
              key={i}
              disabled={!d || !!isFuture}
              onClick={() => {
                if (!d || isFuture) return;
                onPickDate(dateStr);
              }}
              onPointerDown={(e) => {
                if (!d || isFuture) return;
                const target = e.currentTarget as LongPressButton;
                target._lpMoved = false;
                const startX = e.clientX;
                const startY = e.clientY;
                target._lpStart = { x: startX, y: startY };
                target._lpTimer = window.setTimeout(async () => {
                  const hasAny = !!progressData && (
                    progressData.currentUserSolved ||
                    (progressData.currentUserProgress !== null && progressData.currentUserProgress > 0) ||
                    progressData.otherUsersSolved ||
                    progressData.otherUsersPartial
                  );
                  if (hasAny) {
                    setDetailsDate(dateStr);
                    setDetailsOpen(true);
                    await fetchDayDetails(source, dateStr);
                  }
                }, CROSSWORD_LONG_PRESS_DELAY);
              }}
              onPointerMove={(e) => {
                const target = e.currentTarget as LongPressButton;
                const st = target._lpStart;
                if (!st) return;
                const dx = Math.abs(e.clientX - st.x);
                const dy = Math.abs(e.clientY - st.y);
                if (dx > CROSSWORD_LONG_PRESS_MOVEMENT_THRESHOLD || dy > CROSSWORD_LONG_PRESS_MOVEMENT_THRESHOLD) {
                  target._lpMoved = true;
                  if (typeof target._lpTimer === 'number') {
                    clearTimeout(target._lpTimer);
                    delete target._lpTimer;
                  }
                }
              }}
              onPointerUp={(e) => {
                const target = e.currentTarget as LongPressButton;
                if (typeof target._lpTimer === 'number') {
                  clearTimeout(target._lpTimer);
                  delete target._lpTimer;
                }
              }}
              onPointerCancel={(e) => {
                const target = e.currentTarget as LongPressButton;
                if (typeof target._lpTimer === 'number') {
                  clearTimeout(target._lpTimer);
                  delete target._lpTimer;
                }
              }}
              className={cn(
                "h-8 rounded border text-[10px] flex items-center justify-center relative p-0.5",
                !d ? "bg-muted/40 opacity-50 cursor-default" :
                  isFuture ? "bg-muted/60 opacity-40 cursor-not-allowed text-muted-foreground" :
                    isCurrentPuzzle ? "bg-primary text-primary-foreground border-primary border-2 shadow-lg" :
                      isSelected ? "border-blue-500 border-2 shadow-[0_0_0_2px_rgba(59,130,246,0.5)] animate-pulse" :
                        "bg-card hover:bg-accent"
              )}
              title={d ? dateStr : ''}
            >
              <div className="relative w-full h-full">
                {/* Day number in top left corner */}
                {showDayNumber && (
                  <span className="absolute top-0.5 left-0.5 text-[8px] text-muted-foreground font-light leading-none">
                    {d}
                  </span>
                )}

                {/* Main content area */}
                <div className="flex flex-col items-center justify-center w-full h-full">
                  {showProgressWheel ? (
                    <ProgressWheel
                      percentage={progressPercentage}
                      className={isCurrentPuzzle ? "text-primary-foreground" : "text-primary"}
                    />
                  ) : (
                    cellContent && (
                      <span className="text-[10px] leading-none text-center">{cellContent}</span>
                    )
                  )}

                  {(showCooperationIcon || solvesCount > 1 || hasPerfectStar) && (
                    <div className="mt-0.5 flex items-center gap-0.5">
                      {showCooperationIcon && (<CooperationIcon className="w-2 h-2" />)}
                      {solvesCount > 1 && (<span className="text-[8px] leading-none">{solvesCount}</span>)}
                      {hasPerfectStar && (
                        <span 
                          className="text-yellow-400" 
                          style={{ fontSize: '8px' }}
                          title="Perfect solve - no hints used"
                        >
                          🌟
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
              {d && dotColor !== "bg-transparent" && (
                <span className="absolute inset-0 flex items-center justify-center">
                  <span className={cn("w-1.5 h-1.5 rounded-full", dotColor)} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-3 px-3 pb-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500 inline-block" /> others partial</span>
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-500 inline-block" /> others solved</span>
        <span className="inline-flex items-center gap-1"><CooperationIcon className="w-3 h-3" /> collaboration</span>
      </div>

      {/* Day details dialog */}
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent className="w-[92vw] max-w-sm p-3 rounded-xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold leading-tight">
              {PUZZLE_SOURCES.find(s => s.value === source)?.label || source}
              <div className="text-xs text-muted-foreground font-normal">
                {(() => {
                  if (!detailsDate) return '';
                  const d = new Date(detailsDate);
                  const wd = d.toLocaleDateString(undefined, { weekday: 'short' });
                  return `${detailsDate} (${wd})`;
                })()}
              </div>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            {detailsLoading && <div className="text-sm text-muted-foreground">Loading…</div>}
            {detailsError && <div className="text-sm text-red-600">{detailsError}</div>}
            {!detailsLoading && !detailsError && detailsSolves.length === 0 && (
              <div className="text-sm text-muted-foreground">No solved entries yet for this date.</div>
            )}
            {!detailsLoading && detailsSolves.length > 0 && (
              <div className="space-y-2">
                {detailsSolves.map((solve, idx) => (
                  <SolveCard key={idx} solve={solve} totalCells={detailsTotalCells} />
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export type { PuzzleProgressData };
