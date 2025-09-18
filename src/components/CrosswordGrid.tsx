import React, { useMemo, useRef } from "react";
import { clsx } from "clsx";
import { cn } from "../lib/utils";
import { getLetterStyles, getCellNumberStyles, getGridLineStyles } from "../lib/styles";
import type { Dir, Puzzle, PresenceUser, ActiveEmoji, InkType, CellFlags } from "../lib/types";
import { cellsForWord, randomColor, initials, getStarredCells, getBlueStarredCells, triggerHapticFeedback } from "../lib/utils";
import { CROSSWORD_LONG_PRESS_DELAY, CROSSWORD_LONG_PRESS_MOVEMENT_THRESHOLD } from "@/lib/constants";

// Component props interface
interface CrosswordGridProps {
  puzzle: Puzzle;
  letters: Record<string, string>;
  rebusEntries: Record<string, string>;
  sel: { r: number; c: number };
  dir: Dir;
  onSelect: (r: number, c: number) => void;
  onType: (r: number, c: number, v: string) => void;
  checkLive: boolean;
  roster: PresenceUser[];
  selfId: string;
  color: string;
  name: string;
  persistentCursors: Record<string, { r: number; c: number; dir: Dir; ts: number }>;
  cellOwners?: Record<string, string>;
  colorByPlayer?: boolean;
  referencedCells?: Array<{ r: number; c: number }>;
  onLongPress?: (r: number, c: number, x: number, y: number) => void;
  activeEmojis?: ActiveEmoji[];
  cellInks?: Record<string, InkType>;
  cellFlags?: Record<string, CellFlags>;
}

