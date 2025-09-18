// Shared type definitions for the crossword application

export type Dir = "across" | "down";

export type InkType = "normal" | "locked" | "pencil";

export type Cell = {
  r: number;
  c: number;
  block: boolean;
  sol?: string;
  num?: number;
  circled?: boolean;
  rebus?: string;
};

export type ActiveEmoji = {
  id: string;
  emoji: string;
  r: number;
  c: number;
  from: string;
};

export type Puzzle = {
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
  rebuses?: Record<number, string>;
  circles?: Record<string, true>;
};

export type PresenceUser = {
  id: string;
  name: string;
  color: string;
  ts: number;
  cursor?: { r: number; c: number; dir: Dir };
};

export type CellFlags = {
  locked?: boolean;
  incorrect?: boolean;
};
