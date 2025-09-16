import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
// import React from "react"
import type { Dir, Puzzle } from './types';
import React from "react";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Calculate array index from row and column coordinates
 */
export function idx(r: number, c: number, cols: number): number {
  return r * cols + c;
}

/**
 * Get all cells that form a word starting from the given position
 */
export function cellsForWord(p: Puzzle | null, r: number, c: number, dir: Dir): Array<{ r: number; c: number }> {
  // Be defensive: room/puzzle changes can momentarily leave a stale selection
  // that is out of bounds for the new grid. In those cases, just return [].
  if (!p) return [];
  const { rows, cols, grid } = p;
  if (r < 0 || c < 0 || r >= rows || c >= cols) return [];
  const startCell = grid[idx(r, c, cols)];
  if (!startCell || startCell.block) return [];
  let startR = r, startC = c;
  if (dir === "across") {
    while (startC - 1 >= 0 && !grid[idx(r, startC - 1, cols)].block) startC--;
  } else {
    while (startR - 1 >= 0 && !grid[idx(startR - 1, c, cols)].block) startR--;
  }
  const cells: { r: number; c: number }[] = [];
  if (dir === "across") {
    for (let cc = startC; cc < cols && !grid[idx(r, cc, cols)].block; cc++) cells.push({ r, c: cc });
  } else {
    for (let rr = startR; rr < rows && !grid[idx(rr, c, cols)].block; rr++) cells.push({ r: rr, c });
  }
  return cells;
}

/**
 * Generate a consistent color based on a seed string
 */
export function randomColor(seed: string): string {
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

/**
 * Extract initials from a name
 */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() || "?").join("");
}

/**
 * Check if text has an unpaired leading asterisk
 */
