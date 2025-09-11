import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
// import React from "react"
import type { Dir, Puzzle } from './types';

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
  if (!p) return [];
  const { rows, cols, grid } = p;
  if (grid[idx(r, c, cols)].block) return [];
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
 * Get all cells that should be starred based on clues with unpaired leading asterisks
 */
export function getStarredCells(puzzle: Puzzle): Set<string> {
  const starredCells = new Set<string>();
  
  // Check across clues
  for (const [numStr, clueText] of Object.entries(puzzle.clues.across)) {
    if (hasUnpairedLeadingAsterisk(clueText)) {
      const num = parseInt(numStr);
      // Find the cell with this number
      const cell = puzzle.grid.find(c => c.num === num);
      if (cell) {
        const wordCells = cellsForWord(puzzle, cell.r, cell.c, 'across');
        wordCells.forEach(({ r, c }) => starredCells.add(`${r},${c}`));
      }
    }
  }
  
  // Check down clues
  for (const [numStr, clueText] of Object.entries(puzzle.clues.down)) {
    if (hasUnpairedLeadingAsterisk(clueText)) {
      const num = parseInt(numStr);
      // Find the cell with this number
      const cell = puzzle.grid.find(c => c.num === num);
      if (cell) {
        const wordCells = cellsForWord(puzzle, cell.r, cell.c, 'down');
        wordCells.forEach(({ r, c }) => starredCells.add(`${r},${c}`));
      }
    }
  }
  
  return starredCells;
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
 * Render basic Markdown formatting (bold and italics) in clue text
 */
export function renderClueText(text: string): React.ReactNode {
  if (!text) return text;
  return text;

  // // Split text by markdown patterns while preserving the delimiters
  // // Use stricter patterns to match proper markdown formatting
  // const parts = text.split(/(\*\*[^*\s][^*]*?[^*\s]\*\*|\b\*[^*\s][^*]*?[^*\s]\*\b|\b_[^_\s][^_]*?[^_\s]_\b)/g);

  // return parts.map((part, index) => {
  //   // Bold: **text** (must have non-space content)
  //   if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
  //     const content = part.slice(2, -2);
  //     if (content.trim() && !content.startsWith(' ') && !content.endsWith(' ')) {
  //       return React.createElement('strong', { key: index }, content);
  //     }
  //   }
  //   // Italics: *text* (must have non-space content and not be part of a word)
  //   if (part.startsWith('*') && part.endsWith('*') && part.length > 2 && !part.startsWith('**')) {
  //     const content = part.slice(1, -1);
  //     if (content.trim() && !content.startsWith(' ') && !content.endsWith(' ')) {
  //       return React.createElement('em', { key: index }, content);
  //     }
  //   }
  //   // Italics: _text_ (must have non-space content and not be part of a word)
  //   if (part.startsWith('_') && part.endsWith('_') && part.length > 2) {
  //     const content = part.slice(1, -1);
  //     if (content.trim() && !content.startsWith(' ') && !content.endsWith(' ')) {
  //       return React.createElement('em', { key: index }, content);
  //     }
  //   }
  //   // Regular text
  //   return part;
  // });
}