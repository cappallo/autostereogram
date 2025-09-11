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
import { cn } from "@/lib/utils";
import { getLetterStyles, getCellNumberStyles, getGridLineStyles } from "./lib/crosswordStyles";
import EmojiPickerReact, { EmojiStyle, SkinTones, Theme } from 'emoji-picker-react';

// Helper function to render basic Markdown formatting (bold and italics) in clue text
function renderClueText(text: string): React.ReactNode {
  if (!text) return text;

  // Split text by markdown patterns while preserving the delimiters
  // Use stricter patterns to match proper markdown formatting
  const parts = text.split(/(\*\*[^*\s][^*]*?[^*\s]\*\*|\b\*[^*\s][^*]*?[^*\s]\*\b|\b_[^_\s][^_]*?[^_\s]_\b)/g);

  return parts.map((part, index) => {
    // Bold: **text** (must have non-space content)
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const content = part.slice(2, -2);
      if (content.trim() && !content.startsWith(' ') && !content.endsWith(' ')) {
        return <strong key={index}>{content}</strong>;
      }
    }
    // Italics: *text* (must have non-space content and not be part of a word)
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2 && !part.startsWith('**')) {
      const content = part.slice(1, -1);
      if (content.trim() && !content.startsWith(' ') && !content.endsWith(' ')) {
        return <em key={index}>{content}</em>;
      }
    }
    // Italics: _text_ (must have non-space content and not be part of a word)
    if (part.startsWith('_') && part.endsWith('_') && part.length > 2) {
      const content = part.slice(1, -1);
      if (content.trim() && !content.startsWith(' ') && !content.endsWith(' ')) {
        return <em key={index}>{content}</em>;
      }
    }
    // Regular text
    return part;
  });
}

// Helper function to check if a clue starts with an unpaired asterisk
function hasUnpairedLeadingAsterisk(text: string): boolean {
  if (!text.startsWith('*')) return false;

  // Check if it's part of a markdown pattern
  if (text.startsWith('**')) return false; // Bold markdown

  // Find the next asterisk after the first one
  const nextAsterisk = text.indexOf('*', 1);
  if (nextAsterisk === -1) return true; // No closing asterisk found

  // Check if there's any non-whitespace content between the asterisks
  const contentBetween = text.slice(1, nextAsterisk).trim();
  if (contentBetween === '') return true; // Empty content means unpaired

  // If there's content and it forms a valid italic pattern, it's paired
  return false;
}

// Helper function to get cells that should have star overlays
function getStarredCells(puzzle: Puzzle): Set<string> {
  const starredCells = new Set<string>();

  // Check across clues
  Object.entries(puzzle.clues.across).forEach(([numStr, text]) => {
    if (hasUnpairedLeadingAsterisk(text)) {
      const num = parseInt(numStr);
      const cell = puzzle.grid.find(c => c.num === num);
      if (cell) {
        starredCells.add(`${cell.r},${cell.c}`);
      }
    }
  });

  // Check down clues
  Object.entries(puzzle.clues.down).forEach(([numStr, text]) => {
    if (hasUnpairedLeadingAsterisk(text)) {
      const num = parseInt(numStr);
      const cell = puzzle.grid.find(c => c.num === num);
      if (cell) {
        starredCells.add(`${cell.r},${cell.c}`);
      }
    }
  });

  return starredCells;
}

// Haptic feedback utility
const triggerHapticFeedback = (type: 'light' | 'medium' | 'heavy' = 'light') => {
  if ('vibrate' in navigator) {
    const duration = type === 'light' ? 1 : type === 'medium' ? 2 : 5;
    navigator.vibrate(duration);
  }
};

// shadcn/ui (swap to plain HTML if not available in your stack)
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Switch } from "@/components/ui/switch";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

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
import { Users, MessageSquare, Upload, ChevronLeft, ChevronRight, Menu, RotateCcw, Home, Info, Search, BarChart3, Trash2, Settings, Pencil } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { useTheme } from './lib/use-theme';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface ImportMeta {
  env?: {
    VITE_WS_URL?: string;
    VITE_API_BASE_URL?: string;
  };
}

const WS_URL: string = (import.meta as ImportMeta).env?.VITE_WS_URL || `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/ws`;
const API_BASE_URL: string = (import.meta as ImportMeta).env?.VITE_API_BASE_URL || `${window.location.protocol}//${window.location.host}`;

type Dir = "across" | "down";

type InkType = "normal" | "locked" | "pencil";

type Cell = { r: number; c: number; block: boolean; sol?: string; num?: number; circled?: boolean; rebus?: string };

// Emoji state management
type ActiveEmoji = {
  id: string;
  emoji: string;
  r: number;
  c: number;
  from: string;
};

type PuzzleProgressData = {
  currentUserSolved: boolean;
  currentUserProgress: number | null;
  currentUserTime: number | null;
  currentUserCollaborated: boolean;
  otherUsersSolved: boolean;
  otherUsersPartial: boolean;
};

type Puzzle = {
  title: string;
  author: string;
  copyright?: string;
  rows: number;
  cols: number;
  grid: Cell[];
  clues: { across: Record<number, string>; down: Record<number, string> };
  notes?: string;
  source?: string;
  publishDate?: string;
  rebuses?: Record<number, string>; // Map of rebus key to rebus string
  circles?: Record<string, true>; // Set of cell indices that are circled
};

type PresenceUser = { id: string; name: string; color: string; ts: number; cursor?: { r: number; c: number; dir: Dir } };

// type WireState = { letters: Record<string, string>; puzzleKey: string; check?: boolean };

type ChatWire = { id?: string; opId?: string; from: string; name?: string; text: string; at: number };

type WSIncoming =
  | { type: "presence_state"; users: PresenceUser[] }
  | { type: "cursor"; from: string; r: number; c: number; dir: Dir }
  | ({ type: "chat" } & ChatWire)
  | { type: "clear_chat"; from: string; at: number }
  | { type: "snapshot"; puzzle: Puzzle; letters: Record<string, string>; rebusEntries?: Record<string, string>; cellOwners?: Record<string, string>; cellInks?: Record<string, InkType>; epoch: string; seq: number; chats?: ChatWire[]; source?: string; publishDate?: string, author?: string, copyright?: string, title?: string, notes?: string; timerSeconds?: number; timerIsRunning?: boolean }
  | { type: "epoch"; puzzle: Puzzle; letters: Record<string, string>; rebusEntries?: Record<string, string>; cellOwners?: Record<string, string>; cellInks?: Record<string, InkType>; epoch: string; seq: number; chats?: ChatWire[]; source?: string; publishDate?: string, author?: string, copyright?: string, title?: string, notes?: string; timerSeconds?: number; timerIsRunning?: boolean }
  | { type: "commit"; seq: number; op: { type: "set_cell"; r: number; c: number; val: string; userId?: string; ink?: InkType } }
  | { type: "puzzle"; puzzle: Puzzle }
  | { type: "user_update"; user: PresenceUser }
  | { type: "timer_sync"; action: "start" | "pause" | "reset"; from: string; seconds?: number; isRunning?: boolean }
  | { type: "timer_update"; seconds?: number; isRunning?: boolean; from: string }
  | { type: "emoji"; from: string; emoji: string; r: number; c: number; at: number };

// ──────────────────────────────────────────────────────────────────────────
// Utils: numbering, indexing, clues, colors

function idx(r: number, c: number, cols: number) { return r * cols + c; }

function numberGrid(grid: Cell[], rows: number, cols: number): Cell[] {
  let count = 0; const g = grid.map((cell) => ({ ...cell }));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = idx(r, c, cols), cell = g[i]; if (cell.block) continue;
    const startsAcross = c === 0 || g[idx(r, c - 1, cols)].block;
    const startsDown = r === 0 || g[idx(r - 1, c, cols)].block;
    if (startsAcross || startsDown) { count += 1; g[i].num = count; }
  }
  return g;
}

function randomColor(seed: string) {
  // Define default colors in order: teal, orange, purple, blue, green, indigo
  const defaultColors = [
    '#2563eb', // blue-600
    '#ea580c', // orange-600  
    '#0d9488', // teal-600
    '#9333ea', // purple-600
    '#16a34a', // green-600
    '#4f46e5', // indigo-600
  ];

  // Create a simple hash from the seed
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }

  // Use modulo to select from default colors first
  const colorIndex = hash % defaultColors.length;
  return defaultColors[colorIndex];
}

// Free puzzle sources from xword-dl
const PUZZLE_SOURCES = [
  { value: "atl", label: "Atlantic" },
  { value: "club", label: "Crossword Club" },
  { value: "lat", label: "Los Angeles Times" },
  { value: "latm", label: "Los Angeles Times Mini" },
  { value: "nd", label: "Newsday" },
  { value: "nyt", label: "New York Times" },
  { value: "nytm", label: "New York Times Mini" },
  { value: "pop", label: "Daily Pop" },
  { value: "pzm", label: "Puzzmo" },
  { value: "sdp", label: "Simply Daily Puzzles" },
  { value: "sdpc", label: "Simply Daily Puzzles Cryptic" },
  { value: "sdpq", label: "Simply Daily Puzzles Quick" },
  { value: "tny", label: "The New Yorker" },
  { value: "uni", label: "Universal Crossword" },
  { value: "usa", label: "USA Today" },
];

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