export function hasUnpairedLeadingAsterisk(text: string): boolean {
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

/**
 * Check if clue text contains "starred clue" (case insensitive)
 */
export function hasStarredCluesText(text: string): boolean {
  return text.toLowerCase().includes('starred clue');
}

/**
 * Get all cells that should be starred based on clues with unpaired leading asterisks
 */
export function getStarredCells(puzzle: Puzzle): Set<string> {
  const starredCells = new Set<string>();
  
  // Check both across and down clues
  for (const clues of [puzzle.clues.across, puzzle.clues.down]) {
    for (const [numStr, clueText] of Object.entries(clues)) {
      if (hasUnpairedLeadingAsterisk(clueText)) {
        const num = parseInt(numStr);
        // Find the cell with this number
        const cell = puzzle.grid.find(c => c.num === num);
        if (cell) {
          starredCells.add(`${cell.r},${cell.c}`);
        }
      }
    }
  }
  
  return starredCells;
}

/**
 * Get all cells that should have blue stars based on clues containing "starred clue" text
 */
export function getBlueStarredCells(puzzle: Puzzle): Set<string> {
  const blueStarredCells = new Set<string>();
  
  // Check both across and down clues
  for (const clues of [puzzle.clues.across, puzzle.clues.down]) {
    for (const [numStr, clueText] of Object.entries(clues)) {
      if (hasStarredCluesText(clueText)) {
        const num = parseInt(numStr);
        // Find the cell with this number
        const cell = puzzle.grid.find(c => c.num === num);
        if (cell) {
          blueStarredCells.add(`${cell.r},${cell.c}`);
        }
      }
    }
  }
  
  return blueStarredCells;
}

/**
 * Trigger haptic feedback on supported devices
 */
export const triggerHapticFeedback = (type: 'light' | 'medium' | 'heavy' = 'light') => {
  if ('vibrate' in navigator) {
    const duration = type === 'light' ? 1 : type === 'medium' ? 2 : 5;
    navigator.vibrate(duration);
  }
};

/**
 * Parse clue references from clue text
 */
function parseClueReferences(clueText: string): Array<{ num: number; dir: Dir; match: string; startIndex: number; endIndex: number }> {
  if (!clueText) return [];

  const references: Array<{ num: number; dir: Dir; match: string; startIndex: number; endIndex: number }> = [];

  // Pattern 1: "51d", "23a", "5-Down", "12-Across", "110-Downs" etc.
  const singleRefPattern = /\b(\d+)[-\s]?([ad]|across|downs?|acrosses?)\b/gi;
  let match;
  while ((match = singleRefPattern.exec(clueText)) !== null) {
    const num = parseInt(match[1]);
    const dirStr = match[2].toLowerCase();
    const dir: Dir = (dirStr === 'a' || dirStr === 'across' || dirStr === 'acrosses') ? 'across' : 'down';
    references.push({ 
      num, 
      dir, 
      match: match[0], 
      startIndex: match.index!, 
      endIndex: match.index! + match[0].length 
    });
  }

  // Pattern 2: "3-, 45-, and 67-Across" or "12-, 34-, and 56-Down" (without "as in" prefix)
  const multiRefPattern = /(?<!\bas\s+in\s+)\b(.+?)-(across|downs?|acrosses?)\b/gi;
  while ((match = multiRefPattern.exec(clueText)) !== null) {
    const numbersStr = match[1];
    const dirStr = match[2].toLowerCase();
    const dir: Dir = (dirStr === 'across' || dirStr === 'acrosses') ? 'across' : 'down';

    // Only process if it contains multiple numbers or commas/"and"
    if (numbersStr.includes(',') || numbersStr.includes('and') || (numbersStr.match(/\d+/g) || []).length > 1) {
      const numberMatches = numbersStr.match(/\d+/g);
      if (numberMatches) {
        for (const numStr of numberMatches) {
          const num = parseInt(numStr);
          const numIndex = numbersStr.indexOf(numStr);
          const absoluteStartIndex = match.index! + numIndex;
          references.push({ 
            num, 
            dir, 
            match: numStr, 
            startIndex: absoluteStartIndex, 
            endIndex: absoluteStartIndex + numStr.length 
          });
        }
      }
    }
  }

  // Pattern 3: "as in 3-, 45-, and 67-Across" (with "as in" prefix)
  const asInPattern = /\bas\s+in\s+(.+?)-(across|downs?|acrosses?)\b/gi;
  while ((match = asInPattern.exec(clueText)) !== null) {
    const numbersStr = match[1];
    const dirStr = match[2].toLowerCase();
    const dir: Dir = (dirStr === 'across' || dirStr === 'acrosses') ? 'across' : 'down';

    const numberMatches = numbersStr.match(/\d+/g);
    if (numberMatches) {
      for (const numStr of numberMatches) {
        const num = parseInt(numStr);
        const numIndex = numbersStr.indexOf(numStr);
        const absoluteStartIndex = match.index! + 6 + numIndex; // 6 for "as in "
        references.push({ 
          num, 
          dir, 
          match: numStr, 
          startIndex: absoluteStartIndex, 
          endIndex: absoluteStartIndex + numStr.length 
        });
      }
    }
  }

  // Remove duplicates and sort by position
  const uniqueRefs = references
    .filter((ref, index, arr) => 
      arr.findIndex(r => r.num === ref.num && r.dir === ref.dir && r.startIndex === ref.startIndex) === index
    )
    .sort((a, b) => a.startIndex - b.startIndex);

  return uniqueRefs;
}

/**
 * Render basic Markdown formatting (bold and italics) and clickable clue references in clue text
 */
export function renderClueText(
  text: string, 
  puzzle?: Puzzle, 
  moveFunction?: (r: number, c: number, dir: Dir) => void
): React.ReactNode {
  if (!text) return text;

  // If no puzzle or move function provided, fall back to basic rendering
  if (!puzzle || !moveFunction) {
    return renderBasicMarkdown(text);
  }

  // Parse clue references
  const clueRefs = parseClueReferences(text);
  
  if (clueRefs.length === 0) {
    return renderBasicMarkdown(text);
  }

  // Split text into segments, handling both markdown and clue references
  const segments: Array<{ text: string; isClueRef?: boolean; clueRef?: typeof clueRefs[0] }> = [];
  let lastIndex = 0;

  for (const ref of clueRefs) {
    // Add text before this reference
    if (ref.startIndex > lastIndex) {
      segments.push({ text: text.slice(lastIndex, ref.startIndex) });
    }
    
    // Add the clue reference
    segments.push({ 
      text: text.slice(ref.startIndex, ref.endIndex), 
      isClueRef: true, 
      clueRef: ref 
    });
    
    lastIndex = ref.endIndex;
  }

  // Add remaining text
  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex) });
  }

  // Render segments
  return segments.map((segment, index) => {
    if (segment.isClueRef && segment.clueRef) {
      const { num, dir } = segment.clueRef;
      
      // Find the clue start position
      const starts = startsForDir(puzzle, dir);
      const clueStart = starts.find(start => start.num === num);
      
      if (clueStart) {
        return React.createElement(
          'span',
          {
            key: index,
            className: 'clue-reference-link',
            style: {
              color: '#3b82f6', // blue-500
              textDecoration: 'underline',
              textDecorationStyle: 'dotted',
              cursor: 'pointer'
            },
            onClick: (e: React.MouseEvent) => {
              e.stopPropagation();
              // Move to the start of the target clue
              moveFunction(clueStart.r, clueStart.c, dir);
            }
          },
          segment.text
        );
      }
    }
    
    // Regular text segment - apply markdown formatting
    return React.createElement('span', { key: index }, renderBasicMarkdown(segment.text));
  });
}