export function CrosswordGrid({
  puzzle,
  letters,
  rebusEntries,
  sel,
  dir,
  onSelect,
  onType,
  checkLive,
  roster,
  selfId,
  color,
  name,
  persistentCursors,
  cellOwners,
  colorByPlayer,
  referencedCells,
  onLongPress,
  activeEmojis,
  cellInks,
  cellFlags
}: CrosswordGridProps) {
  const { cols, grid } = puzzle;
  const word = useMemo(() => cellsForWord(puzzle, sel.r, sel.c, dir), [puzzle, sel, dir]);

  // Calculate starred cells for clues with unpaired leading asterisks
  const starredCells = useMemo(() => getStarredCells(puzzle), [puzzle]);

  // Calculate blue starred cells for clues containing "starred clue" text
  const blueStarredCells = useMemo(() => getBlueStarredCells(puzzle), [puzzle]);

  // Calculate responsive cell size based on screen width and grid dimensions
  const maxGridWidth = typeof window !== 'undefined'
    ? Math.min(window.innerWidth - 8, 600)  // expanded width to fill more screen space
    : 400;
  const cellSize = Math.floor(maxGridWidth / cols);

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
    }, CROSSWORD_LONG_PRESS_DELAY); // Duration for long press
  };

  const handleLongPressMove = (event: React.TouchEvent | React.MouseEvent) => {
    if (!longPressStartPos.current || !longPressTimer.current) return;

    const clientX = 'touches' in event ? event.touches[0].clientX : event.clientX;
    const clientY = 'touches' in event ? event.touches[0].clientY : event.clientY;

    const deltaX = Math.abs(clientX - longPressStartPos.current.x);
    const deltaY = Math.abs(clientY - longPressStartPos.current.y);

    // Cancel long press if user moves more than the threshold in any direction
    if (deltaX > CROSSWORD_LONG_PRESS_MOVEMENT_THRESHOLD || deltaY > CROSSWORD_LONG_PRESS_MOVEMENT_THRESHOLD) {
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
          const key = `${cell.r},${cell.c}`;
          const ltr = letters[key] || "";
          const rebusEntry = rebusEntries[key] || "";
          const displayText = rebusEntry || ltr;
          const isSel = sel.r === cell.r && sel.c === cell.c;
          const inWord = word.some((w) => w.r === cell.r && w.c === cell.c);
          const isReferenced = referencedCells?.some((ref) => ref.r === cell.r && ref.c === cell.c) || false;
          const flags = (cellFlags && cellFlags[key]) || {};
          const isLocked = !!flags.locked;
          const isIncorrect = !!flags.incorrect;

          // Color by player logic
          const ownerId = cellOwners?.[key];
          // Resolve the actual color for the cell owner, respecting custom colors
          const resolvePlayerColor = (userId?: string) => {
            if (!userId) return undefined;
            if (userId === selfId) return color;
            const rUser = roster.find(u => u.id === userId);
            if (rUser?.color) return rUser.color;
            return randomColor(userId);
          };
          const ownerColor = colorByPlayer ? resolvePlayerColor(ownerId) : undefined;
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
                      "md:opacity-100 opacity-0 md:pointer-events-auto pointer-events-none",
                      "caret-transparent",
                      wrong && "text-red-600",
                      isLocked && "pointer-events-none"
                    )}
                    style={getLetterStyles(cellSize, !!rebusEntry, colorByPlayer, ownerColor, (cellInks?.[key] || (isLocked ? 'locked' : 'normal')))}
                    disabled={isLocked}
                    maxLength={rebusEntry ? 10 : 1} />
                  {/* Mobile display div */}
                  <div className={clsx(
                    "absolute inset-0 h-full w-full bg-transparent text-center flex items-center justify-center z-10 pt-1",
                    "md:hidden select-none",
                    wrong && "text-red-600"
                  )}
                    style={{
                      ...getLetterStyles(cellSize, !!rebusEntry, colorByPlayer, ownerColor, cellInks?.[key] || 'normal'),
                      // userSelect: 'none',
                      // WebkitUserSelect: 'none',
                      // WebkitTouchCallout: 'none',
                      // WebkitTapHighlightColor: 'transparent'
                    }}>{displayText}</div>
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

                    // Choose animation direction based on sender's cursor direction
                    const sender = roster.find(u => u.id === emoji.from);
                    const dirForEmoji: Dir = sender?.cursor?.dir || persistentCursors[emoji.from]?.dir || 'down';
                    const animClass = dirForEmoji === 'across' ? 'animate-emoji-left' : 'animate-emoji';

                    return (
                      <div
                        key={emoji.id}
                        className={cn("absolute inset-0 flex items-center justify-center pointer-events-none z-60", animClass)}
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
                  {isIncorrect && (
                    <div className="absolute inset-0 pointer-events-none z-40 flex items-center justify-center">
                      <svg width={cellSize} height={cellSize} viewBox="0 0 100 100" className="opacity-60">
                        <circle cx="50" cy="50" r="42" stroke="rgba(220,38,38,0.9)" strokeWidth="8" fill="none" />
                        <line x1="25" y1="75" x2="75" y2="25" stroke="rgba(220,38,38,0.9)" strokeWidth="8" />
                      </svg>
                    </div>
                  )}
                  {/* Star overlay for clues with unpaired leading asterisk */}
                  {starredCells.has(`${cell.r},${cell.c}`) && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-5">
                      <span
                        className="text-yellow-400/40 drop-shadow-lg"
                        style={{
                          fontSize: `${cellSize * 0.8}px`,
                          filter: 'drop-shadow(0 0 4px rgba(251, 191, 36, 0.4))'
                        }}
                      >
                        ⭐
                      </span>
                    </div>
                  )}
                  {/* Blue star overlay for clues containing "starred clue" text */}
                  {blueStarredCells.has(`${cell.r},${cell.c}`) && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-5">
                      <span
                        className="text-blue-400/40 drop-shadow-lg"
                        style={{
                          fontSize: `${cellSize * 0.9}px`,
                          filter: 'drop-shadow(0 0 4px rgba(59, 130, 246, 0.4))'
                        }}
                      >
                        ✪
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
