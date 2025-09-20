/*
Realtime Crossword — multi-user, real-time crossword puzzle app
Single-file React using Tailwind + shadcn/ui and a tiny WebSocket relay (no Supabase).

──────────────────────────────────────────────────────────────────────────────
Quick start (no Supabase)
1) Run the small WebSocket relay (Node.js). See the `server.mjs` I posted in chat. Start it with `node server.mjs` (defaults to ws://localhost:8080).
2) In this client, set VITE_WS_URL to your server URL (e.g. ws://localhost:8080). Example:
   - macOS/Linux:  VITE_WS_URL=ws://localhost:8080 npm run dev
   - Windows (PowerShell):  $env:VITE_WS_URL="ws://localhost:8080"; npm run dev
3) Open two browser tabs with the same `?room=abc` to see real-time sync.
4) Click **Load .puz** to import a real AcrossLite puzzle. Title/author/clues parse correctly; numbering is computed.

What’s included
- Real-time multi-user editing (letters, cursor movement, chat).
- Presence (roster + cursors) with color per user.
- "Check as you type" correctness highlighting (compares to .puz solution).
- **.puz parser** implemented here (no external lib): reads width/height, solution grid, title/author/copyright, and all clues.
- Optional puzzle sync: when one user loads a .puz, it broadcasts the puzzle to everyone in the room.

MIT License — do as you will. — Enjoy!
*/

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { nanoid } from "nanoid";
import { clsx } from "clsx";
import { cn } from "./lib/utils";

import { CrosswordGrid } from "./components/CrosswordGrid";
import { MobileKeyboard } from "./components/MobileKeyboard";
import EmojiPickerReact, { EmojiStyle, SkinTones, Theme } from 'emoji-picker-react';

// shadcn/ui (swap to plain HTML if not available in your stack)
import { Button } from "./components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./components/ui/card";
import { Input } from "./components/ui/input";
import { Badge } from "./components/ui/badge";
import { ScrollArea } from "./components/ui/scroll-area";
import FitText from "./components/FitText";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "./components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./components/ui/tooltip";
import { Switch } from "./components/ui/switch";
import { Avatar, AvatarFallback } from "./components/ui/avatar";

// Player Progress Bar Component
function PlayerProgressBar({
  contributions,
  gridWidth,
  shouldShow
}: {
  contributions: Array<{ id: string, name: string, color: string, count: number, percentage: number }>,
  gridWidth: number,
  shouldShow: boolean
}) {
  if (!shouldShow) {
    return null;
  }

  // Helper function to determine if a color is light or dark
  const isLightColor = (color: string) => {
    const hex = color.replace('#', '');
    const r = parseInt(hex.substr(0, 2), 16);
    const g = parseInt(hex.substr(2, 2), 16);
    const b = parseInt(hex.substr(4, 2), 16);
    const brightness = (r * 299 + g * 587 + b * 114) / 1000;
    return brightness > 128;
  };

  // Find the highest percentage to identify leading player(s)
  const maxPercentage = Math.max(...contributions.map(p => p.percentage));
  const isLeading = (percentage: number) => percentage === maxPercentage;

  // Calculate cumulative percentages for boundary labels
  let cumulativePercentage = 0;
  const boundaries: Array<{ position: number, percentage: number }> = [];

  contributions.forEach((player, index) => {
    if (index > 0 && player.percentage > 0) {
      boundaries.push({
        position: cumulativePercentage,
        percentage: cumulativePercentage
      });
    }
    cumulativePercentage += player.percentage;
  });

  return (
    <div className="flex justify-center mb-2">
      <div className="relative" style={{ width: gridWidth }}>
        {/* Enhanced progress bar with gradient and shadow */}
        <div className="h-3 bg-gradient-to-r from-muted/50 to-muted rounded-full shadow-inner border border-border/20 overflow-visible flex relative">
          {contributions.map((player, index) => {
            const leading = isLeading(player.percentage);
            return (
              <div
                key={player.id}
                className="relative flex items-center transition-all duration-300 ease-out"
                style={{
                  width: `${player.percentage}%`,
                  background: `linear-gradient(135deg, ${player.color}, ${player.color}dd)`,
                  minWidth: player.percentage > 0 ? '3px' : '0',
                  boxShadow: player.percentage > 0 ? `inset 0 1px 0 rgba(255,255,255,0.2), 0 1px 2px rgba(0,0,0,0.1)` : 'none'
                }}
                title={`${player.name}: ${player.count} cells (${player.percentage.toFixed(1)}%)`}
              >
                {/* Show badge only for first and last player (2 players) or just first (3+ players) */}
                {(index === 0 || (index === contributions.length - 1 && contributions.length === 2)) && (
                  <div
                    className={cn(
                      "absolute rounded-full border-2 font-bold flex items-center justify-center z-20 transition-all duration-200",
                      index === 0 ? "-left-2" : "-right-2",
                      leading
                        ? "w-5 h-5 -top-2.5 text-[9px] shadow-lg ring-2 ring-yellow-400/60 shadow-yellow-400/40 animate-pulse"
                        : "w-4 h-4 -top-2 text-[8px] shadow-md hover:scale-110",
                      isLightColor(player.color)
                        ? "border-gray-700 text-gray-800 bg-white/95 backdrop-blur-sm"
                        : "border-gray-200 text-white bg-gray-800/95 backdrop-blur-sm"
                    )}
                  >
                    {player.name.charAt(0).toUpperCase()}
                  </div>
                )}
              </div>
            );
          })}

          {/* Midpoint bisecting line */}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-foreground/30 z-10 shadow-sm"
            style={{ left: '50%', transform: 'translateX(-50%)' }}
          >
            {/* Subtle highlight at the top and bottom of the line */}
            <div className="absolute -top-0.5 left-1/2 transform -translate-x-1/2 w-1 h-1 bg-foreground/40 rounded-full"></div>
            <div className="absolute -bottom-0.5 left-1/2 transform -translate-x-1/2 w-1 h-1 bg-foreground/40 rounded-full"></div>
          </div>
        </div>

        {/* Percentage labels at color boundaries */}
        {boundaries.map((boundary, index) => (
          <div
            key={index}
            className="absolute -top-4 transform -translate-x-1/2 text-[9px] text-muted-foreground font-semibold bg-background/90 backdrop-blur-sm px-1.5 py-0.5 rounded-md border border-border/30 shadow-sm"
            style={{ left: `${boundary.position}%` }}
          >
            {boundary.percentage.toFixed(0)}%
          </div>
        ))}
      </div>
    </div>
  );
}
import { Users, MessageSquare, Upload, ChevronLeft, ChevronRight, Menu, RotateCcw, Home, Info, Search, BarChart3, Trash2, Settings, Share2, Check, Lightbulb } from "lucide-react";
import { ThemeToggle } from "./components/theme-toggle";
import { StatsDialog } from "./components/StatsDialog";
import { useTheme } from './lib/use-theme';
import { DEBUG_PREFIX, PUZZLE_SOURCES, CUSTOMIZE_LONG_PRESS_DELAY, ROOM_NAMES, ROOM_STORAGE_KEY } from "./lib/constants";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "./components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger } from "./components/ui/select";
import { CalendarMini, type PuzzleProgressData } from "./components/CalendarMini";
import type { Dir, Cell, Puzzle, PresenceUser, ActiveEmoji, InkType, CellFlags } from "./lib/types";
import { idx, cellsForWord, randomColor, initials, triggerHapticFeedback, renderClueText } from "./lib/utils";

interface ImportMeta {
  env?: {
    VITE_WS_URL?: string;
    VITE_API_BASE_URL?: string;
  };
}

const WS_URL: string = (import.meta as ImportMeta).env?.VITE_WS_URL || `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/ws`;
const API_BASE_URL: string = (import.meta as ImportMeta).env?.VITE_API_BASE_URL || `${window.location.protocol}//${window.location.host}`;

// Types are now imported from @/lib/types

// type WireState = { letters: Record<string, string>; puzzleKey: string; check?: boolean };

type ChatWire = { id?: string; opId?: string; from: string; name?: string; text: string; at: number };

type WSIncoming =
  | { type: "presence_state"; users: PresenceUser[] }
  | { type: "cursor"; from: string; r: number; c: number; dir: Dir }
  | ({ type: "chat" } & ChatWire)
  | { type: "clear_chat"; from: string; at: number }
  | { type: "snapshot"; puzzle: Puzzle; letters: Record<string, string>; rebusEntries?: Record<string, string>; cellOwners?: Record<string, string>; cellInks?: Record<string, InkType>; cellFlags?: Record<string, CellFlags>; epoch: string; seq: number; chats?: ChatWire[]; source?: string; publishDate?: string, author?: string, copyright?: string, title?: string, notes?: string; timerSeconds?: number; timerIsRunning?: boolean }
  | { type: "epoch"; puzzle: Puzzle; letters: Record<string, string>; rebusEntries?: Record<string, string>; cellOwners?: Record<string, string>; cellInks?: Record<string, InkType>; cellFlags?: Record<string, CellFlags>; epoch: string; seq: number; chats?: ChatWire[]; source?: string; publishDate?: string, author?: string, copyright?: string, title?: string, notes?: string; timerSeconds?: number; timerIsRunning?: boolean }
  | {
    type: "commit"; seq: number; op:
    | { type: "set_cell"; r: number; c: number; val: string; userId?: string; ownerUserId?: string | null; ink?: InkType }
    | { type: "set_rebus"; r: number; c: number; text: string; ownerUserId?: string | null }
    | { type: "set_cell_flags"; r: number; c: number; locked?: boolean; incorrect?: boolean }
  }
  | { type: "puzzle"; puzzle: Puzzle }
  | { type: "user_update"; user: PresenceUser }
  | { type: "timer_sync"; action: "start" | "pause" | "reset"; from: string; seconds?: number; isRunning?: boolean }
  | { type: "timer_update"; seconds?: number; isRunning?: boolean; from: string }
  | { type: "emoji"; from: string; emoji: string; r: number; c: number; at: number }
  | { type: "global_presence_summary"; count: number };

type CommitMsg = Extract<WSIncoming, { type: "commit" }>;

type ConnectedPlayerSummary = {
  userId: string;
  name: string;
  color: string;
  roomId: string;
  source: string | null;
  publishDate: string | null;
  title: string | null;
  elapsedSeconds: number;
  progressPercent: number | null;
  collaborated: boolean;
};

function MiniProgressWheel({ percentage, className }: { percentage: number; className?: string }) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percentage) ? percentage : 0));
  const radius = 6;
  const circumference = 2 * Math.PI * radius;
  const strokeDasharray = circumference;
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  return (
    <svg width="16" height="16" className={className} aria-hidden="true">
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        opacity="0.15"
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

function formatSourceLabel(source?: string | null): string | null {
  if (!source) return null;
  const match = PUZZLE_SOURCES.find((s) => s.value === source);
  return match?.label || source.toUpperCase();
}

function formatPublishDateLabel(date?: string | null): string | null {
  if (!date) return null;
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

// ──────────────────────────────────────────────────────────────────────────
// Utils: numbering, indexing, clues, colors


function numberGrid(grid: Cell[], rows: number, cols: number): Cell[] {
  // Number only starts of words that are at least length 2 in their direction.
  let count = 0;
  const g = grid.map((cell) => ({ ...cell }));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = idx(r, c, cols);
      const cell = g[i];
      if (cell.block) continue;

      const needsAcross = c === 0 || g[idx(r, c - 1, cols)].block;
      const hasAcross = c < cols - 1 && !g[idx(r, c + 1, cols)].block;
      const needsDown = r === 0 || g[idx(r - 1, c, cols)].block;
      const hasDown = r < rows - 1 && !g[idx(r + 1, c, cols)].block;

      if ((needsAcross && hasAcross) || (needsDown && hasDown)) {
        count += 1;
        g[i].num = count;
      }
    }
  }
  return g;
}

// randomColor function is now imported from @/lib/crosswordUtils



// Helper functions for API calls
async function fetchJSON(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function recordPuzzleStarted(userId: string, source: string, date: string): Promise<void> {
  try {
    await fetch(`${API_BASE_URL}/api/started`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, source, date })
    });
  } catch (error) {
    console.error('Failed to record puzzle started:', error);
  }
}

async function saveUserDisplayName(userId: string, displayName: string): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/user`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, display_name: displayName })
    });
    return response.ok;
  } catch (e) {
    console.error('Failed to save user display name:', e);
    return false;
  }
}

type UserProfile = { display_name: string | null; color: string | null };
async function loadUserProfile(userId: string): Promise<UserProfile> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/user?user_id=${encodeURIComponent(userId)}`);
    if (response.ok) {
      const data = await response.json();
      return { display_name: data.display_name || null, color: data.color || null };
    }
    return { display_name: null, color: null };
  } catch (e) {
    console.error('Failed to load user profile:', e);
    return { display_name: null, color: null };
  }
}

async function getPuzzleProgressData(userId: string, source: string, month: string): Promise<Record<string, PuzzleProgressData>> {
  try {
    console.log(`Fetching puzzle progress for user ${userId}, source ${source}, month ${month}`);
    const j = await fetchJSON(`/api/puzzle-progress?source=${encodeURIComponent(source)}&month=${encodeURIComponent(month)}&current_user_id=${encodeURIComponent(userId)}`);
    return j.progress || {};
  } catch (error) {
    console.error('Failed to fetch puzzle progress:', error);
    return {};
  }
}

function randomRoomName() {
  return ROOM_NAMES[Math.floor(Math.random() * ROOM_NAMES.length)];
}