async function loadUserDisplayName(userId: string): Promise<string | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/user?user_id=${encodeURIComponent(userId)}`);
    if (response.ok) {
      const data = await response.json();
      return data.display_name || null;
    }
    return null;
  } catch (e) {
    console.error('Failed to load user display name:', e);
    return null;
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

function formatSolveTime(seconds: number): string {
  if (seconds < 60) {
    return `0:${seconds.toString().padStart(2, '0')}`;
  } else if (seconds < 3600) {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
  } else {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainingSeconds = seconds % 60;
    return `${hours}:${minutes.toString().padStart(2, '0')}:${remainingSeconds.toString().padStart(2, '0')}`;
  }
}

function CooperationIcon({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="currentColor">
      <path d="M7 14s-1 0-1-1 1-4 5-4 5 3 5 4-1 1-1 1H7Zm4-6a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
      <path d="M5.216 14A2.238 2.238 0 0 1 5 13c0-1.355.68-2.75 1.936-3.72A6.325 6.325 0 0 0 5 9c-4 0-5 3-5 4s1 1 1 1h4.216Z" />
      <path d="M4.5 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
    </svg>
  );
}

function ProgressWheel({ percentage, className = "" }: { percentage: number; className?: string }) {
  const radius = 8;
  const angle = (percentage / 100) * 360;

  // Calculate the end point of the arc for the filled portion
  const endAngle = (angle - 90) * (Math.PI / 180); // -90 to start from top
  const largeArcFlag = angle > 180 ? 1 : 0;
  const endX = 10 + radius * Math.cos(endAngle);
  const endY = 10 + radius * Math.sin(endAngle);

  return (
    <svg className={className} width="20" height="20" viewBox="0 0 20 20">
      {/* Background circle */}
      <circle
        cx="10"
        cy="10"
        r={radius}
        fill="#6b7280"
        opacity="0.3"
      />
      {/* Progress filled disc */}
      {percentage > 0 && (
        <path
          d={`M 10 10 L 10 ${10 - radius} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${endX} ${endY} Z`}
          fill="#6b7280"
        />
      )}
    </svg>
  );
}

const ROOM_NAMES = ["lakeside", "atrium", "alcove", "parlor", "nook", "hearth", "vault", "turret", "grove", "glade", "cove", "ridge", "hollow", "ember", "frost", "mist", "dawn", "dusk", "sage", "amber", "ivory", "onyx", "jade", "coral", "azure", "crimson", "violet"];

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

/**
 * Returns all clue starting positions in stable reading order for consistent navigation.
 * 
 * This function provides a deterministic ordering of all clues in the puzzle, which is
 * essential for dirty mode navigation to maintain predictable and stable clue traversal.
 * The ordering follows crossword convention: clues are sorted by number, with across
 * clues appearing before down clues when they share the same number.
 * 
 * @param puzzle - The crossword puzzle containing grid structure and clue information
 * 
 * @returns Array of clue start positions with metadata, sorted in reading order
 *   Each element contains:
 *   - num: The clue number (from puzzle grid numbering)
 *   - r: Row coordinate of the clue's starting cell
 *   - c: Column coordinate of the clue's starting cell  
 *   - dir: Direction of the clue ('across' or 'down')
 * 
 * @behavior
 * - Uses startsForDir to get all across and down clue starting positions
 * - Sorts each direction's clues by number in ascending order
 * - Merges the two sorted lists using stable merge algorithm
 * - When clue numbers match, across clues are placed before down clues
 * - Maintains consistent ordering across multiple calls with same puzzle
 * 
 * @usage
 * - Critical for dirty mode navigation state management
 * - Used by jumpNextClue for forward/backward navigation logic
 * - Provides foundation for visited clue tracking and back stack operations
 * - Ensures reproducible navigation behavior across sessions
 * 
 * @example
 * ```typescript
 * const clues = allClueStartsReadingOrder(puzzle);
 * // Result: [{num: 1, r: 0, c: 0, dir: 'across'}, {num: 1, r: 0, c: 0, dir: 'down'}, ...]
 * 
 * // Find specific clue in reading order
 * const clue5Across = clues.find(c => c.num === 5 && c.dir === 'across');
 * ```
 */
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
/**
 * Generates a unique identifier string for a crossword clue.
 * 
 * This function creates a standardized ID format used throughout the application
 * for tracking clues in dirty mode navigation, back stack management, and other
 * clue-related operations.
 * 
 * @param num - The clue number (e.g., 1, 5, 23)
 * @param dir - The clue direction ('across' or 'down')
 * @returns A string in the format "number-direction" (e.g., "5-across", "23-down")
 * 
 * @example
 * ```typescript
 * const acrossClueId = clueId(5, 'across');  // Returns "5-across"
 * const downClueId = clueId(23, 'down');     // Returns "23-down"
 * 
 * // Used in dirty mode navigation
 * const clueKey = clueId(clue.num, clue.dir);
 * dirtyClues.add(clueKey);
 * ```
 */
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

const DEBUG_PREFIX = '[DEBUG]';
const ROOM_STORAGE_KEY = 'bossword-room';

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
      }, 8000);
      return () => clearTimeout(timer);
    }
  }, [showRoomTooltip]);

  // Show tooltip when room changes to something different from localStorage
  useEffect(() => {
    const savedRoom = localStorage.getItem(ROOM_STORAGE_KEY);
    if (savedRoom !== null && room !== savedRoom) {
      setShowRoomTooltip(true);
    }
  }, [room]);

  // Update URL and localStorage when room changes
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("room", room);
    history.replaceState(null, "", url.toString());
    localStorage.setItem(ROOM_STORAGE_KEY, room);
  }, [room]);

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

    // Update roomRef synchronously to prevent race condition with WebSocket messages
    roomRef.current = room;
    console.log(`[DEBUG] Updated roomRef to: ${room}`);

    // Letters are now managed through server state only
    console.log(`[DEBUG] Letters will be loaded from server for room ${room}`);

    // Don't reset letters - let the server snapshot provide the correct state
    setChat([]);
    setRoster([]);
    setPersistentCursors({});
    setIsLoading(true);
    console.log(`[DEBUG] Set isLoading=true for room change to: ${room}`);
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
  const color = useMemo(() => randomColor(selfId), [selfId]);

  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [rebusEntries, setRebusEntries] = useState<Record<string, string>>({});
  const [letters, setLetters] = useState<Record<string, string>>({});
  const [cellInks, setCellInks] = useState<Record<string, InkType>>({});
  const [currentInkMode, setCurrentInkMode] = useState<InkType>("normal");
  const [shouldMoveToFirstAcross, setShouldMoveToFirstAcross] = useState(false);
  const [rebusPopupOpen, setRebusPopupOpen] = useState(false);
  const [rebusInputValue, setRebusInputValue] = useState("");
  const [sel, setSel] = useState({ r: 0, c: 0 });
  const [dir, setDir] = useState<Dir>("across");
  const [roster, setRoster] = useState<PresenceUser[]>([]);
  // Store cursor positions in memory only (no persistence)
  const [persistentCursors, setPersistentCursors] = useState<Record<string, { r: number; c: number; dir: Dir; ts: number }>>({});
  const [checkLive, setCheckLive] = useState<boolean>(false);
  const [chat, setChat] = useState<{ from: string; name: string; text: string; at: number }[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showSettingsDropdown, setShowSettingsDropdown] = useState(false);
  const [showChangeRoomDialog, setShowChangeRoomDialog] = useState(false);
  const [showFetchPuzzleDialog, setShowFetchPuzzleDialog] = useState(false);
  const [showAboutPuzzleDialog, setShowAboutPuzzleDialog] = useState(false);
  const [showStatsDialog, setShowStatsDialog] = useState(false);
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

  // Current puzzle metadata for calendar and dialog defaults
  const [currentPuzzleSource, setCurrentPuzzleSource] = useState<string>('');
  const [currentPuzzleDate, setCurrentPuzzleDate] = useState<string>('');

  // Timer state management (no persistence)
  const [timerStartTime, setTimerStartTime] = useState<number | null>(null);
  const [timerElapsed, setTimerElapsed] = useState(0);
  const [timerIsRunning, setTimerIsRunning] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const gridRefDesktop = useRef<HTMLDivElement>(null);
  const gridRefMobile = useRef<HTMLDivElement>(null);
  const chatScrollRefDesktop = useRef<HTMLDivElement>(null);
  const chatScrollRefMobile = useRef<HTMLDivElement>(null);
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
        const savedName = await loadUserDisplayName(selfId);
        if (savedName && savedName.trim()) {
          setName(savedName.trim());
          setTempName(savedName.trim());
          setNameBook(prev => ({ ...prev, [selfId]: savedName.trim() }));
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

    // Reset dirty clues when receiving snapshot/epoch from server
    dirtyCluesRef.current = [];
    dirtyResumeRef.current = null;
    visitedRef.current = [];

    // Reset modification history on puzzle/room change
    modificationHistory.current = [];

    // Update current puzzle metadata
    const snapshotSource = msg.source || sanitizedPuzzle.source || '';
    const snapshotDate = msg.publishDate || sanitizedPuzzle.publishDate || '';
    setCurrentPuzzleSource(snapshotSource);
    setCurrentPuzzleDate(snapshotDate);
    console.log(`${DEBUG_PREFIX} Set currentPuzzleSource to:`, snapshotSource);
    console.log(`${DEBUG_PREFIX} Set currentPuzzleDate to:`, snapshotDate);

    // Refresh calendar if we have valid metadata
    const finalSource = msg.source || sanitizedPuzzle.source;
    const finalDate = msg.publishDate || sanitizedPuzzle.publishDate;
    if (finalSource && finalDate) {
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
  }, [letters, selfId]);

  const handleCommit = useCallback((msg: WSIncoming & { type: 'commit' }, ws: WebSocket) => {
    // Ordered reconciliation
    if ((seqRef.current ?? 0) + 1 !== msg.seq) {
      ws.send(JSON.stringify({ type: 'state' }));
      return;
    }
    seqRef.current = msg.seq;

    if (msg.op.type === 'set_cell') {
      console.log(`${DEBUG_PREFIX} Processing commit for cell (${msg.op.r},${msg.op.c}) = '${msg.op.val}' ink='${msg.op.ink}' in room ${room}`);

      setLetters(prev => {
        console.log(`${DEBUG_PREFIX} Previous letters state:`, prev);
        const next = { ...prev, [`${msg.op.r},${msg.op.c}`]: msg.op.val };
        console.log(`${DEBUG_PREFIX} New letters state:`, next);
        return next;
      });

      // Track owner from authoritative commit
      setCellOwners(prev => {
        const k = `${msg.op.r},${msg.op.c}`;
        const next = { ...prev };
        if (msg.op.val && msg.op.val.trim()) next[k] = msg.op.userId || '';
        else delete next[k];
        return next;
      });

      // Track ink from authoritative commit
      setCellInks(prev => {
        const k = `${msg.op.r},${msg.op.c}`;
        const next = { ...prev };
        if (msg.op.val && msg.op.val.trim() && msg.op.ink) next[k] = msg.op.ink;
        else delete next[k];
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
      if (i === -1) return [...prev, { ...user, name: serverName }].sort((a, b) => a.name.localeCompare(b.name));
      const copy = prev.slice();
      copy[i] = { ...copy[i], name: serverName, color: user.color, ts: user.ts };
      return copy.sort((a, b) => a.name.localeCompare(b.name));
    });
  }, []);

  const handleCursor = useCallback((msg: WSIncoming & { type: 'cursor' }) => {
    const cursorData = { r: msg.r, c: msg.c, dir: msg.dir, ts: Date.now() };
    setRoster(prev => prev.map(u => u.id === msg.from ? { ...u, cursor: { r: msg.r, c: msg.c, dir: msg.dir } } : u));
    setPersistentCursors(prev => ({ ...prev, [msg.from]: cursorData }));
  }, []);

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
    dirtyCluesRef.current = [];
    dirtyResumeRef.current = null;
    visitedRef.current = [];

    setShowAboutPuzzleDialog(true);
    setCurrentPuzzleSource(np.source || '');
    setCurrentPuzzleDate(np.publishDate || '');

    if (np.source && np.publishDate) {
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
  }, [monthForCalendar, refreshPuzzleProgress]);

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

      // Route messages to appropriate handlers
      switch (msg.type) {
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
      }
    } catch {
      // Ignore WebSocket connection errors
    }
  }, [handleSnapshotOrEpoch, handleCommit, handlePresenceState, handleUserUpdate, handleCursor, handleChat, handleTimerSync, handleTimerUpdate, handleEmoji, handlePuzzle]);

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
        setWsConnected(false);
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

  /**
   * Checks if a clue contains any empty or blank cells.
   * 
   * This function determines whether a crossword clue (word) has any unfilled cells,
   * which is essential for dirty mode navigation to identify incomplete clues that
   * need attention during solving.
   * 
   * @param puzzle - The crossword puzzle containing the grid structure
   * @param letters - Current state of filled letters, keyed by "r,c" coordinates
   * @param r - Row coordinate of the clue's starting position
   * @param c - Column coordinate of the clue's starting position
   * @param dir - Direction of the clue ('across' or 'down')
   * 
   * @returns true if the clue has at least one empty cell, false if completely filled
   * 
   * @behavior
   * - Uses cellsForWord to get all cells belonging to the clue
   * - Considers a cell empty if: no entry exists in letters OR entry is empty/whitespace
   * - Returns true on first empty cell found (short-circuit evaluation)
   * - Used extensively in dirty mode navigation for clue completion tracking
   * 
   * @example
   * ```typescript
   * // Check if 1-Across has empty cells
   * const isEmpty = hasEmptyCellInClue(puzzle, letters, 0, 0, 'across');
   * if (isEmpty) {
   *   // Clue needs more letters
   * }
   * ```
   */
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

  const send = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current; if (!ws || ws.readyState !== WebSocket.OPEN) return;
    payload.room = room; ws.send(JSON.stringify(payload));
  }, [room]);

  // Timer utility functions - now send timer_sync messages to server
  const startTimer = useCallback(() => {
    // Send timer sync to server - server will handle the state and broadcast back
    send({
      type: "timer_sync",
      action: "start"
    });
  }, [send]);

  const pauseTimer = useCallback(() => {
    // Send timer sync to server - server will handle the state and broadcast back
    send({
      type: "timer_sync",
      action: "pause"
    });
  }, [send]);

  // const resetTimer = useCallback(() => {
  //   // Send timer sync to server - server will handle the state and broadcast back
  //   send({ 
  //     type: "timer_sync", 
  //     action: "reset"
  //   });
  // }, [send]);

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
    console.log("move", r, c, effectiveDir);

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
        if (visitedRef.current.length > 0 && nextClueId !== visitedRef.current[visitedRef.current.length - 1]) {
          visitedRef.current.push(nextClueId);
        }
        // }
      } else if (nextClueId && visitedRef.current.length === 0) {
        // first clue in trip
        visitedRef.current = [nextClueId];
      } else {
        visitedRef.current = [];
      }
    }

    // Reset ink mode to pen when changing clues
    if (temporaryPencil && prevClueId && nextClueId && prevClueId !== nextClueId) { setCurrentInkMode('normal'); }
    setSel({ r, c });
    if (effectiveDir && effectiveDir !== dir) setDir(effectiveDir);
    send({ type: "cursor", from: selfId, r, c, dir: d });
    setPersistentCursors((prev) => ({ ...prev, [selfId]: { r, c, dir: d, ts: Date.now() } }));
  }, [dir, selfId, send, setPersistentCursors, puzzle, navMode, sel, temporaryPencil]);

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
    const acrossStarts = startsForDir(puzzle, "across");
    if (acrossStarts.length > 0) {
      const sortedStarts = acrossStarts.sort((a, b) => a.num - b.num);
      const firstAcross = sortedStarts[0];
      move(firstAcross.r, firstAcross.c, "across");
    }
  }, [puzzle, move]);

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
    setDir(newDir);
    if (puzzle && selfId && send) {
      send({ type: "cursor", from: selfId, r: sel.r, c: sel.c, dir: newDir });
      setPersistentCursors((prev) => ({ ...prev, [selfId]: { r: sel.r, c: sel.c, dir: newDir, ts: Date.now() } }));
    }
  }, [dir, puzzle, selfId, send, sel.r, sel.c, setPersistentCursors]);

  const cancelDirtyResume = useCallback(() => { dirtyResumeRef.current = null; }, []);

  /**
   * Navigates to the next or previous clue based on the current navigation mode.
   * 
   * This function handles three different navigation modes:
   * - 'cluster': Regional deterministic cycle through incomplete clues using smartCycle order
   * - 'dirty': Stable navigation prioritizing visited-but-incomplete clues with back stack support
   * - 'classic': NYT-like navigation with empty-cell awareness and direction switching
   * 
   * @param delta - Direction of navigation: 1 for next clue, -1 for previous clue
   * @param lettersSnapshot - Optional snapshot of current letter state (defaults to current letters)
   * 
   * @behavior
   * **Cluster Mode:**
   * - Filters incomplete clues from precomputed smartCycle order
   * - Finds current clue position and cycles through incomplete clues
   * - Maintains deterministic regional navigation patterns
   * 
   * **Dirty Mode:**
   * - Backward navigation: Pops from dirtyBackStack until finding incomplete clue
   * - Forward navigation: Prioritizes visited-but-dirty clues in reading order, then unvisited incomplete clues
   * - Hard wrap: Resets dirty state and navigates to first incomplete clue
   * - Uses allClueStartsReadingOrder for consistent ordering
   * 
   * **Classic Mode:**
   * - Navigates within current direction first, then switches direction when wrapping
   * - Filters out completed clues unless puzzle is fully complete
   * - Prioritizes across direction when clue numbers match
   * - Always moves to first empty cell in target clue
   * 
   * @sideEffects
   * - Updates cursor position via move() function
   * - May change direction via setDir() in classic mode
   * - Updates dirty navigation state (dirtyBackStack, dirtyVisited) in dirty mode
   * - Cancels dirty resume state in non-dirty modes
   */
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
      if (goBackDirty(false)) return true;           // <- walk the trail

      //   // Fallback: if trail is empty, find previous incomplete clue in reading order
      //   const curIdx = base.findIndex(cl => cl.num === curNum && cl.dir === dir);

      //   // Look backwards for an incomplete clue
      //   for (let step = 1; step <= base.length; step++) {
      //     const j = (curIdx - step + base.length) % base.length;
      //     const candidate = base[j];
      //     const id = clueId(candidate.num, candidate.dir);
      //     if (isIncomplete(candidate) && !playerClueIds.has(id)) {
      //       const fb = firstBlankIn(candidate);
      //       move(fb.r, fb.c, candidate.dir);
      //       return true;
      //     }
      //   }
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
  const handleSimpleNavigation = useCallback((delta: 1 | -1, allCellsFilled: boolean, r: number, c: number, playerClueIds: Set<string>) => {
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
    if (!allCellsFilled) {
      allClues = allClues.filter(clue => {
        // Always include the current clue, even if it's completed
        if (clue.num === currentNum && clue.dir === dir) {
          return true;
        }

        const wcells = cellsForWord(puzzle, clue.r, clue.c, clue.dir);
        return wcells.some(cell => {
          const key = `${cell.r},${cell.c}`;
          return !letters[key] || letters[key].trim() === '';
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
      return !letters[key] || letters[key].trim() === '';
    });

    if (firstBlankCell) {
      move(firstBlankCell.r, firstBlankCell.c, nextClue.dir);
    } else {
      move(nextClue.r, nextClue.c, nextClue.dir);
    }
    return true;
  }, [puzzle, dir, navMode, cancelDirtyResume, letters, filterOccupiedCluesWithDir, setDir, move]);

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
    handleSimpleNavigation(delta, allCellsFilled, r, c, playerClueIds);
  }, [puzzle, sel, letters, roster, navMode, getPlayerClueIds, handleClusterNavigation, handleDirtyNavigation, handleClassicNavigation, handleSimpleNavigation]);



  // Broadcast when "check as you type" changes
  // useEffect removed: settings are local-only
  // useEffect(() => { const state: WireState = { letters, check: checkLive, puzzleKey: puzzleKey(puzzle) }; send({ type: "state_full", from: selfId, state }); }, [checkLive]);

  const [showCompletionFeedback, setShowCompletionFeedback] = useState<'correct' | 'incorrect' | null>(null);
  const [lastCompletionCheck, setLastCompletionCheck] = useState<string>('');
  const [hasUserInput, setHasUserInput] = useState(false);
  const [previouslyComplete, setPreviouslyComplete] = useState(false);
  const [cellOwners, setCellOwners] = useState<Record<string, string>>({});
  const [playerContributions, setPlayerContributions] = useState<Array<{ id: string, name: string, count: number, pct: number }>>([]);
  // State to store offline user display names
  const [offlineUserNames, setOfflineUserNames] = useState<Record<string, string>>({});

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
        // Track users whose names we don't have
        if (!nameBook[ownerId] && ownerId !== selfId && !offlineUserNames[ownerId]) {
          missingUserIds.add(ownerId);
        }
      }
    }

    // Fetch missing user names
    if (missingUserIds.size > 0) {
      Promise.all(
        Array.from(missingUserIds).map(async (userId) => {
          try {
            const displayName = await loadUserDisplayName(userId);
            if (displayName) {
              setOfflineUserNames(prev => ({ ...prev, [userId]: displayName }));
            }
          } catch (error) {
            console.error(`Failed to load display name for user ${userId}:`, error);
          }
        })
      );
    }

    // Convert to array with names and percentages
    const result = Array.from(contributions.entries()).map(([id, count]) => {
      // Use nameBook first, then offlineUserNames, then fallbacks
      const displayName = nameBook[id] || offlineUserNames[id] || (id === selfId ? name : id.slice(0, 8));
      const user = roster.find(u => u.id === id);
      return {
        id,
        name: displayName,
        color: user?.color || randomColor(id),
        count,
        percentage: totalFilledCells > 0 ? (count / totalFilledCells) * 100 : 0
      };
    });

    // Sort by player ID lexicographically for stable ordering
    return result.sort((a, b) => a.id.localeCompare(b.id));
  }, [puzzle, letters, cellOwners, nameBook, offlineUserNames, selfId, name, roster]);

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

  // Determine if color by player should actually be applied
  const shouldColorByPlayer = useMemo(() => {
    if (!colorByPlayer) return false;

    // Check if there are multiple players in the room
    const multiplePlayersInRoom = roster.length > 1;

    // Check if there are cells owned by players other than the current user
    const hasOtherPlayerCells = Object.values(cellOwners).some(ownerId => ownerId && ownerId !== selfId);

    return multiplePlayersInRoom || hasOtherPlayerCells;
  }, [colorByPlayer, roster.length, cellOwners, selfId]);

  // Persist navMode to localStorage
  useEffect(() => {
    localStorage.setItem('bossword-nav-mode', navMode);
  }, [navMode]);

  // Persist colorByPlayer to localStorage
  useEffect(() => {
    localStorage.setItem('bossword-color-by-player', colorByPlayer.toString());
  }, [colorByPlayer]);

  // Persist temporaryPencil to localStorage
  useEffect(() => {
    localStorage.setItem('bossword-temporary-pencil', temporaryPencil.toString());
  }, [temporaryPencil]);

  useEffect(() => {
    localStorage.setItem('bossword-sound-enabled', soundEnabled.toString());
  }, [soundEnabled]);

  const solvedPct = useMemo(() => {
    const total = puzzle?.grid.filter((c) => !c.block).length; let filled = 0, correct = 0;
    for (const cell of puzzle?.grid || []) { if (cell.block) continue; const k = keyOf(cell.r, cell.c); const l = letters[k]; if (l && l !== " ") filled++; if (l && cell.sol && l === cell.sol) correct++; }
    return { filled, total, correct };
  }, [puzzle, letters]);

  // Track mistake count changes for banner animation
  const [prevMistakeCount, setPrevMistakeCount] = useState<number | null>(null);
  const [bannerAnimationKey, setBannerAnimationKey] = useState(0);

  useEffect(() => {
    const currentMistakeCount = solvedPct.filled - solvedPct.correct;
    const shouldShowBanner = solvedPct.filled === solvedPct.total && solvedPct.total > 0 && solvedPct.correct !== solvedPct.total;

    if (shouldShowBanner) {
      if (prevMistakeCount !== null && currentMistakeCount !== prevMistakeCount) {
        // Mistake count changed, trigger animation by updating key
        setBannerAnimationKey(prev => prev + 1);
      }
      setPrevMistakeCount(currentMistakeCount);
    } else {
      setPrevMistakeCount(null);
    }
  }, [solvedPct.filled, solvedPct.correct, solvedPct.total, prevMistakeCount]);

  const onCellInput = useCallback((r: number, c: number, raw: string) => {
    // Don't allow input until we're synced with server epoch
    if (epochRef.current === null) {
      console.log(`${DEBUG_PREFIX} Ignoring input - not synced with server epoch yet`);
      return;
    }
    if (!puzzle) return;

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

    // Optimistic owner (server will confirm via commit)
    if (val && val.trim() !== '') {
      setCellOwners(prev => ({ ...prev, [`${r},${c}`]: selfId }));
      // Optimistic ink update (server will confirm via commit)
      setCellInks(prev => ({ ...prev, [`${r},${c}`]: currentInkMode }));
    } else {
      // Remove ownership when cell is cleared
      setCellOwners(prev => {
        const next = { ...prev };
        delete next[`${r},${c}`];
        return next;
      });
      // Remove ink when cell is cleared
      setCellInks(prev => {
        const next = { ...prev };
        delete next[`${r},${c}`];
        return next;
      });
    }
    // opId ensures idempotency if we retry
    const opId = nanoid();
    wsRef.current?.send(JSON.stringify({
      type: 'op:set_cell',
      opId,
      epoch: epochRef.current, // required; server will snapshot if stale
      r, c, val,
      ink: currentInkMode, // Include current ink type
    }));

    // Check if this correction should trigger a star emoji
    // Only if puzzle was already filled and this cell was incorrect but is now correct
    if (val && val.trim() !== '') {
      const { filled, total } = solvedPct;
      const wasPuzzleFilled = filled === total && total > 0;

      if (wasPuzzleFilled) {
        const cell = puzzle.grid.find(cell => cell.r === r && cell.c === c);
        const wasIncorrect = currentVal && currentVal !== cell?.sol;
        const isNowCorrect = val === cell?.sol;

        if (wasIncorrect && isNowCorrect) {
          // Send star emoji for this corrected cell
          wsRef.current?.send(JSON.stringify({
            type: 'emoji',
            emoji: '⭐',
            r,
            c,
            at: Date.now()
          }));
        }
      }
    }
  }, [selfId, startTimer, solvedPct, hasUserInput, currentInkMode, currentPuzzleDate, currentPuzzleSource, dir, get, letters, puzzle, room, timerIsRunning]);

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

  const handleBackspaceInput = useCallback((r: number, c: number) => {
    const currentLetter = get(r, c);

    triggerHapticFeedback('medium');
    if (currentLetter && currentLetter.trim() !== '') {
      // If there's a letter in current cell, delete it and don't move cursor
      onCellInput(r, c, "");
    } else {
      handleBackspaceNavigation(r, c);
    }
  }, [get, onCellInput, handleBackspaceNavigation]);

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

    for (const cell of puzzle.grid) {
      if (cell.block) continue;
      const k = `${cell.r},${cell.c}`;
      const has = letters[k] && letters[k].trim() !== '';
      if (!has) continue;
      const uid = cellOwners[k];
      if (uid) contributions.set(uid, (contributions.get(uid) || 0) + 1);
      else unattributed += 1;
    }

    const { correct } = solvedPct;
    const denom = Math.max(1, correct);
    const contributionsList = Array.from(contributions.entries()).map(([userId, count]) => {
      const user = roster.find(u => u.id === userId);
      const userName = user ? user.name : (userId === selfId ? name : userId);
      const pct = Math.round((count / denom) * 100);
      return { id: userId, name: userName, count, pct };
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
  }, [puzzle, letters, cellOwners, solvedPct, roster, selfId, name]);

  const logPuzzleSolve = useCallback((source: string, date: string) => {
    try {
      const epoch = epochRef.current ? String(epochRef.current) : '';
      if (epoch && solveLoggedRef.current !== epoch) {
        const solveId = `${epoch}-${source}-${date}`.replace(/[^a-zA-Z0-9-]/g, '-');
        const participants = roster.map(user => ({
          id: user.id,
          name: user.name
        }));

        const currentUserInRoster = participants.find(p => p.id === selfId);
        if (!currentUserInRoster) {
          participants.push({ id: selfId, name });
        }

        wsRef.current?.send(JSON.stringify({
          type: 'solved',
          solveId,
          epoch,
          source,
          date,
          seconds: timerElapsed,
          name,
          participants
        }));

        // Refresh puzzle progress data to reflect the solve
        const puzzleMonth = date.slice(0, 7);
        refreshPuzzleProgress(source, puzzleMonth);
        solveLoggedRef.current = epoch;
      }
    } catch (err) {
      console.error('Failed to log solve:', err);
    }
  }, [roster, selfId, name, timerElapsed, refreshPuzzleProgress]);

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

  const handleCorrectCompletion = useCallback(() => {
    if (hasUserInput) {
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
  }, [hasUserInput, calculatePlayerContributions, pauseTimer, currentPuzzleSource, currentPuzzleDate, puzzle, logPuzzleSolve, playCompletionFanfare]);

  // Check for grid completion and show feedback
  useEffect(() => {
    if (!puzzle) return;
    const currentLettersStr = JSON.stringify(letters);
    if (currentLettersStr === lastCompletionCheck) return;

    const { filled, total, correct } = solvedPct;
    const isCurrentlyComplete = filled === total && total > 0;

    if (isCurrentlyComplete) {
      if (correct === total) {
        handleCorrectCompletion();
      } else {
        if (!previouslyComplete) {
          setShowCompletionFeedback('incorrect');
          setTimeout(() => setShowCompletionFeedback(null), 2000);
        }
      }
      setPreviouslyComplete(true);
    } else {
      setShowCompletionFeedback(null);
      setPreviouslyComplete(false);
    }

    setLastCompletionCheck(currentLettersStr);
  }, [solvedPct, letters, lastCompletionCheck, puzzle, previouslyComplete, handleCorrectCompletion]);

  const curClue = useMemo(() => puzzle && clueFor(puzzle, sel.r, sel.c, dir), [puzzle, sel, dir]);

  // Calculate referenced cells for the current clue
  const referencedCells = useMemo(() => {
    if (!curClue?.text || !puzzle) return [];
    const references = parseClueReferences(curClue.text);
    return getCellsForClueReferences(puzzle, references);
  }, [curClue?.text, puzzle]);

  const resetBoard = () => {
    send({ type: "op:reset_puzzle", opId: nanoid() });
  };

  const sendChat = (text: string) => {
    lastActivityRef.current = Date.now();
    send({ type: "chat", opId: nanoid(), from: selfId, text, at: Date.now() });
  };

  const clearChat = () => {
    lastActivityRef.current = Date.now();
    send({ type: "clear_chat", opId: nanoid(), from: selfId, at: Date.now() });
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

      // For uploaded files, use 'upload' as source and today's date
      const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD format

      // Send op:load_puzzle message with opId and metadata
      send({
        type: "op:load_puzzle",
        opId: nanoid(),
        puzzle: parsed,
        source: "upload",
        publishDate: today
      });
      setHasUserInput(false); // Reset user input flag for new puzzle
    }
    catch (e) { alert("Failed to parse .puz: " + (e as Error).message); }
  };

  const handleChangeRoom = () => {
    if (newRoomName.trim()) {
      const roomName = newRoomName.trim();
      setRoom(roomName);
      setShowChangeRoomDialog(false);
      setNewRoomName("");

      // Save to previous rooms (avoid duplicates and limit to 5 most recent)
      const updatedPreviousRooms = [roomName, ...previousRooms.filter(r => r !== roomName)].slice(0, 5);
      setPreviousRooms(updatedPreviousRooms);
      localStorage.setItem('bossword-previous-rooms', JSON.stringify(updatedPreviousRooms));

      // Reset dirty clues when changing rooms
      dirtyCluesRef.current = [];
      dirtyResumeRef.current = null;
      visitedRef.current = [];
    }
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
        throw new Error(`Failed to download puzzle: ${response.statusText}`);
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
    } catch {
      alert("Failed to download puzzle. Please check your selection and try again.");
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
        className="min-h-screen bg-gradient-to-b from-background to-muted text-foreground pb-72 md:pb-0"
        onTouchStart={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        onTouchCancel={(e) => e.stopPropagation()}
      >
        <div className="mx-auto max-w-7xl p-4 sm:p-6 pt-4">
          <header className="flex items-center justify-between gap-4 pb-4">
            <div className="flex items-center gap-3">
              <h1 className="text-3xl font-bold tracking-tight">CrossOff</h1>
              <TooltipProvider><Tooltip open={showRoomTooltip}><TooltipTrigger asChild>
                <button
                  className="text-sm text-muted-foreground hover:text-foreground cursor-pointer underline-offset-4 hover:underline"
                  onClick={() => {
                    navigator.clipboard.writeText(window.location.href);
                    setShowRoomTooltip(false);
                  }}
                >
                  {room}
                </button>
              </TooltipTrigger><TooltipContent>Click to copy room URL</TooltipContent></Tooltip></TooltipProvider>
              {/* Timer display */}
              <TooltipProvider><Tooltip><TooltipTrigger asChild>
                <button
                  className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                  onClick={() => {
                    if (timerIsRunning) {
                      pauseTimer();
                    } else {
                      startTimer();
                    }
                  }}
                >
                  <span className="font-mono">{formatTimer(timerElapsed)}</span>
                  {timerIsRunning ? (
                    <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
                  ) : (
                    <div className="w-2 h-2 bg-gray-400 rounded-full" />
                  )}
                </button>
              </TooltipTrigger><TooltipContent>Click to {timerIsRunning ? 'pause' : 'start'} timer</TooltipContent></Tooltip></TooltipProvider>
            </div>
            <div className="flex items-center gap-2 relative">
              <input ref={fileRef} type="file" accept=".puz" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onLoadPuz(f); e.currentTarget.value = ""; }} />
              {/* Info icon for About puzzle */}
              <TooltipProvider><Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="outline" size="sm" onClick={() => setShowAboutPuzzleDialog(true)}>
                    <Info className="size-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>About puzzle</TooltipContent>
              </Tooltip></TooltipProvider>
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
                            placeholder="Your name"
                          />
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

                        {/* Autocheck toggle */}
                        <div
                          className="flex items-center justify-between w-full px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground cursor-pointer"
                          onClick={() => setCheckLive(!checkLive)}
                          role="menuitemcheckbox"
                          aria-checked={checkLive}
                        >
                          <span>Show mistakes</span>
                          <div onClick={(e) => e.stopPropagation()}>
                            <Switch checked={checkLive} onCheckedChange={setCheckLive} className="ml-2" />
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
                          Global stats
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
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </header>

          {/* Wide screen layout with permanent side panel */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr,400px] lg:grid-cols-[1fr,360px]">
            {/* Main crossword area */}
            <div className="flex flex-col">
              {/* Sticky clue header - full width, hidden on mobile */}
              <div className="hidden lg:flex flex-col gap-2 h-52 flex-shrink-0 sticky top-0 z-20 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 border-b shadow-sm px-6 py-4">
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

                {/* Clue text - fixed height scrollable area */}
                <div className="px-2 pt-1 flex-1 min-h-0">
                  <ScrollArea className="h-full">
                    <p
                      className="clue-text text-foreground text-xl leading-relaxed break-words pr-4 cursor-pointer hover:opacity-80 transition-opacity select-none"
                      style={{
                        fontSize: 'clamp(1.125rem, 2.5vw, 1.5rem)', // Responsive sizing: 18px to 24px
                        lineHeight: '1.4',
                        userSelect: 'none'
                      }}
                      onClick={toggleDir}
                    >
                      {curClue?.text ? renderClueText(curClue.text) : "Select a cell"}
                    </p>
                  </ScrollArea>
                </div>
              </div>

              {/* Error banner for desktop - shows when puzzle is complete but has errors */}
              {(() => {
                const shouldShow = solvedPct.filled === solvedPct.total && solvedPct.total > 0 && solvedPct.correct !== solvedPct.total;
                if (!shouldShow) return null;

                const errorCount = solvedPct.filled - solvedPct.correct;
                return (
                  <div className="hidden lg:block mt-4 mb-4 mx-auto max-w-fit">
                    <div
                      key={bannerAnimationKey}
                      className={cn(
                        "bg-orange-50 dark:bg-orange-950 border border-orange-300 dark:border-orange-700 rounded-md px-4 py-3 text-center inline-block transition-all duration-400",
                        "animate-banner"
                      )}>
                      <div className="text-orange-800 dark:text-orange-200 font-medium">
                        {errorCount === 1 ? "1 mistake left..." : `${errorCount} mistakes left...`}
                      </div>
                    </div>
                  </div>
                );
              })()}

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
                        onSelect={(r, c) => {
                          cancelDirtyResume();
                          // Toggle direction if clicking current selection
                          if (sel.r === r && sel.c === c) {
                            toggleDir();
                            return; // Don't call smartMove to avoid overriding the cursor event
                          }
                          // If the cell is currently occupied by a peer, nudge to the next safe blank
                          // const TTL_MS = 10000, now = Date.now();
                          // const occupied = new Set<string>();
                          // for (const u of roster) if (u.id !== selfId && u.cursor) occupied.add(`${u.cursor.r},${u.cursor.c}`);
                          // for (const [uid, cur] of Object.entries(persistentCursors)) {
                          //   if (uid === selfId) continue;
                          //   const inRoster = !!roster.find(u => u.id === uid);
                          //   if (!inRoster && (now - cur.ts) < TTL_MS) occupied.add(`${cur.r},${cur.c}`);
                          // }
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
                          showCompletionFeedback === 'correct' ? "pointer-events-auto cursor-pointer" : "pointer-events-none"
                        )}
                        onClick={() => {
                          if (showCompletionFeedback === 'correct') {
                            setShowCompletionFeedback(null);
                            setHasUserInput(false); // Reset for next puzzle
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
                              <div className="text-3xl">🤔</div>
                              <div className="font-semibold text-lg">Almost there!</div>
                              <div className="text-sm opacity-80">
                                {(() => {
                                  const incorrectCount = solvedPct.filled - solvedPct.correct;
                                  return incorrectCount === 1
                                    ? "1 cell needs checking"
                                    : `${incorrectCount} cells need checking`;
                                })()}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>


                </CardContent>
              </Card>

              {/* Player progress bar for mobile - appears above grid when multiple players have contributed */}
              <div className="lg:hidden">
                <PlayerProgressBar
                  contributions={currentPlayerContributions}
                  gridWidth={gridRefMobile.current?.offsetWidth || 0}
                  shouldShow={shouldShowProgressBar}
                />
              </div>

              {/* Mobile-only grid without Card wrapper */}
              <div className="lg:hidden flex justify-center relative">
                {/* Error banner for mobile */}
                {(() => {
                  const shouldShow = solvedPct.filled === solvedPct.total && solvedPct.total > 0 && solvedPct.correct !== solvedPct.total;
                  if (!shouldShow) return null;

                  const incorrectCount = solvedPct.filled - solvedPct.correct;
                  return (
                    <div
                      key={bannerAnimationKey}
                      className={cn(
                        "absolute top-1 left-1/2 transform -translate-x-1/2 z-30 bg-orange-50 dark:bg-orange-950 border border-orange-300 dark:border-orange-700 rounded-md px-3 py-1 text-center text-sm font-medium text-orange-800 dark:text-orange-200 shadow-md inline-block transition-all duration-400",
                        "animate-banner"
                      )}>
                      {incorrectCount === 1 ? "1 mistake left..." : `${incorrectCount} mistakes left...`}
                    </div>
                  );
                })()}
                <div ref={gridRefMobile} tabIndex={0} className="outline-none" style={{
                  paddingTop: solvedPct.filled === solvedPct.total && solvedPct.total > 0 && solvedPct.correct !== solvedPct.total ? '3rem' : '0'
                }}>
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
                    onSelect={(r, c) => {
                      // Toggle direction if clicking current selection
                      if (sel.r === r && sel.c === c) {
                        toggleDir();
                        return; // Don't call smartMove to avoid overriding the cursor event
                      }
                      // If the cell is currently occupied by a peer, nudge to the next safe blank
                      // const TTL_MS = 10000, now = Date.now();
                      // const occupied = new Set<string>();
                      // for (const u of roster) if (u.id !== selfId && u.cursor) occupied.add(`${u.cursor.r},${u.cursor.c}`);
                      // for (const [uid, cur] of Object.entries(persistentCursors)) {
                      //   if (uid === selfId) continue;
                      //   const inRoster = !!roster.find(u => u.id === uid);
                      //   if (!inRoster && (now - cur.ts) < TTL_MS) occupied.add(`${cur.r},${cur.c}`);
                      // }
                      smartMove(r, c);
                    }}
                    onType={onCellInput}
                    onLongPress={(r, c, x, y) => {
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
                      showCompletionFeedback === 'correct' ? "pointer-events-auto cursor-pointer" : "pointer-events-none"
                    )}
                    onClick={() => {
                      if (showCompletionFeedback === 'correct') {
                        setShowCompletionFeedback(null);
                        setHasUserInput(false); // Reset for next puzzle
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
                          <div className="text-3xl">🤔</div>
                          <div className="font-semibold text-lg">Almost there!</div>
                          <div className="text-sm opacity-80">
                            {(() => {
                              const incorrectCount = solvedPct.filled - solvedPct.correct;
                              return incorrectCount === 1
                                ? "1 cell needs checking"
                                : `${incorrectCount} cells need checking`;
                            })()}
                          </div>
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
                      className="inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-sm text-white font-medium shadow-sm"
                      style={{ backgroundColor: u.color }}
                    >
                      <Avatar className="h-5 w-5">
                        <AvatarFallback className="text-white text-xs" style={{ backgroundColor: u.color }}>
                          {initials(u.id === selfId ? name : (nameBook[u.id] || u.name))}

                        </AvatarFallback>
                      </Avatar>
                      <span className="select-none" style={{ userSelect: 'none' }}>{u.id === selfId ? name : u.name}{u.id === selfId ? " (you)" : ""}</span>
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

            {/* Mobile sidebar - show below on small screens */}
            <div className="lg:hidden flex flex-col gap-4">
              {/* Combined Chat and Players panel for mobile */}
              <Card className="flex-1 flex flex-col py-2">
                <CardContent className="flex flex-col flex-1 min-h-0 px-3 py-1">
                  {/* Players row with chat toggle button */}
                  <div className="flex items-center justify-between my-0">
                    <div className="flex items-center gap-2">
                      {/* Chat toggle button - moved to left */}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const newChatOpen = !isMobileChatOpen;
                          setIsMobileChatOpen(newChatOpen);

                          // Clear unread messages when opening chat
                          if (newChatOpen) {
                            // Scroll to bottom after opening
                            setTimeout(() => {
                              window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
                            }, 100);
                          } else {
                            // Scroll to top when closing
                            setTimeout(() => {
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }, 100);
                          }
                        }}
                        className={`ml-0 h-8 px-2`}
                      >
                        <MessageSquare className={`h-4 w-4`} />
                        {isMobileChatOpen ? " Hide" : ""}
                      </Button>

                      {/* Player names */}
                      <div className="flex flex-wrap gap-1">
                        {roster.map((u, index) => (
                          <span
                            key={`${u.id}-${index}`}
                            className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs text-white font-medium shadow-sm"
                            style={{ backgroundColor: u.color }}
                          >
                            <Avatar className="h-3 w-3">
                              <AvatarFallback className="text-white text-xs" style={{ backgroundColor: u.color, fontSize: '8px' }}>
                                {initials(u.id === selfId ? name : (nameBook[u.id] || u.name))}
                              </AvatarFallback>
                            </Avatar>
                            <span className="select-none" style={{ userSelect: 'none' }}>{u.id === selfId ? name : u.name}{u.id === selfId ? " (you)" : ""}</span>
                          </span>
                        ))}
                        {roster.length === 0 && <p className="text-xs text-muted-foreground">Nobody here but you—share the link!</p>}
                      </div>
                    </div>

                    {/* Pencil toggle button on the right */}
                    <div className="flex items-center gap-0">
                      <Button
                        variant="outline"
                        size="lg"
                        onClick={() => setCurrentInkMode(currentInkMode === 'pencil' ? 'normal' : 'pencil')}
                        className={cn(
                          "h-10 w-10 p-0 rounded-lg border-2 transition-all",
                          currentInkMode === 'pencil'
                            ? "invert"
                            : "bg-white hover:bg-accent"
                        )}
                      >
                        <Pencil className="h-5 w-5" />
                      </Button>
                    </div>
                  </div>

                  {/* Collapsible chat section */}
                  {isMobileChatOpen && (
                    <>
                      {/* Chat input */}
                      <div className="mb-3 mt-3">
                        <ChatInput onSend={(t) => t && sendChat(t)} />
                      </div>

                      {/* Chat messages */}
                      <ScrollArea className="flex-1 rounded-md border bg-card p-3 max-h-64">
                        <div className="space-y-3" ref={chatScrollRefMobile}>
                          {chat.map((m, i) => (
                            <div key={`${m.from}-${m.at}-${i}`} className="flex items-start gap-2">
                              <Avatar className="h-6 w-6"><AvatarFallback>{initials(m.name)}</AvatarFallback></Avatar>
                              <div>
                                <div className="text-xs text-muted-foreground">{m.name} · {new Date(m.at).toLocaleTimeString()}</div>
                                <div className="text-sm">{m.text}</div>
                              </div>
                            </div>
                          ))}
                          <div ref={chatEndMobileRef} />
                        </div>
                      </ScrollArea>
                    </>
                  )}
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
          onPrevClue={() => jumpNextClue(-1)}
          onNextClue={() => jumpNextClue(1)}
          onSwipeLeft={() => jumpNextClue(-1)}
          onSwipeRight={() => jumpNextClue(1)}
          toggleDir={toggleDir}
          onSwipeUp={() => {
            // Toggle pencil mode
            setCurrentInkMode(prev => prev !== 'pencil' ? 'pencil' : 'normal');
          }}
          onSwipeDown={() => {
            // Toggle locked mode
            setCurrentInkMode(prev => prev !== 'locked' ? 'locked' : 'normal');
          }}
          onRebus={() => {
            const cellKey = `${sel.r},${sel.c}`;
            setRebusInputValue(rebusEntries[cellKey] || "");
            setRebusPopupOpen(true);
          }}
          onKeyInput={(key: string) => {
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
            const { r, c } = sel;
            const currentLetter = get(r, c);

            if (currentLetter && currentLetter.trim() !== '') {
              // If there's a letter in current cell, delete it and don't move cursor
              onCellInput(r, c, "");
            } else {
              // Check if we have modification history to use
              if (modificationHistory.current.length > 0) {
                // Pop the last modified coordinate from history
                const lastModified = modificationHistory.current.pop()!;

                // Move to that coordinate and delete its value, restoring original direction
                move(lastModified.r, lastModified.c, lastModified.direction);
                onCellInput(lastModified.r, lastModified.c, "");
                return;
              }

              // Fallback to original logic if no modification history
              // Check if we're at the beginning of a word
              const wordCells = cellsForWord(puzzle, r, c, dir);
              const isAtWordStart = wordCells.length > 0 && wordCells[0].r === r && wordCells[0].c === c;

              if (isAtWordStart) {
                if (navMode === 'dirty') {
                  if (goBackDirty(true)) { return; }  // erase after move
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
            }
          }}
        />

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
                          setRoom(roomName);
                          setShowChangeRoomDialog(false);
                          setNewRoomName("");

                          // Save to previous rooms (avoid duplicates and limit to 5 most recent)
                          const updatedPreviousRooms = [roomName, ...previousRooms.filter(r => r !== roomName)].slice(0, 5);
                          setPreviousRooms(updatedPreviousRooms);
                          localStorage.setItem('bossword-previous-rooms', JSON.stringify(updatedPreviousRooms));

                          // Reset dirty clues when changing rooms
                          dirtyCluesRef.current = [];
                          dirtyResumeRef.current = null;
                          visitedRef.current = [];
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
        <Dialog open={rebusPopupOpen} onOpenChange={setRebusPopupOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Enter Rebus</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <Input
                value={rebusInputValue}
                onChange={(e) => setRebusInputValue(e.target.value)}
                placeholder="Enter rebus text (e.g., HEART, STAR)"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const cellKey = `${sel.r},${sel.c}`;
                    const newRebusEntries = { ...rebusEntries };
                    if (rebusInputValue.trim()) {
                      newRebusEntries[cellKey] = rebusInputValue.trim();
                    } else {
                      delete newRebusEntries[cellKey];
                    }
                    setRebusEntries(newRebusEntries);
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
                          setRebusInputValue(entry);
                        }}
                      >
                        {entry}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => {
                setRebusPopupOpen(false);
                setRebusInputValue("");
              }}>
                Cancel
              </Button>
              <Button onClick={() => {
                const cellKey = `${sel.r},${sel.c}`;
                const newRebusEntries = { ...rebusEntries };
                if (rebusInputValue.trim()) {
                  newRebusEntries[cellKey] = rebusInputValue.trim();
                } else {
                  delete newRebusEntries[cellKey];
                }
                setRebusEntries(newRebusEntries);
                setRebusPopupOpen(false);
                setRebusInputValue("");
              }}>
                {rebusInputValue.trim() ? 'Set Rebus' : 'Clear Rebus'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Stats Dialog */}
        <StatsDialog open={showStatsDialog} onOpenChange={setShowStatsDialog} selfId={selfId} />

        {/* Emoji Picker */}
        <QuickAction
          position={quickActionPosition}
          onEmojiSelect={(emoji) => {

            if (quickActionPosition && wsRef.current) {
              const emojiMessage = {
                type: 'emoji',
                emoji,
                r: quickActionPosition.r,
                c: quickActionPosition.c,
                at: Date.now()
              };
              wsRef.current.send(JSON.stringify(emojiMessage));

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
}

// ──────────────────────────────────────────────────────────────────────────
// Components

function CrosswordGrid({ puzzle, letters, rebusEntries, sel, dir, onSelect, onType, checkLive, roster, selfId, color, name, persistentCursors, cellOwners, colorByPlayer, referencedCells, onLongPress, activeEmojis, cellInks }: {
  puzzle: Puzzle; letters: Record<string, string>; rebusEntries: Record<string, string>; sel: { r: number; c: number }; dir: Dir;
  onSelect: (r: number, c: number) => void; onType: (r: number, c: number, v: string) => void; checkLive: boolean; roster: PresenceUser[];
  selfId: string; color: string; name: string; persistentCursors: Record<string, { r: number; c: number; dir: Dir; ts: number }>;
  cellOwners?: Record<string, string>; colorByPlayer?: boolean; referencedCells?: Array<{ r: number; c: number }>;
  onLongPress?: (r: number, c: number, x: number, y: number) => void;
  activeEmojis?: ActiveEmoji[];
  cellInks?: Record<string, InkType>;
}) {
  const { cols, grid } = puzzle;
  const word = useMemo(() => cellsForWord(puzzle, sel.r, sel.c, dir), [puzzle, sel, dir]);

  // Calculate starred cells for clues with unpaired leading asterisks
  const starredCells = useMemo(() => getStarredCells(puzzle), [puzzle]);

  // Calculate responsive cell size based on screen width and grid dimensions
  const maxGridWidth = typeof window !== 'undefined'
    ? Math.min(window.innerWidth - 8, 600)  // expanded width to fill more screen space
    : 400;
  const cellSize = Math.floor(maxGridWidth / cols);

  // Long press detection - configurable parameters
  const LONG_PRESS_DURATION_MS = 400; // Duration in milliseconds for long press
  const LONG_PRESS_MOVEMENT_THRESHOLD = 20; // Movement threshold in pixels to cancel long press

  const longPressTimer = useRef<NodeJS.Timeout | null>(null);
  const longPressStarted = useRef(false);
  const longPressStartPos = useRef<{ x: number; y: number } | null>(null);

  const handleLongPressStart = (r: number, c: number, event: React.TouchEvent | React.MouseEvent) => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressStarted.current = false;

    // Store initial touch/mouse position
    const clientX = 'touches' in event ? event.touches[0].clientX : event.clientX;
    const clientY = 'touches' in event ? event.touches[0].clientY : event.clientY;
    longPressStartPos.current = { x: clientX, y: clientY };

    // Capture the element reference before setTimeout
    const element = event.currentTarget as HTMLElement;

    longPressTimer.current = setTimeout(() => {
      longPressStarted.current = true;
      if (onLongPress && element) {
        const rect = element.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        onLongPress(r, c, x, y);
        triggerHapticFeedback('medium');
      }
    }, LONG_PRESS_DURATION_MS); // Duration for long press
  };

  const handleLongPressMove = (event: React.TouchEvent | React.MouseEvent) => {
    if (!longPressStartPos.current || !longPressTimer.current) return;

    const clientX = 'touches' in event ? event.touches[0].clientX : event.clientX;
    const clientY = 'touches' in event ? event.touches[0].clientY : event.clientY;

    const deltaX = Math.abs(clientX - longPressStartPos.current.x);
    const deltaY = Math.abs(clientY - longPressStartPos.current.y);

    // Cancel long press if user moves more than the threshold in any direction
    if (deltaX > LONG_PRESS_MOVEMENT_THRESHOLD || deltaY > LONG_PRESS_MOVEMENT_THRESHOLD) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
      longPressStartPos.current = null;
    }
  };

  const handleLongPressEnd = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    longPressStartPos.current = null;
  };

  const handleCellClick = (r: number, c: number) => {
    // Only trigger click if it wasn't a long press
    if (!longPressStarted.current) {
      onSelect(r, c);
    }
    longPressStarted.current = false;
  };

  // Import grid styling from crosswordStyles
  const gridLineStyles = getGridLineStyles();
  // No longer using grid border styles as we're removing the outer border

  return (
    <div className="w-full relative z-10">
      <div className="grid relative" style={{
        gridTemplateColumns: `repeat(${cols}, ${cellSize}px)`,
        boxShadow: '0 4px 8px rgba(0, 0, 0, 0.4)'
      }}>
        {grid.map((cell, i) => {
          const key = `${cell.r},${cell.c}`; const ltr = letters[key] || "";
          const rebusEntry = rebusEntries[key] || "";
          const displayText = rebusEntry || ltr;
          const isSel = sel.r === cell.r && sel.c === cell.c; const inWord = word.some((w) => w.r === cell.r && w.c === cell.c);
          const isReferenced = referencedCells?.some((ref) => ref.r === cell.r && ref.c === cell.c) || false;

          // Color by player logic
          const ownerId = cellOwners?.[key];
          // const letterStyle = colorByPlayer && ownerId ? { color: randomColor(ownerId) } : undefined;
          // Combine roster data with persistent cursors for badge persistence during disconnections
          const rosterPeersHere = roster.filter((u) => u.cursor && u.cursor.r === cell.r && u.cursor.c === cell.c);
          const TTL_MS = 10000; // 10 seconds
          const now = Date.now();
          const persistentPeersHere = Object.entries(persistentCursors)
            .filter(([userId, cursor]) => {
              const isAtCell = cursor.r === cell.r && cursor.c === cell.c;
              const notInRoster = !roster.find(u => u.id === userId);
              const notExpired = (now - cursor.ts) < TTL_MS;
              return isAtCell && notInRoster && notExpired;
            })
            .map(([userId, cursor]) => ({
              id: userId,
              name: userId === selfId ? name : userId.slice(0, 8),
              color: userId === selfId ? color : randomColor(userId),
              ts: cursor.ts,
              cursor
            }));
          const peersHere = [...rosterPeersHere, ...persistentPeersHere];
          const wrong = checkLive && ltr && cell.sol && ltr !== cell.sol;

          // Enhanced direction-specific borders for selected cell without animation to avoid z-index issues
          const directionBorders = isSel && !cell.block ? (
            dir === "across"
              ? "shadow-[inset_0_2px_0_0_#f59e0b,inset_0_-2px_0_0_#f59e0b] ring-2 ring-amber-400/10 ring-inset"
              : "shadow-[inset_2px_0_0_0_#f59e0b,inset_-2px_0_0_0_#f59e0b] ring-2 ring-amber-400/10 ring-inset"
          ) : "";

          return (
            <div key={i} className={cn(
              "relative text-center align-middle select-none",
              cell.block ? "bg-black" : "",
              inWord && !cell.block && "",
              directionBorders,
            )}
              style={{
                width: `${cellSize}px`,
                height: `${cellSize}px`,
                backgroundColor: cell.block ? 'var(--color-block)' : (
                  inWord && !cell.block ? 'var(--color-cell-background-selected)' : // Selected word background
                    isReferenced && !cell.block ? 'var(--color-cell-background-highlight)' : // Highlighted background for referenced cells
                      'var(--color-cell-background)'
                ),
                // Apply thin grid lines using the centralized styling to all cells
                ...gridLineStyles
              }}
              onClick={(e) => {
                if (!cell.block) {
                  e.stopPropagation();
                  handleCellClick(cell.r, cell.c);
                }
              }}
              onTouchStart={(e) => {
                if (!cell.block) {
                  e.stopPropagation();
                  handleLongPressStart(cell.r, cell.c, e);
                }
              }}
              onTouchMove={(e) => {
                e.stopPropagation();
                handleLongPressMove(e);
              }}
              onTouchEnd={(e) => {
                e.stopPropagation();
                handleLongPressEnd();
              }}
              onTouchCancel={(e) => {
                e.stopPropagation();
                handleLongPressEnd();
              }}
              onMouseDown={(e) => {
                if (!cell.block) {
                  e.stopPropagation();
                  handleLongPressStart(cell.r, cell.c, e);
                }
              }}
              onMouseMove={(e) => {
                e.stopPropagation();
                handleLongPressMove(e);
              }}
              onMouseUp={(e) => {
                e.stopPropagation();
                handleLongPressEnd();
              }}
              onMouseLeave={(e) => {
                e.stopPropagation();
                handleLongPressEnd();
              }}>
              {!cell.block && (
                <>
                  {/* Use invisible input on mobile, regular input on desktop */}
                  <input value={displayText} onChange={(e) => onType(cell.r, cell.c, e.target.value)}
                    className={clsx(
                      "absolute inset-0 h-full w-full bg-transparent text-center focus:outline-none z-10 pt-1",
                      "md:opacity-100 opacity-0 md:pointer-events-auto pointer-events-auto",
                      "caret-transparent",
                      wrong && "text-red-600"
                    )}
                    style={getLetterStyles(cellSize, !!rebusEntry, colorByPlayer, ownerId ? randomColor(ownerId) : undefined, cellInks?.[key] || 'normal')}
                    maxLength={rebusEntry ? 10 : 1} />
                  {/* Mobile display div */}
                  <div className={clsx(
                    "absolute inset-0 h-full w-full bg-transparent text-center flex items-center justify-center z-10 pt-1",
                    "md:hidden",
                    wrong && "text-red-600"
                  )} style={getLetterStyles(cellSize, !!rebusEntry, colorByPlayer, ownerId ? randomColor(ownerId) : undefined, cellInks?.[key] || 'normal')}>{displayText}</div>
                  {/* Cell number - positioned tighter in corner with smaller size */}
                  {cell.num && (
                    <span className="absolute left-0 top-0 pl-0.5 pt-0.5 text-muted-foreground pointer-events-none z-30"
                      style={getCellNumberStyles(cellSize, cols)}>
                      {cell.num}
                    </span>
                  )}
                  {/* Peer badges with highest z-order - exclude own cursor */}
                  {peersHere.filter(u => u.id !== selfId).map((u, index) => {
                    // Position badge based on cursor direction
                    const cursorDir = u.cursor?.dir || 'across';
                    const positionClass = cursorDir === 'down'
                      ? 'absolute -bottom-1 left-1/2 transform -translate-x-1/2' // 1/2 position on bottom edge for down clues
                      : 'absolute -right-2 top-1/2 transform -translate-y-1/2';   // 1/2 position on right edge for across clues

                    return (
                      <span
                        key={`${u.id}-peer-${index}`}
                        className={`${positionClass} rounded px-1 text-white shadow-sm font-medium z-50`}
                        style={{
                          backgroundColor: u.color,
                          opacity: 0.8,
                          fontSize: `${Math.max(6, cellSize * 0.2)}px`
                        }}
                      >
                        {initials(u.id === selfId ? name : u.name)}
                      </span>
                    );
                  })}
                  {/* Emoji overlay */}
                  {activeEmojis && (() => {
                    const matchingEmojis = activeEmojis.filter(emoji => emoji.r === cell.r && emoji.c === cell.c);
                    return matchingEmojis;
                  })()?.map((emoji) => {

                    return (
                      <div
                        key={emoji.id}
                        className="absolute inset-0 flex items-center justify-center pointer-events-none z-60 animate-emoji"
                      >
                        <span
                          className="drop-shadow-lg"
                          style={{ fontSize: `${cellSize * 0.7}px` }}
                        >
                          {emoji.emoji}
                        </span>
                      </div>
                    );
                  })}
                  {/* Circle overlay for circled cells */}
                  {cell.circled && (
                    <div
                      className="absolute pointer-events-none z-20"
                      style={{
                        top: '0px',
                        left: '0px',
                        right: '0px',
                        bottom: '0px',
                        borderRadius: '45%',
                        border: '1px solid color-mix(in srgb, var(--color-primary) 65%, transparent)',
                        backgroundColor: 'transparent'
                      }}
                    />
                  )}
                  {/* Star overlay for clues with unpaired leading asterisk */}
                  {starredCells.has(`${cell.r},${cell.c}`) && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-40">
                      <span
                        className="text-yellow-400/30"
                        style={{ fontSize: `${cellSize * 0.8}px` }}
                      >
                        ⭐
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MobileKeyboard({ onKeyInput, onBackspace, onSwipeLeft, onSwipeRight, onSwipeUp, onSwipeDown, clue, onPrevClue, onNextClue, onRebus, toggleDir }: {
  onKeyInput: (key: string) => void;
  onBackspace: () => void;
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  onSwipeUp?: () => void;
  onSwipeDown?: () => void;
  clue?: { label: string; text: string } | null;
  onPrevClue?: () => void;
  onNextClue?: () => void;
  onRebus?: () => void;
  toggleDir?: () => void;
}) {
  const keys = [
    ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
    ["Z", "X", "C", "V", "B", "N", "M"]
  ];

  const [touchStart, setTouchStart] = useState<{ x: number; y: number } | null>(null);
  const [pressedKey, setPressedKey] = useState<string | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    const touch = e.touches[0];
    setTouchStart({ x: touch.clientX, y: touch.clientY });
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (!touchStart) return;

    const touch = e.changedTouches[0];
    const deltaX = touch.clientX - touchStart.x;
    const deltaY = touch.clientY - touchStart.y;

    // Check for horizontal swipes
    if (Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > 50) {
      if (deltaX > 0 && onSwipeRight) {
        onSwipeRight();
      } else if (deltaX < 0 && onSwipeLeft) {
        onSwipeLeft();
      }
    }
    // Check for vertical swipes
    else if (Math.abs(deltaY) > Math.abs(deltaX) && Math.abs(deltaY) > 50) {
      if (deltaY < 0 && onSwipeUp) {
        // Swipe up (negative deltaY)
        onSwipeUp();
      } else if (deltaY > 0 && onSwipeDown) {
        // Swipe down (positive deltaY)
        onSwipeDown();
      }
    }

    setTouchStart(null);
  };

  return (
    <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40">
      {/* Clue panel above keyboard */}
      {clue && (
        <div className="bg-background border-t border-b px-4 py-3">
          <div className="flex items-center gap-3">
            {/* Previous clue button */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onPrevClue?.();
              }}
              className="h-12 w-12 p-0 flex-shrink-0 select-none"
            >
              <ChevronLeft className="h-12 w-12 font-bold" />
            </Button>

            {/* Clue content */}
            <div className="flex-1 min-w-0">
              <div
                className="clue-text text-foreground leading-tight cursor-pointer hover:opacity-80 transition-opacity break-words select-none"
                style={{
                  fontSize: 'clamp(0.875rem, 4vw, 1.125rem)', // Responsive sizing: 14px to 18px (smaller to fit more text)
                  lineHeight: '1.3',
                  userSelect: 'none'
                }}
                onClick={toggleDir}
              >
                {renderClueText(clue.text)}
              </div>
            </div>

            {/* Next clue button */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onNextClue?.();
              }}
              className="h-12 w-12 p-0 flex-shrink-0 select-none"
            >
              <ChevronRight className="h-12 w-12 font-bold" />
            </Button>
          </div>
        </div>
      )}

      {/* Keyboard */}
      <div
        className="bg-background border-t p-2"
        style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))', touchAction: 'none' }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchMove={(e) => { e.stopPropagation(); }}
      >
        <div className="w-full mx-auto px-2">
          {keys.map((row, rowIndex) => (
            <div key={rowIndex} className={`flex items-stretch justify-center gap-1 ${rowIndex === keys.length - 1 ? '' : 'mb-2.5'}`}>
              {rowIndex === 2 && (
                <Button
                  variant="outline"
                  className="w-12 h-14 text-sm font-medium min-w-0 flex-shrink-0 select-none p-0 m-0"
                  onTouchStart={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey('...');
                    triggerHapticFeedback('light');
                  }}
                  onTouchEnd={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey(null);
                    onRebus?.();
                  }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey('...');
                    triggerHapticFeedback('light');
                  }}
                  onMouseUp={() => {
                    setPressedKey(null);
                  }}
                  onMouseLeave={() => {
                    setPressedKey(null);
                  }}
                  style={{
                    transform: pressedKey === '...' ? 'translateY(-32px) scale(1.2)' : 'translateY(0) scale(1)',
                    transition: 'transform 0.05s ease-out'
                  }}
                >
                  <span className="text-2xl select-none">...</span>
                </Button>
              )}
              {row.map((key) => (
                <Button
                  key={key}
                  variant="outline"
                  className="flex-1 h-14 text-xl font-medium min-w-0 select-none p-0 m-0"
                  onTouchStart={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey(key);
                    triggerHapticFeedback('light');
                  }}
                  onTouchEnd={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey(null);
                    onKeyInput(key);
                  }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey(key);
                    triggerHapticFeedback('light');
                  }}
                  onMouseUp={() => {
                    setPressedKey(null);
                  }}
                  onMouseLeave={() => {
                    setPressedKey(null);
                  }}
                  style={{
                    transform: pressedKey === key ? 'translateY(-32px) scale(1.2)' : 'translateY(0) scale(1)',
                    transition: 'transform 0.05s ease-out'
                  }}
                >
                  {key}
                </Button>
              ))}
              {rowIndex === 2 && (
                <Button
                  variant="outline"
                  className="w-12 h-14 text-xl font-medium flex-shrink-0 select-none p-0 m-0"
                  onTouchStart={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey('⌫');
                    triggerHapticFeedback('medium');
                  }}
                  onTouchEnd={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey(null);
                    onBackspace();
                  }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPressedKey('⌫');
                    triggerHapticFeedback('medium');
                  }}
                  onMouseUp={() => {
                    setPressedKey(null);
                  }}
                  onMouseLeave={() => {
                    setPressedKey(null);
                  }}
                  style={{
                    transform: pressedKey === '⌫' ? 'translateY(-32px) scale(1.2)' : 'translateY(0) scale(1)',
                    transition: 'transform 0.05s ease-out'
                  }}
                >
                  ⌫
                </Button>
              )}
            </div>
          ))}
        </div>
      </div>

    </div>
  );
}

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
              <span className="clue-text flex-1 select-none" style={{ userSelect: 'none' }}>{renderClueText(puzzle.clues[dir][s.num])}</span>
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

function cellsForWord(p: Puzzle | null, r: number, c: number, dir: Dir) {
  if (!p) return [];
  const { rows, cols, grid } = p; if (grid[idx(r, c, cols)].block) return [];
  let startR = r, startC = c; if (dir === "across") { while (startC - 1 >= 0 && !grid[idx(r, startC - 1, cols)].block) startC--; } else { while (startR - 1 >= 0 && !grid[idx(startR - 1, c, cols)].block) startR--; }
  const cells: { r: number; c: number }[] = []; if (dir === "across") { for (let cc = startC; cc < cols && !grid[idx(r, cc, cols)].block; cc++) cells.push({ r, c: cc }); } else { for (let rr = startR; rr < rows && !grid[idx(rr, c, cols)].block; rr++) cells.push({ r: rr, c }); }
  return cells;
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
  const { cols, grid, clues } = p; if (grid[idx(r, c, cols)].block) return null;
  let rr = r, cc = c; if (dir === "across") { while (cc - 1 >= 0 && !grid[idx(r, cc - 1, cols)].block) cc--; } else { while (rr - 1 >= 0 && !grid[idx(rr - 1, c, cols)].block) rr--; }
  const n = grid[idx(rr, cc, cols)].num; if (!n) return null;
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

// Helper to find last blank cell in current word (for backward navigation)


// Helper to find next clue with blank cells
// function findNextBlankClue(p: Puzzle, letters: Record<string, string>, currentClueNum: number, dir: Dir): { r: number; c: number } | null {
//   const starts = startsForDir(p, dir).sort((a, b) => a.num - b.num);
//   
//   // Find clues >= current clue number
//   const candidateClues = starts.filter(start => start.num >= currentClueNum);
//   
//   for (const start of candidateClues) {
//     const blank = findNextBlankInWord(p, letters, start.r, start.c, dir);
//     if (blank) return blank;
//   }
//   
//   return null;
// }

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



// Helper to check if word is complete
// function isWordComplete(p: Puzzle, letters: Record<string, string>, r: number, c: number, dir: Dir): boolean {
//   const wordCells = cellsForWord(p, r, c, dir);
//   return wordCells.every(cell => {
//     const key = `${cell.r},${cell.c}`;
//     return letters[key] && letters[key].trim() !== '';
//   });
// }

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

function initials(name: string) { const parts = name.trim().split(/\s+/).slice(0, 2); return parts.map((p) => p[0]?.toUpperCase() || "?").join(""); }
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

function CalendarMini({
  month, onMonthChange, onPickDate, puzzleProgressData, currentPuzzleDate, selectedDate
}: {
  month: string;
  onMonthChange: (m: string) => void;
  onPickDate: (d: string) => void;
  puzzleProgressData: Record<string, PuzzleProgressData>;
  currentPuzzleDate?: string;
  selectedDate?: string;
}) {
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
              onClick={() => d && !isFuture && onPickDate(dateStr)}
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
    </div>
  );
}

function StatsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void; selfId: string }) {
  const [rows, setRows] = useState<Array<{ source: string; date: string; seconds: number; name: string }>>([]);
  const [selectedSource, setSelectedSource] = useState<string>('all');

  useEffect(() => {
    if (!open) return;
    (async () => {
      try {
        const j = await fetchJSON('/api/solves');
        setRows((j.solves || []).map((r: { source: string; date: string; seconds: number; name?: string }) => ({ source: r.source, date: r.date, seconds: r.seconds, name: r.name || '' })));
      } catch {
        setRows([]);
      }
    })();
  }, [open]);

  // Filter rows based on selected source
  const filteredRows = useMemo(() => {
    if (selectedSource === 'all') return rows;
    return rows.filter(r => r.source === selectedSource);
  }, [rows, selectedSource]);


  const byDow = useMemo(() => {
    const map: Record<number, { count: number; total: number; best: number }> = {};
    for (const r of filteredRows) {
      if (!r.date) continue;
      const [Y, M, D] = r.date.split('-').map(Number);
      const dow = new Date(Y, M - 1, D).getDay(); // 0=Sun
      map[dow] ??= { count: 0, total: 0, best: Infinity };
      map[dow].count++;
      map[dow].total += r.seconds || 0;
      map[dow].best = Math.min(map[dow].best, r.seconds || Infinity);
    }
    // Return Monday-Sunday order (1,2,3,4,5,6,0)
    return [1, 2, 3, 4, 5, 6, 0].map(dow => {
      const v = map[dow] || { count: 0, total: 0, best: Infinity };
      return {
        dow,
        count: v.count,
        avg: v.count ? v.total / v.count : 0,
        best: v.best === Infinity ? 0 : v.best
      };
    });
  }, [filteredRows]);

  // Get source options with pretty names
  const sourceOptions = useMemo(() => {
    const uniqueSources = [...new Set(rows.map(r => r.source))];
    return [
      { value: 'all', label: 'All Sources' },
      ...uniqueSources.map(source => {
        const prettyName = PUZZLE_SOURCES.find(ps => ps.value === source)?.label || source;
        return { value: source, label: prettyName };
      })
    ];
  }, [rows]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
            📈 My Stats
          </DialogTitle>
        </DialogHeader>

        {/* Source Filter */}
        <div className="mb-6">
          <label className="text-sm font-medium mb-2 block">Filter by Source</label>
          <Select value={selectedSource} onValueChange={setSelectedSource}>
            <SelectTrigger className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sourceOptions.map(option => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                📅 <span>Average Time by Day of Week</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <BarChart
                data={byDow.map(r => ({ label: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][r.dow === 0 ? 6 : r.dow - 1], value: r.avg / 60 }))}
                unit="min"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                🏆 <span>Best Time by Day of Week</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <BarChart
                data={byDow.map(r => ({ label: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][r.dow === 0 ? 6 : r.dow - 1], value: r.best === 0 ? 0 : r.best / 60 }))}
                unit="min"
              />
            </CardContent>
          </Card>
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} className="bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700">
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BarChart({ data, unit, color = "currentColor" }: { data: Array<{ label: string; value: number }>, unit: string, color?: string }) {
  const max = Math.max(1, ...data.map(d => d.value));
  const W = 480, H = 180, pad = 24;
  const barW = (W - pad * 2) / Math.max(1, data.length);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-48 border rounded bg-card">
      <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="currentColor" opacity="0.2" />
      {data.map((d, i) => {
        const h = (d.value / max) * (H - pad * 2);
        const x = pad + i * barW + 4;
        const y = (H - pad) - h;
        return (
          <g key={i}>
            <rect x={x} y={y} width={barW - 8} height={h} rx="4" ry="4" fill={color} opacity="0.7" />
            <text x={x + (barW - 8) / 2} y={H - pad + 14} textAnchor="middle" fontSize="10">{d.label}</text>
            <text x={x + (barW - 8) / 2} y={y - 4} textAnchor="middle" fontSize="10">{d.value.toFixed(unit ? 1 : 0)}{unit && ` ${unit}`}</text>
          </g>
        );
      })}
    </svg>
  );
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
    }, 500); // 500ms for long press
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

function readPuzStrings(bytes: Uint8Array, dec: TextDecoder, startOffset: number, nClues: number) {
  let off = startOffset;

  const readCString = (): string => {
    let end = off;
    while (end < bytes.length && bytes[end] !== 0x00) end++;
    const s = dec.decode(bytes.subarray(off, end));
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

function parseExtraSections(bytes: Uint8Array, dv: DataView, dec: TextDecoder, startOffset: number, boardLen: number) {
  let off = startOffset;
  type RebusTable = Record<number, string>;
  let rebusIndexBoard: Uint8Array | null = null;
  const rebusTable: RebusTable = {};
  let gext: Uint8Array | null = null;

  const likelyTag = (s: string) => /^[A-Z]{4}$/.test(s);

  while (off + 8 <= bytes.length) {
    const tag = dec.decode(bytes.subarray(off, off + 4));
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
      const s = dec.decode(data);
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
  const dec = new TextDecoder("latin1");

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
  const { cols, rows, nClues } = validatePuzHeader(bytes, dv, dec);
  const boardLen = rows * cols;

  // Read solution board
  let off = 0x34;
  const solStr = dec.decode(bytes.subarray(off, off + boardLen));
  off += boardLen * 2; // skip solution and state boards

  // Read strings
  const { title, author, copyright, clueStrings, offset: newOffset, readCString } = readPuzStrings(bytes, dec, off, nClues);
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
  const { rebusIndexBoard, rebusTable, gext } = parseExtraSections(bytes, dv, dec, off, boardLen);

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
