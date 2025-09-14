import { useState } from 'react';
import { cn } from '../lib/utils';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { Card, CardContent } from './ui/card';
import { PUZZLE_SOURCES } from '@/lib/constants';

// Types
type PuzzleProgressData = {
  currentUserSolved: boolean;
  currentUserProgress: number | null;
  currentUserTime: number | null;
  currentUserCollaborated: boolean;
  otherUsersSolved: boolean;
  otherUsersPartial: boolean;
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

interface CalendarMiniProps {
  month: string;
  onMonthChange: (m: string) => void;
  onPickDate: (d: string) => void;
  puzzleProgressData: Record<string, PuzzleProgressData>;
  currentPuzzleDate?: string;
  selectedDate?: string;
  source: string;
}

type DayDetailsItem = {
  user_id: string;
  display_name: string;
  seconds: number | null;
  filled: number;
  percent: number;
  solved: boolean;
};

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
  const [detailsUsers, setDetailsUsers] = useState<DayDetailsItem[]>([]);
  const [detailsTotalCells, setDetailsTotalCells] = useState<number>(0);
  const [detailsError, setDetailsError] = useState<string | null>(null);

  async function fetchDayDetails(src: string, date: string) {
    setDetailsLoading(true);
    setDetailsError(null);
    try {
      const res = await fetch(`/api/puzzle-day-details?source=${encodeURIComponent(src)}&date=${encodeURIComponent(date)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      setDetailsUsers(Array.isArray(j.users) ? j.users : []);
      setDetailsTotalCells(Number(j.totalCells || 0));
    } catch (e) {
      setDetailsError('Failed to load details');
      setDetailsUsers([]);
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
              onClick={async () => {
                if (!d || isFuture) return;
                onPickDate(dateStr);
                // If any data exists for the cell, open details dialog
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

                  {showCooperationIcon && (
                    <CooperationIcon className="w-2 h-2 mt-0.5" />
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
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {(() => {
                const label = PUZZLE_SOURCES.find(s => s.value === source)?.label || source;
                return `Contributors — ${label} ${detailsDate ?? ''}`;
              })()}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {detailsLoading && (
              <div className="text-sm text-muted-foreground">Loading…</div>
            )}
            {detailsError && (
              <div className="text-sm text-red-600">{detailsError}</div>
            )}
            {!detailsLoading && !detailsError && detailsUsers.length === 0 && (
              <div className="text-sm text-muted-foreground">No contributions found for this day.</div>
            )}
            {!detailsLoading && detailsUsers.length > 0 && (
              <div className="space-y-2">
                {detailsUsers.map((u) => (
                  <Card key={u.user_id} className="border-border/60">
                    <CardContent className="py-2 px-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{u.display_name}</div>
                        <div className="text-xs text-muted-foreground">
                          {u.solved ? `Solved in ${formatSolveTime(u.seconds || 0)}` : `In progress`}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-semibold tabular-nums">{u.percent}%</div>
                        <div className="text-[10px] text-muted-foreground">{u.filled} / {detailsTotalCells}</div>
                      </div>
                    </CardContent>
                  </Card>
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