// Fetch IP-based room name from server
async function fetchIPBasedRoomName(): Promise<string> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/room-for-ip`);
    if (response.ok) {
      const data = await response.json();
      return data.room;
    }
  } catch (error) {
    console.warn('[DEBUG] Failed to fetch IP-based room name, falling back to random:', error);
  }
  // Fallback to random room name if API fails
  return randomRoomName();
}

function allClueStartsReadingOrder(puzzle: Puzzle): Array<{ num: number, r: number, c: number, dir: Dir }> {
  const across = startsForDir(puzzle, "across").slice().sort((a, b) => a.num - b.num).map(s => ({ ...s, dir: "across" as Dir }));
  const down = startsForDir(puzzle, "down").slice().sort((a, b) => a.num - b.num).map(s => ({ ...s, dir: "down" as Dir }));
  const merged: Array<{ num: number, r: number, c: number, dir: Dir }> = [];
  let i = 0, j = 0;
  while (i < across.length || j < down.length) {
    const A = i < across.length ? across[i] : null;
    const D = j < down.length ? down[j] : null;
    if (!A) { merged.push(D!); j++; continue; }
    if (!D) { merged.push(A); i++; continue; }
    if (A.num < D.num) { merged.push(A); i++; }
    else if (D.num < A.num) { merged.push(D); j++; }
    else { merged.push(A); merged.push(D); i++; j++; } // same number: Across first
  }
  return merged;
}

const clueId = (num: number, dir: Dir) => `${num}-${dir}` as const;

// const readOrderIndex = (puzzle: Puzzle, id: string) => {
//   const base = allClueStartsReadingOrder(puzzle);
//   return base.findIndex(cl => clueId(cl.num, cl.dir) === id);
// };

const clueIdOf = (puzzle: Puzzle, r: number, c: number, dir: Dir) => {
  const cl = clueFor(puzzle, r, c, dir);
  if (!cl) return null;
  return clueId(parseInt(cl.label.split(" ")[0]), dir);
};

const getClueStartById = (puzzle: Puzzle, id: string) => {
  const [nStr, dStr] = id.split("-");
  const target = allClueStartsReadingOrder(puzzle).find(
    cl => cl.num === +nStr && cl.dir === (dStr as Dir)
  );
  return target || null;
};

const firstBlankInClue = (puzzle: Puzzle, L: Record<string, string>, cl: { r: number, c: number, dir: Dir }) => {
  // const wc = cellsForWord(puzzle, cl.r, cl.c, cl.dir);
  // return wc.find(cell => !L[`${cell.r},${cell.c}`]?.trim()) || wc[0];
  const wc = cellsForWord(puzzle, cl.r, cl.c, cl.dir);
  // prefer last non-empty (so backspace clears what you just did); else last cell
  for (let i = 0; i < wc.length; i++) {
    const k = `${wc[i].r},${wc[i].c}`;
    if (!L[k]?.trim()) return wc[i];
  }
  return wc[0];
};

const lastEditableInClue = (puzzle: Puzzle, L: Record<string, string>, cl: { r: number, c: number, dir: Dir }) => {
  const wc = cellsForWord(puzzle, cl.r, cl.c, cl.dir);
  // prefer last non-empty (so backspace clears what you just did); else last cell
  for (let i = wc.length - 1; i >= 0; i--) {
    const k = `${wc[i].r},${wc[i].c}`;
    if (L[k]?.trim()) return wc[i];
  }
  return wc[wc.length - 1];
};


// ──────────────────────────────────────────────────────────────────────────
// Main App

export default function App() {
  useTheme(); // Initialize theme context
  // Room + identity
  const [room, setRoom] = useState(() => {
    const url = new URL(window.location.href);
    let r = url.searchParams.get("room");
    console.log(`${DEBUG_PREFIX} Initial room from URL:`, r);
    if (!r) {
      // Check localStorage for saved room
      const savedRoom = localStorage.getItem(ROOM_STORAGE_KEY);
      if (savedRoom) {
        r = savedRoom;
        console.log(`${DEBUG_PREFIX} No room in URL, using saved room:`, r);
      } else {
        // Use temporary random room name, will be replaced by IP-based room
        r = randomRoomName();
        console.log(`${DEBUG_PREFIX} No room in URL or localStorage, using temporary random name:`, r);
      }
    }
    console.log(`${DEBUG_PREFIX} Final room set to:`, r);
    return r;
  });

  // Fetch IP-based room name when no room is specified
  useEffect(() => {
    const url = new URL(window.location.href);
    const urlRoom = url.searchParams.get("room");
    const savedRoom = localStorage.getItem(ROOM_STORAGE_KEY);

    // Only fetch IP-based room if no room in URL and no saved room
    if (!urlRoom && !savedRoom) {
      console.log('[DEBUG] Fetching IP-based room name...');
      fetchIPBasedRoomName().then(ipBasedRoom => {
        console.log('[DEBUG] Got IP-based room name:', ipBasedRoom);
        setRoom(ipBasedRoom);
      });
    }
  }, []); // Run only on mount

  // Track if we should show the room sharing tooltip (for room changes that don't match localStorage)
  const [showRoomTooltip, setShowRoomTooltip] = useState(() => {
    const url = new URL(window.location.href);
    const urlRoom = url.searchParams.get("room");
    const savedRoom = localStorage.getItem(ROOM_STORAGE_KEY);

    // Show tooltip only if no room in URL AND no saved room (meaning a new random room will be generated)
    // OR if URL room differs from saved room
    return (!urlRoom && !savedRoom) || (savedRoom !== null && urlRoom !== null && urlRoom !== savedRoom);
  });

  // Auto-hide the room tooltip after 8 seconds
  useEffect(() => {
    if (showRoomTooltip) {
      const timer = setTimeout(() => {
        setShowRoomTooltip(false);
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [showRoomTooltip]);

  // Brief visual feedback when room URL is copied
  const [roomCopied, setRoomCopied] = useState(false);
  const roomCopiedTimerRef = useRef<number | null>(null);
  const handleCopyRoomUrl = useCallback(() => {
    const u = new URL(window.location.href);
    u.searchParams.set('room', room);
    navigator.clipboard.writeText(u.toString()).catch(() => {
      try {
        const ta = document.createElement('textarea');
        ta.value = u.toString();
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch { }
    }).finally(() => {
      setShowRoomTooltip(false);
      setRoomCopied(true);
      if (roomCopiedTimerRef.current) window.clearTimeout(roomCopiedTimerRef.current);
      roomCopiedTimerRef.current = window.setTimeout(() => setRoomCopied(false), 1500);
    });
  }, [room]);

  // Show tooltip when room changes to something different from localStorage
  useEffect(() => {
    const savedRoom = localStorage.getItem(ROOM_STORAGE_KEY);
    if (savedRoom !== null && room !== savedRoom) {
      setShowRoomTooltip(true);
    }
  }, [room]);

  // Update localStorage when room changes (URL kept clean without params)
  useEffect(() => {
    try {
      localStorage.setItem(ROOM_STORAGE_KEY, room);
    } catch { }
  }, [room]);

  // On initial load, if ?room= is present, persist to localStorage and clean the URL
  useEffect(() => {
    const url = new URL(window.location.href);
    const urlRoom = url.searchParams.get("room");
    if (urlRoom && urlRoom.trim()) {
      try { localStorage.setItem(ROOM_STORAGE_KEY, urlRoom.trim()); } catch { }
      url.searchParams.delete("room");
      history.replaceState(null, "", url.toString());
    }
  }, []);

  // Load previous rooms from localStorage on mount
  useEffect(() => {
    const savedPreviousRooms = localStorage.getItem('bossword-previous-rooms');
    if (savedPreviousRooms) {
      try {
        const rooms = JSON.parse(savedPreviousRooms);
        if (Array.isArray(rooms)) {
          setPreviousRooms(rooms);
        }
      } catch {
        // Ignore invalid JSON
      }
    }
  }, []);

  // Disable native long-press selection/callout everywhere except real text inputs.
  // Prevents the ~500ms long-press haptic from iOS/Android text-selection.
  // useEffect(() => {
  //   const isEditable = (el: EventTarget | null): boolean => {
  //     let node = el as HTMLElement | null;
  //     while (node && node !== document.body) {
  //       if (node.matches?.('input, textarea, select, [contenteditable="true"], .allow-selection')) {
  //         return true;
  //       }
  //       node = node.parentElement;
  //     }
  //     return false;
  //   };
  //   const onContextMenuOrSelectStart = (e: Event) => {
  //     if (!isEditable(e.target)) {
  //       e.preventDefault();
  //       e.stopPropagation();
  //       return false;
  //     }
  //   };
  //   document.addEventListener('contextmenu', onContextMenuOrSelectStart);
  //   document.addEventListener('selectstart', onContextMenuOrSelectStart);
  //   return () => {
  //     document.removeEventListener('contextmenu', onContextMenuOrSelectStart);
  //     document.removeEventListener('selectstart', onContextMenuOrSelectStart);
  //   };
  // }, []);

  // Reset timer when room changes (no persistence)
  const prevRoomRef = useRef(room);
  useEffect(() => {
    const prev = prevRoomRef.current;
    if (prev !== room) {
      prevRoomRef.current = room;
    }

  }, [room]);

  // Reset state when room changes to avoid showing stale data
  useEffect(() => {
    console.log(`[DEBUG] Room changed to: ${room}`);
    roomRef.current = room;
    // Don't reset letters - let the server snapshot provide the correct state
    setChat([]);
    setRoster([]);
    setPersistentCursors({});
    setIsLoading(true);
    // Reset timer for new room
    setTimerElapsed(0);
    setTimerIsRunning(false);
    setTimerStartTime(null);

    console.log(`[DEBUG] Room change effect completed for room: ${room}`);
  }, [room]);

  // Important: persist user ID across sessions but generate new one if not found
  const [selfId] = useState(() => {
    let id = localStorage.getItem("rcw_id");
    if (!id) {
      id = nanoid(10);
      localStorage.setItem("rcw_id", id);
    }
    return id;
  });

  // Letters are now loaded from server state only (localStorage persistence removed)
  const [name, setName] = useState(selfId); // Initialize with full user ID instead of empty string
  const [tempName, setTempName] = useState(name);
  const [isChangingName, setIsChangingName] = useState(false);
  const [customColor, setCustomColor] = useState<string>(() => localStorage.getItem('bossword-user-color') || '');
  const color = useMemo(() => (customColor && /^#([0-9a-fA-F]{6})$/.test(customColor) ? customColor : randomColor(selfId)), [customColor, selfId]);

  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [rebusEntries, setRebusEntries] = useState<Record<string, string>>({});
  const [letters, setLetters] = useState<Record<string, string>>({});
  const [cellInks, setCellInks] = useState<Record<string, InkType>>({});
  const [cellFlags, setCellFlags] = useState<Record<string, CellFlags>>({});
  const [currentInkMode, setCurrentInkMode] = useState<InkType>("normal");
  const [shouldMoveToFirstAcross, setShouldMoveToFirstAcross] = useState(false);
  const [rebusPopupOpen, setRebusPopupOpen] = useState(false);
  const [rebusInputValue, setRebusInputValue] = useState("");
  const [sel, setSel] = useState({ r: 0, c: 0 });
  const [dir, setDir] = useState<Dir>("across");
  // Follow/attach to another user's cursor (null = not following)
  const [attachedToUserId, setAttachedToUserId] = useState<string | null>(null);

  // localStorage persistence functions
  const saveStateToLocalStorage = useCallback((
    cursor: { r: number; c: number },
    direction: Dir,
    visited: string[],
    dirtyClues: string[],
    currentRoom: string,
    opts?: { puzzleKey?: string | null; epoch?: string | null }
  ) => {
    try {
      const state = {
        cursor,
        dir: direction,
        visited,
        dirtyClues,
        room: currentRoom,
        puzzleKey: opts?.puzzleKey ?? null,
        epoch: opts?.epoch ?? null,
      };
      localStorage.setItem('bossword-cursor-state', JSON.stringify(state));
    } catch (e) {
      console.warn('Failed to save cursor state to localStorage:', e);
    }
  }, []);

  const loadStateFromLocalStorage = useCallback((currentRoom: string, puzzleKey?: string | null, epoch?: string | null) => {
    try {
      const saved = localStorage.getItem('bossword-cursor-state');
      if (!saved) return null;

      const state = JSON.parse(saved);
      console.log('Parsed state:', state, 'currentRoom:', currentRoom, 'puzzleKey:', puzzleKey, 'epoch:', epoch);
      const roomMatches = state.room === currentRoom;
      const puzzleMatches = (state.puzzleKey && puzzleKey) ? state.puzzleKey === puzzleKey : true; // permissive if missing
      const epochMatches = (state.epoch && epoch) ? state.epoch === epoch : true; // permissive if missing
      console.log('Room comparison:', roomMatches, 'Puzzle comparison:', puzzleMatches, 'Epoch comparison:', epochMatches);
      if (roomMatches && puzzleMatches && epochMatches) {
        const result = {
          cursor: state.cursor || { r: 0, c: 0 },
          dir: state.dir || 'across',
          visited: state.visited || [],
          dirtyClues: state.dirtyClues || []
        };
        console.log('Returning loaded state:', result);
        return result;
      } else {
        console.log('Mismatch (room/puzzle/epoch) - not loading state');
      }
    } catch (e) {
      console.warn('Failed to load cursor state from localStorage:', e);
    }
    return null;
  }, []);

  const clearStateFromLocalStorage = useCallback(() => {
    try {
      console.log('CLEARING localStorage cursor state!');
      console.trace('clearStateFromLocalStorage called from:');
      localStorage.removeItem('bossword-cursor-state');
    } catch (e) {
      console.warn('Failed to clear cursor state from localStorage:', e);
    }
  }, []);
  const [roster, setRoster] = useState<PresenceUser[]>([]);
  // Store cursor positions in memory only (no persistence)
  const [persistentCursors, setPersistentCursors] = useState<Record<string, { r: number; c: number; dir: Dir; ts: number }>>({});
  const [checkLive, setCheckLive] = useState<boolean>(false);
  const [chat, setChat] = useState<{ from: string; name: string; text: string; at: number }[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  // Only show reconnect UI when a user-initiated action needs network and fails
  const [showReconnectOverlay, setShowReconnectOverlay] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showHintMenu, setShowHintMenu] = useState(false);
  const [confirmRevealAllOpen, setConfirmRevealAllOpen] = useState(false);
  const [showSettingsDropdown, setShowSettingsDropdown] = useState(false);
  const [showChangeRoomDialog, setShowChangeRoomDialog] = useState(false);
  const [showFetchPuzzleDialog, setShowFetchPuzzleDialog] = useState(false);
  const [showAboutPuzzleDialog, setShowAboutPuzzleDialog] = useState(false);
  const [showStatsDialog, setShowStatsDialog] = useState(false);
  const [showLogsDialog, setShowLogsDialog] = useState(false);
  const [showRecentPuzzlesDialog, setShowRecentPuzzlesDialog] = useState(false);
  const [navMode, setNavMode] = useState<'dirty' | 'cluster' | 'classic' | 'simple'>(() => {
    const saved = localStorage.getItem('bossword-nav-mode');
    return (saved as 'dirty' | 'cluster' | 'classic' | 'simple') || 'simple';
  });
  const [temporaryPencil, setTemporaryPencil] = useState<boolean>(() => {
    const saved = localStorage.getItem('bossword-temporary-pencil');
    return saved === null ? true : saved === 'true';
  });
  const dirtyCluesRef = useRef<string[]>([]);
  const visitedRef = useRef<string[]>([]);
  const [isMobileChatOpen, setIsMobileChatOpen] = useState(false);
  // Centralized flag to control unread message indicator visibility
  const [newRoomName, setNewRoomName] = useState("");
  const [previousRooms, setPreviousRooms] = useState<string[]>([]);
  const [selectedSource, setSelectedSource] = useState("");
  const [selectedDate, setSelectedDate] = useState("");
  const [isDownloading, setIsDownloading] = useState(false);
  const [monthForCalendar, setMonthForCalendar] = useState<string>(() => new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [puzzleProgressData, setPuzzleProgressData] = useState<Record<string, PuzzleProgressData>>({});
  const [globalPlayerCount, setGlobalPlayerCount] = useState(0);
  const [showConnectedPlayersDialog, setShowConnectedPlayersDialog] = useState(false);
  const [connectedPlayers, setConnectedPlayers] = useState<ConnectedPlayerSummary[]>([]);
  const [connectedPlayersLoading, setConnectedPlayersLoading] = useState(false);
  const [connectedPlayersError, setConnectedPlayersError] = useState<string | null>(null);
  const [connectedPlayersUpdatedAt, setConnectedPlayersUpdatedAt] = useState<number | null>(null);
  const [globalPresenceRevision, setGlobalPresenceRevision] = useState(0);

  // Recent puzzles: keep last 5 opened puzzles (most recent first)
  type RecentPuzzle = { source: string; date: string };
  const [recentPuzzles, setRecentPuzzles] = useState<RecentPuzzle[]>([]);

  // Load recent puzzles from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem('bossword-recent-puzzles');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setRecentPuzzles(parsed.filter(p => p && p.source && p.date));
      }
    } catch {
      // ignore
    }
  }, []);

  const addRecentPuzzle = useCallback((source: string, date: string) => {
    if (!source || !date) return;
    setRecentPuzzles(prev => {
      const next = [{ source, date }, ...prev.filter(p => !(p.source === source && p.date === date))].slice(0, 5);
      try { localStorage.setItem('bossword-recent-puzzles', JSON.stringify(next)); } catch { }
      return next;
    });
  }, []);

  // Current puzzle metadata for calendar and dialog defaults
  const [currentPuzzleSource, setCurrentPuzzleSource] = useState<string | null>(null);
  const [currentPuzzleDate, setCurrentPuzzleDate] = useState<string | null>(null);

  // Timer state management (no persistence)
  const [timerStartTime, setTimerStartTime] = useState<number | null>(null);
  const [timerElapsed, setTimerElapsed] = useState(0);
  const [timerIsRunning, setTimerIsRunning] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const gridRefDesktop = useRef<HTMLDivElement>(null);
  const gridRefMobile = useRef<HTMLDivElement>(null);
  const headerStickyRef = useRef<HTMLDivElement>(null);
  const [mobileHeaderH, setMobileHeaderH] = useState(0);
  const [mobileFooterH, setMobileFooterH] = useState(0);
  const chatScrollRefDesktop = useRef<HTMLDivElement>(null);

  // Sentinels that reliably autoscroll inside shadcn ScrollArea viewports
  const chatEndDesktopRef = useRef<HTMLDivElement>(null);
  const chatEndMobileRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const epochRef = useRef<string | null>(null);
  const seqRef = useRef<number | null>(null);
  const lastSeenChatAtRef = useRef<number>(0);
  const lastActivityRef = useRef<number>(Date.now());
  const solveLoggedRef = useRef<string | null>(null); // keyed by epoch
  const dirtyResumeRef = useRef<null | { anchor: { num: number; dir: Dir }, delta: 1 | -1 }>(null);

  const [chatToasts, setChatToasts] = useState<{ id: string; name: string; text: string }[]>([]);
  // Track the "current room" for message gating
  const roomRef = useRef(room);
  // Authoritative names we've seen per userId
  const [nameBook, setNameBook] = useState<Record<string, string>>(() => ({ [selfId]: "" }));

  // ── Stable mirrors for frequently-changing values used inside WS handlers ─────────
  const lettersRef = useRef(letters);
  useEffect(() => { lettersRef.current = letters; }, [letters]);
  const rosterRef = useRef(roster);
  useEffect(() => { rosterRef.current = roster; }, [roster]);
  // Track who we're following using a ref to avoid stale closures in WS handlers
  const attachedToUserIdRef = useRef<string | null>(null);
  useEffect(() => { attachedToUserIdRef.current = attachedToUserId; }, [attachedToUserId]);
  const puzzleRef = useRef(puzzle);
  useEffect(() => { puzzleRef.current = puzzle; }, [puzzle]);
  const monthForCalendarRef = useRef(monthForCalendar);
  useEffect(() => { monthForCalendarRef.current = monthForCalendar; }, [monthForCalendar]);
  const wsConnectedRef = useRef(wsConnected);
  useEffect(() => { wsConnectedRef.current = wsConnected; }, [wsConnected]);
  const nameRef = useRef(name);
  useEffect(() => { nameRef.current = name; }, [name]);
  const colorRef = useRef(color);
  useEffect(() => { colorRef.current = color; }, [color]);

  const onCellInputRef = useRef<(r: number, c: number, raw: string) => void>(() => { });

  const [activeEmojis, setActiveEmojis] = useState<ActiveEmoji[]>([]);
  const [quickActionPosition, setQuickActionPosition] = useState<{ r: number; c: number; x: number; y: number } | null>(null);

  // Modification history for backspace functionality
  const modificationHistory = useRef<Array<{ r: number; c: number; direction: 'across' | 'down' }>>([]);

  const refreshPuzzleProgress = useCallback(async (src?: string, mon?: string) => {
    const source = src && src.trim() ? src : (selectedSource && selectedSource.trim() ? selectedSource : 'lat');
    const month = mon ?? monthForCalendar;
    const data = await getPuzzleProgressData(selfId, source, month);
    console.log("progress data", data);
    setPuzzleProgressData(data);
  }, [selfId, selectedSource, monthForCalendar]);

  const refreshPuzzleProgressRef = useRef(refreshPuzzleProgress);
  useEffect(() => { refreshPuzzleProgressRef.current = refreshPuzzleProgress; }, [refreshPuzzleProgress]);

  const refreshConnectedPlayersList = useCallback(async () => {
    setConnectedPlayersLoading(true);
    setConnectedPlayersError(null);
    try {
      const response = await fetch(`${API_BASE_URL}/api/connected-players`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json() as { count?: number; players?: ConnectedPlayerSummary[] };
      if (typeof data.count === 'number') {
        setGlobalPlayerCount(data.count);
      }
      const playersArray = Array.isArray(data.players) ? data.players : [];
      setConnectedPlayers(playersArray);
      setConnectedPlayersUpdatedAt(Date.now());
    } catch (error) {
      console.error('Failed to load connected players:', error);
      const message = error instanceof Error ? error.message : 'Failed to load connected players';
      setConnectedPlayersError(message);
    } finally {
      setConnectedPlayersLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!showConnectedPlayersDialog) return;
    void refreshConnectedPlayersList();
  }, [showConnectedPlayersDialog, globalPresenceRevision, refreshConnectedPlayersList]);

  // canonicalName function removed - server is now the single source of truth for names


  const trailPopToPrev = () => {
    if (visitedRef.current.length <= 1) return null;    // nothing to go back to
    visitedRef.current.pop();                           // drop current
    return visitedRef.current[visitedRef.current.length - 1];            // previous becomes current
  };

  // Settings and cursors are managed in memory only (no localStorage persistence)

  // Timer interval effect
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;

    if (timerIsRunning && timerStartTime) {
      interval = setInterval(() => {
        const now = Date.now();
        const elapsed = Math.floor((now - timerStartTime) / 1000);
        setTimerElapsed(elapsed);
      }, 1000);
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [timerIsRunning, timerStartTime]);

  useEffect(() => {
    // send user_update to server to avoid reconnect-based presence spam
    // Only send if WebSocket is connected and we're not in the initial mount
    try {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN && wsConnected) {
        ws.send(JSON.stringify({ type: "user_update", room, user: { id: selfId, name, color, ts: Date.now() } }));
      }
    } catch {
      // Ignore WebSocket errors
    }
    setNameBook(prev => ({ ...prev, [selfId]: name.trim() }));
  }, [name, room, selfId, color, wsConnected]);

  // Persist and broadcast color changes
  const handleColorChange = useCallback((hex: string) => {
    const normalized = hex.toLowerCase();
    setCustomColor(normalized);
    try { localStorage.setItem('bossword-user-color', normalized); } catch { }
    try {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN && wsConnected) {
        ws.send(JSON.stringify({ type: "user_update", room, user: { id: selfId, name, color: normalized, ts: Date.now() } }));
      }
    } catch { }
  }, [room, selfId, wsConnected, name]);

  // Update tempName when name changes (for external updates), but not when we're actively changing it
  useEffect(() => {
    if (!isChangingName) {
      setTempName(name);
    }
  }, [name, isChangingName]);

  // No client-side default puzzle loading - server handles defaults

  // Load user's display name on startup
  useEffect(() => {
    const loadUserName = async () => {
      try {
        const profile = await loadUserProfile(selfId);
        const savedName = profile.display_name;
        if (savedName && savedName.trim()) {
          setName(savedName.trim());
          setTempName(savedName.trim());
          setNameBook(prev => ({ ...prev, [selfId]: savedName.trim() }));
          if (profile.color && /^#([0-9a-fA-F]{6})$/.test(profile.color)) {
            // If there is a stored color and user hasn't set a custom one yet, keep local choice.
            // We do not auto-override current color to avoid jarring changes.
            setOfflineUserColors(prev => ({ ...prev, [selfId]: profile.color! }));
          }
        } else {
          // If no saved name, use the full selfId as default
          setName(selfId);
          setTempName(selfId);
          setNameBook(prev => ({ ...prev, [selfId]: selfId }));
        }
      } catch (e) {
        console.error('Failed to load user display name on startup:', e);
        // On error, also default to full selfId
        setName(selfId);
        setTempName(selfId);
        setNameBook(prev => ({ ...prev, [selfId]: selfId }));
      }
    };
    loadUserName();
  }, [selfId]); // Only depend on selfId

  // Load calendar data on mount and when month/source changes
  useEffect(() => {
    refreshPuzzleProgress(selectedSource, monthForCalendar);
  }, [refreshPuzzleProgress, selectedSource, monthForCalendar]);

  // Message handlers extracted for reduced complexity
  const handleSnapshotOrEpoch = useCallback((msg: WSIncoming & { type: 'snapshot' | 'epoch' }, _ws: WebSocket) => {
    console.log(`${DEBUG_PREFIX} Received ${msg.type} message for room ${roomRef.current}`);
    console.log(`${DEBUG_PREFIX} Server letters:`, msg.letters);
    console.log(`${DEBUG_PREFIX} Current client letters before update:`, letters);
    console.log(`${DEBUG_PREFIX} ${msg.type} metadata:`, {
      msgSource: msg.source,
      msgPublishDate: msg.publishDate,
      puzzleSource: msg.puzzle.source,
      puzzlePublishDate: msg.puzzle.publishDate
    });

    const sanitizedPuzzle = sanitizePuzzle({
      ...msg.puzzle,
      source: msg.source,
      publishDate: msg.publishDate,
      author: msg.author || msg.puzzle.author,
      copyright: msg.copyright || msg.puzzle.copyright,
      title: msg.title || msg.puzzle.title,
      notes: msg.notes || msg.puzzle.notes
    });

    setPuzzle(sanitizedPuzzle);
    setLetters(msg.letters || {});
    setRebusEntries(msg.rebusEntries || {});
    setCellOwners(msg.cellOwners || {});
    setCellInks(msg.cellInks || {});
    setCellFlags(msg.cellFlags || {});

    // Reset dirty clues when receiving snapshot/epoch from server
    dirtyCluesRef.current = [];
    dirtyResumeRef.current = null;
    visitedRef.current = [];

    // Reset modification history on puzzle/room change
    modificationHistory.current = [];

    // Update current puzzle metadata - declare these variables early to avoid scope issues
    const snapshotSource = msg.source || sanitizedPuzzle.source || '';
    const snapshotDate = msg.publishDate || sanitizedPuzzle.publishDate || '';
    const newPuzzleKey = `${snapshotSource}-${snapshotDate}`;

    // Only clear saved cursor state if this is a different puzzle or room
    // Check if puzzle has actually changed by comparing source and date
    // Don't clear on initial load when currentPuzzleSource/Date are null
    const currentPuzzleKey = currentPuzzleSource && currentPuzzleDate ? `${currentPuzzleSource}-${currentPuzzleDate}` : null;

    if (currentPuzzleKey && currentPuzzleKey !== newPuzzleKey) {
      console.log('Puzzle changed - clearing localStorage');
      clearStateFromLocalStorage();
    } else {
      console.log('Same puzzle or initial load - keeping localStorage');
    }
    setCurrentPuzzleSource(snapshotSource);
    setCurrentPuzzleDate(snapshotDate);
    console.log(`${DEBUG_PREFIX} Set currentPuzzleSource to:`, snapshotSource);
    console.log(`${DEBUG_PREFIX} Set currentPuzzleDate to:`, snapshotDate);

    // Refresh calendar if we have valid metadata
    const finalSource = msg.source || sanitizedPuzzle.source;
    const finalDate = msg.publishDate || sanitizedPuzzle.publishDate;
    if (finalSource && finalDate) {
      // Update recent puzzles list
      addRecentPuzzle(finalSource, finalDate);
      const puzzleMonth = finalDate.slice(0, 7); // YYYY-MM
      if (puzzleMonth !== monthForCalendarRef.current) {
        setMonthForCalendar(puzzleMonth);
      }
      refreshPuzzleProgressRef.current(msg.source, puzzleMonth);
    }

    epochRef.current = msg.epoch;
    seqRef.current = msg.seq;

    // Restore timer state from server if available
    if (msg.timerSeconds !== undefined) {
      console.log(`[DEBUG] Restoring timer state from server: ${msg.timerSeconds} seconds, running: ${msg.timerIsRunning}`);
      setTimerElapsed(msg.timerSeconds || 0);
      setTimerIsRunning(msg.timerIsRunning || false);

      if (msg.timerIsRunning && msg.timerSeconds) {
        const now = Date.now();
        const startTime = now - (msg.timerSeconds * 1000);
        setTimerStartTime(startTime);
      } else {
        setTimerStartTime(null);
      }
    }

    console.log(`[DEBUG] Updated letters state to:`, msg.letters || {});

    // Show about box when receiving puzzle from another player (epoch message)
    if (msg.type === "epoch" && msg.source && msg.publishDate) {
      setShowAboutPuzzleDialog(true);
    }

    // Record puzzle as started if this user hasn't started it yet and there are existing letters
    const hasExistingLetters = Object.values(msg.letters || {}).some((letter: string) => letter && letter.trim() !== '');
    if (hasExistingLetters && puzzleRef.current?.source && puzzleRef.current?.publishDate) {
      void recordPuzzleStarted(selfId, puzzleRef.current.source, puzzleRef.current.publishDate);
    }

    // Handle chat messages
    const snapshotChats = (msg.chats || []).map((ch: ChatWire) => ({
      from: ch.from,
      name: ch.name || rosterRef.current.find((u: PresenceUser) => u.id === ch.from)?.name || ch.from,
      text: ch.text,
      at: ch.at
    }));
    setChat(snapshotChats);

    // Mark last seen so we don't toast the backlog
    const lastAt = snapshotChats.length ? snapshotChats[snapshotChats.length - 1].at : 0;
    lastSeenChatAtRef.current = Math.max(lastSeenChatAtRef.current, lastAt);

    setIsLoading(false);
    console.log(`[DEBUG] Set isLoading=false after processing ${msg.type} message for room: ${roomRef.current}`);
    setShouldMoveToFirstAcross(true);
  }, [addRecentPuzzle, clearStateFromLocalStorage, currentPuzzleDate, currentPuzzleSource, letters, selfId]);

  const handleCommit = useCallback((msg: CommitMsg, ws: WebSocket) => {
    // Ordered reconciliation (be tolerant to out-of-order commits — request state but still apply)
    if ((seqRef.current ?? 0) + 1 !== msg.seq) {
      try { ws.send(JSON.stringify({ type: 'state' })); } catch { }
    } else {
      seqRef.current = msg.seq;
    }

    if (msg.op.type === 'set_cell') {
      const op = msg.op;
      console.log(`${DEBUG_PREFIX} Processing commit for cell (${op.r},${op.c}) = '${op.val}' ink='${op.ink}' in room ${room}`);

      setLetters(prev => {
        console.log(`${DEBUG_PREFIX} Previous letters state:`, prev);
        const next = { ...prev, [`${op.r},${op.c}`]: op.val };
        console.log(`${DEBUG_PREFIX} New letters state:`, next);
        return next;
      });
      // Clear incorrect flag if any letter is set/changed
      const k = `${op.r},${op.c}`;
      setCellFlags(prev => {
        if (!prev[k]?.incorrect) return prev;
        const next = { ...prev };
        const updated = { ...(next[k] || {}) } as CellFlags;
        delete updated.incorrect;
        if (Object.keys(updated).length) next[k] = updated; else delete next[k];
        return next;
      });

      // Track owner from authoritative commit (prefer resolved ownerUserId from server)
      const resolvedOwnerId = (() => {
        if (op.val && op.val.trim()) {
          const fromServer = op.ownerUserId && op.ownerUserId.trim() ? op.ownerUserId : undefined;
          const chosen = fromServer ?? (op.userId || '');
          return chosen || '';
        }
        return '';
      })();
      setCellOwners(prev => {
        const k = `${op.r},${op.c}`;
        const next = { ...prev } as Record<string, string>;
        if (op.val && op.val.trim()) {
          if (resolvedOwnerId) next[k] = resolvedOwnerId; else delete next[k];
        } else {
          delete next[k];
        }
        return next;
      });

      // Track ink from authoritative commit
      setCellInks(prev => {
        const k = `${op.r},${op.c}`;
        const next = { ...prev };
        if (op.val && op.val.trim() && op.ink) next[k] = op.ink;
        else delete next[k];
        return next;
      });
    } else if (msg.op.type === 'set_rebus') {
      const { r, c, text } = msg.op;
      const k = `${r},${c}`;
      setRebusEntries(prev => {
        const next = { ...prev };
        const t = (text || '').toUpperCase().trim();
        if (t) next[k] = t; else delete next[k];
        return next;
      });
      const rebusOwnerId = msg.op.ownerUserId && msg.op.ownerUserId.trim() ? msg.op.ownerUserId : undefined;
      setCellOwners(prev => {
        const next = { ...prev };
        const t = (text || '').trim();
        if (t && rebusOwnerId) next[k] = rebusOwnerId; else if (!t) delete next[k];
        return next;
      });
    } else if (msg.op.type === 'set_cell_flags') {
      const { r, c, locked, incorrect } = msg.op;
      const k = `${r},${c}`;
      setCellFlags(prev => {
        const next = { ...prev };
        const cur = next[k] || {};
        const updated: CellFlags = { ...cur };
        if (typeof locked === 'boolean') updated.locked = locked;
        if (typeof incorrect === 'boolean') updated.incorrect = incorrect;
        // prune empty objects
        if (updated.locked || updated.incorrect) next[k] = updated; else delete next[k];
        return next;
      });
    }
  }, [room]);

  const handlePresenceState = useCallback((msg: WSIncoming & { type: 'presence_state' }) => {
    // Update the nameBook with server names
    setNameBook(prev => {
      const next = { ...prev };
      for (const u of msg.users) next[u.id] = (u.name || "").trim() || "Player";
      return next;
    });

    // Update client's own name from server if present
    const selfUser = msg.users.find(u => u.id === selfId);
    if (selfUser) {
      const serverName = (selfUser.name || "").trim() || "Player";
      if (serverName !== name) {
        setName(serverName);
      }
    }

    // Update roster, preserving cursors and using server names
    setRoster(prev => {
      const prevMap = new Map(prev.map(u => [u.id, u]));
      const next = msg.users.map(u => ({
        ...u,
        name: (u.name || "").trim() || "Player",
        cursor: prevMap.get(u.id)?.cursor || undefined,
      }));
      return next.sort((a, b) => a.name.localeCompare(b.name));
    });
  }, [selfId, name]);

  const handleUserUpdate = useCallback((msg: WSIncoming & { type: 'user_update' }) => {
    const { user } = msg;
    const serverName = (user.name || "").trim() || "Player";
    setNameBook(prev => ({ ...prev, [user.id]: serverName }));
    setRoster(prev => {
      const i = prev.findIndex(u => u.id === user.id);
      if (i === -1) return prev; // presence_state will add newcomers; ignore updates for users outside this room
      const copy = prev.slice();
      copy[i] = { ...copy[i], name: serverName, color: user.color, ts: user.ts };
      return copy.sort((a, b) => a.name.localeCompare(b.name));
    });
  }, []);

  const handleCursor = useCallback((msg: WSIncoming & { type: 'cursor' }) => {
    const cursorData = { r: msg.r, c: msg.c, dir: msg.dir, ts: Date.now() };
    setRoster(prev => prev.map(u => u.id === msg.from ? { ...u, cursor: { r: msg.r, c: msg.c, dir: msg.dir } } : u));
    setPersistentCursors(prev => ({ ...prev, [msg.from]: cursorData }));

    // If we are attached to this user's cursor, mirror their position and direction
    if (attachedToUserIdRef.current && msg.from === attachedToUserIdRef.current) {
      const d = msg.dir;
      // Update our own cursor locally
      setSel({ r: msg.r, c: msg.c });
      setDir(prev => (prev !== d ? d : prev));
      // Broadcast our cursor so others see us move as well
      try {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          const payload: Record<string, unknown> = { type: "cursor", from: selfId, r: msg.r, c: msg.c, dir: d, room: roomRef.current };
          ws.send(JSON.stringify(payload));
        }
      } catch { /* no-op */ }
      setPersistentCursors(prev => ({ ...prev, [selfId]: { r: msg.r, c: msg.c, dir: d, ts: Date.now() } }));
      // Optionally persist cursor state
      try {
        const pk = (currentPuzzleSource && currentPuzzleDate)
          ? `${currentPuzzleSource}-${currentPuzzleDate}`
          : (puzzleRef.current?.source && puzzleRef.current?.publishDate) ? `${puzzleRef.current.source}-${puzzleRef.current.publishDate}` : null;
        saveStateToLocalStorage({ r: msg.r, c: msg.c }, d, visitedRef.current, dirtyCluesRef.current, roomRef.current, { puzzleKey: pk, epoch: epochRef.current });
      } catch { /* no-op */ }
    }
  }, [selfId, currentPuzzleSource, currentPuzzleDate, saveStateToLocalStorage]);

  // Auto-detach if the followed user leaves the roster
  useEffect(() => {
    if (attachedToUserId && !roster.some(u => u.id === attachedToUserId)) {
      setAttachedToUserId(null);
    }
  }, [roster, attachedToUserId]);

  const handleChat = useCallback((msg: WSIncoming & { type: 'chat' }) => {
    const m = msg;
    const idKey = `${m.opId || m.id || m.from}-${m.at}-${m.text}`;
    setChat(prev => {
      if (prev.some(p => `${p.from}-${p.at}-${p.text}` === idKey)) return prev;
      const serverName = (m.name || "").trim() || "Player";
      setNameBook(nb => (nb[m.from] === serverName ? nb : { ...nb, [m.from]: serverName }));
      const next = [...prev, { from: m.from, name: serverName, text: m.text, at: m.at }];
      if (m.from !== selfId && m.at > lastSeenChatAtRef.current) {
        const toastId = `${m.from}-${m.at}`;
        setChatToasts(q => [...q, { id: toastId, name: serverName, text: m.text }]);
        setTimeout(() => setChatToasts(q => q.filter(t => t.id !== toastId)), 3500);
        triggerHapticFeedback('light');
        lastSeenChatAtRef.current = m.at;
      }
      lastActivityRef.current = Date.now();
      return next;
    });
  }, [selfId]);

  const handleTimerSync = useCallback((msg: WSIncoming & { type: 'timer_sync' }) => {
    console.log(`[DEBUG] Received timer_sync: action=${msg.action}, seconds=${msg.seconds}, isRunning=${msg.isRunning}, from=${msg.from}`);

    if (msg.seconds !== undefined) {
      setTimerElapsed(msg.seconds);
    }

    if (msg.isRunning !== undefined) {
      setTimerIsRunning(msg.isRunning);
      if (msg.isRunning && msg.seconds !== undefined) {
        const now = Date.now();
        const startTime = now - (msg.seconds * 1000);
        setTimerStartTime(startTime);
      } else if (!msg.isRunning) {
        setTimerStartTime(null);
      }
    }
  }, []);

  const handleTimerUpdate = useCallback((msg: WSIncoming & { type: 'timer_update' }) => {
    if (msg.from === 'server') {
      if (msg.seconds !== undefined) {
        setTimerElapsed(msg.seconds);
      }

      if (msg.isRunning !== undefined) {
        setTimerIsRunning(msg.isRunning);
        if (msg.isRunning && msg.seconds !== undefined) {
          const now = Date.now();
          const startTime = now - (msg.seconds * 1000);
          setTimerStartTime(startTime);
        } else if (!msg.isRunning) {
          setTimerStartTime(null);
        }
      }
    }
  }, []);

  const handleEmoji = useCallback((msg: WSIncoming & { type: 'emoji' }) => {
    const newEmoji: ActiveEmoji = {
      id: nanoid(),
      emoji: msg.emoji,
      r: msg.r,
      c: msg.c,
      from: msg.from
    };
    setActiveEmojis(prev => [...prev, newEmoji]);
  }, []);

  const handlePuzzle = useCallback((msg: WSIncoming & { type: 'puzzle' }) => {
    const np = sanitizePuzzle(msg.puzzle);

    setPuzzle(np);
    setLetters({});
    setRebusEntries({});

    // Clear persisted cursor/nav state when a new puzzle is pushed
    clearStateFromLocalStorage();
    const pk = (np.source && np.publishDate) ? `${np.source}-${np.publishDate}` : null;
    const savedState = loadStateFromLocalStorage(room, pk, null);
    if (!savedState) {
      dirtyCluesRef.current = [];
      dirtyResumeRef.current = null;
      visitedRef.current = [];
    }

    setShowAboutPuzzleDialog(true);
    setCurrentPuzzleSource(np.source || '');
    setCurrentPuzzleDate(np.publishDate || '');

    if (np.source && np.publishDate) {
      // Update recent puzzles list
      addRecentPuzzle(np.source, np.publishDate);
      const puzzleMonth = np.publishDate.slice(0, 7); // YYYY-MM
      if (puzzleMonth !== monthForCalendar) {
        setMonthForCalendar(puzzleMonth);
      }
      refreshPuzzleProgress(np.source, puzzleMonth);
    }

    solveLoggedRef.current = null;
    setShouldMoveToFirstAcross(true);
    setIsLoading(false);
    console.log(`${DEBUG_PREFIX} Set isLoading=false after processing puzzle message for room: ${roomRef.current}`);
  }, [addRecentPuzzle, monthForCalendar, refreshPuzzleProgress, loadStateFromLocalStorage, room, clearStateFromLocalStorage]);

  // Error recovery mechanism
  const clearLoadingState = useCallback(() => {
    console.log(`${DEBUG_PREFIX} Emergency: Clearing loading state due to error or timeout`);
    setIsLoading(false);
  }, []);

  // Loading state timeout failsafe
  useEffect(() => {
    if (!isLoading) return;

    const timeoutId = setTimeout(() => {
      console.warn(`${DEBUG_PREFIX} Loading state timeout - clearing after 10 seconds`);
      clearLoadingState();
    }, 10000);

    return () => clearTimeout(timeoutId);
  }, [isLoading, clearLoadingState]);

  // Mobile error logging
  const logMobileError = useCallback((error: Error, context: string) => {
    const errorInfo = {
      message: error.message,
      stack: error.stack,
      context,
      room: roomRef.current,
      timestamp: new Date().toISOString(),
      userAgent: navigator.userAgent
    };
    console.error(`${DEBUG_PREFIX} Mobile Error:`, errorInfo);

    // Store error in localStorage for debugging
    try {
      const existingErrors = JSON.parse(localStorage.getItem('bossword-mobile-errors') || '[]');
      existingErrors.push(errorInfo);
      // Keep only last 50 errors
      const recentErrors = existingErrors.slice(-50);
      localStorage.setItem('bossword-mobile-errors', JSON.stringify(recentErrors));
    } catch (e) {
      console.warn('Failed to store error in localStorage:', e);
    }
  }, []);

  const handleWebSocketMessage = useCallback((ev: MessageEvent, ws: WebSocket) => {
    try {
      const msg = JSON.parse(ev.data) as WSIncoming;
      console.log(`[DEBUG] Received WebSocket message:`, msg.type, msg);

      // Gate incoming messages by current socket instance and room
      if (ws !== wsRef.current) {
        console.log(`[DEBUG] Ignoring message from stale WebSocket instance`);
        return;
      }

      const msgWithRoom = msg as WSIncoming & { room?: string };
      if (msgWithRoom.room && roomRef.current !== msgWithRoom.room) {
        console.log(`${DEBUG_PREFIX} Ignoring message for wrong room: roomRef=${roomRef.current}, message room=${msgWithRoom.room}, message type=${msg.type}`);
        return;
      }

      // Route messages to appropriate handlers with individual error handling
      const messageType = msg.type;
      try {
        switch (messageType) {
          case "snapshot":
          case "epoch":
            handleSnapshotOrEpoch(msg, ws);
            break;
          case "commit":
            handleCommit(msg, ws);
            break;
          case "presence_state":
            handlePresenceState(msg);
            break;
          case "user_update":
            handleUserUpdate(msg);
            break;
          case "cursor":
            handleCursor(msg);
            break;
          case "chat":
            handleChat(msg);
            break;
          case "clear_chat":
            setChat([]);
            setChatToasts([]);
            lastActivityRef.current = Date.now();
            break;
          case "timer_sync":
            handleTimerSync(msg);
            break;
          case "timer_update":
            handleTimerUpdate(msg);
            break;
          case "emoji":
            handleEmoji(msg);
            break;
          case "puzzle":
            handlePuzzle(msg);
            break;
          case "global_presence_summary":
            setGlobalPlayerCount(msg.count);
            setGlobalPresenceRevision((rev) => rev + 1);
            break;
          default:
            console.warn(`${DEBUG_PREFIX} Unknown message type:`, messageType);
        }
      } catch (handlerError) {
        const error = handlerError as Error;
        logMobileError(error, `WebSocket message handler for ${messageType}`);

        // Critical: Clear loading state if error occurs during snapshot/epoch/puzzle handling
        if (messageType === 'snapshot' || messageType === 'epoch' || messageType === 'puzzle') {
          console.error(`${DEBUG_PREFIX} Critical error in ${messageType} handler, clearing loading state:`, error);
          clearLoadingState();
        }
      }
    } catch (parseError) {
      const error = parseError as Error;
      logMobileError(error, 'WebSocket message parsing');
      console.error(`${DEBUG_PREFIX} Failed to parse WebSocket message:`, error);
    }
  }, [handleSnapshotOrEpoch, handleCommit, handlePresenceState, handleUserUpdate, handleCursor, handleChat, handleTimerSync, handleTimerUpdate, handleEmoji, handlePuzzle, logMobileError, clearLoadingState]);

  // Simplified WebSocket connection
  useEffect(() => {
    console.log('[DEBUG] Setting up WebSocket connection');

    // Clean up any existing connection
    if (wsRef.current) {
      console.log('[DEBUG] Cleaning up existing WebSocket connection');
      wsRef.current.close();
      wsRef.current = null;
    }

    const connect = () => {
      console.log('[DEBUG] Attempting to connect to WebSocket:', WS_URL);
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;
      console.log('[DEBUG] WebSocket created, readyState:', ws.readyState);

      // Add immediate state logging
      setTimeout(() => {
        console.log('[DEBUG] WebSocket state after 100ms:', ws.readyState, 'Connected:', wsConnectedRef.current);
      }, 100);

      ws.addEventListener("open", () => {
        console.log("[DEBUG] WebSocket connected");
        setWsConnected(true);
        setShowReconnectOverlay(false);
        setIsLoading(true);
        console.log(`[DEBUG] Set isLoading=true after WebSocket connection for room: ${roomRef.current}`);
        ws.send(JSON.stringify({
          type: 'hello',
          room: roomRef.current,
          user: { id: selfId, name: nameRef.current, color: colorRef.current }
        }));
        console.log('[DEBUG] WebSocket connected, sent hello message');
      });

      ws.addEventListener("message", (ev) => handleWebSocketMessage(ev, ws));

      ws.addEventListener("close", (event) => {
        console.log(`${DEBUG_PREFIX} WebSocket disconnected. Code:`, event.code, "Reason:", event.reason, "WasClean:", event.wasClean);
        if (wsRef.current !== ws) {
          console.log('[DEBUG] Ignoring close event from stale WebSocket instance');
          return;
        }
        setWsConnected(false);
        wsRef.current = null;
        if (event.code === 4001) {
          console.log('[DEBUG] Skipping auto-reconnect after room-switch disconnect');
          return;
        }
        console.log('Reconnecting in 2 seconds...');
        reconnectTimeoutRef.current = setTimeout(() => {
          connect();
        }, 2000);
      });

      ws.addEventListener("error", (error) => {
        console.error(`${DEBUG_PREFIX} WebSocket error:`, error, 'wsConnected:', wsConnected);
      });
    };

    connect();

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      wsRef.current?.close();
    };
  }, [room, selfId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Manage emoji animations
  useEffect(() => {
    if (activeEmojis.length === 0) return;

    // Set up timers to remove each emoji after 5 seconds
    const timers = activeEmojis.map(emoji => {
      return setTimeout(() => {
        setActiveEmojis(prev => prev.filter(e => e.id !== emoji.id));
      }, 5000);
    });

    return () => {
      timers.forEach(timer => clearTimeout(timer));
    };
  }, [activeEmojis]);

  const keyOf = (r: number, c: number) => `${r},${c}`;
  const get = useCallback((r: number, c: number) => letters[keyOf(r, c)] || "", [letters]);
  // const wordCells = useMemo(() => cellsForWord(puzzle, sel.r, sel.c, dir), [puzzle, sel, dir]);

  // Precomputed deterministic "regional sweep" over clue starts
  const buildSmartCycle = (puzzle: Puzzle | null) => {
    if (!puzzle) return [];
    const { rows, cols, grid } = puzzle;
    const result: { r: number; c: number; dir: Dir; num: number }[] = [];

    // Collect all clue starts
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = idx(r, c, cols);
        const cell = grid[i];
        if (cell.block || !cell.num) continue;

        const startsAcross = (c === 0 || grid[idx(r, c - 1, cols)].block) &&
          c + 1 < cols && !grid[idx(r, c + 1, cols)].block;
        const startsDown = (r === 0 || grid[idx(r - 1, c, cols)].block) &&
          r + 1 < rows && !grid[idx(r + 1, c, cols)].block;

        if (startsAcross) result.push({ r, c, dir: 'across', num: cell.num });
        if (startsDown) result.push({ r, c, dir: 'down', num: cell.num });
      }
    }

    // Sort by reading order: top-to-bottom, left-to-right, across before down
    return result.sort((a, b) => {
      if (a.r !== b.r) return a.r - b.r;
      if (a.c !== b.c) return a.c - b.c;
      if (a.dir !== b.dir) return a.dir === 'across' ? -1 : 1;
      return a.num - b.num;
    });
  };

  const hasEmptyCellInClue = (puzzle: Puzzle, letters: Record<string, string>, r: number, c: number, dir: Dir) => {
    const cells = cellsForWord(puzzle, r, c, dir);
    return cells.some(cell => {
      const key = `${cell.r},${cell.c}`;
      return !letters[key] || letters[key].trim() === '';
    });
  };

  const smartCycle = useMemo(() => buildSmartCycle(puzzle), [puzzle]);

  // Timer utility functions (removed old definitions that used send before declaration)

  // Timer utility functions moved here to be defined before use

  // Chat autoscroll (only scroll chat viewports, not the page)
  useEffect(() => {
    const scrollToBottom = (endRef: { current: HTMLDivElement | null }) => {
      const el = endRef.current;
      if (!el) return;
      const viewport = el.closest('[data-slot="scroll-area-viewport"]') as HTMLElement | null;
      if (viewport) {
        viewport.scrollTo({ top: viewport.scrollHeight, behavior: 'smooth' });
      } else {
        // Fallback: keep prior behavior within nearest container
        el.scrollIntoView({ behavior: 'smooth', block: 'end', inline: 'nearest' });
      }
    };
    const isLg = window.matchMedia('(min-width: 1024px)').matches;
    if (isLg) {
      scrollToBottom(chatEndDesktopRef);
    } else {
      scrollToBottom(chatEndMobileRef);
    }
  }, [chat.length]);

  // Format timer display
  const formatTimer = useCallback((seconds: number) => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    if (hours > 0) {
      return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${minutes}:${secs.toString().padStart(2, '0')}`;
  }, []);

  // Timer elapsed is managed in memory only (no persistence)

  // Normal send: silent no-op if disconnected (no overlay)
  const send = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current; if (!ws || ws.readyState !== WebSocket.OPEN) return;
    payload.room = room; ws.send(JSON.stringify(payload));
  }, [room]);

  // Critical send: show reconnect overlay if disconnected or send fails
  const sendCritical = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setShowReconnectOverlay(true);
      return;
    }
    try {
      payload.room = room;
      ws.send(JSON.stringify(payload));
    } catch (e) {
      setShowReconnectOverlay(true);
    }
  }, [room]);

  const sendHint = useCallback((action: 'check' | 'reveal', scope: 'square' | 'word' | 'puzzle') => {
    if (!puzzle) return;
    const payload: Record<string, unknown> = { type: 'op:hint', action, scope };
    if (scope === 'square' || scope === 'word') { payload.r = sel.r; payload.c = sel.c; }
    if (scope === 'word') payload.dir = dir;
    sendCritical(payload);
  }, [puzzle, sel, dir, sendCritical]);

  // Timer utility functions - now send timer_sync messages to server
  const startTimer = useCallback(() => {
    // Send timer sync to server - server will handle the state and broadcast back
    sendCritical({
      type: "timer_sync",
      action: "start"
    });
  }, [sendCritical]);

  const pauseTimer = useCallback(() => {
    // Send timer sync to server - server will handle the state and broadcast back
    sendCritical({
      type: "timer_sync",
      action: "pause"
    });
  }, [sendCritical]);

  // Do NOT try to pause the timer client-side based on a transient roster.
  // The server already pauses when the last user leaves the room.

  // Activity tracking for inactivity watchdog only (timer no longer starts automatically)
  useEffect(() => {
    const handleActivity = () => {
      lastActivityRef.current = Date.now();
    };

    document.addEventListener('keydown', handleActivity);
    document.addEventListener('click', handleActivity);

    return () => {
      document.removeEventListener('keydown', handleActivity);
      document.removeEventListener('click', handleActivity);
    };
  }, []);

  useEffect(() => {
    const watchdog = setInterval(() => {
      const now = Date.now();
      const timeSinceActivity = now - lastActivityRef.current;

      if (timeSinceActivity > 50000 && timerIsRunning) { // 50 seconds
        pauseTimer();
      }
    }, 60000); // Check every minute

    return () => clearInterval(watchdog);
  }, [pauseTimer, timerIsRunning]);

  // Auto-scroll mobile chat when opening/closing
  useEffect(() => {
    if (isMobileChatOpen) {
      // Scroll to bottom when opening chat
      setTimeout(() => {
        chatEndMobileRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    } else {
      // Scroll to top when closing chat
      setTimeout(() => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }, 100);
    }
  }, [isMobileChatOpen]);

  // onCellInput moved after solvedPct definition to fix dependency order



  /**
   * Moves the cursor to a specific cell and handles navigation state management.
   * 
   * In dirty mode, this function performs sophisticated bookkeeping:
   * - Tracks visited clues in the current navigation cycle
   * - Maintains a back stack of incomplete clues for backward navigation
   * - Automatically prunes completed clues from the back stack
   * - Removes the target clue from dirty clues list when navigating to it
   * 
   * @param r - The row coordinate to move to
   * @param c - The column coordinate to move to
   * @param effectiveDir - Optional direction override ("across" or "down")
   * 
   * @side-effects
   * - Updates cursor selection state
   * - Modifies dirty navigation state (dirtyVisited, dirtyBackStack, dirtyClues)
   * - Sends cursor position to other users via WebSocket
   * - Updates persistent cursor tracking
   * - May change the current direction if effectiveDir is provided
   */
  const move = useCallback((r: number, c: number, effectiveDir: Dir) => {
    if (!puzzle) return;
    console.log("move", r, c, effectiveDir, dir);

    // If user navigates manually while following someone, detach from following
    if (attachedToUserIdRef.current) {
      setAttachedToUserId(null);
    }

    const d = effectiveDir ?? dir;
    const prevClueId = clueIdOf(puzzle, sel.r, sel.c, dir);
    const nextClueId = clueIdOf(puzzle, r, c, d);

    if (navMode === 'dirty') {
      if (prevClueId && nextClueId && prevClueId !== nextClueId) {
        // wrap detection: if reading-order index decreases, we wrapped; reset trip
        // const pi = readOrderIndex(puzzle, prevId);
        // const ni = readOrderIndex(puzzle, nextId);
        // if (pi !== -1 && ni !== -1 && ni < pi) {
        //   visitedRef.current = [nextId];
        // } else {
        if (visitedRef.current.length === 0 || nextClueId !== visitedRef.current[visitedRef.current.length - 1]) {
          // Remove any existing copies of nextClueId before pushing
          visitedRef.current = visitedRef.current.filter(id => id !== nextClueId);
          visitedRef.current.push(nextClueId);
        }
        // }
      }
    }

    // Reset ink mode to pen when changing clues
    if (temporaryPencil && prevClueId && nextClueId && prevClueId !== nextClueId) { setCurrentInkMode('normal'); }
    setSel({ r, c });
    if (effectiveDir && effectiveDir !== dir) setDir(effectiveDir);
    send({ type: "cursor", from: selfId, r, c, dir: d });
    setPersistentCursors((prev) => ({ ...prev, [selfId]: { r, c, dir: d, ts: Date.now() } }));

    // Save state to localStorage whenever cursor moves
    const pk = (currentPuzzleSource && currentPuzzleDate)
      ? `${currentPuzzleSource}-${currentPuzzleDate}`
      : (puzzle?.source && puzzle?.publishDate) ? `${puzzle.source}-${puzzle.publishDate}` : null;
    saveStateToLocalStorage({ r, c }, d, visitedRef.current, dirtyCluesRef.current, room, { puzzleKey: pk, epoch: epochRef.current });

    console.log(`mode= ${navMode}   visitedRef=${visitedRef.current}   prevClueId=${prevClueId}   nextClueId=${nextClueId}`);
  }, [dir, selfId, send, setPersistentCursors, puzzle, navMode, sel, temporaryPencil, saveStateToLocalStorage, room, currentPuzzleSource, currentPuzzleDate]);

  // Toggle attaching to a user's cursor. If attaching, jump to their last known position immediately.
  const toggleAttachToUser = useCallback((userId: string) => {
    setAttachedToUserId(prev => {
      const next = prev === userId ? null : userId;
      if (next) {
        // Try to jump immediately to their current cursor (live roster first, then persistent)
        const live = rosterRef.current.find(u => u.id === userId);
        const cur = live?.cursor || persistentCursors[userId];
        if (cur) {
          const d = cur.dir;
          setSel({ r: cur.r, c: cur.c });
          setDir(prevDir => (prevDir !== d ? d : prevDir));
          try {
            const ws = wsRef.current;
            if (ws && ws.readyState === WebSocket.OPEN) {
              const payload: Record<string, unknown> = { type: "cursor", from: selfId, r: cur.r, c: cur.c, dir: d, room: roomRef.current };
              ws.send(JSON.stringify(payload));
            }
          } catch { /* no-op */ }
          setPersistentCursors(prevPC => ({ ...prevPC, [selfId]: { r: cur.r, c: cur.c, dir: d, ts: Date.now() } }));
          try {
            const pk = (currentPuzzleSource && currentPuzzleDate)
              ? `${currentPuzzleSource}-${currentPuzzleDate}`
              : (puzzleRef.current?.source && puzzleRef.current?.publishDate) ? `${puzzleRef.current.source}-${puzzleRef.current.publishDate}` : null;
            saveStateToLocalStorage({ r: cur.r, c: cur.c }, d, visitedRef.current, dirtyCluesRef.current, roomRef.current, { puzzleKey: pk, epoch: epochRef.current });
          } catch { /* no-op */ }
        }
      }
      return next;
    });
  }, [persistentCursors, saveStateToLocalStorage, selfId, currentPuzzleSource, currentPuzzleDate]);

  const goBackDirty = useCallback((eraseAfterMove = false) => {
    console.log("gobackdirty, visited was:", visitedRef.current);
    if (!puzzle) return false;
    const prevId = trailPopToPrev();
    console.log("prevId", prevId);
    if (!prevId) return false;

    const target = getClueStartById(puzzle, prevId);
    console.log("target", target);
    if (!target) return false;

    console.log("new visited: ", visitedRef.current);

    // Prefer last editable cell for a "back" semantics
    const cell = eraseAfterMove ? lastEditableInClue(puzzle, letters, target) : firstBlankInClue(puzzle, letters, target);
    move(cell.r, cell.c, target.dir);

    if (eraseAfterMove) {
      // if arriving on a filled cell because of Backspace, clear it
      const k = `${cell.r},${cell.c}`;
      if (letters[k]?.trim()) onCellInputRef.current(cell.r, cell.c, "");
    }
    return true;
  }, [puzzle, move, letters]);

  const moveToFirstAcrossClue = useCallback(() => {
    if (!puzzle) {
      return;
    }

    // // Check for saved state first
    try {
      const pk = (currentPuzzleSource && currentPuzzleDate)
        ? `${currentPuzzleSource}-${currentPuzzleDate}`
        : (puzzle?.source && puzzle?.publishDate) ? `${puzzle.source}-${puzzle.publishDate}` : null;
      const savedState = loadStateFromLocalStorage(room, pk, epochRef.current);
      if (savedState) {
        console.log('Loading saved cursor state:', savedState);
        // Move to saved position
        setSel({ r: savedState.cursor.r, c: savedState.cursor.c });
        setDir(savedState.dir);
        // Restore visited and dirty clues
        visitedRef.current = savedState.visited;
        dirtyCluesRef.current = savedState.dirtyClues;
        move(savedState.cursor.r, savedState.cursor.c, savedState.dir);
        return;
      }
    } catch (error) {
      console.error('Error loading saved state:', error);
    }

    // Fallback to first across clue if no saved state
    const acrossStarts = startsForDir(puzzle, "across");
    if (acrossStarts.length > 0) {
      const sortedStarts = acrossStarts.sort((a, b) => a.num - b.num);
      const firstAcross = sortedStarts[0];
      move(firstAcross.r, firstAcross.c, "across");
    }
  }, [puzzle, move, loadStateFromLocalStorage, room, currentPuzzleSource, currentPuzzleDate]);

  // Effect to trigger cursor movement when puzzle is loaded and shouldMoveToFirstAcross is true
  useEffect(() => {
    if (shouldMoveToFirstAcross && puzzle) {
      moveToFirstAcrossClue();
      setShouldMoveToFirstAcross(false);
    }
  }, [shouldMoveToFirstAcross, puzzle, moveToFirstAcrossClue]);

  const smartMove = useCallback((r: number, c: number) => {
    if (!puzzle) return;

    // Reset modification history on manual cell selection
    modificationHistory.current = [];

    // If clicking on a cell that already has a letter, position at that cell
    const currentLetter = get(r, c);
    if (currentLetter) {
      move(r, c, dir);
      return;
    }

    // If clicking on a blank cell, find the next blank in the current word
    const wordCells = cellsForWord(puzzle, r, c, dir);
    const targetIndex = wordCells.findIndex(cell => cell.r === r && cell.c === c);

    // Look for the first blank cell from the clicked position onwards
    for (let i = targetIndex; i < wordCells.length; i++) {
      const cell = wordCells[i];
      const key = `${cell.r},${cell.c}`;
      if (!letters[key] || letters[key].trim() === '') {
        move(cell.r, cell.c, dir);
        return;
      }
    }

    // If no blank found from clicked position onwards, just move to clicked cell
    move(r, c, dir);
  }, [move, get, puzzle, dir, letters]);
  const toggleDir = useCallback(() => {
    const newDir = dir === "across" ? "down" : "across";
    move(sel.r, sel.c, newDir);
    // setDir(newDir);
    // if (puzzle && selfId && send) {
    //   send({ type: "cursor", from: selfId, r: sel.r, c: sel.c, dir: newDir });
    //   setPersistentCursors((prev) => ({ ...prev, [selfId]: { r: sel.r, c: sel.c, dir: newDir, ts: Date.now() } }));
    // }
  }, [dir, move, sel.r, sel.c]);

  // Move cursor one cell in a direction on mobile keyboard swipes
  const moveCursorOne = useCallback((direction: 'left' | 'right' | 'up' | 'down') => {
    if (!puzzle) return;
    const { rows, cols, grid } = puzzle;
    let { r, c } = sel;

    if (direction === 'left' || direction === 'right') {
      const step = direction === 'left' ? -1 : 1;
      for (let i = 0; i < cols; i++) {
        c = (c + step + cols) % cols; // wrap within the row
        if (!grid[idx(r, c, cols)].block) {
          move(r, c, dir);
          return;
        }
      }
      // If entire row is blocks (unlikely), do nothing
      return;
    }

    // up/down
    const step = direction === 'up' ? -1 : 1;
    for (let i = 0; i < rows; i++) {
      r = (r + step + rows) % rows; // wrap within the column
      if (!grid[idx(r, c, cols)].block) {
        move(r, c, dir);
        return;
      }
    }
    // If entire column is blocks (unlikely), do nothing
  }, [puzzle, sel, dir, move]);

  const cancelDirtyResume = useCallback(() => { dirtyResumeRef.current = null; }, []);

  // Helper function to get clue IDs that other players are currently on
  const getPlayerClueIds = useCallback((roster: PresenceUser[], puzzle: Puzzle): Set<string> => {
    const playerClueIds = new Set<string>();
    roster.forEach(user => {
      if (user.cursor && user.id !== selfId) {
        const userClue = clueFor(puzzle, user.cursor.r, user.cursor.c, user.cursor.dir);
        if (userClue) {
          playerClueIds.add(clueId(parseInt(userClue.label.split(" ")[0]), user.cursor.dir));
        }
      }
    });
    return playerClueIds;
  }, [selfId]);

  // Helper function to filter out clues occupied by other players
  const filterOccupiedClues = useCallback(<T extends { num: number }>(clues: T[], clueDir: Dir, playerClueIds: Set<string>): T[] => {
    const filtered = clues.filter(clue => {
      const clueIdStr = clueId(clue.num, clueDir);
      return !playerClueIds.has(clueIdStr);
    });
    // Use filtered list if it has clues, otherwise use all clues (including occupied ones)
    return filtered.length > 0 ? filtered : clues;
  }, []);

  // Helper function for clues that already have dir property
  const filterOccupiedCluesWithDir = useCallback(<T extends { num: number; dir: Dir }>(clues: T[], playerClueIds: Set<string>): T[] => {
    const filtered = clues.filter(clue => {
      const clueIdStr = clueId(clue.num, clue.dir);
      return !playerClueIds.has(clueIdStr);
    });
    // Use filtered list if it has clues, otherwise use all clues (including occupied ones)
    return filtered.length > 0 ? filtered : clues;
  }, []);

  // Helper to move to the first empty cell of a given clue start (falls back to start)
  const jumpToClueStart = useCallback((sr: number, sc: number, sdir: Dir, puzzle: Puzzle, letters: Record<string, string>) => {
    const cells = cellsForWord(puzzle, sr, sc, sdir);
    const target = cells.find(cell => {
      const k = `${cell.r},${cell.c}`;
      return !letters[k] || letters[k].trim() === '';
    }) || { r: sr, c: sc };
    move(target.r, target.c, sdir);
  }, [move]);

  // Helper function for cluster navigation mode
  const handleClusterNavigation = useCallback((delta: 1 | -1, L: Record<string, string>, r: number, c: number, playerClueIds: Set<string>) => {
    if (!puzzle) return false;
    // Build list of incomplete clue IDs (dir+num), in precomputed smart order
    let incomplete = smartCycle.filter(cs =>
      hasEmptyCellInClue(puzzle, L, cs.r, cs.c, cs.dir)
    );

    // Filter out clues occupied by other players, unless no other clues exist
    incomplete = filterOccupiedCluesWithDir(incomplete, playerClueIds);
    if (incomplete.length === 0) return false;

    // Current clue (dir, num, start)
    const cur = clueFor(puzzle, r, c, dir);
    // Current index in the global smart order (use start r/c + dir/num for robustness)
    const curIdx =
      cur
        ? smartCycle.findIndex(cs => cs.dir === (dir) &&
          puzzle.grid[idx(cur.r, cur.c, puzzle.cols)].num === cs.num &&
          cs.r === cur.r && cs.c === cur.c)
        : -1;

    // Starting scan index in smartCycle
    let scan = curIdx >= 0 ? (curIdx + (delta === 1 ? 1 : smartCycle.length - 1)) % smartCycle.length : 0;
    // Find the next element of smartCycle that is incomplete
    let picked: typeof smartCycle[number] | null = null;
    for (let step = 0; step < smartCycle.length; step++) {
      const cs = smartCycle[scan];
      if (incomplete.some(ic => ic.dir === cs.dir && ic.num === cs.num)) { picked = cs; break; }
      scan = (scan + (delta === 1 ? 1 : smartCycle.length - 1)) % smartCycle.length;
    }
    if (picked) {
      jumpToClueStart(picked.r, picked.c, picked.dir, puzzle, L);
      return true;
    }
    return false;
  }, [puzzle, dir, smartCycle, filterOccupiedCluesWithDir, jumpToClueStart]);

  // Helper function for dirty navigation mode
  const handleDirtyNavigation = useCallback((delta: 1 | -1, L: Record<string, string>, r: number, c: number, playerClueIds: Set<string>) => {
    if (!puzzle) return false;
    const base = allClueStartsReadingOrder(puzzle);
    const isIncomplete = (cl: { r: number; c: number; dir: Dir }) => {
      const wc = cellsForWord(puzzle, cl.r, cl.c, cl.dir);
      return wc.some(cell => {
        const k = `${cell.r},${cell.c}`;
        return !L[k] || L[k].trim() === '';
      });
    };
    const firstBlankIn = (cl: { r: number; c: number; dir: Dir }) => {
      const wc = cellsForWord(puzzle, cl.r, cl.c, cl.dir);
      const fb = wc.find(cell => {
        const k = `${cell.r},${cell.c}`;
        return !L[k] || L[k].trim() === '';
      });
      return fb || { r: cl.r, c: cl.c };
    };

    const cur = clueFor(puzzle, r, c, dir);
    const curNum = cur ? parseInt(cur.label.split(" ")[0]) : -1;
    const curId = cur ? clueId(curNum, dir) : null;

    if (delta === -1) {
      if (goBackDirty(false)) return true;
      return false;
    }

    if (delta === 1) {
      // 1) prune dirty list: drop current clue and any that are now complete
      dirtyCluesRef.current = dirtyCluesRef.current.filter(id => {
        if (id === curId) return false;
        const [nStr, dStr] = id.split('-');
        const target = base.find(cl => cl.num === +nStr && cl.dir === (dStr as Dir));
        return !!target && isIncomplete(target);
      });

      // 2) dirty queue wins: go to the first item, then return
      if (dirtyCluesRef.current.length > 0) {
        // Filter out dirty clues occupied by other players
        const dirtyNotOccupied = dirtyCluesRef.current.filter(id => {
          return !playerClueIds.has(id);
        });

        // Use filtered list if it has clues, otherwise use all dirty clues
        const dirtyToUse = dirtyNotOccupied.length > 0 ? dirtyNotOccupied : dirtyCluesRef.current;

        // Sort dirtyCluesRef in place based on the specified criteria
        const sortDirtyByBlanks = (dirtyList: string[]) => {
          return dirtyList.sort((idA, idB) => {
            const [nStrA, dStrA] = idA.split('-');
            const [nStrB, dStrB] = idB.split('-');
            const clueA = base.find(cl => cl.num === +nStrA && cl.dir === (dStrA as Dir));
            const clueB = base.find(cl => cl.num === +nStrB && cl.dir === (dStrB as Dir));

            if (!clueA || !clueB) return 0;

            const cellsA = cellsForWord(puzzle, clueA.r, clueA.c, clueA.dir);
            const cellsB = cellsForWord(puzzle, clueB.r, clueB.c, clueB.dir);

            // Count blank and filled cells for each clue
            const blanksA = cellsA.filter(cell => {
              const k = `${cell.r},${cell.c}`;
              return !L[k] || L[k].trim() === '';
            }).length;
            const blanksB = cellsB.filter(cell => {
              const k = `${cell.r},${cell.c}`;
              return !L[k] || L[k].trim() === '';
            }).length;

            const filledA = cellsA.length - blanksA;
            const filledB = cellsB.length - blanksB;

            // 1. Minimize blank cells
            if (blanksA !== blanksB) return blanksA - blanksB;

            // 2. Maximize filled cells
            if (filledA !== filledB) return filledB - filledA;

            // 3. Clue number ascending
            if (+nStrA !== +nStrB) return +nStrA - +nStrB;

            // 4. Across before down
            if (dStrA !== dStrB) return dStrA === 'across' ? -1 : 1;

            return 0;
          });
        };

        const sortedDirty = sortDirtyByBlanks([...dirtyToUse]);
        const id = sortedDirty[0];             // queue front
        const [nStr, dStr] = id.split('-');
        const target = base.find(cl => cl.num === +nStr && cl.dir === (dStr as Dir))!;
        const fb = firstBlankIn(target);
        move(fb.r, fb.c, target.dir);
        return true;
      }
    }

    // 3) fallback: your existing reading-order scan (skip current)
    const curIdx = base.findIndex(cl => cl.num === curNum && cl.dir === dir);

    // Prefer visited-but-dirty in reading order
    for (let step = 1; step <= base.length; step++) {
      const j = (curIdx + step) % base.length;
      const candidate = base[j];
      const id = clueId(candidate.num, candidate.dir);
      if (isIncomplete(candidate) && dirtyCluesRef.current.includes(id) && !playerClueIds.has(id)) {
        const fb = firstBlankIn(candidate);
        move(fb.r, fb.c, candidate.dir);
        return true;
      }
    }
    // Next unvisited incomplete in reading order
    for (let step = 1; step <= base.length; step++) {
      const j = (curIdx + step) % base.length;
      const candidate = base[j];
      const id = clueId(candidate.num, candidate.dir);
      if (isIncomplete(candidate) && !dirtyCluesRef.current.includes(id) && !visitedRef.current.includes(id) && !playerClueIds.has(id)) {
        const fb = firstBlankIn(candidate);
        move(fb.r, fb.c, candidate.dir);
        return true;
      }
    }
    return false;
  }, [puzzle, dir, goBackDirty, move]);

  // Helper function for classic navigation mode
  const handleClassicNavigation = useCallback((delta: 1 | -1, L: Record<string, string>, r: number, c: number, playerClueIds: Set<string>) => {
    if (!puzzle) return false;
    cancelDirtyResume();

    // Navigate to next/previous clue with empty cells within the current orientation, then wrap/switch
    const currentClue = clueFor(puzzle, r, c, dir);
    if (!currentClue) return false;

    const currentNum = parseInt(currentClue.label.split(" ")[0]);
    const starts = startsForDir(puzzle, dir).sort((a, b) => a.num - b.num);
    let cluesWithEmptyCells = starts.filter(start => {
      const wcells = cellsForWord(puzzle, start.r, start.c, dir);
      return wcells.some(cell => {
        const key = `${cell.r},${cell.c}`;
        return !L[key] || L[key].trim() === '';
      });
    });

    // Filter out clues occupied by other players, unless no other clues exist
    cluesWithEmptyCells = filterOccupiedClues(cluesWithEmptyCells, dir, playerClueIds);
    if (cluesWithEmptyCells.length === 0) return false;

    const currentIdx = cluesWithEmptyCells.findIndex(start => start.num === currentNum);
    let nextIdx;
    let shouldSwitchDirection = false;

    if (currentIdx === -1) {
      // Current clue not in list (likely complete), find next clue with empty cells
      if (delta === 1) {
        // Find first clue with empty cells that comes after current clue number
        const nextClueIdx = cluesWithEmptyCells.findIndex(start => start.num > currentNum);
        nextIdx = nextClueIdx !== -1 ? nextClueIdx : 0; // wrap to beginning if none found
      } else {
        // Find last clue with empty cells that comes before current clue number
        let prevClueIdx = -1;
        for (let i = cluesWithEmptyCells.length - 1; i >= 0; i--) {
          if (cluesWithEmptyCells[i].num < currentNum) {
            prevClueIdx = i;
            break;
          }
        }
        nextIdx = prevClueIdx !== -1 ? prevClueIdx : cluesWithEmptyCells.length - 1; // wrap to end if none found
      }
    } else {
      const newIdx = currentIdx + delta;
      if (newIdx >= cluesWithEmptyCells.length) {
        // Wrapping forward past the end - switch to other direction
        shouldSwitchDirection = true;
        nextIdx = 0;
      } else if (newIdx < 0) {
        // Wrapping backward past the beginning - switch to other direction
        shouldSwitchDirection = true;
        nextIdx = cluesWithEmptyCells.length - 1;
      } else {
        nextIdx = newIdx;
      }
    }

    let targetDir = dir;
    let targetClues = cluesWithEmptyCells;

    if (shouldSwitchDirection) {
      // Switch to the other direction
      const otherDir = dir === "across" ? "down" : "across";
      const otherStarts = startsForDir(puzzle, otherDir).sort((a, b) => a.num - b.num);
      let otherCluesWithEmptyCells = otherStarts.filter(start => {
        const wcells = cellsForWord(puzzle, start.r, start.c, otherDir);
        return wcells.some(cell => {
          const key = `${cell.r},${cell.c}`;
          return !L[key] || L[key].trim() === '';
        });
      });

      // Filter out clues occupied by other players in the other direction
      otherCluesWithEmptyCells = filterOccupiedClues(otherCluesWithEmptyCells, otherDir, playerClueIds);

      if (otherCluesWithEmptyCells.length > 0) {
        targetDir = otherDir;
        targetClues = otherCluesWithEmptyCells;
        // When switching direction due to forward wrap, go to first clue
        // When switching direction due to backward wrap, go to last clue
        nextIdx = delta === 1 ? 0 : otherCluesWithEmptyCells.length - 1;
        toggleDir();
      } else {
        // No empty cells in other direction, wrap within current direction
        nextIdx = (currentIdx + delta + cluesWithEmptyCells.length) % cluesWithEmptyCells.length;
      }
    }

    const nextClue = targetClues[nextIdx];
    const wcells2 = cellsForWord(puzzle, nextClue.r, nextClue.c, targetDir);

    // Find first empty cell in the clue
    const firstEmptyCell = wcells2.find(cell => {
      const key = `${cell.r},${cell.c}`;
      return !L[key] || L[key].trim() === '';
    });

    if (firstEmptyCell) {
      move(firstEmptyCell.r, firstEmptyCell.c, targetDir);
    } else {
      move(nextClue.r, nextClue.c, targetDir);
    }
    return true;
  }, [puzzle, dir, cancelDirtyResume, filterOccupiedClues, toggleDir, move]);

  // Helper function for simple navigation mode
  const handleSimpleNavigation = useCallback((delta: 1 | -1, allCellsFilled: boolean, r: number, c: number, playerClueIds: Set<string>, lettersSnapshot?: Record<string, string>) => {
    if (!puzzle) return false;
    // Navigate to next/previous numbered clue, wrapping around when necessary. Do across before down when a number has both.
    // Skip fully-completed clues unless the entire puzzle is complete.
    if (navMode !== 'dirty') cancelDirtyResume();
    const currentClue = clueFor(puzzle, r, c, dir);
    if (!currentClue) return false;

    const currentNum = parseInt(currentClue.label.split(" ")[0]);

    // Get all clue starts for both directions, sorted by number
    const acrossStarts = startsForDir(puzzle, "across").sort((a, b) => a.num - b.num);
    const downStarts = startsForDir(puzzle, "down").sort((a, b) => a.num - b.num);

    // Create a combined list of all clues, prioritizing across when numbers are the same
    let allClues: Array<{ num: number, r: number, c: number, dir: Dir }> = [];

    // Merge the two lists, giving priority to across when numbers match
    let acrossIdx = 0, downIdx = 0;
    while (acrossIdx < acrossStarts.length || downIdx < downStarts.length) {
      const acrossClue = acrossIdx < acrossStarts.length ? acrossStarts[acrossIdx] : null;
      const downClue = downIdx < downStarts.length ? downStarts[downIdx] : null;

      if (!acrossClue) {
        allClues.push({ ...downClue!, dir: "down" });
        downIdx++;
      } else if (!downClue || acrossClue.num < downClue.num) {
        allClues.push({ ...acrossClue, dir: "across" });
        acrossIdx++;
      } else if (downClue.num < acrossClue.num) {
        allClues.push({ ...downClue, dir: "down" });
        downIdx++;
      } else {
        // Same number - add across first, then down
        allClues.push({ ...acrossClue, dir: "across" });
        allClues.push({ ...downClue, dir: "down" });
        acrossIdx++;
        downIdx++;
      }
    }

    // If puzzle is not complete, filter out completed clues, but always keep the current clue
    const L = lettersSnapshot ?? letters;

    if (!allCellsFilled) {
      allClues = allClues.filter(clue => {
        // Always include the current clue, even if it's completed
        if (clue.num === currentNum && clue.dir === dir) {
          return true;
        }

        const wcells = cellsForWord(puzzle, clue.r, clue.c, clue.dir);
        return wcells.some(cell => {
          const key = `${cell.r},${cell.c}`;
          return !L[key] || L[key].trim() === '';
        });
      });

      // Filter out clues occupied by other players, unless no other clues exist
      allClues = filterOccupiedCluesWithDir(allClues, playerClueIds);

      // If no incomplete clues found, fall back to all clues
      if (allClues.length === 0) {
        // Rebuild the full list
        allClues = [];
        acrossIdx = 0;
        downIdx = 0;
        while (acrossIdx < acrossStarts.length || downIdx < downStarts.length) {
          const acrossClue = acrossIdx < acrossStarts.length ? acrossStarts[acrossIdx] : null;
          const downClue = downIdx < downStarts.length ? downStarts[downIdx] : null;

          if (!acrossClue) {
            allClues.push({ ...downClue!, dir: "down" });
            downIdx++;
          } else if (!downClue || acrossClue.num < downClue.num) {
            allClues.push({ ...acrossClue, dir: "across" });
            acrossIdx++;
          } else if (downClue.num < acrossClue.num) {
            allClues.push({ ...downClue, dir: "down" });
            downIdx++;
          } else {
            // Same number - add across first, then down
            allClues.push({ ...acrossClue, dir: "across" });
            allClues.push({ ...downClue, dir: "down" });
            acrossIdx++;
            downIdx++;
          }
        }

        // Apply the same filtering for other players' clues
        allClues = filterOccupiedCluesWithDir(allClues, playerClueIds);
      }
    } else {
      // For completed puzzles, still filter out clues occupied by other players
      allClues = filterOccupiedCluesWithDir(allClues, playerClueIds);
    }

    // Find current clue in the combined list
    const currentIdx = allClues.findIndex(clue =>
      clue.num === currentNum && clue.dir === dir
    );

    if (currentIdx === -1) return false;

    // Calculate next index with wrapping
    const nextIdx = (currentIdx + delta + allClues.length) % allClues.length;
    const nextClue = allClues[nextIdx];

    // Switch direction if needed
    if (nextClue.dir !== dir) {
      setDir(nextClue.dir);
    }

    // Find first blank cell in the target clue, or move to start if no blanks
    const nextClueCells = cellsForWord(puzzle, nextClue.r, nextClue.c, nextClue.dir);
    const firstBlankCell = nextClueCells.find(cell => {
      const key = `${cell.r},${cell.c}`;
      return !L[key] || L[key].trim() === '';
    });

    if (firstBlankCell) {
      move(firstBlankCell.r, firstBlankCell.c, nextClue.dir);
    } else {
      move(nextClue.r, nextClue.c, nextClue.dir);
    }
    return true;
  }, [cancelDirtyResume, dir, filterOccupiedCluesWithDir, letters, move, navMode, puzzle, setDir]);

  const jumpNextClue = useCallback((delta: 1 | -1, lettersSnapshot?: Record<string, string>) => {
    if (!puzzle) return;
    const L = lettersSnapshot ?? letters;
    const { r, c } = sel;

    const playerClueIds = getPlayerClueIds(roster, puzzle);

    // If board is completely filled, keep existing simple wrap behavior
    const allCellsFilled = puzzle.grid.every(cell => {
      if (cell.block) return true;
      const k = `${cell.r},${cell.c}`;
      return L[k] && L[k].trim() !== '';
    });

    if (allCellsFilled) {
      // fall back to "simple" movement below
    } else if (navMode === 'cluster') {
      if (handleClusterNavigation(delta, L, r, c, playerClueIds)) return;
    } else if (navMode === 'dirty') {
      if (handleDirtyNavigation(delta, L, r, c, playerClueIds)) return;
    } else if (navMode === 'classic') {
      if (handleClassicNavigation(delta, L, r, c, playerClueIds)) return;
    }

    // Simple behavior fallback
    handleSimpleNavigation(delta, allCellsFilled, r, c, playerClueIds, L);
  }, [puzzle, sel, letters, roster, navMode, getPlayerClueIds, handleClusterNavigation, handleDirtyNavigation, handleClassicNavigation, handleSimpleNavigation]);

  const [showCompletionFeedback, setShowCompletionFeedback] = useState<'correct' | 'incorrect' | null>(null);
  const [lastCompletionCheck, setLastCompletionCheck] = useState<string>('');
  const [hasUserInput, setHasUserInput] = useState(false);
  const [previouslyComplete, setPreviouslyComplete] = useState(false);
  const [cellOwners, setCellOwners] = useState<Record<string, string>>({});
  // Live ref mirror for owners to avoid stale closure in waits
  const ownersRef = useRef<Record<string, string>>({});
  useEffect(() => { ownersRef.current = cellOwners; }, [cellOwners]);
  const [playerContributions, setPlayerContributions] = useState<Array<{ id: string, name: string, count: number, pct: number }>>([]);
  // State to store offline user display names
  const [offlineUserNames, setOfflineUserNames] = useState<Record<string, string>>({});
  const [offlineUserColors, setOfflineUserColors] = useState<Record<string, string>>({});

  // Calculate real-time player contributions for progress bar
  const currentPlayerContributions = useMemo(() => {
    if (!puzzle) return [];

    const contributions = new Map<string, number>();
    let totalFilledCells = 0;
    const missingUserIds = new Set<string>();

    // Count filled cells by owner
    for (const cell of puzzle.grid) {
      if (cell.block) continue;
      const k = `${cell.r},${cell.c}`;
      const hasLetter = letters[k] && letters[k].trim() !== '';
      if (!hasLetter) continue;

      totalFilledCells++;
      const ownerId = cellOwners[k];
      if (ownerId) {
        contributions.set(ownerId, (contributions.get(ownerId) || 0) + 1);
        // Track users whose names we don't have (or are just their id)
        const live = roster.find(u => u.id === ownerId);
        const knownLiveName = live?.name && live.name !== ownerId;
        const knownBookName = nameBook[ownerId] && nameBook[ownerId] !== ownerId;
        const knownOffline = !!offlineUserNames[ownerId];
        if (!knownLiveName && !knownBookName && !knownOffline && ownerId !== selfId) missingUserIds.add(ownerId);
      }
    }

    // Fetch missing user profiles (names and colors)
    if (missingUserIds.size > 0) {
      Promise.all(
        Array.from(missingUserIds).map(async (userId) => {
          try {
            const { display_name, color } = await loadUserProfile(userId);
            if (display_name) setOfflineUserNames(prev => ({ ...prev, [userId]: display_name }));
            if (color) setOfflineUserColors(prev => ({ ...prev, [userId]: color }));
          } catch (error) {
            console.error(`Failed to load profile for user ${userId}:`, error);
          }
        })
      );
    }

    // Convert to array with names and percentages
    const result = Array.from(contributions.entries()).map(([id, count]) => {
      const live = roster.find(u => u.id === id);
      const preferred = (live?.name || nameBook[id] || offlineUserNames[id] || (id === selfId ? name : '')).trim();
      const resolvedName = preferred && preferred !== id ? preferred : (id === selfId ? name : (id.length > 8 ? id.slice(0, 8) : id));
      return {
        id,
        name: resolvedName,
        color: live?.color || offlineUserColors[id] || randomColor(id),
        count,
        percentage: totalFilledCells > 0 ? (count / totalFilledCells) * 100 : 0
      };
    });

    // Sort by player ID lexicographically for stable ordering
    return result.sort((a, b) => a.id.localeCompare(b.id));
  }, [cellOwners, letters, name, nameBook, offlineUserColors, offlineUserNames, puzzle, roster, selfId]);

  // Determine if progress bar should be shown
  const shouldShowProgressBar = useMemo(() => {
    return currentPlayerContributions.length > 1 && currentPlayerContributions.some(p => p.count > 0);
  }, [currentPlayerContributions]);
  const [colorByPlayer, setColorByPlayer] = useState<boolean>(() => {
    const saved = localStorage.getItem('bossword-color-by-player');
    return saved === null ? true : saved === 'true';
  });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('bossword-sound-enabled');
    return saved === null ? true : saved === 'true';
  });
  const [showWordPane, setShowWordPane] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('bossword-word-pane');
      return saved === 'true'; // default off when missing
    } catch {
      return false;
    }
  });

  // Determine if color by player should actually be applied
  const shouldColorByPlayer = useMemo(() => {
    if (!colorByPlayer) return false;

    // Check if there are multiple players in the room
    const multiplePlayersInRoom = roster.length > 1;

    // Check if there are cells owned by players other than the current user
    const hasOtherPlayerCells = Object.values(cellOwners).some(ownerId => ownerId && ownerId !== selfId);

    return multiplePlayersInRoom || hasOtherPlayerCells;
  }, [colorByPlayer, roster.length, cellOwners, selfId]);

  useEffect(() => {
    localStorage.setItem('bossword-nav-mode', navMode);
  }, [navMode]);

  useEffect(() => {
    localStorage.setItem('bossword-color-by-player', colorByPlayer.toString());
  }, [colorByPlayer]);

  useEffect(() => {
    localStorage.setItem('bossword-temporary-pencil', temporaryPencil.toString());
  }, [temporaryPencil]);

  useEffect(() => {
    localStorage.setItem('bossword-sound-enabled', soundEnabled.toString());
  }, [soundEnabled]);
  useEffect(() => {
    try { localStorage.setItem('bossword-word-pane', showWordPane ? 'true' : 'false'); } catch { }
  }, [showWordPane]);

  // Measure header/footer heights on mobile to size scroll container correctly
  useEffect(() => {
    const measure = () => {
      const h = headerStickyRef.current?.offsetHeight || 0;
      const footerEl = document.querySelector('[data-keyboard-container]') as HTMLElement | null;
      const f = footerEl?.offsetHeight || 0;
      setMobileHeaderH(h);
      setMobileFooterH(f);
    };
    // measure now and on next tick to catch transitions
    measure();
    const raf = requestAnimationFrame(measure);
    const timer = setTimeout(measure, 250);
    // observe header + footer for live size changes
    const ro = new ResizeObserver(measure);
    const headerEl = headerStickyRef.current;
    const footerEl = document.querySelector('[data-keyboard-container]') as HTMLElement | null;
    if (headerEl) ro.observe(headerEl);
    if (footerEl) ro.observe(footerEl);
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      ro.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, [isMobileChatOpen, showWordPane, shouldShowProgressBar]);

  const solvedPct = useMemo(() => {
    if (!puzzle) return { filled: 0, total: 0, correct: 0 };
    const total = puzzle.grid.filter((c) => !c.block).length;
    let filled = 0, correct = 0;
    for (const cell of puzzle.grid) {
      if (cell.block) continue;
      const k = `${cell.r},${cell.c}`;
      const userStr = (rebusEntries[k] || letters[k] || '').trim().toUpperCase();
      const expectedBase = cell.rebus ? String(cell.rebus) : (cell.sol || '');
      const expected = expectedBase.trim().toUpperCase();
      if (userStr) filled++;
      if (userStr && expected && userStr === expected) correct++;
    }
    return { filled, total, correct };
  }, [puzzle, letters, rebusEntries]);

  const onCellInput = useCallback((r: number, c: number, raw: string) => {
    // Block input while disconnected; show reconnect UI instead
    if (!wsConnectedRef.current) {
      console.log(`${DEBUG_PREFIX} Input blocked while reconnecting`);
      setShowReconnectOverlay(true);
      return;
    }
    // Don't allow input until we're synced with server epoch
    if (epochRef.current === null) {
      console.log(`${DEBUG_PREFIX} Ignoring input - not synced with server epoch yet`);
      return;
    }
    if (!puzzle) return;
    const k = `${r},${c}`;
    if (cellFlags[k]?.locked) {
      // prevent edits to locked cells
      triggerHapticFeedback('light');
      return;
    }

    const val = (raw || '').toUpperCase().replace(/[^A-Z]/g, '');
    const currentVal = get(r, c) || '';

    // Add to modification history when cell value changes to non-empty
    if (val && val.trim() !== '') {
      modificationHistory.current.push({ r, c, direction: dir });
    }

    // Only start timer if the cell value is actually changing and puzzle is not already solved
    if (val !== currentVal) {
      const { filled, total, correct } = solvedPct;
      const isAlreadySolved = filled === total && correct === total && total > 0;
      if (!isAlreadySolved && !timerIsRunning) { startTimer(); }
      setHasUserInput(true);

      // Record puzzle as started if this is the first letter entered
      const isFirstLetter = !hasUserInput;
      if (isFirstLetter) {
        // Use authoritative room metadata instead of local puzzle object
        if (currentPuzzleSource && currentPuzzleDate) {
          void recordPuzzleStarted(selfId, currentPuzzleSource, currentPuzzleDate);
        }
      }

      // Add cross-clue to dirtyClues if it exists, isn't already tracked, and has at least one blank
      // Use post-update letters to check for blanks
      const updatedLetters = { ...letters, [`${r},${c}`]: val };
      const crossDir = dir === 'across' ? 'down' : 'across';
      const crossClue = clueFor(puzzle, r, c, crossDir);

      if (crossClue) {
        const crossClueCells = cellsForWord(puzzle, crossClue.r, crossClue.c, crossDir);
        const hasBlank = crossClueCells.some(cell => {
          const cellKey = keyOf(cell.r, cell.c);
          const letter = updatedLetters[cellKey];
          return !letter || letter === ' ';
        });

        const crossClueNum = parseInt(crossClue.label.split(" ")[0]);
        const crossClueId = `${crossClueNum}-${crossDir}`;
        if (val.trim() && val !== currentVal && hasBlank && !dirtyCluesRef.current.includes(crossClueId)) {
          dirtyCluesRef.current.push(crossClueId);
          console.log(`[DEBUG] Cross clue ${crossClueId} is now dirty`);
        }
        // dirtyCluesRef.current.sort((a, b) => {
        //   const aNum = parseInt(a.split('-')[0]);
        //   const bNum = parseInt(b.split('-')[0]);
        //   if (aNum === bNum) {
        //     return a.split('-')[1] < b.split('-')[1] ? -1 : 1;
        //   }
        //   return aNum - bNum;
        // });
        console.log(`[DEBUG] dirtyCluesRef.current = ${dirtyCluesRef.current}`);
      }
    }
    lastActivityRef.current = Date.now();

    console.log(`[DEBUG] User input: setting cell (${r},${c}) = '${val}' in room ${room}`);
    console.log(`[DEBUG] Current letters before user input:`, letters);
    setLetters(prev => {
      const next = { ...prev, [`${r},${c}`]: val };
      console.log(`[DEBUG] Optimistic letters update:`, next);
      return next;
    }); // optimistic

    // Mirror ownership locally so color-by-player styling applies immediately; server commit canonicalizes later
    setCellOwners(prev => {
      const key = `${r},${c}`;
      const next = { ...prev };
      const trimmed = val?.trim();
      if (trimmed) {
        if (!next[key]) next[key] = selfId;
      } else {
        delete next[key];
      }
      return next;
    });

    // Optimistically set ink only if non-empty; server will confirm via commit or clear
    if (val && val.trim() !== '') {
      setCellInks(prev => ({ ...prev, [`${r},${c}`]: currentInkMode }));
    } else {
      // Remove ink when cell is cleared
      setCellInks(prev => {
        const next = { ...prev };
        delete next[`${r},${c}`];
        return next;
      });
    }
    // opId ensures idempotency if we retry
    const opId = nanoid();
    sendCritical({
      type: 'op:set_cell',
      opId,
      epoch: epochRef.current, // required; server will snapshot if stale
      r, c, val,
      ink: currentInkMode, // Include current ink type
    });

    // Removed automatic star emoji when correcting a letter on a full board
  }, [cellFlags, currentInkMode, currentPuzzleDate, currentPuzzleSource, dir, get, hasUserInput, letters, puzzle, room, selfId, sendCritical, solvedPct, startTimer, timerIsRunning]);

  useEffect(() => {
    onCellInputRef.current = onCellInput;
  }, [onCellInput]);

  // Helper functions for keyboard handling
  const handleAdvancedNavigation = useCallback((e: KeyboardEvent, r: number, c: number) => {
    if (!puzzle) return;

    // Build a set of peer-occupied cells (live + recent ghosts) to avoid.
    const TTL_MS = 10000;
    const now = Date.now();
    const occupied = new Set<string>();
    // Live roster cursors
    for (const u of roster) {
      if (u.id !== selfId && u.cursor) occupied.add(`${u.cursor.r},${u.cursor.c}`);
    }
    // Recent ghost cursors
    for (const [uid, cur] of Object.entries(persistentCursors)) {
      if (uid === selfId) continue;
      const inRoster = !!roster.find(u => u.id === uid);
      if (!inRoster && (now - cur.ts) < TTL_MS) occupied.add(`${cur.r},${cur.c}`);
    }

    // Check if current word will be completed after this input
    const updatedLetters = { ...letters, [`${r},${c}`]: e.key.toUpperCase() };
    const currentWordCells = cellsForWord(puzzle, r, c, dir);
    const isWordCompleted = currentWordCells.every(cell => {
      return isCellFilled(cell.r, cell.c, updatedLetters, true, currentInkMode, cellInks);
    });

    if (isWordCompleted) {
      // Word is completed, use navigation mode logic like the 'next' button
      jumpNextClue(1, updatedLetters);
    } else {
      // Word not completed, use comprehensive navigation with peer avoidance
      const nextEmpty = findNextEmptyCell(puzzle, updatedLetters, r, c, dir, currentInkMode, cellInks);

      if (nextEmpty) {
        // Update direction if it changed
        if (nextEmpty.dir !== dir) {
          setDir(nextEmpty.dir);
        }
        move(nextEmpty.r, nextEmpty.c, nextEmpty.dir);
      } else {
        // Fallback to simple next coordinate if no empty cell found
        const next = nextCoord(puzzle, r, c, dir, +1);
        move(next.r, next.c, dir);
      }
    }
  }, [roster, selfId, persistentCursors, letters, puzzle, dir, currentInkMode, cellInks, jumpNextClue, setDir, move]);

  const handleLetterInput = useCallback((e: KeyboardEvent, r: number, c: number) => {
    if (!puzzle) return;

    const isOverwriting = isCellFilled(r, c, letters, true, currentInkMode, cellInks as Record<string, InkType>);

    triggerHapticFeedback('light');
    onCellInput(r, c, e.key);

    // Check if puzzle is already completely filled - if so, don't move cursor
    const allCellsFilled = puzzle.grid.every(cell => {
      if (cell.block) return true;
      const k = `${cell.r},${cell.c}`;
      return letters[k] && letters[k].trim() !== '';
    });

    if (allCellsFilled) {
      return;
    }

    // Check if we're at the last cell of the current word
    const wordCells = cellsForWord(puzzle, r, c, dir);
    const isLastCellOfWord = wordCells.length > 0 && wordCells[wordCells.length - 1].r === r && wordCells[wordCells.length - 1].c === c;

    if (isOverwriting && !isLastCellOfWord) {
      // If overwriting and not at the end of word, just move to next cell
      const next = nextCoord(puzzle, r, c, dir, +1);
      move(next.r, next.c, dir);
    } else {
      handleAdvancedNavigation(e, r, c);
    }
  }, [letters, currentInkMode, cellInks, puzzle, dir, onCellInput, move, handleAdvancedNavigation]);

  const handleBackspaceNavigation = useCallback((r: number, c: number) => {
    if (!puzzle) return;

    // Check if we're at the beginning of a word
    const wordCells = cellsForWord(puzzle, r, c, dir);
    const isAtWordStart = wordCells.length > 0 && wordCells[0].r === r && wordCells[0].c === c;

    if (isAtWordStart) {
      if (navMode === 'dirty') {
        if (goBackDirty(true)) return;
      }

      // At word start: jump to final letter of previous clue
      const currentClue = clueFor(puzzle, r, c, dir);
      if (currentClue) {
        const currentClueNum = parseInt(currentClue.label.split(' ')[0]);
        const prevClueEnd = findPreviousClue(puzzle, currentClueNum, dir);
        if (prevClueEnd) {
          move(prevClueEnd.r, prevClueEnd.c, dir);
          // Delete the letter in the previous cell if any
          const prevLetter = get(prevClueEnd.r, prevClueEnd.c);
          if (prevLetter && prevLetter.trim() !== '') {
            onCellInput(prevClueEnd.r, prevClueEnd.c, "");
          }
        }
      }
    } else {
      // Not at word start: move back one cell
      const prev = nextCoord(puzzle, r, c, dir, -1);
      move(prev.r, prev.c, dir);
      // Delete the letter in the previous cell if any
      const prevLetter = get(prev.r, prev.c);
      if (prevLetter && prevLetter.trim() !== '') {
        onCellInput(prev.r, prev.c, "");
      }
    }
  }, [puzzle, dir, navMode, goBackDirty, move, get, onCellInput]);

  const handleBackspaceInput = useCallback((r: number, c: number, suppressHaptic?: boolean) => {
    const currentLetter = get(r, c);

    if (!suppressHaptic) triggerHapticFeedback('medium');
    if (currentLetter && currentLetter.trim() !== '') {
      // If there's a letter in current cell, delete it and don't move cursor
      onCellInput(r, c, "");
      return;
    }

    // Prefer typed-history traversal if available (mirrors Dirty/mobile behavior)
    if (modificationHistory.current.length > 0) {
      const lastModified = modificationHistory.current.pop()!;
      move(lastModified.r, lastModified.c, lastModified.direction);
      onCellInput(lastModified.r, lastModified.c, "");
      return;
    }

    // Fallback to word-boundary navigation behavior
    handleBackspaceNavigation(r, c);
  }, [get, onCellInput, handleBackspaceNavigation, move]);

  const handleArrowKeys = useCallback((key: string, r: number, c: number) => {
    if (!puzzle) return;

    let targetDir: Dir;
    let step: 1 | -1;

    switch (key) {
      case "ArrowLeft":
        targetDir = "across";
        step = -1;
        break;
      case "ArrowRight":
        targetDir = "across";
        step = 1;
        break;
      case "ArrowUp":
        targetDir = "down";
        step = -1;
        break;
      case "ArrowDown":
        targetDir = "down";
        step = 1;
        break;
      default:
        return;
    }

    const t = nextCoord(puzzle, r, c, targetDir, step);
    move(t.r, t.c, targetDir);
  }, [puzzle, move]);

  // Keyboard handling
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!puzzle || !(gridRefDesktop.current?.contains(document.activeElement) || gridRefMobile.current?.contains(document.activeElement))) return;
      const { r, c } = sel;

      if (e.key.length === 1 && /[a-zA-Z]/.test(e.key)) {
        handleLetterInput(e, r, c);
        e.preventDefault();
        return;
      }

      if (e.key === "Backspace") {
        handleBackspaceInput(r, c);
        e.preventDefault();
        return;
      }

      if (e.key === " " || e.key === "Enter") {
        toggleDir();
        e.preventDefault();
        return;
      }

      if (e.key === "Tab") {
        jumpNextClue(e.shiftKey ? -1 : 1);
        e.preventDefault();
        return;
      }

      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
        handleArrowKeys(e.key, r, c);
        e.preventDefault();
        return;
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [puzzle, sel, onCellInput, move, get, toggleDir, jumpNextClue, dir, letters, currentInkMode, cellInks, roster, selfId, persistentCursors, navMode, goBackDirty, handleLetterInput, handleBackspaceInput, handleArrowKeys]);

  // Helper functions for puzzle completion handling
  const calculatePlayerContributions = useCallback(() => {
    if (!puzzle) return [];

    const contributions = new Map<string, number>();
    let unattributed = 0;
    const missingUserIds = new Set<string>();

    for (const cell of puzzle.grid) {
      if (cell.block) continue;
      const k = `${cell.r},${cell.c}`;
      const has = ((rebusEntries[k] && rebusEntries[k].trim() !== '') || (letters[k] && letters[k].trim() !== ''));
      if (!has) continue;
      const uid = cellOwners[k];
      if (uid) {
        contributions.set(uid, (contributions.get(uid) || 0) + 1);
        const live = roster.find(u => u.id === uid);
        const knownLiveName = live?.name && live.name !== uid;
        const knownBookName = nameBook[uid] && nameBook[uid] !== uid;
        const knownOffline = !!offlineUserNames[uid];
        if (!knownLiveName && !knownBookName && !knownOffline && uid !== selfId) missingUserIds.add(uid);
      } else {
        unattributed += 1;
      }
    }

    // Try to backfill any missing profiles from the server
    if (missingUserIds.size > 0) {
      Promise.all(
        Array.from(missingUserIds).map(async (userId) => {
          try {
            const { display_name, color } = await loadUserProfile(userId);
            if (display_name) setOfflineUserNames(prev => ({ ...prev, [userId]: display_name }));
            if (color) setOfflineUserColors(prev => ({ ...prev, [userId]: color }));
          } catch (error) {
            console.error(`Failed to load profile for user ${userId}:`, error);
          }
        })
      );
    }

    const { correct } = solvedPct;
    const denom = Math.max(1, correct);
    const contributionsList = Array.from(contributions.entries()).map(([userId, count]) => {
      const live = roster.find(u => u.id === userId);
      const preferred = (live?.name || nameBook[userId] || offlineUserNames[userId] || (userId === selfId ? name : '')).trim();
      const resolvedName = preferred && preferred !== userId ? preferred : (userId === selfId ? name : (userId.length > 8 ? userId.slice(0, 8) : userId));
      const pct = Math.round((count / denom) * 100);
      return { id: userId, name: resolvedName, count, pct };
    }).sort((a, b) => b.count - a.count);

    if (unattributed > 0) {
      contributionsList.push({
        id: '__unattr__',
        name: 'Unattributed',
        count: unattributed,
        pct: Math.round((unattributed / denom) * 100)
      });
    }

    return contributionsList;
  }, [puzzle, letters, rebusEntries, cellOwners, solvedPct, nameBook, offlineUserNames, selfId, name, roster]);

  const logPuzzleSolve = useCallback((source: string, date: string) => {
    try {
      const epoch = epochRef.current ? String(epochRef.current) : '';
      if (epoch && solveLoggedRef.current !== epoch) {
        const solveId = `${epoch}-${source}-${date}`.replace(/[^a-zA-Z0-9-]/g, '-');
        const participants: { id: string; name: string }[] = [];
        const participantIds = new Set<string>();
        const resolveDisplayName = (userId: string, candidate?: string | null) => {
          const preferred = (candidate || nameBook[userId] || offlineUserNames[userId] || (userId === selfId ? name : '')).trim();
          if (preferred && preferred !== userId) return preferred;
          if (userId === selfId && name.trim()) return name;
          return userId.length > 8 ? userId.slice(0, 8) : userId;
        };
        const pushParticipant = (userId?: string | null, candidateName?: string | null) => {
          if (!userId) return;
          if (participantIds.has(userId)) return;
          participantIds.add(userId);
          participants.push({ id: userId, name: resolveDisplayName(userId, candidateName) });
        };

        roster.forEach(user => pushParticipant(user.id, user.name));

        const ownerValues = ownersRef.current ? Object.values(ownersRef.current) : [];
        ownerValues.forEach(ownerId => pushParticipant(ownerId));

        pushParticipant(selfId, name);

        send({
          type: 'solved',
          solveId,
          epoch,
          source,
          date,
          seconds: timerElapsed,
          name,
          participants
        });

        // Refresh puzzle progress data to reflect the solve
        const puzzleMonth = date.slice(0, 7);
        refreshPuzzleProgress(source, puzzleMonth);
        solveLoggedRef.current = epoch;
      }
    } catch (err) {
      console.error('Failed to log solve:', err);
    }
  }, [name, nameBook, offlineUserNames, refreshPuzzleProgress, roster, selfId, send, timerElapsed]);

  const playCompletionFanfare = useCallback((date: string) => {
    if (!soundEnabled) return;

    try {
      let fanfareFile = '/fanfare.mp3';

      if (date && date.match(/^\d{4}-\d{2}-\d{2}$/)) {
        const puzzleDate = new Date(date + 'T00:00:00');
        if (!isNaN(puzzleDate.getTime())) {
          const dayOfWeek = puzzleDate.getDay();
          const fanfareNumber = dayOfWeek === 0 ? 7 : dayOfWeek;
          fanfareFile = `/fanfare${fanfareNumber}.mp3`;
        }
      }

      const audio = new Audio(fanfareFile);
      audio.volume = 0.7;
      audio.play().catch(err => {
        console.log('Audio playback failed:', err);
        if (fanfareFile !== '/fanfare.mp3') {
          try {
            const fallbackAudio = new Audio('/fanfare.mp3');
            fallbackAudio.volume = 0.7;
            fallbackAudio.play().catch(() => { });
          } catch {
            // Ignore parsing errors
          }
        }
      });
    } catch (err) {
      console.log('Audio creation failed:', err);
    }
  }, [soundEnabled]);

  // Wait for server to acknowledge owners for all filled cells to avoid transient 'unattributed'
  const waitForOwnersCoverage = useCallback(async (timeoutMs: number = 500, intervalMs: number = 30) => {
    const isCovered = () => {
      if (!puzzle) return true;
      const L = lettersRef.current;
      const O = ownersRef.current;
      for (const cell of puzzle.grid) {
        if (cell.block) continue;
        const k = `${cell.r},${cell.c}`;
        const has = L[k] && L[k].trim() !== '';
        if (has && !O[k]) return false;
      }
      return true;
    };
    if (isCovered()) return;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, intervalMs));
      if (isCovered()) return;
    }
  }, [puzzle]);

  const handleCorrectCompletion = useCallback(async () => {
    if (hasUserInput) {
      await waitForOwnersCoverage();
      const contributionsList = calculatePlayerContributions();
      setPlayerContributions(contributionsList);
      setShowCompletionFeedback('correct');
    }

    pauseTimer();

    if (hasUserInput) {
      const source = currentPuzzleSource || puzzle?.source;
      const date = currentPuzzleDate || puzzle?.publishDate;

      if (!source || !date) {
        console.error('Cannot log solve: missing authoritative puzzle metadata', {
          currentPuzzleSource,
          currentPuzzleDate,
          puzzleSource: puzzle?.source,
          puzzlePublishDate: puzzle?.publishDate
        });
        console.warn('Skipping solve logging due to missing puzzle metadata');
      } else {
        logPuzzleSolve(source, date);
        playCompletionFanfare(date);
      }
    }
  }, [hasUserInput, calculatePlayerContributions, pauseTimer, currentPuzzleSource, currentPuzzleDate, puzzle, logPuzzleSolve, playCompletionFanfare, waitForOwnersCoverage]);

  // Check for grid completion and show feedback
  useEffect(() => {
    if (!puzzle) return;
    const currentLettersStr = JSON.stringify(letters);
    if (currentLettersStr === lastCompletionCheck) return;

    const { filled, total, correct } = solvedPct;
    const isCurrentlyComplete = filled === total && total > 0;

    if (isCurrentlyComplete) {
      if (correct === total) {
        // Trigger completion flow; async inside handles owner coverage
        handleCorrectCompletion();
      } else {
        // Do not automatically show or log when full-but-incorrect anymore
      }
      setPreviouslyComplete(true);
    } else {
      setShowCompletionFeedback(null);
      setPreviouslyComplete(false);
    }

    setLastCompletionCheck(currentLettersStr);
  }, [solvedPct, letters, lastCompletionCheck, puzzle, previouslyComplete, handleCorrectCompletion]);

  // When completion overlay is visible, keep contributions in sync as owners resolve
  useEffect(() => {
    if (showCompletionFeedback === 'correct') {
      const list = calculatePlayerContributions();
      setPlayerContributions(list);
    }
  }, [showCompletionFeedback, cellOwners, letters, calculatePlayerContributions]);

  const curClue = useMemo(() => puzzle && clueFor(puzzle, sel.r, sel.c, dir), [puzzle, sel, dir]);

  // Calculate referenced cells for the current clue
  const referencedCells = useMemo(() => {
    if (!curClue?.text || !puzzle) return [];
    const references = parseClueReferences(curClue.text);
    return getCellsForClueReferences(puzzle, references);
  }, [curClue?.text, puzzle]);

  const resetBoard = () => {
    // Clear any persisted navigation state when resetting the puzzle
    clearStateFromLocalStorage();
    dirtyCluesRef.current = [];
    dirtyResumeRef.current = null;
    visitedRef.current = [];
    sendCritical({ type: "op:reset_puzzle", opId: nanoid() });
  };

  const sendChat = (text: string) => {
    lastActivityRef.current = Date.now();
    sendCritical({ type: "chat", opId: nanoid(), from: selfId, text, at: Date.now() });
  };

  const clearChat = () => {
    lastActivityRef.current = Date.now();
    sendCritical({ type: "clear_chat", opId: nanoid(), from: selfId, at: Date.now() });
  };


  const handleNameChange = async () => {
    const trimmedName = tempName.trim();
    if (trimmedName && trimmedName !== name && trimmedName.length <= 50) {
      setName(trimmedName);
      setTempName(trimmedName);

      // Save to server only if the display name is not equal to the user ID
      if (trimmedName !== selfId) {
        try {
          await saveUserDisplayName(selfId, trimmedName);
        } catch (error) {
          console.error('Failed to save display name to server:', error);
        }
      }
    } else {
      // Revert to current name if invalid or unchanged
      setTempName(name);
    }
    setIsChangingName(false);
    const finalName = (tempName.trim() || name);
    setNameBook(prev => ({ ...prev, [selfId]: finalName }));
    try {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "user_update", room, user: { id: selfId, name: finalName, color, ts: Date.now() } }));
      }
    } catch {
      // Ignore fetch errors
    }
  };

  const onLoadPuz = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const parsed = parsePuz(buf);

      // Infer date from filename (YYYY-MM-DD, YYYYMMDD, YYYY_MM_DD), else today
      const name = file.name || '';
      const m = name.match(/(20\d{2})[-_ ]?(\d{2})[-_ ]?(\d{2})/);
      const today = new Date().toISOString().split('T')[0];
      const inferred = m ? `${m[1]}-${m[2]}-${m[3]}` : today;

      // Upload the raw file to server uploads dir (overwrite by date)
      try {
        await fetch(`/api/upload-puzzle?date=${encodeURIComponent(inferred)}&filename=${encodeURIComponent(name)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: buf,
        });
      } catch (e) {
        console.warn('Failed to upload puzzle to server:', e);
      }

      // Send op:load_puzzle message with opId and metadata (source: UP)
      send({
        type: "op:load_puzzle",
        opId: nanoid(),
        puzzle: parsed,
        source: "up",
        publishDate: inferred
      });
      setHasUserInput(false); // Reset user input flag for new puzzle
    }
    catch (e) { alert("Failed to parse .puz: " + (e as Error).message); }
  };

  const applyRoomChange = useCallback((roomName: string) => {
    setRoom(roomName);

    const updatedPreviousRooms = [roomName, ...previousRooms.filter(r => r !== roomName)].slice(0, 5);
    setPreviousRooms(updatedPreviousRooms);
    try { localStorage.setItem('bossword-previous-rooms', JSON.stringify(updatedPreviousRooms)); } catch { }

    dirtyCluesRef.current = [];
    dirtyResumeRef.current = null;
    visitedRef.current = [];
    clearStateFromLocalStorage();
  }, [previousRooms, clearStateFromLocalStorage]);

  const handleChangeRoom = () => {
    const trimmed = newRoomName.trim();
    if (!trimmed) return;
    applyRoomChange(trimmed);
    setShowChangeRoomDialog(false);
    setNewRoomName("");
  };

  const handleJoinRoomFromRoster = (targetRoom: string) => {
    if (!targetRoom || targetRoom === room) return;
    applyRoomChange(targetRoom);
    setShowConnectedPlayersDialog(false);
  };

  const handleFetchPuzzle = async () => {
    setIsDownloading(true);
    try {
      // Show manual selection dialog (room name parsing no longer used)
      const today = new Date().toISOString().slice(0, 10);
      // Use current puzzle's source and date if available, otherwise fall back to puzzle object, then defaults
      const defaultSource = currentPuzzleSource || puzzle?.source || 'latm';
      const defaultDate = currentPuzzleDate || puzzle?.publishDate || today;
      setSelectedSource(defaultSource);
      setSelectedDate(defaultDate);
      setMonthForCalendar(defaultDate.slice(0, 7));
      setShowFetchPuzzleDialog(true);
    } catch (error) {
      console.error("Error fetching puzzle:", error);
      alert("Failed to fetch puzzle.");
    } finally {
      setIsDownloading(false);
    }
  };

  const downloadPuzzle = async (source: string, date: string) => {
    try {
      const response = await fetch('/api/download-puzzle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, date })
      });

      if (!response.ok) {
        const errorPayload = await response.text();
        let message = 'Failed to download puzzle.';
        if (errorPayload) {
          try {
            const parsed = JSON.parse(errorPayload);
            if (typeof parsed?.error === 'string' && parsed.error.trim().length > 0) {
              message = parsed.error.trim();
            }
          } catch {
            if (errorPayload.trim().length > 0) {
              message = errorPayload.trim();
            }
          }
        }
        const err: any = new Error(message);
        err.status = response.status;
        throw err;
      }

      const puzzleData = await response.arrayBuffer();
      const parsed = parsePuz(puzzleData);

      // Send the puzzle to the server
      send({
        type: "op:load_puzzle",
        opId: nanoid(),
        puzzle: parsed,
        source: source,
        publishDate: date
      });

      setHasUserInput(false); // Reset user input flag for new puzzle
      // Open About puzzle dialog instead of showing alert
      setShowAboutPuzzleDialog(true);
      // Refresh puzzle progress data to reflect the new puzzle
      const puzzleMonth = date.slice(0, 7);
      refreshPuzzleProgress(selectedSource, puzzleMonth);
    } catch (error) {
      console.error("Error downloading puzzle:", error);
      throw error;
    }
  };

  const handleOpenPuzzleFromConnectedPlayer = async (source: string, date: string) => {
    if (!source || !date) {
      alert('That puzzle is unavailable.');
      return;
    }
    try {
      await downloadPuzzle(source, date);
      setShowConnectedPlayersDialog(false);
    } catch (error) {
      console.error('Failed to open puzzle from connected player:', error);
      alert('Failed to load that puzzle. Please try again.');
    }
  };

  const handleManualFetchPuzzle = async () => {
    if (!selectedSource || !selectedDate) {
      alert("Please select both a source and date");
      return;
    }

    setIsDownloading(true);
    try {
      await downloadPuzzle(selectedSource, selectedDate);
      setShowFetchPuzzleDialog(false);
      setSelectedSource("");
      setSelectedDate("");
    } catch (error) {
      console.error("Manual puzzle download failed:", error);
      const status = (error as any)?.status;
      if (status === 404) {
        alert("That day is unavailable. Please choose a different date.");
      } else {
        const fallbackMessage = "Failed to download puzzle. Please check your selection and try again.";
        if (error instanceof Error && error.message && error.message !== 'Failed to download puzzle.') {
          alert(error.message);
        } else {
          alert(fallbackMessage);
        }
      }
    } finally {
      setIsDownloading(false);
    }
  };

  // Show loading spinner while waiting for server state or puzzle
  if (isLoading || !puzzle) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-background to-muted text-foreground flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-muted-foreground">
            {!puzzle ? "Loading puzzle..." : "Loading game state from server..."}
          </p>
          <p className="text-sm text-muted-foreground mt-2">
            {!puzzle ? "Server is preparing today's puzzle" : "Attempting to sync with other players"}
          </p>
        </div>
      </div>
    );
  } else {
    return (
      <div
        className="lg:min-h-screen lg:h-auto lg:overflow-visible h-[100dvh] overflow-hidden bg-gradient-to-b from-background to-muted text-foreground"
        onTouchStart={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        onTouchCancel={(e) => e.stopPropagation()}
      >
        {/* Reconnecting overlay only when a user action needs network */}
        {showReconnectOverlay && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
            <div className="text-center">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
              <p className="text-muted-foreground">Reconnecting to server…</p>
              <p className="text-xs text-muted-foreground mt-1">Please wait — your puzzle will resume.</p>
            </div>
          </div>
        )}
        {/* Sticky full-width header */}
        <div ref={headerStickyRef} className="sticky top-0 z-30 bg-background border-b">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 pt-4">
            {header()}
            {/* Mobile progress bar lives inside header to avoid clipping */}
            {shouldShowProgressBar && (
              <div className="lg:hidden pt-2 pb-2">
                <PlayerProgressBar
                  contributions={currentPlayerContributions}
                  gridWidth={(gridRefMobile.current?.offsetWidth || (typeof window !== 'undefined' ? (puzzle ? (Math.floor(Math.min(window.innerWidth - 8, 600) / puzzle.cols) * puzzle.cols) : Math.min(window.innerWidth - 8, 600)) : 0))}
                  shouldShow={true}
                />
              </div>
            )}
          </div>
        </div>

        <div className="mx-auto max-w-7xl px-4 sm:px-6 pb-4 sm:pb-6">
          {/* Wide screen layout with permanent side panel */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr,400px] lg:grid-cols-[1fr,360px]">
            {/* Main crossword area */}
            <div className="flex flex-col">
              {/* Sticky clue header - full width, hidden on mobile */}
              <div className="hidden lg:flex flex-col gap-2 h-52 flex-shrink-0 sticky top-0 z-20 bg-background border-b px-6 py-4">
                {/* Top row: Navigation buttons and clue label */}
                <div className="flex items-center gap-4 flex-shrink-0">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="outline"
                          size="default"
                          onClick={() => jumpNextClue(-1)}
                          className="h-12 w-12 p-0 flex-shrink-0"
                        >
                          <ChevronLeft className="h-5 w-5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Previous clue</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>

                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="outline"
                          size="default"
                          onClick={() => jumpNextClue(1)}
                          className="h-12 w-12 p-0 flex-shrink-0"
                        >
                          <ChevronRight className="h-5 w-5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Next clue</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>

                  <span className="font-bold text-lg">{curClue?.label ?? ""}</span>
                </div>

                {/* Clue text - auto-fit within available space (no overflow or scroll) */}
                <div className="px-2 pt-1 flex-1 min-h-0">
                  <FitText
                    className="h-full w-full pr-4 cursor-pointer hover:opacity-80 transition-opacity select-none"
                    min={8}
                    max={24}
                    lineHeight={1.4}
                    mode="multi-line"
                    deps={[curClue?.text]}
                    onClick={toggleDir}
                  >
                    <div className="clue-text text-foreground break-words" style={{ lineHeight: 1.4 }}>
                      {curClue?.text ? renderClueText(curClue.text, puzzle, move) : "Select a cell"}
                    </div>
                  </FitText>
                </div>
              </div>

              {/* Player progress bar for desktop - appears above grid when multiple players have contributed */}
              <div className="hidden lg:block">
                <PlayerProgressBar
                  contributions={currentPlayerContributions}
                  gridWidth={gridRefDesktop.current?.offsetWidth || 0}
                  shouldShow={shouldShowProgressBar}
                />
              </div>

              {/* Card with crossword grid - hidden on mobile */}
              <Card className="hidden lg:block overflow-hidden">
                <CardContent className="p-0">
                  <div className="flex justify-center relative">
                    <div ref={gridRefDesktop} tabIndex={0} className="outline-none">
                      <CrosswordGrid
                        puzzle={puzzle}
                        letters={letters}
                        rebusEntries={rebusEntries}
                        checkLive={checkLive}
                        sel={sel}
                        dir={dir}
                        roster={roster}
                        selfId={selfId}
                        color={color}
                        name={name}
                        persistentCursors={persistentCursors}
                        cellOwners={cellOwners}
                        colorByPlayer={shouldColorByPlayer}
                        referencedCells={referencedCells}
                        activeEmojis={activeEmojis}
                        cellInks={cellInks}
                        cellFlags={cellFlags}
                        onSelect={(r, c) => {
                          cancelDirtyResume();
                          // Toggle direction if clicking current selection
                          if (sel.r === r && sel.c === c) {
                            toggleDir();
                            return;
                          }
                          smartMove(r, c);
                        }}
                        onType={onCellInput}
                        onLongPress={(r, c, x, y) => {
                          console.log("setting emoji position:", { r, c, x, y });
                          triggerHapticFeedback('light');
                          setQuickActionPosition({ r, c, x, y });
                        }}
                      />
                    </div>

                    {/* Completion Feedback Overlay */}
                    {showCompletionFeedback && (
                      <div
                        className={cn(
                          "absolute inset-0 flex items-center justify-center z-50",
                          "transition-all duration-500 ease-in-out",
                          "pointer-events-auto cursor-pointer"
                        )}
                        onClick={() => {
                          if (showCompletionFeedback === 'correct') {
                            setShowCompletionFeedback(null);
                            setHasUserInput(false); // Reset for next puzzle
                          } else if (showCompletionFeedback === 'incorrect') {
                            setShowCompletionFeedback(null);
                          }
                        }}
                      >
                        {/* Background overlay for correct completion */}
                        {showCompletionFeedback === 'correct' && (
                          <div className="absolute inset-0 bg-gradient-to-r from-green-400/20 via-blue-500/20 to-purple-600/20 animate-pulse" />
                        )}

                        {/* Floating celebration elements for correct completion */}
                        {showCompletionFeedback === 'correct' && (
                          <>
                            <div className="absolute top-1/4 left-1/4 text-2xl animate-bounce" style={{ animationDelay: '0.1s' }}>⭐</div>
                            <div className="absolute top-1/3 right-1/4 text-2xl animate-bounce" style={{ animationDelay: '0.3s' }}>✨</div>
                            <div className="absolute bottom-1/3 left-1/3 text-2xl animate-bounce" style={{ animationDelay: '0.5s' }}>🌟</div>
                            <div className="absolute bottom-1/4 right-1/3 text-2xl animate-bounce" style={{ animationDelay: '0.7s' }}>💫</div>
                          </>
                        )}

                        <div className={cn(
                          "rounded-lg p-6 shadow-2xl border-2 backdrop-blur-sm relative z-10",
                          "transform transition-all duration-700 ease-out",
                          "animate-in fade-in zoom-in-95 slide-in-from-bottom-4",
                          showCompletionFeedback === 'correct'
                            ? "bg-green-50/95 border-green-200 text-green-800 dark:bg-green-950/95 dark:border-green-800 dark:text-green-200 animate-pulse"
                            : "bg-orange-50/95 border-orange-200 text-orange-800 dark:bg-orange-950/95 dark:border-orange-800 dark:text-orange-200"
                        )}>
                          {showCompletionFeedback === 'correct' ? (
                            <div className="text-center space-y-3">
                              <div className="text-5xl animate-bounce">🎉</div>
                              <div className="font-bold text-2xl bg-gradient-to-r from-green-600 to-blue-600 bg-clip-text text-transparent dark:from-green-400 dark:to-blue-400">
                                Congratulations!
                              </div>
                              <div className="text-base opacity-90 font-medium">You solved the puzzle perfectly!</div>
                              <div className="text-lg font-semibold text-green-700 dark:text-green-300 mt-2">
                                Time: {formatTimer(timerElapsed)}
                              </div>
                              {playerContributions.length > 1 && (
                                <div className="mt-4 p-3 bg-green-100/50 dark:bg-green-900/30 rounded-lg border border-green-200 dark:border-green-700">
                                  <div className="text-sm font-medium text-green-950 dark:text-green-200 mb-2">Team Effort!</div>
                                  <div className="space-y-1">
                                    {playerContributions.map((player) => (
                                      <div key={player.id} className="flex justify-between items-center text-sm">
                                        <span className="text-green-950 dark:text-green-300">{player.name}</span>
                                        <span className="font-medium text-green-950 dark:text-green-200">{player.count} cells ({player.pct}%)</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                              <div className="flex justify-center space-x-2 text-lg">
                                <span className="animate-bounce" style={{ animationDelay: '0.1s' }}>🎊</span>
                                <span className="animate-bounce" style={{ animationDelay: '0.2s' }}>🎉</span>
                                <span className="animate-bounce" style={{ animationDelay: '0.3s' }}>🎊</span>
                              </div>
                            </div>
                          ) : (
                            <div className={cn(
                              "text-center space-y-2",
                              "animate-in slide-in-from-left-1 duration-300"
                            )}>
                              {(() => {
                                const incorrectCount = solvedPct.filled - solvedPct.correct;
                                if (incorrectCount === 0) {
                                  return (
                                    <>
                                      <div className="text-3xl">✅</div>
                                      <div className="font-semibold text-lg">No mistakes found</div>
                                      <div className="text-sm opacity-80">Looking good so far!</div>
                                    </>
                                  );
                                }
                                return (
                                  <>
                                    <div className="text-3xl">🤔</div>
                                    <div className="font-semibold text-lg">Almost there!</div>
                                    <div className="text-sm opacity-80">
                                      {incorrectCount === 1 ? "1 cell needs checking" : `${incorrectCount} cells need checking`}
                                    </div>
                                  </>
                                );
                              })()}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>


                </CardContent>
              </Card>

              {/* Mobile-only scrollable grid container sized between header and footer */}
              <div
                className="lg:hidden relative overflow-y-auto overflow-x-hidden -mx-4 px-4 pb-1 bg-background"
                data-mobile-grid-scroll
                style={{
                  height: `calc(100dvh - ${mobileHeaderH}px - ${mobileFooterH}px + 2px)`,
                  overscrollBehavior: 'contain',
                  WebkitOverflowScrolling: 'touch'
                }}
              >
                <div className="flex justify-center relative py-1">
                  <div ref={gridRefMobile} tabIndex={0} className="outline-none">
                    <CrosswordGrid
                      puzzle={puzzle}
                      letters={letters}
                      rebusEntries={rebusEntries}
                      checkLive={checkLive}
                      sel={sel}
                      dir={dir}
                      roster={roster}
                      selfId={selfId}
                      color={color}
                      name={name}
                      persistentCursors={persistentCursors}
                      cellOwners={cellOwners}
                      colorByPlayer={shouldColorByPlayer}
                      referencedCells={referencedCells}
                      activeEmojis={activeEmojis}
                      cellInks={cellInks}
                      cellFlags={cellFlags}
                      onSelect={(r, c) => {
                        // Toggle direction if clicking current selection
                        if (sel.r === r && sel.c === c) {
                          toggleDir();
                          return;
                        }
                        smartMove(r, c);
                      }}
                      onType={onCellInput}
                      onLongPress={(r, c, x, y) => {
                        triggerHapticFeedback('light');
                        setQuickActionPosition({ r, c, x, y });
                      }}
                    />
                  </div>
                </div>

                {/* Completion Feedback Overlay */}
                {showCompletionFeedback && (
                  <div
                    className={cn(
                      "absolute inset-0 flex items-center justify-center z-50",
                      "transition-all duration-500 ease-in-out",
                      "pointer-events-auto cursor-pointer"
                    )}
                    onClick={() => {
                      if (showCompletionFeedback === 'correct') {
                        setShowCompletionFeedback(null);
                        setHasUserInput(false); // Reset for next puzzle
                      } else if (showCompletionFeedback === 'incorrect') {
                        setShowCompletionFeedback(null);
                      }
                    }}
                  >
                    {/* Background overlay for correct completion */}
                    {showCompletionFeedback === 'correct' && (
                      <div className="absolute inset-0 bg-gradient-to-r from-green-400/20 via-blue-500/20 to-purple-600/20 animate-pulse" />
                    )}

                    {/* Floating celebration elements for correct completion */}
                    {showCompletionFeedback === 'correct' && (
                      <>
                        <div className="absolute top-1/4 left-1/4 text-2xl animate-bounce" style={{ animationDelay: '0.1s' }}>⭐</div>
                        <div className="absolute top-1/3 right-1/4 text-2xl animate-bounce" style={{ animationDelay: '0.3s' }}>✨</div>
                        <div className="absolute bottom-1/3 left-1/3 text-2xl animate-bounce" style={{ animationDelay: '0.5s' }}>🌟</div>
                        <div className="absolute bottom-1/4 right-1/3 text-2xl animate-bounce" style={{ animationDelay: '0.7s' }}>💫</div>
                      </>
                    )}

                    {/* Central completion message */}
                    <div className={cn(
                      "bg-popover text-popover-foreground backdrop-blur-sm rounded-lg p-6 border shadow-lg supports-[backdrop-filter]:bg-popover/90",
                      "animate-in zoom-in-95 duration-300"
                    )}>
                      {showCompletionFeedback === 'correct' ? (
                        <div className={cn(
                          "text-center space-y-3",
                          "animate-in slide-in-from-bottom-2 duration-500"
                        )}>
                          <div className="text-4xl">🎉</div>
                          <div className="font-bold text-xl">
                            Puzzle Complete!
                          </div>
                          <div className="text-lg font-semibold mt-2">
                            Time: {formatTimer(timerElapsed)}
                          </div>
                          {playerContributions.length > 1 && (
                            <div className="mt-4 p-3 rounded-lg border bg-muted">
                              <div className="text-sm font-medium mb-2">Team Effort</div>
                              <div className="space-y-1">
                                {playerContributions.map((player, index) => (
                                  <div key={index} className="text-xs flex justify-between text-foreground/90">
                                    <span className="truncate">{player.name}</span>
                                    <span className="ml-2 shrink-0">{player.count} cells ({player.pct}%)</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          <div className="flex justify-center space-x-2 text-lg">
                            <span className="animate-bounce" style={{ animationDelay: '0.1s' }}>🎊</span>
                            <span className="animate-bounce" style={{ animationDelay: '0.2s' }}>🎉</span>
                            <span className="animate-bounce" style={{ animationDelay: '0.3s' }}>🎊</span>
                          </div>
                        </div>
                      ) : (
                        <div className={cn(
                          "text-center space-y-2",
                          "animate-in slide-in-from-left-1 duration-300"
                        )}>
                          {(() => {
                            const incorrectCount = solvedPct.filled - solvedPct.correct;
                            if (incorrectCount === 0) {
                              return (
                                <>
                                  <div className="text-3xl">✅</div>
                                  <div className="font-semibold text-lg">No mistakes found</div>
                                  <div className="text-sm opacity-80">Looking good so far!</div>
                                </>
                              );
                            }
                            return (
                              <>
                                <div className="text-3xl">🤔</div>
                                <div className="font-semibold text-lg">Almost there!</div>
                                <div className="text-sm opacity-80">
                                  {incorrectCount === 1 ? "1 cell needs checking" : `${incorrectCount} cells need checking`}
                                </div>
                              </>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Permanent side panel for wide screens */}
            <div className="hidden lg:flex flex-col gap-4">
              {/* Clues panel */}
              <Card className="flex-1">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Clues</CardTitle>
                </CardHeader>
                <CardContent>
                  <ScrollArea className="h-[480px] rounded-xl border p-3 bg-card">
                    <Tabs defaultValue="across" className="w-full">
                      <TabsList className="grid w-full grid-cols-2">
                        <TabsTrigger value="across">Across</TabsTrigger>
                        <TabsTrigger value="down">Down</TabsTrigger>
                      </TabsList>
                      <TabsContent value="across">
                        <ClueList puzzle={puzzle} dir="across" letters={letters} sel={sel} onJump={(r, c, d) => { setDir(d); smartMove(r, c); }} />
                      </TabsContent>
                      <TabsContent value="down">
                        <ClueList puzzle={puzzle} dir="down" letters={letters} sel={sel} onJump={(r, c, d) => { setDir(d); smartMove(r, c); }} />
                      </TabsContent>
                    </Tabs>
                  </ScrollArea>
                </CardContent>
              </Card>

              {/* Players panel */}
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Users className="size-4" />Players</CardTitle></CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  {roster.map((u, index) => (
                    <span
                      key={`${u.id}-${index}`}
                      className={clsx(
                        "inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-sm text-white font-medium shadow-sm",
                        u.id !== selfId && "cursor-pointer",
                        attachedToUserId === u.id && u.id !== selfId && "ring-2 ring-white/80"
                      )}
                      style={{ backgroundColor: u.color }}
                      title={u.id !== selfId ? (attachedToUserId === u.id ? "Detach from this cursor" : "Attach to this cursor") : undefined}
                      onClick={() => { if (u.id !== selfId) toggleAttachToUser(u.id); }}
                    >
                      <Avatar className="h-5 w-5">
                        <AvatarFallback className="text-white text-xs" style={{ backgroundColor: u.color }}>
                          {initials(u.id === selfId ? name : (nameBook[u.id] || u.name))}

                        </AvatarFallback>
                      </Avatar>
                      <span className="select-none">
                        {u.id === selfId ? name : u.name}{u.id === selfId ? " (you)" : ""}
                        {attachedToUserId === u.id && u.id !== selfId ? " • following" : ""}
                      </span>
                    </span>
                  ))}
                  {roster.length === 0 && <p className="text-sm text-muted-foreground">Nobody here but you—share the link!</p>}
                </CardContent>
              </Card>

              {/* Chat panel */}
              <Card className="flex-1 flex flex-col">
                <CardHeader className="pb-2 flex-shrink-0"><CardTitle className="text-base flex items-center gap-2"><MessageSquare className="size-4" />Chat</CardTitle></CardHeader>
                <CardContent className="flex flex-col flex-1 min-h-0">
                  <ScrollArea className="flex-1 rounded-md border bg-card p-3 max-h-80">
                    <div className="space-y-3" ref={chatScrollRefDesktop}>
                      {chat.map((m, i) => (
                        <div key={`${m.from}-${m.at}-${i}`} className="flex items-start gap-2">
                          <Avatar className="h-6 w-6"><AvatarFallback>{initials(nameBook[m.from] || m.name)}</AvatarFallback></Avatar>
                          <div>
                            <div className="text-xs text-muted-foreground">{(nameBook[m.from] || m.name)} · {new Date(m.at).toLocaleTimeString()}</div>
                            <div className="text-sm">{m.text}</div>
                          </div>
                        </div>
                      ))}
                      <div ref={chatEndDesktopRef} />
                    </div>
                  </ScrollArea>
                  <ChatInput onSend={(t) => t && sendChat(t)} />
                </CardContent>
              </Card>
            </div>


          </div>
        </div>

        {/* Floating chat toasts */}
        <div className="pointer-events-none fixed top-4 left-1/2 -translate-x-1/2 z-[60] space-y-2 w-[min(92vw,560px)]">
          {chatToasts.map(t => (
            <div
              key={t.id}
              className="pointer-events-auto mx-auto max-w-full rounded-md border bg-popover text-popover-foreground shadow-lg px-4 py-3 animate-in fade-in-0 zoom-in-95"
              style={{ backdropFilter: 'blur(4px)' }}
            >
              <div className="text-xs text-muted-foreground mb-0.5">{t.name}</div>
              <div className="text-sm">{t.text}</div>
            </div>
          ))}
        </div>

        {/* Mobile keyboard */}
        <MobileKeyboard
          clue={curClue}
          puzzle={puzzle}
          move={move}
          showWordPane={showWordPane}
          sel={sel}
          dir={dir}
          letters={letters}
          rebusEntries={rebusEntries}
          checkLive={checkLive}
          shouldColorByPlayer={shouldColorByPlayer}
          cellOwners={cellOwners}
          cellInks={cellInks}
          color={color}
          attachedToUserId={attachedToUserId}
          onToggleAttach={toggleAttachToUser}
          onSelectCell={(r: number, c: number) => {
            cancelDirtyResume();
            if (sel.r === r && sel.c === c) {
              toggleDir();
              return;
            }
            smartMove(r, c);
          }}
          onPrevClue={() => jumpNextClue(-1)}
          onNextClue={() => jumpNextClue(1)}
          onSwipeLeft={() => moveCursorOne('left')}
          onSwipeRight={() => moveCursorOne('right')}
          toggleDir={toggleDir}
          onSwipeUp={() => moveCursorOne('up')}
          onSwipeDown={() => moveCursorOne('down')}
          onRebus={() => {
            const cellKey = `${sel.r},${sel.c}`;
            setRebusInputValue(rebusEntries[cellKey] || "");
            setRebusPopupOpen(true);
          }}
          chat={chat}
          roster={roster}
          isMobileChatOpen={isMobileChatOpen}
          setIsMobileChatOpen={setIsMobileChatOpen}
          onSendChat={sendChat}
          chatEndMobileRef={chatEndMobileRef}
          selfId={selfId}
          name={name}
          nameBook={nameBook}
          currentInkMode={currentInkMode}
          setCurrentInkMode={setCurrentInkMode}
          onKeyInput={(key: string) => {
            if (!wsConnectedRef.current) {
              setShowReconnectOverlay(true);
              return;
            }
            const { r, c } = sel;
            const isOverwriting = isCellFilled(r, c, letters, true, currentInkMode, cellInks as Record<string, InkType>);

            onCellInput(r, c, key);

            // Check if puzzle is already completely filled - if so, don't move cursor
            const allCellsFilled = puzzle.grid.every(cell => {
              if (cell.block) return true;
              const k = `${cell.r},${cell.c}`;
              return letters[k] && letters[k].trim() !== '';
            });

            if (allCellsFilled) {
              // Puzzle is already filled out, don't move cursor at all
              return;
            }

            // Check if we're at the last cell of the current word
            const wordCells = cellsForWord(puzzle, r, c, dir);
            const isLastCellOfWord = wordCells.length > 0 && wordCells[wordCells.length - 1].r === r && wordCells[wordCells.length - 1].c === c;

            if (isOverwriting && !isLastCellOfWord) {
              // If overwriting and not at the end of word, just move to next cell
              const next = nextCoord(puzzle, r, c, dir, +1);
              move(next.r, next.c, dir);
            } else {
              // Use comprehensive navigation logic for empty cells or last cell of word.
              // Build a set of peer-occupied cells (live + recent ghosts) to avoid.
              const TTL_MS = 10000;
              const now = Date.now();
              const occupied = new Set<string>();
              // Live roster cursors
              for (const u of roster) {
                if (u.id !== selfId && u.cursor) occupied.add(`${u.cursor.r},${u.cursor.c}`);
              }
              // Recent ghost cursors
              for (const [uid, cur] of Object.entries(persistentCursors)) {
                if (uid === selfId) continue;
                const inRoster = !!roster.find(u => u.id === uid);
                if (!inRoster && (now - cur.ts) < TTL_MS) occupied.add(`${cur.r},${cur.c}`);
              }
              // Check if current word will be completed after this input
              const updatedLetters = { ...letters, [`${r},${c}`]: key.toUpperCase() };
              const currentWordCells = cellsForWord(puzzle, r, c, dir);
              const isWordCompleted = currentWordCells.every(cell => {
                return isCellFilled(cell.r, cell.c, updatedLetters, true, currentInkMode, cellInks);
              });

              if (isWordCompleted) {
                // Word is completed, use navigation mode logic like the 'next' button
                jumpNextClue(1, updatedLetters);
              } else {
                // Comprehensive navigation with peer avoidance
                const nextEmpty = findNextEmptyCell(puzzle, updatedLetters, r, c, dir, currentInkMode, cellInks);

                if (nextEmpty) {
                  // Update direction if it changed
                  if (nextEmpty.dir !== dir) {
                    setDir(nextEmpty.dir);
                  }
                  move(nextEmpty.r, nextEmpty.c, nextEmpty.dir);
                } else {
                  // Fallback to simple next coordinate if no empty cell found
                  const next = nextCoord(puzzle, r, c, dir, +1);
                  move(next.r, next.c, dir);
                }
              }
            }
          }}
          onBackspace={() => {
            if (!wsConnectedRef.current) {
              setShowReconnectOverlay(true);
              return;
            }
            const { r, c } = sel;
            handleBackspaceInput(r, c, true);
          }}
        />

        {/* Connected players dialog */}
        <Dialog open={showConnectedPlayersDialog} onOpenChange={setShowConnectedPlayersDialog}>
          <DialogContent className="sm:max-w-xl">
            <DialogHeader>
              <DialogTitle>Connected Players</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-sm text-muted-foreground">
                <span>Tap a room to join or the puzzle to open it in this room.</span>
                <div className="flex items-center gap-2">
                  {connectedPlayersUpdatedAt && (
                    <span className="text-xs">
                      Updated {new Date(connectedPlayersUpdatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                    </span>
                  )}
                  <Button variant="outline" size="sm" onClick={() => refreshConnectedPlayersList()} disabled={connectedPlayersLoading}>
                    Refresh
                  </Button>
                </div>
              </div>
              {connectedPlayersLoading ? (
                <div className="text-sm text-muted-foreground">Loading connected players…</div>
              ) : connectedPlayersError ? (
                <div className="flex items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  <span className="truncate">{connectedPlayersError}</span>
                  <Button variant="outline" size="sm" onClick={() => refreshConnectedPlayersList()}>
                    Retry
                  </Button>
                </div>
              ) : connectedPlayers.length === 0 ? (
                <div className="text-sm text-muted-foreground">Nobody else is connected right now.</div>
              ) : (
                <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                  {connectedPlayers.map((player) => {
                    const isSelf = player.userId === selfId;
                    const sourceLabel = formatSourceLabel(player.source);
                    const publishDateLabel = formatPublishDateLabel(player.publishDate);
                    const puzzleLabel = [sourceLabel, publishDateLabel].filter(Boolean).join(' • ');
                    const showPuzzleButton = Boolean(player.source && player.publishDate);
                    const progressPercent = player.progressPercent ?? 0;
                    return (
                      <div
                        key={player.userId}
                        className="flex flex-col gap-3 rounded-md border border-border/60 bg-muted/10 px-3 py-2 sm:flex-row sm:items-center"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar className="h-8 w-8" style={{ backgroundColor: player.color }}>
                            <AvatarFallback className="text-white text-xs" style={{ backgroundColor: player.color }}>
                              {initials(player.name)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="font-medium truncate">
                              {player.name}
                              {isSelf ? ' (you)' : ''}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <span>Room:</span>
                              <button
                                type="button"
                                className={cn(
                                  'rounded px-1.5 py-0.5 text-xs font-semibold transition-colors',
                                  player.roomId === room ? 'bg-primary/10 text-primary cursor-default' : 'text-primary hover:underline underline-offset-2'
                                )}
                                onClick={() => {
                                  if (player.roomId !== room) {
                                    handleJoinRoomFromRoster(player.roomId);
                                  }
                                }}
                                disabled={player.roomId === room}
                              >
                                {player.roomId}
                              </button>
                              {showPuzzleButton && (
                                <>
                                  <span aria-hidden="true">•</span>
                                  <button
                                    type="button"
                                    className="text-primary hover:underline underline-offset-2"
                                    onClick={() => handleOpenPuzzleFromConnectedPlayer(player.source!, player.publishDate!)}
                                  >
                                    {puzzleLabel || 'Open puzzle'}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-4 sm:ml-auto">
                          <div className="text-right">
                            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Elapsed</div>
                            <div className="font-mono text-sm">{formatTimer(player.elapsedSeconds)}</div>
                          </div>
                          <div className="flex flex-col items-center text-xs text-muted-foreground">
                            <MiniProgressWheel percentage={progressPercent} />
                            <span className="mt-1 font-medium text-foreground">
                              {player.progressPercent != null ? `${progressPercent}%` : '—'}
                            </span>
                            {player.collaborated && (
                              <span className="text-[10px] text-muted-foreground">Co-op</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>

        {/* Change Room Dialog */}
        <Dialog open={showChangeRoomDialog} onOpenChange={setShowChangeRoomDialog}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Change Room</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <Input
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="Enter room name (e.g., lat20250528)"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleChangeRoom();
                  }
                }}
              />
              {/* Show previous rooms */}
              {previousRooms.filter(roomName => roomName !== room).length > 0 && (
                <div className="space-y-2">
                  <div className="text-sm font-medium">Recent rooms:</div>
                  <div className="flex flex-wrap gap-2">
                    {previousRooms.filter(roomName => roomName !== room).map((roomName) => (
                      <Button
                        key={roomName}
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          applyRoomChange(roomName);
                          setShowChangeRoomDialog(false);
                          setNewRoomName("");
                        }}
                      >
                        {roomName}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowChangeRoomDialog(false)}>
                Cancel
              </Button>
              <Button onClick={handleChangeRoom} disabled={!newRoomName.trim()}>
                Change Room
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Manual Fetch Puzzle Dialog */}
        <Dialog open={showFetchPuzzleDialog} onOpenChange={(o) => {
          setShowFetchPuzzleDialog(o);
          if (o) {
            const currentSource = selectedSource || 'lat';
            void refreshPuzzleProgress(currentSource, monthForCalendar);
          }
        }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Choose Puzzle</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <label className="text-sm font-medium">Source</label>
                <Select value={selectedSource} onValueChange={(v) => { setSelectedSource(v); void refreshPuzzleProgress(v, monthForCalendar); }}>
                  <SelectTrigger>
                    <span className="text-left">
                      {selectedSource ? PUZZLE_SOURCES.find(s => s.value === selectedSource)?.label : "Select a puzzle source"}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {PUZZLE_SOURCES.map((source) => (
                      <SelectItem key={source.value} value={source.value}>
                        {source.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-sm font-medium">Date</label>
                <Input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    setSelectedDate(e.target.value);
                    const newMonth = e.target.value.slice(0, 7);
                    setMonthForCalendar(newMonth);
                    void refreshPuzzleProgress(selectedSource || 'lat', newMonth);
                  }}
                />
                <CalendarMini
                  month={monthForCalendar}
                  onMonthChange={(m) => { setMonthForCalendar(m); void refreshPuzzleProgress(selectedSource, m); }}
                  onPickDate={(d) => { setSelectedDate(d); }}
                  puzzleProgressData={puzzleProgressData}
                  currentPuzzleDate={puzzle.publishDate && puzzle.source === selectedSource ? puzzle.publishDate : undefined}
                  selectedDate={selectedDate}
                  source={selectedSource || 'lat'}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowFetchPuzzleDialog(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleManualFetchPuzzle}
                disabled={!selectedSource || !selectedDate || isDownloading}
              >
                {isDownloading ? "Downloading..." : "Choose Puzzle"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Recent Puzzles Dialog */}
        <Dialog open={showRecentPuzzlesDialog} onOpenChange={setShowRecentPuzzlesDialog}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Recent Puzzles</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              {recentPuzzles.length === 0 && (
                <div className="text-sm text-muted-foreground">No recent puzzles yet.</div>
              )}
              {recentPuzzles.map((rp) => {
                const sourceLabel = PUZZLE_SOURCES.find(s => s.value === rp.source)?.label || rp.source;
                let dow = '';
                try { dow = new Date(rp.date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short' }); } catch { }
                const display = `${sourceLabel} - ${rp.date}` + (dow ? ` (${dow})` : '');
                return (
                  <Button
                    key={`${rp.source}-${rp.date}`}
                    variant="outline"
                    className="w-full justify-start"
                    disabled={isDownloading}
                    onClick={async () => {
                      setIsDownloading(true);
                      try {
                        await downloadPuzzle(rp.source, rp.date);
                        setShowRecentPuzzlesDialog(false);
                      } catch {
                        // handled elsewhere
                      } finally {
                        setIsDownloading(false);
                      }
                    }}
                  >
                    {display}
                  </Button>
                );
              })}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowRecentPuzzlesDialog(false)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Confirm reveal-all dialog */}
        <Dialog open={confirmRevealAllOpen} onOpenChange={setConfirmRevealAllOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Reveal the entire puzzle?</DialogTitle>
            </DialogHeader>
            <div className="space-y-2 text-sm">
              <p>This will fill in all letters and lock them. Are you sure?</p>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmRevealAllOpen(false)}>Cancel</Button>
              <Button onClick={() => { sendHint('reveal', 'puzzle'); setConfirmRevealAllOpen(false); }}>Reveal Puzzle</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* About Puzzle Dialog */}
        <Dialog open={showAboutPuzzleDialog} onOpenChange={setShowAboutPuzzleDialog}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>About Puzzle</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <h4 className="font-semibold text-sm text-muted-foreground mb-1">Title</h4>
                <p className="text-sm">{puzzle.title || "Untitled"}</p>
              </div>
              {puzzle.author && (
                <div>
                  <h4 className="font-semibold text-sm text-muted-foreground mb-1">Author</h4>
                  <p className="text-sm">{puzzle.author}</p>
                </div>
              )}
              {puzzle.copyright && (
                <div>
                  <h4 className="font-semibold text-sm text-muted-foreground mb-1">Copyright</h4>
                  <p className="text-sm">{puzzle.copyright}</p>
                </div>
              )}
              <div>
                <h4 className="font-semibold text-sm text-muted-foreground mb-1">Dimensions</h4>
                <p className="text-sm">{puzzle.rows} × {puzzle.cols}</p>
              </div>
              {puzzle.source && puzzle.publishDate && (
                <div>
                  <h4 className="font-semibold text-sm text-muted-foreground mb-1">Publication</h4>
                  <p className="text-sm">
                    {PUZZLE_SOURCES.find(s => s.value === puzzle.source)?.label || puzzle.source} - {puzzle.publishDate}
                    {(() => {
                      const date = new Date(puzzle.publishDate + 'T00:00:00');
                      const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
                      const dayOfWeek = !isNaN(date.getTime()) ? dayNames[date.getDay()] : null;
                      return dayOfWeek ? ` (${dayOfWeek})` : '';
                    })()}
                  </p>
                </div>
              )}
              {puzzle.notes && (
                <div>
                  <h4 className="font-semibold text-sm text-muted-foreground mb-1">Notes</h4>
                  <ScrollArea className="max-h-32">
                    <p className="text-sm whitespace-pre-wrap">{puzzle.notes}</p>
                  </ScrollArea>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button onClick={() => setShowAboutPuzzleDialog(false)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Rebus Input Dialog */}
        <Dialog open={rebusPopupOpen} onOpenChange={setRebusPopupOpen} align="top">
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Enter Rebus</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <Input
                value={rebusInputValue}
                onChange={(e) => setRebusInputValue(e.target.value.toUpperCase())}
                placeholder="Enter rebus text (e.g., HEART, STAR)"
                autoCapitalize="characters"
                className="uppercase"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const cellKey = `${sel.r},${sel.c}`;
                    const val = rebusInputValue.trim().toUpperCase();
                    const opId = nanoid();
                    sendCritical({ type: 'op:set_rebus', opId, epoch: epochRef.current, r: sel.r, c: sel.c, text: val });
                    setRebusEntries(prev => {
                      const next = { ...prev };
                      if (val) next[cellKey] = val; else delete next[cellKey];
                      return next;
                    });
                    setRebusPopupOpen(false);
                    setRebusInputValue("");
                  }
                }}
                autoFocus
              />
              {/* Show previous rebus entries */}
              {Object.keys(rebusEntries).length > 0 && (
                <div className="space-y-2">
                  <div className="text-sm font-medium">Previous entries:</div>
                  <div className="flex flex-wrap gap-2">
                    {Array.from(new Set(Object.values(rebusEntries))).map((entry) => (
                      <Button
                        key={entry}
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setRebusInputValue(entry.toUpperCase());
                        }}
                      >
                        {entry}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button variant="outline" onClick={() => {
                setRebusPopupOpen(false);
                setRebusInputValue("");
              }}>
                Cancel
              </Button>
              <Button variant="outline" onClick={() => {
                const cellKey = `${sel.r},${sel.c}`;
                const opId = nanoid();
                sendCritical({ type: 'op:set_rebus', opId, epoch: epochRef.current, r: sel.r, c: sel.c, text: '' });
                setRebusEntries(prev => {
                  const next = { ...prev };
                  delete next[cellKey];
                  return next;
                });
                setRebusPopupOpen(false);
                setRebusInputValue("");
              }}>
                Clear Rebus
              </Button>
              <Button onClick={() => {
                const cellKey = `${sel.r},${sel.c}`;
                const val = rebusInputValue.trim().toUpperCase();
                const opId = nanoid();
                sendCritical({ type: 'op:set_rebus', opId, epoch: epochRef.current, r: sel.r, c: sel.c, text: val });
                setRebusEntries(prev => {
                  const next = { ...prev };
                  if (val) next[cellKey] = val; else delete next[cellKey];
                  return next;
                });
                setRebusPopupOpen(false);
                setRebusInputValue("");
              }}>
                Set Rebus
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Stats Dialog */}
        <StatsDialog open={showStatsDialog} onOpenChange={setShowStatsDialog} selfId={selfId} />

        {/* Logs Dialog */}
        <Dialog open={showLogsDialog} onOpenChange={setShowLogsDialog}>
          <DialogContent className="max-w-2xl max-h-[80vh] overflow-hidden flex flex-col">
            <DialogHeader>
              <DialogTitle>Debug Logs</DialogTitle>
            </DialogHeader>
            <ScrollArea className="flex-1 rounded-md border bg-card p-3">
              <div className="space-y-2 text-sm font-mono">
                {(() => {
                  const logs = [];
                  for (let i = 0; i < localStorage.length; i++) {
                    const key = localStorage.key(i);
                    if (key?.startsWith('bossword-error-')) {
                      try {
                        const logData = JSON.parse(localStorage.getItem(key) || '{}');
                        logs.push({ key, ...logData });
                      } catch {
                        // Skip invalid JSON
                      }
                    }
                  }
                  logs.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

                  if (logs.length === 0) {
                    return <div className="text-muted-foreground text-center py-4">No debug logs found</div>;
                  }

                  return logs.map((log) => (
                    <div key={log.key} className="border rounded p-2 bg-muted/50">
                      <div className="text-xs text-muted-foreground mb-1">
                        {new Date(log.timestamp || 0).toLocaleString()}
                      </div>
                      <div className="text-red-600 font-semibold">{log.error}</div>
                      {log.context && (
                        <div className="text-xs mt-1 text-muted-foreground">
                          Context: {log.context}
                        </div>
                      )}
                      {log.stack && (
                        <details className="mt-1">
                          <summary className="text-xs cursor-pointer text-muted-foreground">Stack trace</summary>
                          <pre className="text-xs mt-1 whitespace-pre-wrap break-all">{log.stack}</pre>
                        </details>
                      )}
                    </div>
                  ));
                })()}
              </div>
            </ScrollArea>
            <DialogFooter className="flex-row justify-start gap-2">
              <Button variant="outline" onClick={() => {
                // Copy all logs to clipboard
                const logs = [];
                for (let i = 0; i < localStorage.length; i++) {
                  const key = localStorage.key(i);
                  if (key?.startsWith('bossword-error-')) {
                    try {
                      const logData = JSON.parse(localStorage.getItem(key) || '{}');
                      logs.push({ key, ...logData });
                    } catch {
                      // Skip invalid JSON
                    }
                  }
                }
                logs.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

                const logText = logs.map(log => {
                  const timestamp = new Date(log.timestamp || 0).toLocaleString();
                  let text = `[${timestamp}] ${log.error}`;
                  if (log.context) text += `\nContext: ${log.context}`;
                  if (log.stack) text += `\nStack: ${log.stack}`;
                  return text;
                }).join('\n\n');

                navigator.clipboard.writeText(logText || 'No logs found').then(() => {
                  // Could add a toast notification here if available
                }).catch(() => {
                  // Fallback for older browsers
                  const textArea = document.createElement('textarea');
                  textArea.value = logText || 'No logs found';
                  document.body.appendChild(textArea);
                  textArea.select();
                  document.execCommand('copy');
                  document.body.removeChild(textArea);
                });
              }}>
                Copy
              </Button>
              <Button variant="outline" onClick={() => {
                // Clear all error logs
                const keysToRemove = [];
                for (let i = 0; i < localStorage.length; i++) {
                  const key = localStorage.key(i);
                  if (key?.startsWith('bossword-error-')) {
                    keysToRemove.push(key);
                  }
                }
                keysToRemove.forEach(key => localStorage.removeItem(key));
                // Force re-render by closing and reopening
                setShowLogsDialog(false);
                setTimeout(() => setShowLogsDialog(true), 100);
              }}>
                Clear Logs
              </Button>
              <Button onClick={() => setShowLogsDialog(false)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Emoji Picker */}
        <QuickAction
          position={quickActionPosition}
          onEmojiSelect={(emoji) => {

            if (quickActionPosition) {
              const emojiMessage = {
                type: 'emoji',
                emoji,
                r: quickActionPosition.r,
                c: quickActionPosition.c,
                at: Date.now()
              };
              sendCritical(emojiMessage);
            }
            setQuickActionPosition(null);
          }}
          onClose={() => {
            setQuickActionPosition(null);
          }}
        />
      </div>
    );
  }

  function header() {
    // Derive pretty puzzle source and short date for header badge
    const sourceCode = puzzle?.source || currentPuzzleSource || '';
    const sourcePretty = sourceCode
      ? (PUZZLE_SOURCES.find((s) => s.value === sourceCode)?.label || sourceCode)
      : '';
    const dateStr = puzzle?.publishDate || currentPuzzleDate || '';
    const shortDate = (() => {
      if (!dateStr) return '';
      const d = new Date(`${dateStr}T00:00:00`);
      if (isNaN(d.getTime())) return dateStr;
      const weekday = d.toLocaleDateString(undefined, { weekday: 'short' });
      const month = d.toLocaleDateString(undefined, { month: 'short' });
      const day = d.getDate();
      const year = d.getFullYear();
      return `${weekday}, ${month} ${day}, ${year}`;
    })();

    return <header className="flex items-center justify-between gap-4 pb-4">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {/* App icon only, larger and aligned left */}
        <img
          src="/bossword.png"
          alt="CrossOff app icon"
          className="h-8 w-8 sm:h-9 sm:w-9 rounded object-contain shrink-0 select-none transform origin-left scale-[1.5] sm:scale-[1.6] mr-4"
          draggable={false}
        />
        {/* Right of title: stack room/timer over source/date; keep compact so height <= title/buttons */}
        <div className="flex flex-col justify-center min-w-0 leading-tight space-y-0.5">
          {/* Row 1: room + timer */}
          <div className="flex items-center gap-6 min-w-0">
            <TooltipProvider>
              <Tooltip open={showRoomTooltip || roomCopied}>
                <TooltipTrigger asChild>
                  <button
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer underline-offset-4 hover:underline truncate max-w-[45vw]"
                    onClick={handleCopyRoomUrl}
                    aria-label="Copy room link"
                    title="Copy room link"
                  >
                    <span className="truncate">{room}</span>
                    <span className={cn("flex-shrink-0 transition-colors", roomCopied ? "text-emerald-500" : "text-muted-foreground")}
                      aria-hidden="true"
                    >
                      {roomCopied ? <Check className="w-3 h-3" /> : <Share2 className="w-3 h-3" />}
                    </span>
                  </button>
                </TooltipTrigger>
                <TooltipContent>{roomCopied ? 'Copied!' : 'Click to copy room URL'}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
            {/* Timer display */}
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                    onClick={() => {
                      if (timerIsRunning) {
                        pauseTimer();
                      } else {
                        startTimer();
                      }
                    }}
                  >
                    <span className="font-mono tabular-nums">{formatTimer(timerElapsed)}</span>
                    {timerIsRunning ? (
                      <div className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse" />
                    ) : (
                      <div className="w-1.5 h-1.5 bg-gray-400 rounded-full" />
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipContent>Click to {timerIsRunning ? 'pause' : 'start'} timer</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          {/* Row 2: source/date meta (desktop pill + mobile compact) */}
          {(sourcePretty || shortDate) && (
            <div className="min-w-0">
              {/* Desktop: compact pill */}
              <button 
                className="hidden sm:inline-flex items-center gap-1.5 text-[11px] px-1.5 py-0.5 rounded-full border bg-muted/60 text-foreground/80 align-middle hover:bg-muted/80 transition-colors cursor-pointer"
                onClick={() => setShowAboutPuzzleDialog(true)}
                title="About puzzle"
              >
                {sourcePretty && (
                  <span className="font-medium text-foreground/90">{sourcePretty}</span>
                )}
                {sourcePretty && shortDate && <span className="text-muted-foreground">•</span>}
                {shortDate && (
                  <span className="text-foreground/80">{shortDate}</span>
                )}
                <Info className="w-3 h-3 text-muted-foreground ml-0.5" />
              </button>
              {/* Mobile: ultra-compact inline meta, truncated */}
              {(() => {
                const srcShort = (sourceCode || '').toUpperCase();
                const mDate = (() => {
                  if (!dateStr) return '';
                  const d = new Date(`${dateStr}T00:00:00`);
                  if (isNaN(d.getTime())) return dateStr;
                  const wk = d.toLocaleDateString(undefined, { weekday: 'short' });
                  const mm = d.getMonth() + 1;
                  const dd = d.getDate();
                  const yyyy = d.getFullYear();
                  return `${wk} ${mm}/${dd}/${yyyy}`; // e.g., Wed 9/11/2025
                })();
                const mobileMeta = [srcShort, mDate].filter(Boolean).join(' · ');
                const both = (sourcePretty || srcShort) && mDate ? ' • ' : '';
                return (
                  <button 
                    className="sm:hidden flex items-center gap-1 text-[11px] text-muted-foreground truncate max-w-[45vw] hover:text-foreground transition-colors cursor-pointer"
                    title={`${sourcePretty || srcShort}${both}${mDate} - About puzzle`}
                    onClick={() => setShowAboutPuzzleDialog(true)}
                  >
                    <span className="truncate">{mobileMeta}</span>
                    <Info className="w-3 h-3 flex-shrink-0 ml-0.5" />
                  </button>
                );
              })()}
            </div>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2 relative">
        <input ref={fileRef} type="file" accept=".puz" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onLoadPuz(f); e.currentTarget.value = ""; }} />
        {globalPlayerCount > 1 && (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="h-8 w-8 rounded-md border border-border text-xs font-semibold text-muted-foreground hover:text-foreground hover:border-foreground transition-colors flex items-center justify-center"
                  onClick={() => setShowConnectedPlayersDialog(true)}
                  aria-label={`Show connected players (${globalPlayerCount})`}
                >
                  {globalPlayerCount}
                </button>
              </TooltipTrigger>
              <TooltipContent>Connected players (including you)</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
        {/* Hints menu */}
        <div className="relative">
          <TooltipProvider><Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="sm" onClick={() => setShowHintMenu(!showHintMenu)} aria-haspopup="menu" aria-expanded={showHintMenu}>
                <Lightbulb className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Hints</TooltipContent>
          </Tooltip></TooltipProvider>
          {showHintMenu && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowHintMenu(false)} />
              <div className="absolute right-0 mt-2 w-56 z-50 rounded-md border bg-popover text-popover-foreground shadow-md">
                <div className="py-1" role="menu">
                  <button
                    className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
                    onClick={() => {
                      // Track usage
                      try { sendCritical({ type: 'op:hint', action: 'count_mistakes', scope: 'puzzle' }); } catch {}
                      // Show the mistakes count popup for 4 seconds or until dismissed
                      setShowCompletionFeedback('incorrect');
                      setShowHintMenu(false);
                      setTimeout(() => {
                        setShowCompletionFeedback((cur) => cur === 'incorrect' ? null : cur);
                      }, 4000);
                    }}
                    role="menuitem"
                  >
                    Count mistakes
                  </button>
                  <div className="border-t border-border my-1"></div>
                  <div
                    className="flex items-center justify-between w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground cursor-pointer"
                    onClick={() => { const v = !checkLive; setCheckLive(v); if (v) sendCritical({ type: 'op:hint', action: 'toggle_show_mistakes', enabled: true }); }}
                    role="menuitemcheckbox"
                    aria-checked={checkLive}
                  >
                    <span>Show mistakes</span>
                    <div onClick={(e) => e.stopPropagation()}>
                      <Switch checked={checkLive} onCheckedChange={(v) => { setCheckLive(v); if (v) sendCritical({ type: 'op:hint', action: 'toggle_show_mistakes', enabled: true }); }} className="ml-2" />
                    </div>
                  </div>
                  <div className="border-t border-border my-1"></div>
                  <button className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground" onClick={() => { sendHint('check', 'square'); setShowHintMenu(false); }} role="menuitem">Check Square</button>
                  <button className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground" onClick={() => { sendHint('check', 'word'); setShowHintMenu(false); }} role="menuitem">Check Word</button>
                  <button className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground" onClick={() => { sendHint('check', 'puzzle'); setShowHintMenu(false); }} role="menuitem">Check Puzzle</button>
                  <div className="border-t border-border my-1"></div>
                  <button className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground" onClick={() => { sendHint('reveal', 'square'); setShowHintMenu(false); }} role="menuitem">Reveal Square</button>
                  <button className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground" onClick={() => { sendHint('reveal', 'word'); setShowHintMenu(false); }} role="menuitem">Reveal Word</button>
                  <button className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground" onClick={() => { setShowHintMenu(false); setConfirmRevealAllOpen(true); }} role="menuitem">Reveal Puzzle…</button>
                </div>
              </div>
            </>
          )}
        </div>
        {/* Settings menu */}
        <div className="relative">
          <TooltipProvider><Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="sm" onClick={() => setShowSettingsDropdown(!showSettingsDropdown)} aria-haspopup="menu" aria-expanded={showSettingsDropdown}>
                <Settings className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Settings</TooltipContent>
          </Tooltip></TooltipProvider>
          {showSettingsDropdown && (
            <>
              {/* Click-away overlay */}
              <div className="fixed inset-0 z-40" onClick={() => {
                handleNameChange();
                setShowSettingsDropdown(false);
              }} />
              <div className="absolute right-0 mt-2 w-64 z-50 rounded-md border bg-popover text-popover-foreground shadow-md">
                <div className="py-1" role="menu">
                  <div className="px-3 py-2 text-sm">
                    <label className="block text-xs text-muted-foreground mb-1" htmlFor="settings-player-name-input">Player name</label>
                    <Input
                      id="settings-player-name-input"
                      value={tempName}
                      onChange={(e) => setTempName(e.target.value)}
                      onFocus={() => setIsChangingName(true)}
                      onBlur={() => {
                        handleNameChange();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          handleNameChange();
                          setShowSettingsDropdown(false);
                        } else if (e.key === 'Escape') {
                          setTempName(name);
                          setIsChangingName(false);
                          setShowSettingsDropdown(false);
                        }
                      }}
                      placeholder="Your name" />
                  </div>
                  {/* Player color */}
                  <div className="px-3 py-2 text-sm">
                    <label className="block text-xs text-muted-foreground mb-1" htmlFor="settings-player-color-input">Player color</label>
                    <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      <input
                        id="settings-player-color-input"
                        type="color"
                        value={color}
                        onChange={(e) => handleColorChange(e.target.value)}
                        className="h-8 w-12 p-0 border rounded overflow-hidden bg-transparent"
                      />
                      <button
                        className="text-xs underline text-muted-foreground"
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); try { localStorage.removeItem('bossword-user-color'); } catch { }; setCustomColor(''); }}
                      >
                        Reset to auto
                      </button>
                    </div>
                  </div>


                  {/* Navigation mode */}
                  <div className="flex items-center justify-between w-full px-3 py-2 text-sm" role="menuitem">
                    <span>Navigation</span>
                    <select
                      value={navMode}
                      onChange={(e) => setNavMode(e.target.value as 'dirty' | 'cluster' | 'classic' | 'simple')}
                      className="ml-2 px-2 py-1 text-xs border rounded bg-background text-foreground"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <option value="simple">Simple</option>
                      <option value="classic">Classic</option>
                      <option value="cluster">Cluster</option>
                      <option value="dirty">Dirty</option>
                    </select>
                  </div>

                  <div
                    className="flex items-center justify-between w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground cursor-pointer"
                    onClick={() => setColorByPlayer(!colorByPlayer)}
                    role="menuitemcheckbox"
                    aria-checked={colorByPlayer}
                  >
                    <span>Color letters by player</span>
                    <div onClick={(e) => e.stopPropagation()}>
                      <Switch checked={colorByPlayer} onCheckedChange={setColorByPlayer} className="ml-2" />
                    </div>
                  </div>



                  {/* Temporary pencil toggle */}
                  <div
                    className="flex items-center justify-between w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground cursor-pointer"
                    onClick={() => setTemporaryPencil(!temporaryPencil)}
                    role="menuitemcheckbox"
                    aria-checked={temporaryPencil}
                  >
                    <span>Temporary pencil</span>
                    <div onClick={(e) => e.stopPropagation()}>
                      <Switch checked={temporaryPencil} onCheckedChange={setTemporaryPencil} className="ml-2" />
                    </div>
                  </div>

                  {/* Sound toggle */}
                  <div
                    className="flex items-center justify-between w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground cursor-pointer"
                    onClick={() => setSoundEnabled(!soundEnabled)}
                    role="menuitemcheckbox"
                    aria-checked={soundEnabled}
                  >
                    <span>Sound</span>
                    <div onClick={(e) => e.stopPropagation()}>
                      <Switch checked={soundEnabled} onCheckedChange={setSoundEnabled} className="ml-2" />
                    </div>
                  </div>

                  {/* Word pane toggle */}
                  <div
                    className="flex items-center justify-between w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground cursor-pointer"
                    onClick={() => setShowWordPane(!showWordPane)}
                    role="menuitemcheckbox"
                    aria-checked={showWordPane}
                  >
                    <span>Word pane</span>
                    <div onClick={(e) => e.stopPropagation()}>
                      <Switch checked={showWordPane} onCheckedChange={setShowWordPane} className="ml-2" />
                    </div>
                  </div>

                  <div className="flex items-center justify-between w-full px-3 py-2 text-sm" role="menuitem">
                    <span>Dark mode</span>
                    <ThemeToggle />
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
        {/* Hamburger menu (custom popover for better mobile support) */}
        <div className="relative">
          <Button variant="outline" size="sm" onClick={() => setShowSettingsMenu(!showSettingsMenu)} aria-haspopup="menu" aria-expanded={showSettingsMenu}>
            <Menu className="size-4" />
          </Button>
          {showSettingsMenu && (
            <>
              {/* Click-away overlay */}
              <div className="fixed inset-0 z-40" onClick={() => {
                handleNameChange();
                setShowSettingsMenu(false);
              }} />
              <div className="absolute right-0 mt-2 w-64 z-50 rounded-md border bg-popover text-popover-foreground shadow-md">
                <div className="py-1" role="menu">
                  <button
                    className="flex items-center w-full px-3 py-2 text-sm font-bold  hover:bg-primary/20 text-primary hover:text-primary"
                    onClick={() => { handleFetchPuzzle(); setShowSettingsMenu(false); }}
                    role="menuitem"
                    disabled={isDownloading}
                  >
                    <Search className="size-4 mr-2" />
                    {isDownloading ? "Downloading..." : "Choose puzzle"}
                  </button>
                  <button
                    className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
                    onClick={() => { setShowRecentPuzzlesDialog(true); setShowSettingsMenu(false); }}
                    role="menuitem"
                  >
                    <Search className="size-4 mr-2" />
                    Recent puzzles
                  </button>
                  <button
                    className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
                    onClick={() => {
                      setNewRoomName(room); // Prepopulate with current room name
                      setShowChangeRoomDialog(true);
                      setShowSettingsMenu(false);
                    }}
                    role="menuitem"
                  >
                    <Home className="size-4 mr-2" />
                    Join room
                  </button>

                  <button
                    className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
                    onClick={() => { setShowStatsDialog(true); setShowSettingsMenu(false); }}
                    role="menuitem"
                  >
                    <BarChart3 className="size-4 mr-2" />
                    Stats
                  </button>
                  <button
                    className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
                    onClick={() => { fileRef.current?.click(); setShowSettingsMenu(false); }}
                    role="menuitem"
                  >
                    <Upload className="size-4 mr-2" />
                    Upload puzzle
                  </button>

                  <div className="border-t border-border my-1"></div>
                  <button
                    className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
                    onClick={() => { clearChat(); setShowSettingsMenu(false); }}
                    role="menuitem"
                  >
                    <Trash2 className="size-4 mr-2" />
                    Clear chat
                  </button>
                  <button
                    className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
                    onClick={() => { resetBoard(); setShowSettingsMenu(false); }}
                    role="menuitem"
                  >
                    <RotateCcw className="size-4 mr-2" />
                    Reset puzzle
                  </button>
                  <button
                    className="flex items-center w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
                    onClick={() => { setShowLogsDialog(true); setShowSettingsMenu(false); }}
                    role="menuitem"
                  >
                    <Info className="size-4 mr-2" />
                    Logs
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </header>;
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Components

function ClueList({ puzzle, dir, sel, onJump, letters }: { puzzle: Puzzle; dir: Dir; sel: { r: number; c: number }; onJump: (r: number, c: number, d: Dir) => void; letters: Record<string, string>; }) {
  const starts = useMemo(() => startsForDir(puzzle, dir).slice().sort((a, b) => a.num - b.num), [puzzle, dir]);
  return (
    <div className="space-y-1">
      {starts.map((s) => {
        const w = cellsForWord(puzzle, s.r, s.c, dir);
        const filled = w.every((cell) => (letters[`${cell.r},${cell.c}`] || "").length > 0);
        return (
          <div key={`${dir}-${s.num}`} className={clsx("rounded-md p-2 cursor-pointer hover:bg-muted/50", isSameCell(sel, s) && "bg-muted")} onClick={() => onJump(s.r, s.c, dir)}>
            <div className="flex items-center gap-2 text-sm">
              <Badge variant={filled ? "default" : "secondary"}>{s.num}</Badge>
              <span className="clue-text flex-1 select-none">{renderClueText(puzzle.clues[dir][s.num], puzzle, onJump)}</span>
              <span className="text-xs text-muted-foreground">{w.length} letters</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ChatInput({ onSend }: { onSend: (text: string) => void }) {
  const [t, setT] = useState("");
  return (
    <div className="mt-3 flex items-center gap-2">
      <Input placeholder="Type message…" value={t} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { onSend(t.trim()); setT(""); } }} />
      <Button onClick={() => { onSend(t.trim()); setT(""); }}>Send</Button>
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Crossword + .puz helpers

function nextCoord(p: Puzzle, r: number, c: number, dir: Dir, step: 1 | -1) {
  const { rows, cols, grid } = p; let rr = r, cc = c;
  while (true) { if (dir === "across") cc += step; else rr += step; if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) return { r, c }; if (!grid[idx(rr, cc, cols)].block) return { r: rr, c: cc }; }
}

// treatPencilAsBlank: when true, pencil cells are treated as blank in normal mode
function isCellFilled(
  r: number,
  c: number,
  letters: Record<string, string>,
  treatPencilAsBlank: boolean = false,
  currentInkMode?: string,
  cellInks?: Record<string, InkType>
): boolean {
  const key = `${r},${c}`;
  const letter = letters[key];

  // If no letter, cell is not filled
  if (!letter || letter.trim() === '') {
    return false;
  }

  // If treatPencilAsBlank is true and we're in normal mode, treat pencil cells as blank
  if (treatPencilAsBlank && currentInkMode === 'normal' && cellInks?.[key] === 'pencil') {
    return false;
  }

  return true;
}

function startsForDir(p: Puzzle, dir: Dir) {
  const { rows, cols, grid } = p; const starts: { r: number; c: number; num: number }[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const cell = grid[idx(r, c, cols)]; if (cell.block || !cell.num) continue;
    const startsAcross = (c === 0 || grid[idx(r, c - 1, cols)].block) && c + 1 < cols && !grid[idx(r, c + 1, cols)].block;
    const startsDown = (r === 0 || grid[idx(r - 1, c, cols)].block) && r + 1 < rows && !grid[idx(r + 1, c, cols)].block;
    if ((dir === "across" && startsAcross) || (dir === "down" && startsDown)) starts.push({ r, c, num: cell.num });
  }
  return starts;
}

function clueFor(p: Puzzle, r: number, c: number, dir: Dir) {
  // Robust against transient out-of-bounds selections during room/puzzle switches
  const { rows, cols, grid, clues } = p;
  if (r < 0 || c < 0 || r >= rows || c >= cols) return null;
  const here = grid[idx(r, c, cols)];
  if (!here || here.block) return null;
  let rr = r, cc = c;
  if (dir === "across") {
    while (cc - 1 >= 0 && !grid[idx(r, cc - 1, cols)].block) cc--;
  } else {
    while (rr - 1 >= 0 && !grid[idx(rr - 1, c, cols)].block) rr--;
  }
  const anchor = grid[idx(rr, cc, cols)];
  const n = anchor?.num;
  if (!n) return null;
  return { label: `${n} ${dir === "across" ? "Across" : "Down"}`, text: clues[dir][n], r: rr, c: cc, dir: dir, num: n };
}

function isSameCell(a: { r: number; c: number }, b: { r: number; c: number }) { return a.r === b.r && a.c === b.c; }

// Helper to find next blank cell in current word
function findNextBlankInWord(p: Puzzle, letters: Record<string, string>, r: number, c: number, dir: Dir, currentInkMode?: string, cellInks?: Record<string, string>): { r: number; c: number } | null {
  const wordCells = cellsForWord(p, r, c, dir);
  for (const cell of wordCells) {
    if (!isCellFilled(cell.r, cell.c, letters, true, currentInkMode || 'normal', (cellInks || {}) as Record<string, InkType>)) {
      return cell;
    }
  }
  return null;
}

// Helper to find next empty cell globally across the entire puzzle.
// Optional avoidSet skips cells currently occupied by peers (live or recent ghosts).
function findNextEmptyCell(
  p: Puzzle,
  letters: Record<string, string>,
  currentR: number,
  currentC: number,
  currentDir: Dir,
  currentInkMode?: string,
  cellInks?: Record<string, string>,
): { r: number; c: number; dir: Dir } | null {
  // Helper function to check if a cell should be considered blank
  const isCellBlank = (key: string) => {
    const hasLetter = letters[key] && letters[key].trim() !== '';
    if (!hasLetter) return true;
    // If in normal ink mode, consider pencil cells as blank for navigation
    return currentInkMode === 'normal' && cellInks && cellInks[key] === 'pencil';
  };

  // First, try to find an empty cell in the current word from current position onwards
  const currentWordCells = cellsForWord(p, currentR, currentC, currentDir);
  const currentIndex = currentWordCells.findIndex(cell => cell.r === currentR && cell.c === currentC);

  for (let i = currentIndex + 1; i < currentWordCells.length; i++) {
    const cell = currentWordCells[i];
    const key = `${cell.r},${cell.c}`;
    if (isCellBlank(key)) {
      return { r: cell.r, c: cell.c, dir: currentDir };
    }
  }

  // If no empty cell ahead in current word, check for empty cells earlier in the same word
  for (let i = 0; i < currentIndex; i++) {
    const cell = currentWordCells[i];
    const key = `${cell.r},${cell.c}`;
    if (isCellBlank(key)) {
      return { r: cell.r, c: cell.c, dir: currentDir };
    }
  }

  // If no empty cell in current word, FIRST prefer the crossing clue at the cursor (human-expected step).
  {
    const otherDir: Dir = currentDir === "across" ? "down" : "across";
    // Find the start of the current clue to use for crossing word lookup
    const currentClue = clueFor(p, currentR, currentC, currentDir);
    if (currentClue) {
      const crossBlank = findNextBlankInWord(p, letters, currentClue.r, currentClue.c, otherDir, currentInkMode, cellInks);
      if (crossBlank) {
        return { r: crossBlank.r, c: crossBlank.c, dir: otherDir };
      }
    }
  }

  // Otherwise, search all clues in current direction starting from current clue, then WRAP.
  const currentClue = clueFor(p, currentR, currentC, currentDir);
  if (currentClue) {
    const starts = startsForDir(p, currentDir).sort((a, b) => a.num - b.num);
    const currentClueNum = parseInt(currentClue.label.split(' ')[0]);
    const idx = starts.findIndex(s => s.num === currentClueNum);
    const laterClues = starts.slice(Math.max(0, idx + 1));
    for (const start of laterClues) {
      const blank = findNextBlankInWord(p, letters, start.r, start.c, currentDir, currentInkMode, cellInks);
      if (blank) {
        return { r: blank.r, c: blank.c, dir: currentDir };
      }
    }
    // WRAP within the same direction before switching
    const earlierClues = starts.slice(0, Math.max(0, idx));
    for (const start of earlierClues) {
      const blank = findNextBlankInWord(p, letters, start.r, start.c, currentDir, currentInkMode, cellInks);
      if (blank) {
        return { r: blank.r, c: blank.c, dir: currentDir };
      }
    }
  }

  // Finally, switch direction and scan by number
  const otherDir: Dir = currentDir === "across" ? "down" : "across";
  const otherStarts = startsForDir(p, otherDir).sort((a, b) => a.num - b.num);

  for (const start of otherStarts) {
    const blank = findNextBlankInWord(p, letters, start.r, start.c, otherDir, currentInkMode, cellInks);
    if (blank) {
      return { r: blank.r, c: blank.c, dir: otherDir };
    }
  }

  // If no empty cells in other direction, wrap back to beginning of current direction
  const currentStarts = startsForDir(p, currentDir).sort((a, b) => a.num - b.num);
  for (const start of currentStarts) {
    const blank = findNextBlankInWord(p, letters, start.r, start.c, currentDir, currentInkMode, cellInks);
    if (blank) {
      return { r: blank.r, c: blank.c, dir: currentDir };
    }
  }

  // If all cells are filled, just move to next cell in current direction
  const nextCell = nextCoord(p, currentR, currentC, currentDir, 1);
  return { r: nextCell.r, c: nextCell.c, dir: currentDir };
}

// Helper to find previous clue for backspace at word start
function findPreviousClue(p: Puzzle, currentClueNum: number, dir: Dir): { r: number; c: number } | null {
  const starts = startsForDir(p, dir).sort((a, b) => b.num - a.num); // Sort descending

  // Find the largest clue number that's smaller than current
  const prevClue = starts.find(start => start.num < currentClueNum);
  if (!prevClue) return null;

  // Return the last cell of that word
  const wordCells = cellsForWord(p, prevClue.r, prevClue.c, dir);
  return wordCells[wordCells.length - 1] || null;
}

// Helper to parse clue references from clue text
function parseClueReferences(clueText: string): Array<{ num: number; dir: Dir }> {
  if (!clueText) return [];

  const references: Array<{ num: number; dir: Dir }> = [];

  // Pattern 1: "51d", "23a", "5-Down", "12-Across" etc.
  const singleRefPattern = /\b(\d+)[-\s]?([ad]|across|down)\b/gi;
  let match;
  while ((match = singleRefPattern.exec(clueText)) !== null) {
    const num = parseInt(match[1]);
    const dirStr = match[2].toLowerCase();
    const dir: Dir = (dirStr === 'a' || dirStr === 'across') ? 'across' : 'down';
    references.push({ num, dir });
  }

  // Pattern 2: "3-, 45-, and 67-Across" or "12-, 34-, and 56-Down" (without "as in" prefix)
  const multiRefPattern = /(?<!\bas\s+in\s+)\b(.+?)-(across|down)\b/gi;
  while ((match = multiRefPattern.exec(clueText)) !== null) {
    const numbersStr = match[1];
    const dirStr = match[2].toLowerCase();
    const dir: Dir = dirStr === 'across' ? 'across' : 'down';

    // Only process if it contains multiple numbers or commas/"and"
    if (numbersStr.includes(',') || numbersStr.includes('and') || (numbersStr.match(/\d+/g) || []).length > 1) {
      const numberMatches = numbersStr.match(/\d+/g);
      if (numberMatches) {
        for (const numStr of numberMatches) {
          const num = parseInt(numStr);
          references.push({ num, dir });
        }
      }
    }
  }

  // Pattern 3: "as in 3-, 45-, and 67-Across" (with "as in" prefix)
  const asInPattern = /\bas\s+in\s+(.+?)-(across|down)\b/gi;
  while ((match = asInPattern.exec(clueText)) !== null) {
    const numbersStr = match[1];
    const dirStr = match[2].toLowerCase();
    const dir: Dir = dirStr === 'across' ? 'across' : 'down';

    const numberMatches = numbersStr.match(/\d+/g);
    if (numberMatches) {
      for (const numStr of numberMatches) {
        const num = parseInt(numStr);
        references.push({ num, dir });
      }
    }
  }

  // Remove duplicates
  const uniqueRefs = references.filter((ref, index, arr) =>
    arr.findIndex(r => r.num === ref.num && r.dir === ref.dir) === index
  );

  return uniqueRefs;
}

// Helper to find all cells for referenced clues
function getCellsForClueReferences(p: Puzzle, references: Array<{ num: number; dir: Dir }>): Array<{ r: number; c: number }> {
  const cells: Array<{ r: number; c: number }> = [];

  for (const ref of references) {
    // Find the starting position for this clue number and direction
    const starts = startsForDir(p, ref.dir);
    const clueStart = starts.find(start => start.num === ref.num);

    if (clueStart) {
      // Get all cells for this word
      const wordCells = cellsForWord(p, clueStart.r, clueStart.c, ref.dir);
      cells.push(...wordCells);
    }
  }

  // Remove duplicates
  const uniqueCells = cells.filter((cell, index, arr) =>
    arr.findIndex(c => c.r === cell.r && c.c === cell.c) === index
  );

  return uniqueCells;
}

// function puzzleKey(p: Puzzle) { return `${p.title}|${p.rows}x${p.cols}`; }
function sanitizePuzzle(p: Puzzle): Puzzle {
  const size = p.rows * p.cols;
  let grid = Array.isArray(p.grid) ? p.grid.slice() : [];

  if (grid.length !== size) {
    // rebuild a blank grid if the server sent an empty/short grid
    grid = Array.from({ length: size }, (_, i) => ({
      r: Math.floor(i / p.cols),
      c: i % p.cols,
      block: false,
    }));
  } else {
    // normalize shape
    grid = grid.map((cell, i) => ({
      r: cell?.r ?? Math.floor(i / p.cols),
      c: cell?.c ?? (i % p.cols),
      block: !!cell?.block,
      sol: cell?.sol,
      num: cell?.num,
      circled: cell?.circled, // preserve existing circled state
    }));
  }

  // Apply circles data from server if available
  if (p.circles && Object.keys(p.circles).length > 0) {
    grid = grid.map((cell) => {
      const cellKey = `${cell.r},${cell.c}`;
      const isCircled = p.circles?.[cellKey] === true;

      if (isCircled) {
        return {
          ...cell,
          circled: true,
          circle: true // compatibility alias
        };
      }

      return cell;
    });
  }

  return {
    ...p,
    grid: numberGrid(grid, p.rows, p.cols),
    clues: p.clues ?? { across: {}, down: {} },
  };
}

// Custom hook for managing emoji preferences
function useCustomEmojis() {
  const defaultEmojis = [
    '❓', '🤷🏼', '🤔',
    '👎🏼', '👀', '👍🏼',
    '❤️', '🎉', '😁',
  ];
  const [customEmojis, setCustomEmojis] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem('bossword-custom-emojis');
      const parsed = stored ? JSON.parse(stored) : defaultEmojis;
      // Ensure we always have 9 emojis, pad with defaults if needed
      if (parsed.length < 9) {
        return [...parsed, ...defaultEmojis.slice(parsed.length)].slice(0, 9);
      }
      return parsed.slice(0, 9);
    } catch {
      return defaultEmojis;
    }
  });

  const updateEmoji = useCallback((index: number, newEmoji: string) => {
    const updated = [...customEmojis];
    updated[index] = newEmoji;
    setCustomEmojis(updated);
    localStorage.setItem('bossword-custom-emojis', JSON.stringify(updated));
  }, [customEmojis]);

  return { customEmojis, updateEmoji };
}

// Emoji selection dialog component using emoji-picker-react
function EmojiSelectionDialog({ open, onOpenChange, onEmojiSelect }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEmojiSelect: (emoji: string) => void;
}) {
  const { theme } = useTheme();

  // Trigger haptic feedback when dialog opens
  useEffect(() => {
    if (open) {
      triggerHapticFeedback('light');
    }
  }, [open]);

  // Convert theme to emoji-picker-react theme format
  const getEmojiPickerTheme = () => {
    if (theme === 'dark') return Theme.DARK;
    if (theme === 'light') return Theme.LIGHT;
    return Theme.AUTO; // for 'system' theme
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[80vh] p-3 z-[100] pr-0 mr-4">
        <DialogHeader className="p-2">
          <DialogTitle>Choose an Emoji</DialogTitle>
        </DialogHeader>
        <div className="pl-3 pr-0 overflow-hidden">
          {open && (
            <EmojiPickerReact
              onEmojiClick={(emojiData) => {
                onEmojiSelect(emojiData.emoji);
                onOpenChange(false);
              }}
              width={300}
              height={400}
              searchDisabled={false}
              skinTonesDisabled={false}
              previewConfig={{
                showPreview: false
              }}
              lazyLoadEmojis={true}
              autoFocusSearch={false}
              emojiStyle={EmojiStyle.NATIVE}
              theme={getEmojiPickerTheme()}
              defaultSkinTone={SkinTones.MEDIUM_LIGHT}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>


  );
}

function QuickAction({ position, onEmojiSelect, onClose }: {
  position: { x: number; y: number } | null;
  onEmojiSelect: (emoji: string) => void;
  onClose: () => void;
}) {
  const { customEmojis, updateEmoji } = useCustomEmojis();
  const [showEmojiDialog, setShowEmojiDialog] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [longPressTimer, setLongPressTimer] = useState<NodeJS.Timeout | null>(null);
  const [isLongPress, setIsLongPress] = useState(false);

  if (!position) return null;

  // Calculate constrained position to keep picker on screen
  const pickerWidth = 208; // 3 * 64px (w-16) + 2 * 4px (gap) + 2 * 8px (p-2)
  const pickerHeight = 208; // 3 * 64px (h-16) + 2 * 4px (gap) + 2 * 8px (p-2)

  // Center the picker around the touch point, but constrain to screen bounds
  const halfWidth = pickerWidth / 2;
  const centeredX = position.x - halfWidth;
  const constrainedX = Math.max(8, Math.min(centeredX, window.innerWidth - pickerWidth - 8));
  const constrainedY = Math.max(8, Math.min(position.y - 60, window.innerHeight - pickerHeight - 8));

  const handleMouseDown = (index: number) => {
    setIsLongPress(false);
    const timer = setTimeout(() => {
      setIsLongPress(true);
      setSelectedSlot(index);
      setShowEmojiDialog(true);
    }, CUSTOMIZE_LONG_PRESS_DELAY);
    setLongPressTimer(timer);
  };

  const handleMouseUp = (emoji: string) => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      setLongPressTimer(null);
    }

    // Only trigger emoji select if it wasn't a long press
    if (!isLongPress) {
      onEmojiSelect(emoji);
      onClose();
    }
    setIsLongPress(false);
  };

  const handleTouchStart = (index: number) => {
    handleMouseDown(index);
  };

  const handleTouchEnd = (emoji: string) => {
    handleMouseUp(emoji);
  };

  const handleEmojiDialogSelect = (newEmoji: string) => {
    if (selectedSlot !== null) {
      updateEmoji(selectedSlot, newEmoji);
      setSelectedSlot(null);
    }
  };

  return (
    <>
      {/* Backdrop to close picker */}
      <div
        className="fixed inset-0 z-40"
        onClick={onClose}
      />

      {/* Emoji picker popup */}
      <div
        className="fixed z-50 bg-popover text-popover-foreground rounded-lg shadow-lg border p-2 grid grid-cols-3 gap-1"
        style={{
          left: `${constrainedX}px`,
          top: `${constrainedY}px`,
        }}
      >
        {customEmojis.map((emoji, index) => (
          <button
            key={index}
            className="w-16 h-16 text-3xl hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors flex items-center justify-center border border-border select-none"
            onMouseDown={() => handleMouseDown(index)}
            onMouseUp={() => handleMouseUp(emoji)}
            onMouseLeave={() => {
              if (longPressTimer) {
                clearTimeout(longPressTimer);
                setLongPressTimer(null);
              }
              setIsLongPress(false);
            }}
            onTouchStart={() => handleTouchStart(index)}
            onTouchEnd={() => handleTouchEnd(emoji)}
            onTouchCancel={() => {
              if (longPressTimer) {
                clearTimeout(longPressTimer);
                setLongPressTimer(null);
              }
              setIsLongPress(false);
            }}
          >
            {emoji}
          </button>
        ))}
      </div>

      {/* Emoji Selection Dialog */}
      <EmojiSelectionDialog
        open={showEmojiDialog}
        onOpenChange={setShowEmojiDialog}
        onEmojiSelect={handleEmojiDialogSelect}
      />
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Drop-in replacement: robust Across Lite .puz parser with proper
// **rebus (GRBS/RTBL)** and **circle (GEXT)** support per spec.
// Paste this into src/App.tsx (replace any existing parsePuz).
//
// Spec references:
// - GRBS: per-cell rebus index board (0 = none, 1+n maps to RTBL key n)
// - RTBL: ASCII table " n:TEXT;..." (keys are two chars, leading space allowed)
// - GEXT: per-cell bitmask; 0x80 = circled (also 0x10/0x20 incorrect, 0x40 given)
//
// Strings are ISO-8859-1 (latin1). Notes string is present (can be empty).
// Clue list order is Across (reading order) then Down (reading order).
// ─────────────────────────────────────────────────────────────────────────────

// Helper functions for parsePuz to reduce cognitive complexity
function validatePuzHeader(bytes: Uint8Array, dv: DataView, dec: TextDecoder) {
  const magic = dec.decode(bytes.subarray(0x02, 0x0E)).replace(/[\0].*/s, "");
  if (magic !== "ACROSS&DOWN") {
    throw new Error("Not a .puz file (missing ACROSS&DOWN)");
  }

  const cols = bytes[0x2C];
  const rows = bytes[0x2D];
  const nClues = dv.getUint16(0x2E, true);

  if (!rows || !cols) throw new Error("Invalid .puz dimensions");

  return { cols, rows, nClues };
}

function readPuzStrings(bytes: Uint8Array, decLatin1: TextDecoder, startOffset: number, nClues: number) {
  let off = startOffset;

  const readCString = (): string => {
    let end = off;
    while (end < bytes.length && bytes[end] !== 0x00) end++;
    const raw = bytes.subarray(off, end);
    // Try UTF-8 first (many modern .puz use UTF-8 in practice); fallback to latin1
    let s: string;
    try {
      // fatal=true throws on invalid sequences (classic latin1 bytes)
      s = new TextDecoder('utf-8', { fatal: true }).decode(raw);
    } catch {
      s = decLatin1.decode(raw);
    }
    off = end + 1; // consume NUL
    return s;
  };

  const title = readCString();
  const author = readCString();
  const copyright = readCString();

  const clueStrings: string[] = [];
  for (let i = 0; i < nClues; i++) clueStrings.push(readCString());

  return { title, author, copyright, clueStrings, offset: off, readCString };
}

function parseExtraSections(bytes: Uint8Array, dv: DataView, decLatin1: TextDecoder, startOffset: number, boardLen: number) {
  let off = startOffset;
  type RebusTable = Record<number, string>;
  let rebusIndexBoard: Uint8Array | null = null;
  const rebusTable: RebusTable = {};
  let gext: Uint8Array | null = null;

  const likelyTag = (s: string) => /^[A-Z]{4}$/.test(s);

  while (off + 8 <= bytes.length) {
    const tag = decLatin1.decode(bytes.subarray(off, off + 4));
    if (!likelyTag(tag)) break;
    off += 4;

    const len = dv.getUint16(off, true); off += 2;
    dv.getUint16(off, true); off += 2; // checksum not enforced

    if (off + len > bytes.length) break;
    const data = bytes.subarray(off, off + len);
    off += len;

    // Consume trailing NUL if present (spec says data is NUL-terminated)
    if (off < bytes.length && bytes[off] === 0x00) off += 1;

    if (tag === "GRBS" && data.length === boardLen) {
      rebusIndexBoard = new Uint8Array(data);
    } else if (tag === "RTBL") {
      // RTBL is nominally ASCII, but allow UTF-8 fallback
      let s: string;
      try {
        s = new TextDecoder('utf-8', { fatal: true }).decode(data);
      } catch {
        s = decLatin1.decode(data);
      }
      const parts = s.split(";").map((p) => p.trim()).filter(Boolean);
      for (const part of parts) {
        const [kRaw, val] = part.split(":");
        if (typeof val !== "string") continue;
        const key = parseInt(kRaw.trim(), 10);
        if (!Number.isNaN(key)) rebusTable[key] = val;
      }
    } else if (tag === "GEXT" && data.length === boardLen) {
      gext = new Uint8Array(data);
    }
  }

  return { rebusIndexBoard, rebusTable, gext };
}

function applyCirclesAndRebus(numbered: Cell[], rebusIndexBoard: Uint8Array | null, rebusTable: Record<number, string>, gext: Uint8Array | null, cols: number, boardLen: number) {
  const circleMap: Record<string, true> = {};

  // Apply circles from GEXT
  if (gext) {
    const CIRCLE_MASK = 0x80 | 0x40;
    for (let i = 0; i < boardLen; i++) {
      const gextValue = gext[i];
      if ((gextValue & CIRCLE_MASK) !== 0) {
        const r = Math.floor(i / cols);
        const c = i % cols;
        numbered[i].circled = true;
        circleMap[`${r},${c}`] = true;
      }
    }
  }

  // Apply rebus mapping
  if (rebusIndexBoard) {
    for (let i = 0; i < boardLen; i++) {
      const v = rebusIndexBoard[i];
      if (v > 0) {
        const key = v - 1;
        const text = rebusTable[key];
        if (text) {
          numbered[i].rebus = text;
        }
      }
    }
  }

  return circleMap;
}

function buildClueMap(numbered: Cell[], rows: number, cols: number, clueStrings: string[]) {
  const across: Record<number, string> = {};
  const down: Record<number, string> = {};
  const startsAcross: Array<{ num: number; r: number; c: number }> = [];
  const startsDown: Array<{ num: number; r: number; c: number }> = [];

  const isBlock = (r: number, c: number) => r < 0 || c < 0 || r >= rows || c >= cols
    ? true
    : numbered[r * cols + c].block;

  // Find clue starts
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const cell = numbered[i];
      if (cell.block || !cell.num) continue;

      const startsA = (c === 0 || isBlock(r, c - 1)) && c + 1 < cols && !isBlock(r, c + 1);
      const startsD = (r === 0 || isBlock(r - 1, c)) && r + 1 < rows && !isBlock(r + 1, c);

      if (startsA) startsAcross.push({ num: cell.num!, r, c });
      if (startsD) startsDown.push({ num: cell.num!, r, c });
    }
  }

  // Sort and assign clues
  startsAcross.sort((a, b) => a.num - b.num);
  startsDown.sort((a, b) => a.num - b.num);

  // Assign clues in numerical order: when same number, across comes before down
  let ci = 0;
  const allNumbers = new Set([...startsAcross.map(s => s.num), ...startsDown.map(s => s.num)]);
  const sortedNumbers = Array.from(allNumbers).sort((a, b) => a - b);

  for (const num of sortedNumbers) {
    // Check if this number has an across clue
    const acrossStart = startsAcross.find(s => s.num === num);
    if (acrossStart && ci < clueStrings.length) {
      across[num] = clueStrings[ci++];
    }

    // Check if this number has a down clue
    const downStart = startsDown.find(s => s.num === num);
    if (downStart && ci < clueStrings.length) {
      down[num] = clueStrings[ci++];
    }
  }

  return { across, down };
}

function parsePuz(buf: ArrayBuffer): Puzzle {
  const bytes = new Uint8Array(buf);
  const dv = new DataView(buf);
  const decLatin1 = new TextDecoder("latin1");

  // Helper for checking extra sections
  const looksLikeExtraAt = (off: number) => {
    if (off + 8 > bytes.length) return false;
    for (let i = 0; i < 4; i++) {
      const b = bytes[off + i];
      if (b < 0x41 || b > 0x5A) return false;
    }
    const len = dv.getUint16(off + 4, true);
    const end = off + 8 + len;
    return end <= bytes.length;
  };

  // Validate header and get dimensions
  const { cols, rows, nClues } = validatePuzHeader(bytes, dv, decLatin1);
  const boardLen = rows * cols;

  // Read solution board
  let off = 0x34;
  const solStr = decLatin1.decode(bytes.subarray(off, off + boardLen));
  off += boardLen * 2; // skip solution and state boards

  // Read strings
  const { title, author, copyright, clueStrings, offset: newOffset, readCString } = readPuzStrings(bytes, decLatin1, off, nClues);
  off = newOffset;

  // Handle notes
  let notes = "";
  if (bytes[off] === 0x00) {
    off += 1;
  } else if (!looksLikeExtraAt(off)) {
    notes = readCString();
  }

  // Build initial grid
  const grid: Cell[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ch = solStr[r * cols + c];
      const block = ch === ".";
      grid.push({ r, c, block, sol: block ? undefined : ch });
    }
  }

  const numbered = numberGrid(grid, rows, cols);

  // Parse extra sections
  const { rebusIndexBoard, rebusTable, gext } = parseExtraSections(bytes, dv, decLatin1, off, boardLen);

  // Apply circles and rebus
  const circleMap = applyCirclesAndRebus(numbered, rebusIndexBoard, rebusTable, gext, cols, boardLen);

  // Build clue maps
  const { across, down } = buildClueMap(numbered, rows, cols, clueStrings);

  return {
    title,
    author,
    copyright,
    rows,
    cols,
    grid: numbered,
    clues: { across, down },
    notes: notes || undefined,
    rebuses: Object.keys(rebusTable).length ? rebusTable : undefined,
    circles: Object.keys(circleMap).length ? circleMap : undefined,
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Self-tests (run in dev only). These are quick sanity checks and do not affect runtime.
try {
  const mode = import.meta.env?.MODE || "development";
  if (typeof window !== "undefined" && mode !== "production") {
    console.groupCollapsed("[crossword] self-tests");
    console.assert(isSameCell({ r: 1, c: 2 }, { r: 1, c: 2 }) === true, "isSameCell equal");
    console.assert(isSameCell({ r: 1, c: 2 }, { r: 2, c: 1 }) === false, "isSameCell different");

    // Tiny numbering test on a 2x2 grid with one block
    const cells: Cell[] = [
      { r: 0, c: 0, block: false, sol: "A" },
      { r: 0, c: 1, block: true },
      { r: 1, c: 0, block: false, sol: "B" },
      { r: 1, c: 1, block: false, sol: "C" },
    ];
    const numbered = numberGrid(cells, 2, 2);
    console.assert(numbered[idx(0, 0, 2)].num === 1, "numbering (0,0)=1");
    console.assert(numbered[idx(1, 0, 2)].num === 2, "numbering (1,0)=2");

    const dummy: Puzzle = { title: "t", author: "a", rows: 2, cols: 2, grid: numbered, clues: { across: {}, down: {} } };
    const startsA = startsForDir(dummy, "across");
    console.assert(startsA.length >= 2, "across starts >= 2");
    console.groupEnd();
  }
} catch (error) {

  console.warn("[crossword] self-tests could not run:", error);
}