/**
 * Helper function to get starts for a direction (simplified version)
 */
function startsForDir(puzzle: Puzzle, dir: Dir): Array<{ num: number; r: number; c: number }> {
  const starts: Array<{ num: number; r: number; c: number }> = [];
  const { rows, cols, grid } = puzzle;
  
  const isBlock = (r: number, c: number) => 
    r < 0 || c < 0 || r >= rows || c >= cols ? true : grid[r * cols + c].block;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = grid[r * cols + c];
      if (cell.block || !cell.num) continue;

      const startsAcross = (c === 0 || isBlock(r, c - 1)) && c + 1 < cols && !isBlock(r, c + 1);
      const startsDown = (r === 0 || isBlock(r - 1, c)) && r + 1 < rows && !isBlock(r + 1, c);

      if ((dir === 'across' && startsAcross) || (dir === 'down' && startsDown)) {
        starts.push({ num: cell.num, r, c });
      }
    }
  }
  
  return starts.sort((a, b) => a.num - b.num);
}

/**
 * Render basic Markdown formatting (bold and italics) without clue references
 */
function renderBasicMarkdown(text: string): React.ReactNode {
  if (!text) return text;

  // Split text by markdown patterns while preserving the delimiters
  // Allow multi-line content and avoid over-constraining with word boundaries.
  // Groups: **bold**, *italic*, _italic_
  const parts = text.split(/(\*\*[^*\s][\s\S]*?[^*\s]\*\*|\*[^*\s][\s\S]*?[^*\s]\*|_[^_\s][\s\S]*?[^_\s]_)/g);

  return parts.map((part, index) => {
    // Bold: **text** (must have non-space content)
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const content = part.slice(2, -2);
      if (content.trim() && !content.startsWith(' ') && !content.endsWith(' ')) {
        return React.createElement('strong', { key: index }, content);
      }
    }
    // Italics: *text* (must have non-space content and not be part of a word)
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2 && !part.startsWith('**')) {
      const content = part.slice(1, -1);
      if (content.trim() && !content.startsWith(' ') && !content.endsWith(' ')) {
        return React.createElement('em', { key: index }, content);
      }
    }
    // Italics: _text_ (must have non-space content and not be part of a word)
    if (part.startsWith('_') && part.endsWith('_') && part.length > 2) {
      const content = part.slice(1, -1);
      if (content.trim() && !content.startsWith(' ') && !content.endsWith(' ')) {
        return React.createElement('em', { key: index }, content);
      }
    }
    // Regular text
    return part;
  });
}
