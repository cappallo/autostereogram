import { useEffect, useMemo, useRef, useState } from "react";
import type { Dir, Puzzle, PresenceUser, InkType } from "@/lib/types";
import { cellsForWord, idx, randomColor, getStarredCells, getBlueStarredCells } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { getLetterStyles, getCellNumberStyles, getGridLineStyles } from "@/lib/styles";

interface WordPaneProps {
  puzzle: Puzzle;
  sel: { r: number; c: number };
  dir: Dir;
  letters: Record<string, string>;
  rebusEntries: Record<string, string>;
  checkLive: boolean;
  roster: PresenceUser[];
  selfId: string;
  color: string;
  cellOwners?: Record<string, string>;
  shouldColorByPlayer?: boolean;
  cellInks?: Record<string, InkType>;
  onSelect?: (r: number, c: number) => void;
}

export function WordPane({
  puzzle,
  sel,
  dir,
  letters,
  rebusEntries,
  checkLive,
  roster,
  selfId,
  color,
  cellOwners,
  shouldColorByPlayer,
  cellInks,
  onSelect
}: WordPaneProps) {
  const wordCells = useMemo(() => cellsForWord(puzzle, sel.r, sel.c, dir), [puzzle, sel, dir]);
  const starredCells = useMemo(() => getStarredCells(puzzle), [puzzle]);
  const blueStarredCells = useMemo(() => getBlueStarredCells(puzzle), [puzzle]);

  // Determine clue id label prefix like "4-d" or "101-a"
  const label = useMemo(() => {
    const { grid, cols } = puzzle;
    // Find the anchor cell for the word (first in sequence)
    if (wordCells.length === 0) return "";
    const first = wordCells[0];
    const firstCell = grid[idx(first.r, first.c, cols)];
    const num = firstCell?.num || "";
    const d = dir === 'across' ? 'a' : 'd';
    return num ? `${num}-${d}` : `${d}`;
  }, [puzzle, wordCells, dir]);

  // Responsive cell size to fit width (no transform overflow)
  const containerRef = useRef<HTMLDivElement>(null);
  const [cellSize, setCellSize] = useState(40);
  const baseCellSize = 40; // px upper bound

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const compute = () => {
      const available = el.clientWidth; // remaining width next to label
      const n = Math.max(1, wordCells.length);
      // leave 2px headroom to account for borders/gaps
      const px = Math.max(10, Math.min(baseCellSize, Math.floor((available - 2) / n)));
      setCellSize(px);
    };
    const ro = new ResizeObserver(() => {
      compute();
    });
    ro.observe(el);
    compute();
    return () => ro.disconnect();
  }, [wordCells.length]);

  const gridLineStyles = getGridLineStyles();

  // Helper to resolve cell owner color
  const resolvePlayerColor = (userId?: string) => {
    if (!userId) return undefined;
    if (userId === selfId) return color;
    const rUser = roster.find(u => u.id === userId);
    if (rUser?.color) return rUser.color;
    return randomColor(userId);
  };

  return (
    <div className="w-full">
      <div className="flex items-center gap-3">
        <span className="text-lg font-semibold text-foreground whitespace-nowrap select-none leading-none">{label}</span>
        <div ref={containerRef} className="flex-1 overflow-hidden">
          <div
            className="inline-grid relative"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, wordCells.length)}, ${cellSize}px)`,
            }}
          >
            {wordCells.map((wc, i) => {
              const cell = puzzle.grid[idx(wc.r, wc.c, puzzle.cols)];
              const key = `${wc.r},${wc.c}`;
              const ltr = letters[key] || '';
              const rebusEntry = rebusEntries[key] || '';
              const displayText = rebusEntry || ltr;
              const isSel = sel.r === wc.r && sel.c === wc.c;

              // wrong coloring when enabled
              const wrong = checkLive && ltr && cell.sol && ltr !== cell.sol;

              // Selected cell border mimic
              const directionBorders = isSel
                ? (dir === 'across'
                    ? 'shadow-[inset_0_2px_0_0_#f59e0b,inset_0_-2px_0_0_#f59e0b] ring-2 ring-amber-400/10 ring-inset'
                    : 'shadow-[inset_2px_0_0_0_#f59e0b,inset_-2px_0_0_0_#f59e0b] ring-2 ring-amber-400/10 ring-inset')
                : '';

              const ownerId = cellOwners?.[key];
              const ownerColor = shouldColorByPlayer ? resolvePlayerColor(ownerId) : undefined;
              const inkType = cellInks?.[key] || 'normal';

              return (
                <div
                  key={`${key}-${i}`}
                  className={cn(
                    'relative text-center align-middle select-none',
                    cell.block ? 'bg-black' : '',
                    directionBorders
                  )}
                  style={{
                    width: `${cellSize}px`,
                    height: `${cellSize}px`,
                    backgroundColor: cell.block ? 'var(--color-block)' : 'var(--color-cell-background)', // no word highlight
                    ...gridLineStyles,
                  }}
                  onClick={() => onSelect?.(wc.r, wc.c)}
                >
                  {!cell.block && (
                    <>
                      {/* Static display div (no input here) */}
                      <div
                        className={cn(
                          'absolute inset-0 h-full w-full bg-transparent text-center flex items-center justify-center z-10 pt-1',
                          wrong && 'text-red-600'
                        )}
                        style={getLetterStyles(cellSize, !!rebusEntry, shouldColorByPlayer, ownerColor, inkType)}
                      >
                        {displayText}
                      </div>
                      {/* Cell number */}
                      {cell.num && (
                        <span
                          className="absolute left-0 top-0 pl-0.5 pt-0.5 text-muted-foreground pointer-events-none z-30"
                          style={getCellNumberStyles(cellSize, puzzle.cols)}
                        >
                          {cell.num}
                        </span>
                      )}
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
                      {/* Star overlays */}
                      {starredCells.has(key) && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-5">
                          <span
                            className="text-yellow-400/40 drop-shadow-lg"
                            style={{ fontSize: `${cellSize * 0.8}px`, filter: 'drop-shadow(0 0 4px rgba(251, 191, 36, 0.4))' }}
                          >
                            ⭐
                          </span>
                        </div>
                      )}
                      {blueStarredCells.has(key) && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-5">
                          <span
                            className="text-blue-400/40 drop-shadow-lg"
                            style={{ fontSize: `${cellSize * 0.9}px`, filter: 'drop-shadow(0 0 4px rgba(59, 130, 246, 0.4))' }}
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
      </div>
    </div>
  );
}
