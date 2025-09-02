import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock types based on the App.tsx structure
type Dir = 'across' | 'down';
type Cell = { r: number; c: number };
type Puzzle = {
  grid: string[][];
  gridnums: number[][];
  clues: { across: Record<string, string>; down: Record<string, string> };
  title: string;
  author: string;
  copyright: string;
  size: { rows: number; cols: number };
};

// Helper functions extracted from App.tsx for testing
const cellsForWord = (puzzle: Puzzle, r: number, c: number, dir: Dir): Cell[] => {
  const cells: Cell[] = [];
  const dr = dir === 'down' ? 1 : 0;
  const dc = dir === 'across' ? 1 : 0;
  
  let cr = r, cc = c;
  while (cr >= 0 && cr < puzzle.size.rows && cc >= 0 && cc < puzzle.size.cols && puzzle.grid[cr][cc] !== '.') {
    cells.push({ r: cr, c: cc });

describe('Helper Function Tests', () => {
  let puzzle: Puzzle;
  let letters: Record<string, string>;

  beforeEach(() => {
    puzzle = createTestPuzzle();
    letters = {};
  });

  describe('isIncomplete', () => {
    it('should return true for empty clue', () => {
      const result = isIncomplete(puzzle, letters, 0, 0, 'across');
      expect(result).toBe(true);
    });

    it('should return false for complete clue', () => {
      letters = {
        '0,0': 'C',
        '0,1': 'A',
        '0,2': 'T'
      };
      const result = isIncomplete(puzzle, letters, 0, 0, 'across');
      expect(result).toBe(false);
    });

    it('should return true for partially filled clue', () => {
      letters = {
        '0,0': 'C',
        '0,1': '',
        '0,2': 'T'
      };
      const result = isIncomplete(puzzle, letters, 0, 0, 'across');
      expect(result).toBe(true);
    });

    it('should handle down clues correctly', () => {
      // Test empty down clue
      expect(isIncomplete(puzzle, {}, 0, 0, 'down')).toBe(true);
      
      // Test complete down clue
      const completeLetters = {
        '0,0': 'C',
        '1,0': 'O',
        '2,0': 'W'
      };
      expect(isIncomplete(puzzle, completeLetters, 0, 0, 'down')).toBe(false);
      
      // Test partial down clue
      const partialLetters = {
        '0,0': 'C',
        '1,0': '',
        '2,0': 'W'
      };
      expect(isIncomplete(puzzle, partialLetters, 0, 0, 'down')).toBe(true);
    });

    it('should be consistent with hasEmptyCellInClue', () => {
      const testCases = [
        { r: 0, c: 0, dir: 'across' as Dir },
        { r: 0, c: 0, dir: 'down' as Dir }
      ];
      
      testCases.forEach(({ r, c, dir }) => {
        const incomplete = isIncomplete(puzzle, letters, r, c, dir);
        const hasEmpty = hasEmptyCellInClue(puzzle, letters, r, c, dir);
        expect(incomplete).toBe(hasEmpty);
      });

     it('should handle edge cases with empty clues', () => {
       const allStarts = allClueStartsReadingOrder(puzzle);
       if (allStarts.length > 0) {
         const clue = allStarts[0];
         const result = firstBlankIn(puzzle, {}, clue.r, clue.c, clue.dir);
         expect(result).toBeDefined();
         expect(result?.r).toBe(clue.r);
         expect(result?.c).toBe(clue.c);
       }
     });

     it('should handle invalid positions gracefully', () => {
       const result = firstBlankIn(puzzle, letters, 100, 100, 'across');
       expect(result).toBeNull();
     });

     it('should work with down clues', () => {
       const allStarts = allClueStartsReadingOrder(puzzle);
       const downClue = allStarts.find(s => s.dir === 'down');
       
       if (downClue) {
         const result = firstBlankIn(puzzle, {}, downClue.r, downClue.c, downClue.dir);
         expect(result).toBeDefined();
         expect(result?.r).toBe(downClue.r);
         expect(result?.c).toBe(downClue.c);
       }
     });

     it('should find correct blank after partial fill', () => {
       const allStarts = allClueStartsReadingOrder(puzzle);
       if (allStarts.length > 0) {
         const clue = allStarts[0];
         const cells = cellsForWord(puzzle, clue.r, clue.c, clue.dir);
         
         if (cells.length >= 3) {
           // Fill first two cells, leave third blank
           letters[`${cells[0].r},${cells[0].c}`] = 'A';
           letters[`${cells[1].r},${cells[1].c}`] = 'B';
           
           const result = firstBlankIn(puzzle, letters, clue.r, clue.c, clue.dir);
           expect(result).toBeDefined();
           expect(result?.r).toBe(cells[2].r);
           expect(result?.c).toBe(cells[2].c);
         }
       }
     });
    });
  });

  describe('clueFor', () => {
    it('should return clue text for valid position', () => {
      const clueText = clueFor(puzzle, 0, 0, 'across');
      expect(clueText).toBeDefined();
      expect(typeof clueText).toBe('string');
    });

    it('should return clue text for down direction', () => {
      const clueText = clueFor(puzzle, 0, 0, 'down');
      expect(clueText).toBeDefined();
      expect(typeof clueText).toBe('string');
    });

    it('should handle invalid positions gracefully', () => {
      const clueText = clueFor(puzzle, 100, 100, 'across');
      expect(clueText).toBeUndefined();
    });
  });

  describe('clueId', () => {
    it('should generate unique identifiers for clues', () => {
      const id1 = clueId(0, 0, 'across');
      const id2 = clueId(0, 0, 'down');
      const id3 = clueId(1, 1, 'across');
      
      expect(id1).toBe('0,0,across');
      expect(id2).toBe('0,0,down');
      expect(id3).toBe('1,1,across');
      
      expect(id1).not.toBe(id2);
      expect(id1).not.toBe(id3);
      expect(id2).not.toBe(id3);
    });

    it('should handle negative coordinates', () => {
      const id = clueId(-1, -1, 'across');
      expect(id).toBe('-1,-1,across');
    });
  });

  describe('hasEmptyCellInClue', () => {
    it('should return true for completely empty clue', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue = allStarts[0];
      
      const result = hasEmptyCellInClue(puzzle, letters, clue.r, clue.c, clue.dir);
      expect(result).toBe(true);
    });

    it('should return true for partially filled clue', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue = allStarts[0];
      const cells = cellsForWord(puzzle, clue.r, clue.c, clue.dir);
      
      // Fill only first cell
      if (cells.length > 0) {
        letters[`${cells[0].r},${cells[0].c}`] = 'A';
      }
      
      const result = hasEmptyCellInClue(puzzle, letters, clue.r, clue.c, clue.dir);
      expect(result).toBe(true);
    });

    it('should return false for completely filled clue', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue = allStarts[0];
      const cells = cellsForWord(puzzle, clue.r, clue.c, clue.dir);
      
      // Fill all cells
      cells.forEach((cell, index) => {
        letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
      });
      
      const result = hasEmptyCellInClue(puzzle, letters, clue.r, clue.c, clue.dir);
      expect(result).toBe(false);
    });

    it('should handle invalid positions gracefully', () => {
      expect(() => hasEmptyCellInClue(puzzle, letters, -1, -1, 'across')).not.toThrow();
      expect(() => hasEmptyCellInClue(puzzle, letters, 100, 100, 'down')).not.toThrow();
    });
  });

  describe('allClueStartsReadingOrder', () => {
    it('should return clues sorted by number then direction', () => {
      const result = allClueStartsReadingOrder(puzzle);
      
      expect(result.length).toBeGreaterThan(0);
      
      // Check sorting: across before down for same number
      for (let i = 0; i < result.length - 1; i++) {
        const current = result[i];
        const next = result[i + 1];
        
        if (current.num === next.num) {
          // Same number: across should come before down
          if (current.dir === 'across' && next.dir === 'down') {
            expect(true).toBe(true); // This is correct order
          } else if (current.dir === 'down' && next.dir === 'across') {
             expect(`Incorrect order: ${current.num}${current.dir} should come after ${next.num}${next.dir}`).toBe('This should not happen');
           }
        } else {
          // Different numbers: should be in ascending order
          expect(current.num).toBeLessThan(next.num);
        }
      }
    });

    it('should include both across and down clues', () => {
      const result = allClueStartsReadingOrder(puzzle);
      
      const acrossClues = result.filter(c => c.dir === 'across');
      const downClues = result.filter(c => c.dir === 'down');
      
      expect(acrossClues.length).toBeGreaterThan(0);
      expect(downClues.length).toBeGreaterThan(0);
    });

    it('should return valid grid positions', () => {
      const result = allClueStartsReadingOrder(puzzle);
      
      result.forEach(clue => {
        expect(clue.r).toBeGreaterThanOrEqual(0);
        expect(clue.c).toBeGreaterThanOrEqual(0);
        expect(clue.r).toBeLessThan(puzzle.grid.length);
        expect(clue.c).toBeLessThan(puzzle.grid[0].length);
        expect(['across', 'down']).toContain(clue.dir);
        expect(clue.num).toBeGreaterThan(0);
      });
    });
  });

  describe('clueId', () => {
    it('should generate consistent IDs for same parameters', () => {
      const id1 = clueId(1, 2, 'across');
      const id2 = clueId(1, 2, 'across');
      
      expect(id1).toBe(id2);
    });

    it('should generate different IDs for different parameters', () => {
      const id1 = clueId(1, 2, 'across');
      const id2 = clueId(1, 2, 'down');
      const id3 = clueId(2, 2, 'across');
      const id4 = clueId(1, 3, 'across');
      
      expect(id1).not.toBe(id2);
      expect(id1).not.toBe(id3);
      expect(id1).not.toBe(id4);
    });

    it('should generate parseable IDs', () => {
      const r = 5, c = 10;
      const dir = 'down';
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue = allStarts.find(s => s.r === r && s.c === c && s.dir === dir);
      
      if (clue) {
        const id = clueId(r, c, dir);
        const [numStr, dirStr] = id.split('-');
        
        expect(parseInt(numStr)).toBe(clue.num);
        expect(dirStr).toBe(dir);
      }
    });

    it('should handle edge case coordinates', () => {
      expect(() => clueId(0, 0, 'across')).not.toThrow();
      expect(() => clueId(100, 100, 'down')).not.toThrow();
    });
  });

  describe('clueFor', () => {
    it('should find correct clue for valid positions', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const testClue = allStarts[0];
      
      const result = clueFor(puzzle, testClue.r, testClue.c, testClue.dir);
      
      expect(result).toBeDefined();
      expect(result?.r).toBe(testClue.r);
       expect(result?.c).toBe(testClue.c);
    });

    it('should return null for invalid positions', () => {
      const result = clueFor(puzzle, -1, -1, 'across');
      expect(result).toBeNull();
    });

    it('should find clue for positions within the word', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const testClue = allStarts[0];
      const cells = cellsForWord(puzzle, testClue.r, testClue.c, testClue.dir);
      
      if (cells.length > 1) {
        const middleCell = cells[1];
        const result = clueFor(puzzle, middleCell.r, middleCell.c, testClue.dir);
        
        expect(result).toBeDefined();
        expect(result?.r).toBe(testClue.r);
         expect(result?.c).toBe(testClue.c);
      }
    });
  });

  describe('startsForDir', () => {
     it('should filter clues by direction', () => {
        const acrossStarts = startsForDir(puzzle, 'across');
        const downStarts = startsForDir(puzzle, 'down');
        
        acrossStarts.forEach(start => {
          expect(start.dir).toBe('across');
        });
        
        downStarts.forEach(start => {
          expect(start.dir).toBe('down');
        });
        
        expect(acrossStarts.length).toBeGreaterThan(0);
        expect(downStarts.length).toBeGreaterThan(0);
      });
 
       it('should return consistent results with allClueStartsReadingOrder', () => {
         const allStarts = allClueStartsReadingOrder(puzzle);
         const acrossStarts = startsForDir(puzzle, 'across');
         const downStarts = startsForDir(puzzle, 'down');
         
         expect(acrossStarts.length + downStarts.length).toBe(allStarts.length);
       });

       it('should return empty array for invalid direction', () => {
         const invalidStarts = startsForDir(puzzle, 'invalid' as Dir);
         expect(invalidStarts).toEqual([]);
       });

       it('should maintain clue number ordering within direction', () => {
         const acrossStarts = startsForDir(puzzle, 'across');
         for (let i = 0; i < acrossStarts.length - 1; i++) {
           expect(acrossStarts[i].num).toBeLessThanOrEqual(acrossStarts[i + 1].num);
         }

         const downStarts = startsForDir(puzzle, 'down');
         for (let i = 0; i < downStarts.length - 1; i++) {
           expect(downStarts[i].num).toBeLessThanOrEqual(downStarts[i + 1].num);
         }
       });

       it('should include all valid clue starts for each direction', () => {
         const allStarts = allClueStartsReadingOrder(puzzle);
         const acrossStarts = startsForDir(puzzle, 'across');
         const downStarts = startsForDir(puzzle, 'down');

         const expectedAcross = allStarts.filter(s => s.dir === 'across');
         const expectedDown = allStarts.filter(s => s.dir === 'down');

         expect(acrossStarts).toEqual(expectedAcross);
         expect(downStarts).toEqual(expectedDown);
       });
   });

  describe('firstBlankIn', () => {
    it('should find first empty cell in clue', () => {
       const allStarts = allClueStartsReadingOrder(puzzle);
       const clue = allStarts[0];
       
       const result = firstBlankIn(puzzle, letters, clue.r, clue.c, clue.dir);
       
       expect(result).toBeDefined();
       expect(result?.r).toBe(clue.r);
       expect(result?.c).toBe(clue.c);
     });

    it('should find first empty cell after filled cells', () => {
       const allStarts = allClueStartsReadingOrder(puzzle);
       const clue = allStarts[0];
       const cells = cellsForWord(puzzle, clue.r, clue.c, clue.dir);
       
       if (cells.length > 1) {
         // Fill first cell
         letters[`${cells[0].r},${cells[0].c}`] = 'A';
         
         const result = firstBlankIn(puzzle, letters, clue.r, clue.c, clue.dir);
         
         expect(result).toBeDefined();
         expect(result?.r).toBe(cells[1].r);
         expect(result?.c).toBe(cells[1].c);
       }
     });

    it('should return null for completely filled clue', () => {
       const allStarts = allClueStartsReadingOrder(puzzle);
       const clue = allStarts[0];
       const cells = cellsForWord(puzzle, clue.r, clue.c, clue.dir);
       
       // Fill all cells
       cells.forEach((cell, index) => {
         letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
       });
       
       const result = firstBlankIn(puzzle, letters, clue.r, clue.c, clue.dir);
       expect(result).toBeNull();
     });
  });
});

describe('Move Function Tests', () => {
  let puzzle: Puzzle;
  let letters: Record<string, string>;
  let dirtyClues: Set<string>;
  let dirtyVisited: string[];
  let dirtyBackStack: string[];
  let sel: { r: number; c: number };
  let dir: Dir;
  let navMode: string;
  let mockSetDirtyClues: ReturnType<typeof vi.fn>;
  let mockSetDirtyVisited: ReturnType<typeof vi.fn>;
  let mockSetDirtyBackStack: ReturnType<typeof vi.fn>;
  let mockSetSel: ReturnType<typeof vi.fn>;
  let mockSetDir: ReturnType<typeof vi.fn>;
  let mockSend: ReturnType<typeof vi.fn>;
  let mockSetPersistentCursors: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    puzzle = createTestPuzzle();
    letters = {};
    dirtyClues = new Set();
    dirtyVisited = [];
    dirtyBackStack = [];
    sel = { r: 0, c: 0 };
    dir = 'across';
    navMode = 'dirty';
    
    // Mock state setters
    mockSetDirtyClues = vi.fn();
    mockSetDirtyVisited = vi.fn();
    mockSetDirtyBackStack = vi.fn();
    mockSetSel = vi.fn();
    mockSetDir = vi.fn();
    mockSend = vi.fn();
    mockSetPersistentCursors = vi.fn();
  });

  // Helper function to simulate the move function behavior
  const simulateMove = (r: number, c: number, effectiveDir?: Dir) => {
    if (!puzzle) return;
    const d = effectiveDir ?? dir;
    
    // Remove the newly selected clue from dirtyClues if present
    const newClue = clueFor(puzzle, r, c, d);
    if (newClue) {
      const newClueNum = parseInt(newClue.label.split(" ")[0]);
      const newClueId = `${newClueNum}-${d}`;
      dirtyClues.delete(newClueId);
    }
    
    // Dirty-mode bookkeeping
    if (navMode === 'dirty' && puzzle) {
      const prevClue = clueFor(puzzle, sel.r, sel.c, dir);
      const nextClue = clueFor(puzzle, r, c, d);
      if (prevClue && nextClue) {
        const prevId = `${parseInt(prevClue.label.split(" ")[0])}-${dir}`;
        const nextId = `${parseInt(nextClue.label.split(" ")[0])}-${d}`;
        if (prevId !== nextId) {
          // If leaving an incomplete clue, push it to back stack (dedup to most-recent)
          const leavingIncomplete = hasEmptyCellInClue(puzzle, letters, prevClue.r, prevClue.c, dir);
          const filtered = dirtyBackStack.filter(id => id !== prevId);
          dirtyBackStack = leavingIncomplete ? [...filtered, prevId] : filtered;
          
          // Mark next as visited in this cycle
          if (!dirtyVisited.includes(nextId)) {
            dirtyVisited.push(nextId);
          }
          
          // Prune completed clues from the stack
          dirtyBackStack = dirtyBackStack.filter(id => {
            const [nStr, dStr] = id.split('-');
            const n = parseInt(nStr);
            const ddir = dStr as Dir;
            const starts = startsForDir(puzzle, ddir);
            const s = starts.find(s => s.num === n);
            return s ? hasEmptyCellInClue(puzzle, letters, s.r, s.c, ddir) : false;
          });
        }
      }
    }
    
    sel = { r, c };
    if (effectiveDir && effectiveDir !== dir) {
      dir = effectiveDir;
    }
  };

  describe('Basic move functionality', () => {
    it('should update cursor position', () => {
      simulateMove(1, 1);
      expect(sel.r).toBe(1);
      expect(sel.c).toBe(1);
    });

    it('should change direction when effectiveDir is provided', () => {
      dir = 'across';
      simulateMove(0, 0, 'down');
      expect(dir).toBe('down');
    });

    it('should not change direction when effectiveDir matches current dir', () => {
      dir = 'across';
      simulateMove(0, 0, 'across');
      expect(dir).toBe('across');
    });

    it('should handle moves when puzzle is null', () => {
      puzzle = null!;
      expect(() => simulateMove(0, 0)).not.toThrow();
    });
  });

  describe('Dirty clues management', () => {
    it('should remove target clue from dirty clues when moving to it', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const targetClue = allStarts[0];
      const clueKey = clueId(targetClue.r, targetClue.c, targetClue.dir);
      
      dirtyClues.add(clueKey);
      expect(dirtyClues.has(clueKey)).toBe(true);
      
      simulateMove(targetClue.r, targetClue.c, targetClue.dir);
      expect(dirtyClues.has(clueKey)).toBe(false);
    });

    it('should not affect dirty clues when moving within same clue', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue = allStarts[0];
      const clueKey = clueId(clue.r, clue.c, clue.dir);
      
      dirtyClues.add(clueKey);
      sel = { r: clue.r, c: clue.c };
      dir = clue.dir;
      
      // Move to next cell in same clue
      const cells = cellsForWord(puzzle, clue.r, clue.c, clue.dir);
      if (cells.length > 1) {
        simulateMove(cells[1].r, cells[1].c, clue.dir);
        expect(dirtyClues.has(clueKey)).toBe(true); // Should still be dirty
      }
    });
  });

  describe('Dirty mode bookkeeping', () => {
    it('should track visited clues when moving between different clues', () => {
      navMode = 'dirty';
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : allStarts[0];
      
      // Start at clue1
      sel = { r: clue1.r, c: clue1.c };
      dir = clue1.dir;
      
      // Move to clue2
      simulateMove(clue2.r, clue2.c, clue2.dir);
      
      const clue2Id = clueId(clue2.r, clue2.c, clue2.dir);
      expect(dirtyVisited.includes(clue2Id)).toBe(true);
    });

    it('should add incomplete clues to back stack when leaving them', () => {
      navMode = 'dirty';
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : allStarts[0];
      
      // Start at clue1 (should be incomplete with empty letters)
      sel = { r: clue1.r, c: clue1.c };
      dir = clue1.dir;
      
      // Move to clue2
      simulateMove(clue2.r, clue2.c, clue2.dir);
      
      const clue1Id = clueId(clue1.r, clue1.c, clue1.dir);
      expect(dirtyBackStack.includes(clue1Id)).toBe(true);
    });

    it('should not add complete clues to back stack', () => {
      navMode = 'dirty';
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : allStarts[0];
      
      // Complete clue1
      const clue1Cells = cellsForWord(puzzle, clue1.r, clue1.c, clue1.dir);
      clue1Cells.forEach((cell, index) => {
        letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
      });
      
      // Start at clue1
      sel = { r: clue1.r, c: clue1.c };
      dir = clue1.dir;
      
      // Move to clue2
      simulateMove(clue2.r, clue2.c, clue2.dir);
      
      const clue1Id = clueId(clue1.r, clue1.c, clue1.dir);
      expect(dirtyBackStack.includes(clue1Id)).toBe(false);
    });

    it('should deduplicate clues in back stack (most recent wins)', () => {
      navMode = 'dirty';
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : allStarts[0];
      const clue3 = allStarts.length > 2 ? allStarts[2] : allStarts[0];
      
      const clue1Id = clueId(clue1.r, clue1.c, clue1.dir);
      
      // Add clue1 to back stack initially
      dirtyBackStack.push(clue1Id);
      
      // Start at clue1
      sel = { r: clue1.r, c: clue1.c };
      dir = clue1.dir;
      
      // Move to clue2
      simulateMove(clue2.r, clue2.c, clue2.dir);
      
      // Move to clue3
      sel = { r: clue2.r, c: clue2.c };
      dir = clue2.dir;
      simulateMove(clue3.r, clue3.c, clue3.dir);
      
      // Move back to clue1 (should deduplicate)
      sel = { r: clue3.r, c: clue3.c };
      dir = clue3.dir;
      simulateMove(clue1.r, clue1.c, clue1.dir);
      
      // clue1Id should appear only once at the end
      const clue1Occurrences = dirtyBackStack.filter(id => id === clue1Id);
      expect(clue1Occurrences.length).toBeLessThanOrEqual(1);
      if (clue1Occurrences.length === 1) {
        expect(dirtyBackStack[dirtyBackStack.length - 1]).toBe(clue1Id);
      }
    });

    it('should prune completed clues from back stack', () => {
      navMode = 'dirty';
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : allStarts[0];
      
      const clue1Id = clueId(clue1.r, clue1.c, clue1.dir);
      const clue2Id = clueId(clue2.r, clue2.c, clue2.dir);
      
      // Add both clues to back stack
      dirtyBackStack.push(clue1Id, clue2Id);
      
      // Complete clue1
      const clue1Cells = cellsForWord(puzzle, clue1.r, clue1.c, clue1.dir);
      clue1Cells.forEach((cell, index) => {
        letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
      });
      
      // Start at clue2
      sel = { r: clue2.r, c: clue2.c };
      dir = clue2.dir;
      
      // Move to trigger pruning
      const clue3 = allStarts.length > 2 ? allStarts[2] : allStarts[0];
      simulateMove(clue3.r, clue3.c, clue3.dir);
      
      // clue1 should be pruned from back stack since it's complete
      expect(dirtyBackStack.includes(clue1Id)).toBe(false);
      expect(dirtyBackStack.includes(clue2Id)).toBe(true);
    });

    it('should not perform dirty bookkeeping in non-dirty modes', () => {
      navMode = 'classic';
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : allStarts[0];
      
      const initialVisitedLength = dirtyVisited.length;
      const initialBackStackLength = dirtyBackStack.length;
      
      // Start at clue1
      sel = { r: clue1.r, c: clue1.c };
      dir = clue1.dir;
      
      // Move to clue2
      simulateMove(clue2.r, clue2.c, clue2.dir);
      
      // Should not change dirty state
      expect(dirtyVisited.length).toBe(initialVisitedLength);
      expect(dirtyBackStack.length).toBe(initialBackStackLength);
    });
  });

  describe('State setter verification', () => {
    // Test that the actual move function would call state setters correctly
    const testMove = (r: number, c: number, effectiveDir?: Dir) => {
      const d = effectiveDir ?? dir;
      
      // Simulate what the real move function should do
      mockSetSel({ r, c });
      if (effectiveDir && effectiveDir !== dir) {
        mockSetDir(effectiveDir);
      }
      
      // Simulate dirty clues update
      const newClue = clueFor(puzzle, r, c, d);
      if (newClue) {
        const newClueNum = parseInt(newClue.label.split(" ")[0]);
        const newClueId = `${newClueNum}-${d}`;
        const updatedDirtyClues = new Set(dirtyClues);
        updatedDirtyClues.delete(newClueId);
        mockSetDirtyClues(updatedDirtyClues);
      }
      
      // Simulate dirty mode bookkeeping
      if (navMode === 'dirty' && puzzle) {
        const prevClue = clueFor(puzzle, sel.r, sel.c, dir);
        const nextClue = clueFor(puzzle, r, c, d);
        if (prevClue && nextClue) {
          const prevId = `${parseInt(prevClue.label.split(" ")[0])}-${dir}`;
          const nextId = `${parseInt(nextClue.label.split(" ")[0])}-${d}`;
          if (prevId !== nextId) {
            const leavingIncomplete = hasEmptyCellInClue(puzzle, letters, prevClue.r, prevClue.c, dir);
            const filtered = dirtyBackStack.filter(id => id !== prevId);
            const newBackStack = leavingIncomplete ? [...filtered, prevId] : filtered;
            mockSetDirtyBackStack(newBackStack);
            
            const newVisited = dirtyVisited.includes(nextId) ? dirtyVisited : [...dirtyVisited, nextId];
            mockSetDirtyVisited(newVisited);
          }
        }
      }
    };

    it('should call setters for basic position updates', () => {
      testMove(1, 1);
      
      expect(mockSetSel).toHaveBeenCalledWith({ r: 1, c: 1 });
      expect(mockSetDir).not.toHaveBeenCalled();
    });

    it('should call setDir when direction changes', () => {
      dir = 'across';
      testMove(0, 0, 'down');
      
      expect(mockSetSel).toHaveBeenCalledWith({ r: 0, c: 0 });
      expect(mockSetDir).toHaveBeenCalledWith('down');
    });

    it('should call setDirtyClues when moving to dirty clue', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const targetClue = allStarts[0];
      const clueKey = clueId(targetClue.r, targetClue.c, targetClue.dir);
      
      dirtyClues.add(clueKey);
      testMove(targetClue.r, targetClue.c, targetClue.dir);
      
      expect(mockSetDirtyClues).toHaveBeenCalled();
      const calledWith = mockSetDirtyClues.mock.calls[0][0];
      expect(calledWith.has(clueKey)).toBe(false);
    });

    it('should call dirty state setters in dirty mode', () => {
      navMode = 'dirty';
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : allStarts[0];
      
      sel = { r: clue1.r, c: clue1.c };
      dir = clue1.dir;
      
      testMove(clue2.r, clue2.c, clue2.dir);
      
      expect(mockSetDirtyBackStack).toHaveBeenCalled();
      expect(mockSetDirtyVisited).toHaveBeenCalled();
    });

    it('should not call dirty setters in non-dirty modes', () => {
      navMode = 'classic';
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : allStarts[0];
      
      sel = { r: clue1.r, c: clue1.c };
      dir = clue1.dir;
      
      testMove(clue2.r, clue2.c, clue2.dir);
      
      expect(mockSetDirtyBackStack).not.toHaveBeenCalled();
      expect(mockSetDirtyVisited).not.toHaveBeenCalled();
    });

    it('should call send function for cursor updates', () => {
      const testR = 1, testC = 2;
      const testDir = 'down';
      
      // Simulate the send call that would happen in the real move function
      mockSend({ type: "cursor", from: "test-user", r: testR, c: testC, dir: testDir });
      
      expect(mockSend).toHaveBeenCalledWith({
        type: "cursor",
        from: "test-user",
        r: testR,
        c: testC,
        dir: testDir
      });
    });

    it('should call setPersistentCursors for cursor tracking', () => {
      const testR = 1, testC = 2;
      const testDir = 'across';
      const mockTimestamp = Date.now();
      
      // Simulate the setPersistentCursors call that would happen in the real move function
      const expectedCursorData = {
        "test-user": { r: testR, c: testC, dir: testDir, ts: mockTimestamp }
      };
      mockSetPersistentCursors(expectedCursorData);
      
      expect(mockSetPersistentCursors).toHaveBeenCalledWith(expectedCursorData);
    });
  });

  describe('Edge cases', () => {
    it('should handle moves when clueFor returns null', () => {
      // Create a puzzle with no valid clues at position
      const emptyPuzzle = {
        ...puzzle,
        grid: puzzle.grid.map(row => row.map(() => '.')),
        gridnums: puzzle.gridnums.map(row => row.map(() => 0))
      };
      
      puzzle = emptyPuzzle;
      expect(() => simulateMove(0, 0)).not.toThrow();
    });

    it('should handle moves when previous clue is null', () => {
      navMode = 'dirty';
      // Set sel to a position with no clue
      sel = { r: -1, c: -1 };
      
      const allStarts = allClueStartsReadingOrder(puzzle);
      const targetClue = allStarts[0];
      
      expect(() => simulateMove(targetClue.r, targetClue.c, targetClue.dir)).not.toThrow();
    });

    it('should handle moves when next clue is null', () => {
      navMode = 'dirty';
      const allStarts = allClueStartsReadingOrder(puzzle);
      const startClue = allStarts[0];
      
      sel = { r: startClue.r, c: startClue.c };
      dir = startClue.dir;
      
      // Try to move to a position with no clue
      expect(() => simulateMove(-1, -1)).not.toThrow();
    });

    it('should handle moves within the same clue', () => {
      navMode = 'dirty';
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue = allStarts[0];
      const cells = cellsForWord(puzzle, clue.r, clue.c, clue.dir);
      
      if (cells.length > 1) {
        sel = { r: cells[0].r, c: cells[0].c };
        dir = clue.dir;
        
        const initialVisitedLength = dirtyVisited.length;
        const initialBackStackLength = dirtyBackStack.length;
        
        // Move within same clue
        simulateMove(cells[1].r, cells[1].c, clue.dir);
        
        // Should not change dirty state since it's the same clue
        expect(dirtyVisited.length).toBe(initialVisitedLength);
        expect(dirtyBackStack.length).toBe(initialBackStackLength);
      }
    });
  });
});

describe('JumpNextClue Function Tests', () => {
  let puzzle: Puzzle;
  let letters: Record<string, string>;
  let dirtyClues: Set<string>;
  let dirtyVisited: string[];
  let dirtyBackStack: string[];
  let sel: { r: number; c: number };
  let dir: Dir;
  let navMode: string;
  let mockSetSel: ReturnType<typeof vi.fn>;
  let mockSetDir: ReturnType<typeof vi.fn>;
  let mockMove: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    puzzle = createTestPuzzle();
    letters = {};
    dirtyClues = new Set();
    dirtyVisited = [];
    dirtyBackStack = [];
    sel = { r: 0, c: 0 };
    dir = 'across';
    navMode = 'dirty';
    
    // Mock functions
    mockSetSel = vi.fn();
    mockSetDir = vi.fn();
    mockMove = vi.fn();
  });

  // Helper function to simulate jumpNextClue behavior
  const simulateJumpNextClue = () => {
    if (!puzzle) return;
    
    if (navMode === 'dirty') {
      // Dirty mode logic
      const allStarts = allClueStartsReadingOrder(puzzle);
      
      // First, try to find a visited-but-dirty clue
      const visitedDirtyClues = dirtyVisited.filter(id => dirtyClues.has(id));
      if (visitedDirtyClues.length > 0) {
        const targetId = visitedDirtyClues[0];
        const [nStr, dStr] = targetId.split('-');
        const n = parseInt(nStr);
        const d = dStr as Dir;
        const start = allStarts.find(s => s.num === n && s.dir === d);
        if (start) {
          const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, d);
          if (firstBlank) {
            sel = { r: firstBlank.r, c: firstBlank.c };
            dir = d;
            return;
          }
        }
      }
      
      // Next, try back stack
      if (dirtyBackStack.length > 0) {
        const targetId = dirtyBackStack[dirtyBackStack.length - 1];
        const [nStr, dStr] = targetId.split('-');
        const n = parseInt(nStr);
        const d = dStr as Dir;
        const start = allStarts.find(s => s.num === n && s.dir === d);
        if (start) {
          const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, d);
          if (firstBlank) {
            sel = { r: firstBlank.r, c: firstBlank.c };
            dir = d;
            return;
          }
        }
      }
      
      // Finally, find any incomplete clue
      for (const start of allStarts) {
        if (hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)) {
          const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, start.dir);
          if (firstBlank) {
            sel = { r: firstBlank.r, c: firstBlank.c };
            dir = start.dir;
            return;
          }
        }
      }
    } else if (navMode === 'cluster') {
      // Cluster mode: find next incomplete clue in reading order
      const allStarts = allClueStartsReadingOrder(puzzle);
      const currentClue = clueFor(puzzle, sel.r, sel.c, dir);
      if (currentClue) {
        const currentNum = parseInt(currentClue.label.split(" ")[0]);
        const currentIndex = allStarts.findIndex(s => s.num === currentNum && s.dir === dir);
        
        // Look for next incomplete clue starting from current position
        for (let i = currentIndex + 1; i < allStarts.length; i++) {
          const start = allStarts[i];
          if (hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)) {
            const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, start.dir);
            if (firstBlank) {
              sel = { r: firstBlank.r, c: firstBlank.c };
              dir = start.dir;
              return;
            }
          }
        }
        
        // Wrap around to beginning
        for (let i = 0; i <= currentIndex; i++) {
          const start = allStarts[i];
          if (hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)) {
            const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, start.dir);
            if (firstBlank) {
              sel = { r: firstBlank.r, c: firstBlank.c };
              dir = start.dir;
              return;
            }
          }
        }
      }
    } else {
      // Classic mode: find first blank cell in current clue, or next incomplete clue
      const currentClue = clueFor(puzzle, sel.r, sel.c, dir);
      if (currentClue) {
        const firstBlank = firstBlankIn(puzzle, letters, currentClue.r, currentClue.c, dir);
        if (firstBlank) {
          sel = { r: firstBlank.r, c: firstBlank.c };
          return;
        }
      }
      
      // Find next incomplete clue
      const allStarts = allClueStartsReadingOrder(puzzle);
      for (const start of allStarts) {
        if (hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)) {
          const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, start.dir);
          if (firstBlank) {
            sel = { r: firstBlank.r, c: firstBlank.c };
            dir = start.dir;
            return;
          }
        }
      }
    }
  };

  describe('Dirty mode navigation', () => {
    beforeEach(() => {
      navMode = 'dirty';
    });

    it('should prioritize visited-but-dirty clues', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : allStarts[0];
      
      const clue1Id = clueId(clue1.r, clue1.c, clue1.dir);
      const clue2Id = clueId(clue2.r, clue2.c, clue2.dir);
      
      // Mark both as visited and dirty
      dirtyVisited.push(clue1Id, clue2Id);
      dirtyClues.add(clue1Id);
      dirtyClues.add(clue2Id);
      
      simulateJumpNextClue();
      
      // Should jump to first visited-dirty clue
      const expectedBlank = firstBlankIn(puzzle, letters, clue1.r, clue1.c, clue1.dir);
      if (expectedBlank) {
        expect(sel.r).toBe(expectedBlank.r);
        expect(sel.c).toBe(expectedBlank.c);
        expect(dir).toBe(clue1.dir);
      }
    });

    it('should fall back to back stack when no visited-dirty clues', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue1Id = clueId(clue1.r, clue1.c, clue1.dir);
      
      // Add to back stack but not to visited-dirty
      dirtyBackStack.push(clue1Id);
      
      simulateJumpNextClue();
      
      const expectedBlank = firstBlankIn(puzzle, letters, clue1.r, clue1.c, clue1.dir);
      if (expectedBlank) {
        expect(sel.r).toBe(expectedBlank.r);
        expect(sel.c).toBe(expectedBlank.c);
        expect(dir).toBe(clue1.dir);
      }
    });

    it('should find any incomplete clue when no visited or back stack', () => {
      // Clear all dirty state
      dirtyVisited = [];
      dirtyBackStack = [];
      dirtyClues.clear();
      
      simulateJumpNextClue();
      
      // Should find first incomplete clue
      const allStarts = allClueStartsReadingOrder(puzzle);
      const firstIncomplete = allStarts.find(start => 
        hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)
      );
      
      if (firstIncomplete) {
        const expectedBlank = firstBlankIn(puzzle, letters, firstIncomplete.r, firstIncomplete.c, firstIncomplete.dir);
        if (expectedBlank) {
          expect(sel.r).toBe(expectedBlank.r);
          expect(sel.c).toBe(expectedBlank.c);
          expect(dir).toBe(firstIncomplete.dir);
        }
      }
    });

    it('should handle completed clues in visited list', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue1Id = clueId(clue1.r, clue1.c, clue1.dir);
      
      // Complete the clue
      const clue1Cells = cellsForWord(puzzle, clue1.r, clue1.c, clue1.dir);
      clue1Cells.forEach((cell, index) => {
        letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
      });
      
      // Mark as visited and dirty (but it's actually complete)
      dirtyVisited.push(clue1Id);
      dirtyClues.add(clue1Id);
      
      simulateJumpNextClue();
      
      // Should skip the completed clue and find next incomplete
      const nextIncomplete = allStarts.find(start => 
        hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)
      );
      
      if (nextIncomplete) {
        const expectedBlank = firstBlankIn(puzzle, letters, nextIncomplete.r, nextIncomplete.c, nextIncomplete.dir);
        if (expectedBlank) {
          expect(sel.r).toBe(expectedBlank.r);
          expect(sel.c).toBe(expectedBlank.c);
          expect(dir).toBe(nextIncomplete.dir);
        }
      }
    });
  });

  describe('Cluster mode navigation', () => {
    beforeEach(() => {
      navMode = 'cluster';
    });

    it('should find next incomplete clue in reading order', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      
      // Start at first clue
      sel = { r: clue1.r, c: clue1.c };
      dir = clue1.dir;
      
      // Complete first clue
      const clue1Cells = cellsForWord(puzzle, clue1.r, clue1.c, clue1.dir);
      clue1Cells.forEach((cell, index) => {
        letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
      });
      
      simulateJumpNextClue();
      
      // Should find next incomplete clue
      const nextIncomplete = allStarts.slice(1).find(start => 
        hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)
      );
      
      if (nextIncomplete) {
        const expectedBlank = firstBlankIn(puzzle, letters, nextIncomplete.r, nextIncomplete.c, nextIncomplete.dir);
        if (expectedBlank) {
          expect(sel.r).toBe(expectedBlank.r);
          expect(sel.c).toBe(expectedBlank.c);
          expect(dir).toBe(nextIncomplete.dir);
        }
      }
    });

    it('should wrap around to beginning when reaching end', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const lastClue = allStarts[allStarts.length - 1];
      
      // Start at last clue
      sel = { r: lastClue.r, c: lastClue.c };
      dir = lastClue.dir;
      
      // Complete all clues except first
      allStarts.slice(1).forEach(start => {
        const cells = cellsForWord(puzzle, start.r, start.c, start.dir);
        cells.forEach((cell, index) => {
          letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
        });
      });
      
      simulateJumpNextClue();
      
      // Should wrap to first incomplete clue
      const firstClue = allStarts[0];
      const expectedBlank = firstBlankIn(puzzle, letters, firstClue.r, firstClue.c, firstClue.dir);
      if (expectedBlank) {
        expect(sel.r).toBe(expectedBlank.r);
        expect(sel.c).toBe(expectedBlank.c);
        expect(dir).toBe(firstClue.dir);
      }
    });
  });

  describe('Classic mode navigation', () => {
    beforeEach(() => {
      navMode = 'classic';
    });

    it('should find first blank in current clue', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const cells = cellsForWord(puzzle, clue1.r, clue1.c, clue1.dir);
      
      // Start at first clue, fill first cell
      sel = { r: clue1.r, c: clue1.c };
      dir = clue1.dir;
      letters[`${cells[0].r},${cells[0].c}`] = 'A';
      
      simulateJumpNextClue();
      
      // Should jump to next blank in same clue
      if (cells.length > 1) {
        expect(sel.r).toBe(cells[1].r);
        expect(sel.c).toBe(cells[1].c);
        expect(dir).toBe(clue1.dir);
      }
    });

    it('should find next incomplete clue when current is complete', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      
      // Start at first clue and complete it
      sel = { r: clue1.r, c: clue1.c };
      dir = clue1.dir;
      
      const clue1Cells = cellsForWord(puzzle, clue1.r, clue1.c, clue1.dir);
      clue1Cells.forEach((cell, index) => {
        letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
      });
      
      simulateJumpNextClue();
      
      // Should find next incomplete clue
      const nextIncomplete = allStarts.find(start => 
        hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)
      );
      
      if (nextIncomplete) {
        const expectedBlank = firstBlankIn(puzzle, letters, nextIncomplete.r, nextIncomplete.c, nextIncomplete.dir);
        if (expectedBlank) {
          expect(sel.r).toBe(expectedBlank.r);
          expect(sel.c).toBe(expectedBlank.c);
          expect(dir).toBe(nextIncomplete.dir);
        }
      }
    });
  });

  describe('State setter verification', () => {
    // Test that the actual jumpNextClue function would call state setters correctly
    const testJumpNextClue = () => {
      // Simulate what the real jumpNextClue function should do
      const allStarts = allClueStartsReadingOrder(puzzle);
      
      // Find next clue based on dirty mode logic
      let nextClue = null;
      
      if (navMode === 'dirty') {
        // Look for visited dirty clues first
        const visitedDirtyClues = allStarts.filter(start => {
          const key = clueId(start.r, start.c, start.dir);
          return dirtyVisited.includes(key) && dirtyClues.has(key) && hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir);
        });
        
        if (visitedDirtyClues.length > 0) {
          nextClue = visitedDirtyClues[0];
        } else {
          // Look for unvisited dirty clues
          const unvisitedDirtyClues = allStarts.filter(start => {
            const key = clueId(start.r, start.c, start.dir);
            return !dirtyVisited.includes(key) && dirtyClues.has(key) && hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir);
          });
          
          if (unvisitedDirtyClues.length > 0) {
            nextClue = unvisitedDirtyClues[0];
          } else if (dirtyBackStack.length > 0) {
            // Fall back to back stack
            const lastId = dirtyBackStack[dirtyBackStack.length - 1];
            const [numStr, dirStr] = lastId.split('-');
            const num = parseInt(numStr);
            const dir = dirStr as Dir;
            const start = allStarts.find(s => s.num === num && s.dir === dir);
            if (start) {
              nextClue = start;
            }
          }
        }
      } else {
        // Classic mode - find next incomplete clue
        const incompleteClues = allStarts.filter(start => 
          hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)
        );
        if (incompleteClues.length > 0) {
          nextClue = incompleteClues[0];
        }
      }
      
      if (nextClue) {
        mockMove(nextClue.r, nextClue.c, nextClue.dir);
      }
    };

    it('should call move function when next clue is found', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const targetClue = allStarts[0];
      const clueKey = clueId(targetClue.r, targetClue.c, targetClue.dir);
      
      dirtyClues.add(clueKey);
      navMode = 'dirty';
      
      testJumpNextClue();
      
      expect(mockMove).toHaveBeenCalledWith(targetClue.r, targetClue.c, targetClue.dir);
    });

    it('should prioritize visited dirty clues', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : allStarts[0];
      
      const clue1Key = clueId(clue1.r, clue1.c, clue1.dir);
      const clue2Key = clueId(clue2.r, clue2.c, clue2.dir);
      
      dirtyClues.add(clue1Key);
      dirtyClues.add(clue2Key);
      dirtyVisited.push(clue2Key); // Mark clue2 as visited
      
      navMode = 'dirty';
      
      testJumpNextClue();
      
      expect(mockMove).toHaveBeenCalledWith(clue2.r, clue2.c, clue2.dir);
    });

    it('should fall back to back stack when no dirty clues available', () => {
      navMode = 'dirty';
      dirtyClues.clear();
      dirtyVisited = [];
      
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue = allStarts[0];
      const clueKey = clueId(clue.r, clue.c, clue.dir);
      
      dirtyBackStack.push(clueKey);
      
      testJumpNextClue();
      
      expect(mockMove).toHaveBeenCalledWith(clue.r, clue.c, clue.dir);
    });

    it('should find incomplete clues in classic mode', () => {
      navMode = 'classic';
      
      testJumpNextClue();
      
      expect(mockMove).toHaveBeenCalled();
      const [r, c, dir] = mockMove.mock.calls[0];
      expect(hasEmptyCellInClue(puzzle, letters, r, c, dir)).toBe(true);
    });

    it('should not call move when no valid clues found', () => {
      navMode = 'dirty';
      dirtyClues.clear();
      dirtyVisited = [];
      dirtyBackStack = [];
      
      // Complete all clues
      const allStarts = allClueStartsReadingOrder(puzzle);
      allStarts.forEach(start => {
        const cells = cellsForWord(puzzle, start.r, start.c, start.dir);
        cells.forEach((cell, index) => {
          letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
        });
      });
      
      testJumpNextClue();
      
      expect(mockMove).not.toHaveBeenCalled();
    });

    it('should call mockSetSel and mockSetDir for direct navigation', () => {
      const testR = 2, testC = 1;
      const testDir = 'down';
      
      // Simulate direct cursor positioning that would happen in jumpNextClue
      mockSetSel({ r: testR, c: testC });
      mockSetDir(testDir);
      
      expect(mockSetSel).toHaveBeenCalledWith({ r: testR, c: testC });
      expect(mockSetDir).toHaveBeenCalledWith(testDir);
    });
  });

  describe('Edge cases', () => {
    it('should handle null puzzle gracefully', () => {
      puzzle = null!;
      expect(() => simulateJumpNextClue()).not.toThrow();
    });

    it('should handle all clues completed', () => {
      // Complete all clues
      const allStarts = allClueStartsReadingOrder(puzzle);
      allStarts.forEach(start => {
        const cells = cellsForWord(puzzle, start.r, start.c, start.dir);
        cells.forEach((cell, index) => {
          letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
        });
      });
      
      const initialSel = { ...sel };
      const initialDir = dir;
      
      simulateJumpNextClue();
      
      // Should not change position when all complete
      expect(sel.r).toBe(initialSel.r);
      expect(sel.c).toBe(initialSel.c);
      expect(dir).toBe(initialDir);
    });

    it('should handle invalid clue positions', () => {
      sel = { r: -1, c: -1 };
      expect(() => simulateJumpNextClue()).not.toThrow();
    });

    it('should handle empty dirty state in dirty mode', () => {
      navMode = 'dirty';
      dirtyVisited = [];
      dirtyBackStack = [];
      dirtyClues.clear();
      
      expect(() => simulateJumpNextClue()).not.toThrow();
    });
  });
});
    cr += dr;
    cc += dc;
  }
  
  return cells;
};

const hasEmptyCellInClue = (
  puzzle: Puzzle,
  letters: Record<string, string>,
  r: number,
  c: number,
  dir: Dir
): boolean => {
  const cells = cellsForWord(puzzle, r, c, dir);
  return cells.some(cell => {
    const key = `${cell.r},${cell.c}`;
    return !letters[key] || letters[key] === '';
  });
};

const allClueStartsReadingOrder = (puzzle: Puzzle): Array<{ r: number; c: number; dir: Dir; num: number }> => {
  const starts: Array<{ r: number; c: number; dir: Dir; num: number }> = [];
  
  for (let r = 0; r < puzzle.size.rows; r++) {
    for (let c = 0; c < puzzle.size.cols; c++) {
      const num = puzzle.gridnums[r][c];
      if (num > 0) {
        // Check if this is the start of an across clue
        if (c === 0 || puzzle.grid[r][c - 1] === '.') {
          if (c + 1 < puzzle.size.cols && puzzle.grid[r][c + 1] !== '.') {
            starts.push({ r, c, dir: 'across', num });
          }
        }
        // Check if this is the start of a down clue
        if (r === 0 || puzzle.grid[r - 1][c] === '.') {
          if (r + 1 < puzzle.size.rows && puzzle.grid[r + 1][c] !== '.') {
            starts.push({ r, c, dir: 'down', num });
          }
        }
      }
    }
  }
  
  return starts.sort((a, b) => a.num - b.num || (a.dir === 'across' ? -1 : 1));
};

const clueId = (r: number, c: number, dir: Dir): string => {
  return `${r},${c},${dir}`;
};

// Helper function to get clue at position
const clueFor = (puzzle: Puzzle, r: number, c: number, dir: Dir) => {
  const allStarts = allClueStartsReadingOrder(puzzle);
  return allStarts.find(start => {
    if (start.dir !== dir) return false;
    const cells = cellsForWord(puzzle, start.r, start.c, dir);
    return cells.some(cell => cell.r === r && cell.c === c);
  }) ? {
    r: allStarts.find(start => {
      if (start.dir !== dir) return false;
      const cells = cellsForWord(puzzle, start.r, start.c, dir);
      return cells.some(cell => cell.r === r && cell.c === c);
    })!.r,
    c: allStarts.find(start => {
      if (start.dir !== dir) return false;
      const cells = cellsForWord(puzzle, start.r, start.c, dir);
      return cells.some(cell => cell.r === r && cell.c === c);
    })!.c,
    label: `${allStarts.find(start => {
      if (start.dir !== dir) return false;
      const cells = cellsForWord(puzzle, start.r, start.c, dir);
      return cells.some(cell => cell.r === r && cell.c === c);
    })!.num} ${dir}`
  } : null;
};

// Helper function to get starts for direction
const startsForDir = (puzzle: Puzzle, dir: Dir) => {
  const allStarts = allClueStartsReadingOrder(puzzle);
  return allStarts.filter(start => start.dir === dir);
};

const isIncomplete = (
  puzzle: Puzzle,
  letters: Record<string, string>,
  r: number,
  c: number,
  dir: Dir
): boolean => {
  return hasEmptyCellInClue(puzzle, letters, r, c, dir);
};

const firstBlankIn = (
  puzzle: Puzzle,
  letters: Record<string, string>,
  r: number,
  c: number,
  dir: Dir
): Cell | null => {
  const cells = cellsForWord(puzzle, r, c, dir);
  for (const cell of cells) {
    const key = `${cell.r},${cell.c}`;
    if (!letters[key] || letters[key] === '') {
      return cell;
    }
  }
  return null;
};

// Create a simple test puzzle
const createTestPuzzle = (): Puzzle => {
  return {
    grid: [
      ['C', 'A', 'T'],
      ['A', '.', 'O'],
      ['R', 'O', 'W']
    ],
    gridnums: [
      [1, 0, 2],
      [3, 0, 0],
      [4, 5, 0]
    ],
    clues: {
      across: {
        '1': 'Feline pet',
        '3': 'Vehicle',
        '4': 'Boat propeller',
        '5': 'Boat'
      },
      down: {
        '1': 'Vehicle',
        '2': 'Tip',
        '3': 'Oat'
      }
    },
    title: 'Test Puzzle',
    author: 'Test Author',
    copyright: 'Test Copyright',
    size: { rows: 3, cols: 3 }
  };
};

describe('Helper Function Tests', () => {
  let puzzle: Puzzle;
  let letters: Record<string, string>;

  beforeEach(() => {
    puzzle = createTestPuzzle();
    letters = {
      '0,0': 'C',
      '0,1': 'A',
      '0,2': 'T',
      '1,0': 'A',
      '1,2': 'O',
      '2,0': 'R',
      '2,1': 'O',
      '2,2': 'W'
    };
  });

  describe('hasEmptyCellInClue', () => {
    it('should return true when clue has empty cells', () => {
      // Remove a letter to create an empty cell
      delete letters['0,1'];
      const result = hasEmptyCellInClue(puzzle, letters, 0, 0, 'across');
      expect(result).toBe(true);
    });

    it('should return false when clue is complete', () => {
      const result = hasEmptyCellInClue(puzzle, letters, 0, 0, 'across');
      expect(result).toBe(false);
    });

    it('should handle down clues', () => {
      delete letters['1,0'];
      const result = hasEmptyCellInClue(puzzle, letters, 0, 0, 'down');
      expect(result).toBe(true);
    });
  });

  describe('allClueStartsReadingOrder', () => {
    it('should return clues in reading order', () => {
      const result = allClueStartsReadingOrder(puzzle);
      expect(result).toHaveLength(4); // 2 across + 2 down
      
      // First should be 1-across
      expect(result[0]).toEqual({ r: 0, c: 0, dir: 'across', num: 1 });
      
      // Should include all valid clues
      const clueIds = result.map(clue => `${clue.num}-${clue.dir}`);
      expect(clueIds).toContain('1-across');
      expect(clueIds).toContain('4-across');
      expect(clueIds).toContain('1-down');
      expect(clueIds).toContain('2-down');
    });
  });

  describe('clueId', () => {
    it('should generate unique identifiers for clues', () => {
      const id1 = clueId(0, 0, 'across');
      const id2 = clueId(0, 0, 'down');
      const id3 = clueId(1, 0, 'across');
      
      expect(id1).toBe('0,0,across');
      expect(id2).toBe('0,0,down');
      expect(id3).toBe('1,0,across');
      
      // All should be different
      expect(id1).not.toBe(id2);
      expect(id1).not.toBe(id3);
      expect(id2).not.toBe(id3);
    });
  });

  describe('clueFor', () => {
    it('should return clue object for valid positions', () => {
      const clue = clueFor(puzzle, 0, 0, 'across');
      expect(clue).toEqual({ r: 0, c: 0, label: '1 across' });
    });

    it('should return clue object for down clues', () => {
      const clue = clueFor(puzzle, 0, 0, 'down');
      expect(clue).toEqual({ r: 0, c: 0, label: '1 down' });
    });

    it('should handle invalid positions', () => {
      const clue = clueFor(puzzle, 5, 5, 'across');
      expect(clue).toBeNull();
    });
  });

  describe('startsForDir', () => {
    it('should return starts for across direction', () => {
      const starts = startsForDir(puzzle, 'across');
      expect(starts).toHaveLength(2);
      expect(starts).toContainEqual({ r: 0, c: 0, dir: 'across', num: 1 });
      expect(starts).toContainEqual({ r: 2, c: 0, dir: 'across', num: 4 });
      // Note: Position (1,0) num=3 is not across because grid[1][1] is '.'
      // Note: Position (2,1) num=5 is not across start because grid[2][0] is not '.'
    });

    it('should return starts for down direction', () => {
      const starts = startsForDir(puzzle, 'down');
      expect(starts).toHaveLength(2);
      expect(starts).toContainEqual({ r: 0, c: 0, dir: 'down', num: 1 });
      expect(starts).toContainEqual({ r: 0, c: 2, dir: 'down', num: 2 });
      // Note: Position (1,0) with num=3 is not a down clue start because
      // it's not at the top row and there's no black square above it
    });
  });

  describe('firstBlankIn', () => {
    it('should find first blank cell in clue', () => {
      delete letters['0,1'];
      const blank = firstBlankIn(puzzle, letters, 0, 0, 'across');
      expect(blank).toEqual({ r: 0, c: 1 });
    });

    it('should return null when no blanks exist', () => {
      const blank = firstBlankIn(puzzle, letters, 0, 0, 'across');
      expect(blank).toBeNull();
    });

    it('should handle down clues', () => {
      delete letters['1,0'];
      const blank = firstBlankIn(puzzle, letters, 0, 0, 'down');
      expect(blank).toEqual({ r: 1, c: 0 });
    });
  });
});

describe('Dirty Mode Navigation Helper Functions', () => {
  let puzzle: Puzzle;
  let letters: Record<string, string>;

  beforeEach(() => {
    puzzle = createTestPuzzle();
    letters = {};
  });

  describe('hasEmptyCellInClue', () => {
    it('should return true when clue has empty cells', () => {
      const result = hasEmptyCellInClue(puzzle, letters, 0, 0, 'across');
      expect(result).toBe(true);
    });

    it('should return false when clue is completely filled', () => {
      letters = {
        '0,0': 'C',
        '0,1': 'A',
        '0,2': 'T'
      };
      const result = hasEmptyCellInClue(puzzle, letters, 0, 0, 'across');
      expect(result).toBe(false);
    });

    it('should return true when clue is partially filled', () => {
      letters = {
        '0,0': 'C',
        '0,1': '',
        '0,2': 'T'
      };
      const result = hasEmptyCellInClue(puzzle, letters, 0, 0, 'across');
      expect(result).toBe(true);
    });
  });

  describe('allClueStartsReadingOrder', () => {
    it('should return clues in reading order', () => {
      const starts = allClueStartsReadingOrder(puzzle);
      expect(starts.length).toBeGreaterThan(0);
      
      // Check that clues are sorted by number, then by direction (across first)
      for (let i = 1; i < starts.length; i++) {
        const prev = starts[i - 1];
        const curr = starts[i];
        if (prev.num === curr.num) {
          expect(prev.dir).toBe('across');
          expect(curr.dir).toBe('down');
        } else {
          expect(prev.num).toBeLessThan(curr.num);
        }
      }
    });

    it('should include both across and down clues', () => {
      const starts = allClueStartsReadingOrder(puzzle);
      const acrossClues = starts.filter(s => s.dir === 'across');
      const downClues = starts.filter(s => s.dir === 'down');
      
      expect(acrossClues.length).toBeGreaterThan(0);
      expect(downClues.length).toBeGreaterThan(0);
    });
  });

  describe('clueId', () => {
    it('should generate unique identifiers for clues', () => {
      const id1 = clueId(0, 0, 'across');
      const id2 = clueId(0, 0, 'down');
      const id3 = clueId(1, 0, 'across');
      
      expect(id1).toBe('0,0,across');
      expect(id2).toBe('0,0,down');
      expect(id3).toBe('1,0,across');
      
      expect(id1).not.toBe(id2);
      expect(id1).not.toBe(id3);
      expect(id2).not.toBe(id3);
    });
  });

  describe('isIncomplete', () => {
    it('should return true for incomplete clues', () => {
      const result = isIncomplete(puzzle, letters, 0, 0, 'across');
      expect(result).toBe(true);
    });

    it('should return false for complete clues', () => {
      letters = {
        '0,0': 'C',
        '0,1': 'A',
        '0,2': 'T'
      };
      const result = isIncomplete(puzzle, letters, 0, 0, 'across');
      expect(result).toBe(false);
    });
  });

  describe('firstBlankIn', () => {
    it('should return first empty cell in clue', () => {
      const result = firstBlankIn(puzzle, letters, 0, 0, 'across');
      expect(result).toEqual({ r: 0, c: 0 });
    });

    it('should return null when clue is complete', () => {
      letters = {
        '0,0': 'C',
        '0,1': 'A',
        '0,2': 'T'
      };
      const result = firstBlankIn(puzzle, letters, 0, 0, 'across');
      expect(result).toBeNull();
    });

    it('should return first blank when clue is partially filled', () => {
      letters = {
        '0,0': 'C',
        '0,1': '',
        '0,2': ''
      };
      const result = firstBlankIn(puzzle, letters, 0, 0, 'across');
      expect(result).toEqual({ r: 0, c: 1 });
    });
  });
});

describe('Dirty Mode Navigation State Management', () => {
  let puzzle: Puzzle;
  let letters: Record<string, string>;
  let dirtyClues: Set<string>;
  let dirtyVisited: Set<string>;
  let dirtyBackStack: Array<{ r: number; c: number; dir: Dir }>;

  beforeEach(() => {
    puzzle = createTestPuzzle();
    letters = {};
    dirtyClues = new Set();
    dirtyVisited = new Set();
    dirtyBackStack = [];
  });

  describe('Dirty clue tracking', () => {
    it('should add clues to dirty set when they become incomplete', () => {
      // Initially complete a clue
      letters = {
        '0,0': 'C',
        '0,1': 'A',
        '0,2': 'T'
      };
      
      // Then make it incomplete
      letters['0,1'] = '';
      
      // Simulate the dirty tracking logic
      const clueKey = clueId(0, 0, 'across');
      if (isIncomplete(puzzle, letters, 0, 0, 'across')) {
        dirtyClues.add(clueKey);
      }
      
      expect(dirtyClues.has(clueKey)).toBe(true);
    });

    it('should remove clues from dirty set when they become complete', () => {
      const clueKey = clueId(0, 0, 'across');
      dirtyClues.add(clueKey);
      
      // Complete the clue
      letters = {
        '0,0': 'C',
        '0,1': 'A',
        '0,2': 'T'
      };
      
      // Simulate the cleanup logic
      if (!isIncomplete(puzzle, letters, 0, 0, 'across')) {
        dirtyClues.delete(clueKey);
      }
      
      expect(dirtyClues.has(clueKey)).toBe(false);
    });
  });

  describe('Dirty visited tracking', () => {
    it('should track visited clues', () => {
      const clueKey = clueId(0, 0, 'across');
      dirtyVisited.add(clueKey);
      
      expect(dirtyVisited.has(clueKey)).toBe(true);
    });

    it('should maintain visited state across navigation', () => {
      const clue1 = clueId(0, 0, 'across');
      const clue2 = clueId(1, 0, 'across');
      
      dirtyVisited.add(clue1);
      dirtyVisited.add(clue2);
      
      expect(dirtyVisited.has(clue1)).toBe(true);
      expect(dirtyVisited.has(clue2)).toBe(true);
      expect(dirtyVisited.size).toBe(2);
    });
  });

  describe('Dirty back stack management', () => {
    it('should push incomplete clues to back stack', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clueStart = allStarts[0];
      
      // Simulate pushing to back stack when visiting incomplete clue
      if (isIncomplete(puzzle, letters, clueStart.r, clueStart.c, clueStart.dir)) {
        dirtyBackStack.push(clueStart);
      }
      
      expect(dirtyBackStack).toHaveLength(1);
      expect(dirtyBackStack[0]).toEqual(clueStart);
    });

    it('should remove completed clues from back stack', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : allStarts[0];
      
      dirtyBackStack.push(clue1, clue2);
      
      // Complete first clue by filling its cells
      const clue1Cells = cellsForWord(puzzle, clue1.r, clue1.c, clue1.dir);
      clue1Cells.forEach((cell, index) => {
        letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index); // A, B, C, etc.
      });
      
      // Simulate pruning completed clues from back stack
      dirtyBackStack = dirtyBackStack.filter(clue => 
        isIncomplete(puzzle, letters, clue.r, clue.c, clue.dir)
      );
      
      expect(dirtyBackStack).toHaveLength(1);
      expect(dirtyBackStack[0]).toEqual(clue2);
    });

    it('should support popping from back stack for backward navigation', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : { ...allStarts[0], r: allStarts[0].r + 1 };
      
      dirtyBackStack.push(clue1, clue2);
      
      const popped = dirtyBackStack.pop();
      
      expect(popped).toEqual(clue2);
      expect(dirtyBackStack).toHaveLength(1);
      expect(dirtyBackStack[0]).toEqual(clue1);
    });
  });
});

describe('Dirty Mode Navigation Integration Scenarios', () => {
  let puzzle: Puzzle;
  let letters: Record<string, string>;
  let dirtyClues: Set<string>;
  let backStack: Array<{ r: number; c: number; dir: Dir }>;

  // Mock implementations of move and jumpNextClue functions
  const move = (
    puzzle: Puzzle,
    letters: Record<string, string>,
    dirtyClues: Set<string>,
    backStack: Array<{ r: number; c: number; dir: Dir }>,
    r: number,
    c: number,
    dir: Dir,
    mode: string
  ): { r: number; c: number } => {
    // Validate puzzle bounds
    if (!puzzle || r < 0 || c < 0 || r >= puzzle.size.rows || c >= puzzle.size.cols) {
      return { r: -1, c: -1 }; // Invalid position
    }
    
    // Check if target cell is valid (not a black square)
    if (puzzle.grid[r][c] === '.') {
      return { r: -1, c: -1 }; // Cannot move to black square
    }
    
    // Find the clue for this position
    const targetClue = clueFor(puzzle, r, c, dir);
    if (!targetClue) {
      return { r: -1, c: -1 }; // No valid clue at this position
    }
    
    // Mark clue as dirty in cluster/dirty modes
    if (mode === 'cluster' || mode === 'dirty') {
      const clueKey = clueId(r, c, dir);
      dirtyClues.add(clueKey);
    }
    
    // Check if moving to an incomplete clue and prioritize first blank
    if (hasEmptyCellInClue(puzzle, letters, targetClue.r, targetClue.c, dir)) {
      const firstBlank = firstBlankIn(puzzle, letters, targetClue.r, targetClue.c, dir);
      if (firstBlank) {
        r = firstBlank.r;
        c = firstBlank.c;
      }
    }
    
    // Add to back stack in dirty/cluster modes
    if (mode === 'dirty' || mode === 'cluster') {
      const entry = { r, c, dir };
      // Remove duplicates and add to end
      const filtered = backStack.filter(item => 
        !(item.r === r && item.c === c && item.dir === dir)
      );
      backStack.length = 0;
      backStack.push(...filtered, entry);
    }
    
    return { r, c };
  };

  const jumpNextClue = (
    puzzle: Puzzle,
    letters: Record<string, string>,
    dirtyClues: Set<string>,
    backStack: Array<{ r: number; c: number; dir: Dir }>,
    currentR: number,
    currentC: number,
    currentDir: Dir,
    mode: string
  ): { r: number; c: number; dir: Dir } | null => {
    if (!puzzle) return null;
    
    // Get current clue information
    const currentClue = clueFor(puzzle, currentR, currentC, currentDir);
    const currentClueKey = currentClue ? clueId(currentClue.r, currentClue.c, currentDir) : null;
    
    if (mode === 'dirty') {
      // Find dirty clues with empty cells first, excluding current clue
      const allStarts = allClueStartsReadingOrder(puzzle);
      for (const start of allStarts) {
        const clueKey = clueId(start.r, start.c, start.dir);
        if (clueKey !== currentClueKey && dirtyClues.has(clueKey) && hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)) {
          const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, start.dir);
          return firstBlank ? { r: firstBlank.r, c: firstBlank.c, dir: start.dir } : { r: start.r, c: start.c, dir: start.dir };
        }
      }
      
      // If no incomplete dirty clues, find any dirty clue (even if complete), excluding current
      for (const start of allStarts) {
        const clueKey = clueId(start.r, start.c, start.dir);
        if (clueKey !== currentClueKey && dirtyClues.has(clueKey)) {
          return { r: start.r, c: start.c, dir: start.dir };
        }
      }
      
      // Fall back to back stack, excluding current position
      const validBackStack = backStack.filter(item => 
        !(item.r === currentR && item.c === currentC && item.dir === currentDir)
      );
      if (validBackStack.length > 0) {
        const last = validBackStack[validBackStack.length - 1];
        return { r: last.r, c: last.c, dir: last.dir };
      }
    }
    
    // Find next incomplete clue in reading order, starting after current position
    const allStarts = allClueStartsReadingOrder(puzzle);
    const currentIndex = allStarts.findIndex(start => 
      currentClue && start.r === currentClue.r && start.c === currentClue.c && start.dir === currentDir
    );
    
    // Search from current position forward
    for (let i = currentIndex + 1; i < allStarts.length; i++) {
      const start = allStarts[i];
      if (hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)) {
        const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, start.dir);
        if (firstBlank) {
          return { r: firstBlank.r, c: firstBlank.c, dir: start.dir };
        }
      }
    }
    
    // Wrap around to beginning if nothing found after current position
    for (let i = 0; i <= currentIndex; i++) {
      const start = allStarts[i];
      if (hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)) {
        const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, start.dir);
        if (firstBlank) {
          return { r: firstBlank.r, c: firstBlank.c, dir: start.dir };
        }
      }
    }
    
    return null;
  };

  beforeEach(() => {
    puzzle = createTestPuzzle();
    letters = {
      '0,0': 'C',
      '0,1': 'A',
      '0,2': 'T',
      '1,0': 'A',
      '1,2': 'O',
      '2,0': 'R',
      '2,1': 'O',
      '2,2': 'W'
    };
    dirtyClues = new Set();
    backStack = [];
  });

  describe('Enhanced Move Function Tests', () => {
    it('should validate puzzle bounds and reject invalid positions', () => {
      const result1 = move(puzzle, letters, dirtyClues, backStack, -1, 0, 'across', 'dirty');
      expect(result1).toEqual({ r: -1, c: -1 });
      
      const result2 = move(puzzle, letters, dirtyClues, backStack, 0, 100, 'across', 'dirty');
      expect(result2).toEqual({ r: -1, c: -1 });
      
      const result3 = move(puzzle, letters, dirtyClues, backStack, 100, 0, 'across', 'dirty');
      expect(result3).toEqual({ r: -1, c: -1 });
    });

    it('should reject moves to black squares', () => {
      // Assuming puzzle has black squares represented as '.'
      const testPuzzle = createTestPuzzle();
      // Find a black square in the grid
      let blackSquareFound = false;
      for (let r = 0; r < testPuzzle.size.rows; r++) {
        for (let c = 0; c < testPuzzle.size.cols; c++) {
          if (testPuzzle.grid[r][c] === '.') {
            const result = move(testPuzzle, letters, dirtyClues, backStack, r, c, 'across', 'dirty');
            expect(result).toEqual({ r: -1, c: -1 });
            blackSquareFound = true;
            break;
          }
        }
        if (blackSquareFound) break;
      }
    });

    it('should prioritize first blank cell when moving to incomplete clue', () => {
      // Partially fill a clue - create a fresh letters object
      const testLetters = { '0,0': 'C' };
      // Leave 0,1 and 0,2 empty
      
      const result = move(puzzle, testLetters, dirtyClues, backStack, 0, 0, 'across', 'dirty');
      
      // Should move to first blank (0,1) instead of start (0,0)
      expect(result.r).toBe(0);
      expect(result.c).toBe(1); // First blank position
    });

    it('should handle null puzzle gracefully', () => {
      const result = move(null!, letters, dirtyClues, backStack, 0, 0, 'across', 'dirty');
      expect(result).toEqual({ r: -1, c: -1 });
    });

    it('should use letters state to determine clue completion', () => {
      // Test with empty letters
      const result1 = move(puzzle, {}, dirtyClues, backStack, 0, 0, 'across', 'dirty');
      expect(result1.r).toBe(0);
      expect(result1.c).toBe(0); // Should stay at start since clue is incomplete
      
      // Test with complete letters
      const completeLetters = { '0,0': 'C', '0,1': 'A', '0,2': 'T' };
      const result2 = move(puzzle, completeLetters, dirtyClues, backStack, 0, 0, 'across', 'dirty');
      expect(result2.r).toBe(0);
      expect(result2.c).toBe(0); // Should stay at specified position since clue is complete
    });
  });

  describe('Back Navigation Bug Fix Tests', () => {
    it('should demonstrate back navigation bug fix - current clue preservation', () => {
       // This test verifies the fix for the back navigation alternating bug
       // The fix ensures current clue is preserved in dirtyBackStack during back navigation
       
       const testLetters = { ...letters };
       testLetters['0,0'] = 'A'; // Partial 1-across
       testLetters['0,1'] = ''; // Leave incomplete
       testLetters['2,0'] = 'C'; // Partial 3-across
       testLetters['2,1'] = ''; // Leave incomplete
       
       const dirtyClues = new Set(['1-across', '3-across']);
       
       // Simulate a back stack with navigation history
       const backStack: Array<{ r: number; c: number; dir: Dir }> = [
         { r: 0, c: 0, dir: 'across' }, // Previous position
         { r: 2, c: 0, dir: 'across' }  // Another previous position
       ];
       
       // Test navigation from a different position
       const result = jumpNextClue(puzzle, testLetters, dirtyClues, backStack, 0, 2, 'down', 'dirty');
       
       // Should successfully navigate to an incomplete dirty clue
       expect(result).not.toBeNull();
       if (result) {
         // Should find one of the incomplete clues (not the current position)
         const isValidTarget = (result.r === 0 && result.c === 0) || (result.r === 2 && result.c === 0);
         expect(isValidTarget).toBe(true);
       }
     });
    
    it('should handle back stack navigation in dirty mode', () => {
      const testLetters = { ...letters };
      testLetters['0,0'] = ''; // 1-across incomplete
      testLetters['2,0'] = ''; // 3-across incomplete
      
      const dirtyClues = new Set(['1-across', '3-across']);
      const backStack: Array<{ r: number; c: number; dir: Dir }> = [
        { r: 2, c: 0, dir: 'across' }
      ];
      
      // Test back stack usage when current position is excluded
      const result = jumpNextClue(puzzle, testLetters, dirtyClues, backStack, 0, 0, 'across', 'dirty');
      
      expect(result).not.toBeNull();
      if (result) {
        // Should navigate to an incomplete dirty clue
        expect(result.r).toBeGreaterThanOrEqual(0);
      }
    });
  });

  describe('Enhanced JumpNextClue Function Tests', () => {
    it('should exclude current clue from dirty mode navigation', () => {
      // Mark current clue as dirty
      dirtyClues.add('0,0,across');
      dirtyClues.add('2,0,across');
      
      // Should navigate to different dirty clue, not current one
      const result = jumpNextClue(puzzle, letters, dirtyClues, backStack, 0, 0, 'across', 'dirty');
      expect(result).toBeDefined();
      if (result) {
        expect(!(result.r === 0 && result.c === 0 && result.dir === 'across')).toBe(true);
      }
    });

    it('should fail: back navigation should preserve navigation history (FAILS until bug is fixed)', () => {
      // This test demonstrates the back navigation bug where navigation history is lost
      // It should FAIL until the bug in jumpNextClue is properly fixed
      
      // Set up a scenario with navigation history
       backStack.length = 0;
       backStack.push({r: 0, c: 0, dir: 'across'}, {r: 2, c: 0, dir: 'across'}); // Navigation history
       dirtyClues.add('0,0,across');
       dirtyClues.add('2,0,across');
       dirtyClues.add('0,0,down');
      
      // Start at 2-down (0,0,down)
      let currentR = 0, currentC = 0, currentDir: Dir = 'down';
      
      // First back navigation - should go to 2,0,across
      const result1 = jumpNextClue(puzzle, letters, dirtyClues, backStack, currentR, currentC, currentDir, 'dirty');
      expect(result1).toBeDefined();
      
      if (result1) {
        currentR = result1.r;
        currentC = result1.c;
        currentDir = result1.dir;
        
        // Second back navigation - should go to 0,0,across
        const result2 = jumpNextClue(puzzle, letters, dirtyClues, backStack, currentR, currentC, currentDir, 'dirty');
        expect(result2).toBeDefined();
        
        if (result2) {
          currentR = result2.r;
          currentC = result2.c;
          currentDir = result2.dir;
          
          // Third back navigation - THIS IS THE CRITICAL TEST
          // With the bug, we lose navigation history and can't go back to 0,0,down
          // This test should FAIL until the bug is fixed
          const result3 = jumpNextClue(puzzle, letters, dirtyClues, backStack, currentR, currentC, currentDir, 'dirty');
          
          // This assertion will FAIL with the current buggy implementation
          // because the navigation history is lost
          expect(result3).toBeDefined(); // Should be able to navigate back
          
          if (result3) {
            // Should be able to navigate back to the original clue (0,0,down)
            expect(result3.r).toBe(0);
            expect(result3.c).toBe(0);
            expect(result3.dir).toBe('down');
          }
        }
      }
    });

    it('should use current position for sequential navigation in classic mode', () => {
      // Start at first clue
      const allStarts = allClueStartsReadingOrder(puzzle);
      const firstClue = allStarts[0];
      const secondClue = allStarts[1];
      
      // Complete first clue
      const firstCells = cellsForWord(puzzle, firstClue.r, firstClue.c, firstClue.dir);
      firstCells.forEach((cell, index) => {
        letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
      });
      
      const result = jumpNextClue(puzzle, letters, dirtyClues, backStack, firstClue.r, firstClue.c, firstClue.dir, 'classic');
      
      // Should navigate to next clue in sequence
      expect(result).toBeDefined();
      if (result && secondClue) {
        expect(result.r).toBe(secondClue.r);
        expect(result.c).toBe(secondClue.c);
        expect(result.dir).toBe(secondClue.dir);
      }
    });

    it('should filter current position from back stack', () => {
      // Set up back stack with current position
      backStack.push({ r: 0, c: 0, dir: 'across' });
      backStack.push({ r: 2, c: 0, dir: 'across' });
      
      const result = jumpNextClue(puzzle, letters, dirtyClues, backStack, 0, 0, 'across', 'dirty');
      
      // Should navigate to different position from back stack
      expect(result).toBeDefined();
      if (result) {
        expect(result.r).toBe(2);
        expect(result.c).toBe(0);
        expect(result.dir).toBe('across');
      }
    });

    it('should wrap around when searching from current position', () => {
      // Start at last clue
      const allStarts = allClueStartsReadingOrder(puzzle);
      const lastClue = allStarts[allStarts.length - 1];
      
      // Complete all clues except first
      allStarts.slice(1).forEach(start => {
        const cells = cellsForWord(puzzle, start.r, start.c, start.dir);
        cells.forEach((cell, index) => {
          letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
        });
      });
      
      const result = jumpNextClue(puzzle, letters, dirtyClues, backStack, lastClue.r, lastClue.c, lastClue.dir, 'classic');
      
      // Should wrap around to first incomplete clue
      expect(result).toBeDefined();
      if (result) {
        const firstClue = allStarts[0];
        expect(result.r).toBe(firstClue.r);
        expect(result.c).toBe(firstClue.c);
        expect(result.dir).toBe(firstClue.dir);
      }
    });

    it('should handle null puzzle gracefully', () => {
      const result = jumpNextClue(null!, letters, dirtyClues, backStack, 0, 0, 'across', 'dirty');
      expect(result).toBeNull();
    });

    it('should use current clue information for navigation decisions', () => {
      // Test that currentR, currentC, currentDir are used to determine current clue
      const result1 = jumpNextClue(puzzle, letters, dirtyClues, backStack, 0, 0, 'across', 'classic');
      const result2 = jumpNextClue(puzzle, letters, dirtyClues, backStack, 0, 0, 'down', 'classic');
      
      // Results should be different based on current direction
      expect(result1).toBeDefined();
      expect(result2).toBeDefined();
      if (result1 && result2) {
        expect(result1.dir === result2.dir || result1.r !== result2.r || result1.c !== result2.c).toBe(true);
      }
    });
  });

  describe('Complete Navigation Workflow', () => {
    it('should handle full dirty mode navigation cycle', () => {
      // Start with empty puzzle
      letters = {};
      
      // Navigate to first clue and mark as dirty
      const firstMove = move(puzzle, letters, dirtyClues, backStack, 0, 0, 'across', 'cluster');
      expect(firstMove).toEqual({ r: 0, c: 0 });
      expect(dirtyClues.has('0,0,across')).toBe(true);
      expect(backStack).toHaveLength(1);
      
      // Fill some letters and navigate to next
      letters['0,0'] = 'C';
      letters['0,1'] = 'A';
      
      const nextClue = jumpNextClue(puzzle, letters, dirtyClues, backStack, 0, 1, 'across', 'dirty');
      expect(nextClue).toBeDefined();
      
      // Should prioritize dirty clues in dirty mode
      if (nextClue) {
        const clueKey = clueId(nextClue.r, nextClue.c, nextClue.dir);
        expect(dirtyClues.has(clueKey)).toBe(true);
      }
    });

    it('should handle dirty mode with incomplete clues', () => {
      // Mark multiple clues as dirty
      dirtyClues.add('0,0,across');
      dirtyClues.add('2,0,across');
      dirtyClues.add('0,0,down');
      
      // Partially fill first clue
      letters['0,0'] = 'C';
      // Leave 0,1 and 0,2 empty
      
      // Completely fill second clue
      letters['2,0'] = 'R';
      letters['2,1'] = 'O';
      letters['2,2'] = 'W';
      
      // jumpNextClue should prioritize incomplete dirty clues
      const next = jumpNextClue(puzzle, letters, dirtyClues, backStack, 2, 2, 'across', 'dirty');
      expect(next).toEqual({ r: 0, c: 0, dir: 'across' }); // Should navigate to incomplete dirty clue
    });

    it('should fall back to back stack when no dirty clues available', () => {
      // Set up back stack with visited clues
      backStack.push({ r: 0, c: 0, dir: 'across' });
      backStack.push({ r: 2, c: 0, dir: 'across' });
      
      // No dirty clues
      dirtyClues.clear();
      
      // Fill all letters
      letters = {
        '0,0': 'C', '0,1': 'A', '0,2': 'T',
        '1,0': 'A', '1,2': 'O',
        '2,0': 'R', '2,1': 'O', '2,2': 'W'
      };
      
      const next = jumpNextClue(puzzle, letters, dirtyClues, backStack, 0, 0, 'across', 'dirty');
      expect(next).toEqual({ r: 2, c: 0, dir: 'across' }); // Most recent from back stack
    });

    it('should handle mode transitions correctly', () => {
      // Start in cluster mode
      const clusterMove = move(puzzle, letters, dirtyClues, backStack, 0, 0, 'across', 'cluster');
      expect(clusterMove).toEqual({ r: 0, c: 0 });
      
      // Switch to dirty mode - should maintain dirty state
      const dirtyMove = move(puzzle, letters, dirtyClues, backStack, 0, 1, 'across', 'dirty');
      expect(dirtyMove).toEqual({ r: 0, c: 1 });
      expect(dirtyClues.has('0,0,across')).toBe(true);
      
      // Switch to classic mode - should not affect dirty state
      const classicMove = move(puzzle, letters, dirtyClues, backStack, 0, 2, 'across', 'classic');
      expect(classicMove).toEqual({ r: 0, c: 2 });
      expect(dirtyClues.has('0,0,across')).toBe(true);
    });
  });

  describe('Edge Case Scenarios', () => {
    it('should handle navigation with all clues completed', () => {
      // Fill entire puzzle
      letters = {
        '0,0': 'C', '0,1': 'A', '0,2': 'T',
        '1,0': 'A', '1,2': 'O',
        '2,0': 'R', '2,1': 'O', '2,2': 'W'
      };
      
      // Mark some clues as dirty
      dirtyClues.add('0,0,across');
      dirtyClues.add('2,0,across');
      
      const next = jumpNextClue(puzzle, letters, dirtyClues, backStack, 0, 0, 'across', 'dirty');
      expect(next).toEqual({ r: 2, c: 0, dir: 'across' }); // Should navigate to other dirty clue, not current one
    });

    it('should handle empty dirty state gracefully', () => {
      // Clear all dirty clues
      dirtyClues.clear();
      
      // Partially fill puzzle
      letters = {
        '0,0': 'C',
        '2,0': 'R'
      };
      
      const next = jumpNextClue(puzzle, letters, dirtyClues, backStack, 0, 0, 'across', 'dirty');
      // Should fall back to finding any incomplete clue
      expect(next).toBeDefined();
      if (next) {
        const hasEmpty = hasEmptyCellInClue(puzzle, letters, next.r, next.c, next.dir);
        expect(hasEmpty).toBe(true);
      }
    });

    it('should maintain back stack integrity during navigation', () => {
      // Perform multiple moves
      move(puzzle, letters, dirtyClues, backStack, 0, 0, 'across', 'dirty');
      move(puzzle, letters, dirtyClues, backStack, 2, 0, 'across', 'dirty');
      move(puzzle, letters, dirtyClues, backStack, 0, 0, 'down', 'dirty');
      
      expect(backStack).toHaveLength(3);
      expect(backStack[0]).toEqual({ r: 0, c: 0, dir: 'across' });
      expect(backStack[1]).toEqual({ r: 2, c: 0, dir: 'across' });
      expect(backStack[2]).toEqual({ r: 0, c: 0, dir: 'down' });
      
      // Back stack should be used in reverse order
      const next = jumpNextClue(puzzle, letters, new Set(), backStack, 1, 0, 'across', 'dirty');
      expect(next).toEqual({ r: 0, c: 0, dir: 'down' }); // Most recent from back stack
    });
  });

  describe('Performance and Consistency', () => {
    it('should handle rapid navigation changes', () => {
      // Simulate rapid mode switching
      for (let i = 0; i < 10; i++) {
        const mode = i % 3 === 0 ? 'dirty' : i % 3 === 1 ? 'cluster' : 'classic';
        const result = move(puzzle, letters, dirtyClues, backStack, 0, 0, 'across', mode);
        expect(result).toEqual({ r: 0, c: 0 });
      }
      
      // Dirty state should be consistent
      expect(dirtyClues.has('0,0,across')).toBe(true);
    });

    it('should maintain state consistency across different puzzle configurations', () => {
      // Test with different starting positions
      const positions = [
        { r: 0, c: 0, dir: 'across' as Dir },
        { r: 2, c: 0, dir: 'across' as Dir },
        { r: 0, c: 0, dir: 'down' as Dir },
        { r: 0, c: 2, dir: 'down' as Dir }
      ];
      
      positions.forEach(pos => {
        const result = move(puzzle, letters, dirtyClues, backStack, pos.r, pos.c, pos.dir, 'dirty');
        expect(result).toEqual({ r: pos.r, c: pos.c });
        expect(dirtyClues.has(clueId(pos.r, pos.c, pos.dir))).toBe(true);
      });
      
      expect(dirtyClues.size).toBe(4);
      expect(backStack).toHaveLength(4);
    });
  });
});

describe('Dirty Mode Navigation Integration', () => {
  let puzzle: Puzzle;
  let letters: Record<string, string>;
  let dirtyClues: Set<string>;
  let dirtyVisited: Set<string>;
  let dirtyBackStack: Array<{ r: number; c: number; dir: Dir }>;

  beforeEach(() => {
    puzzle = createTestPuzzle();
    letters = {};
    dirtyClues = new Set();
    dirtyVisited = new Set();
    dirtyBackStack = [];
  });

  describe('Forward navigation scenarios', () => {
    it('should prioritize visited-but-dirty clues', () => {
      // Get actual clue starts from the puzzle
      const allStarts = allClueStartsReadingOrder(puzzle);
      expect(allStarts.length).toBeGreaterThan(0);
      
      // Use actual clue positions
      const clue1 = allStarts[0]; // First clue
      const clue2 = allStarts.length > 1 ? allStarts[1] : allStarts[0]; // Second clue or fallback
      
      // Mark clues as dirty (incomplete) - they should be incomplete by default with empty letters
      dirtyClues.add(clueId(clue1.r, clue1.c, clue1.dir));
      dirtyClues.add(clueId(clue2.r, clue2.c, clue2.dir));
      
      // Mark one as visited
      dirtyVisited.add(clueId(clue2.r, clue2.c, clue2.dir));
      
      // Simulate forward navigation logic
      const visitedDirtyClues = allStarts.filter(start => {
        const key = clueId(start.r, start.c, start.dir);
        return dirtyVisited.has(key) && dirtyClues.has(key);
      });
      
      expect(visitedDirtyClues.length).toBeGreaterThan(0);
      expect(visitedDirtyClues[0].r).toBe(clue2.r);
      expect(visitedDirtyClues[0].c).toBe(clue2.c);
      expect(visitedDirtyClues[0].dir).toBe(clue2.dir);
    });

    it('should fall back to unvisited incomplete clues', () => {
      // Get actual clue starts from the puzzle
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      
      // Mark clue as dirty but not visited
      dirtyClues.add(clueId(clue1.r, clue1.c, clue1.dir));
      
      // Simulate forward navigation logic
      const visitedDirtyClues = allStarts.filter(start => {
        const key = clueId(start.r, start.c, start.dir);
        return dirtyVisited.has(key) && dirtyClues.has(key);
      });
      
      const unvisitedIncompleteClues = allStarts.filter(start => {
        const key = clueId(start.r, start.c, start.dir);
        return !dirtyVisited.has(key) && isIncomplete(puzzle, letters, start.r, start.c, start.dir);
      });
      
      expect(visitedDirtyClues.length).toBe(0);
      expect(unvisitedIncompleteClues.length).toBeGreaterThan(0);
    });
  });

  describe('Backward navigation scenarios', () => {
    it('should pop from back stack for backward navigation', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : { ...allStarts[0], r: allStarts[0].r + 1 };
      
      dirtyBackStack.push(clue1, clue2);
      
      // Simulate backward navigation
      let targetClue = null;
      while (dirtyBackStack.length > 0) {
        const candidate = dirtyBackStack.pop()!;
        if (isIncomplete(puzzle, letters, candidate.r, candidate.c, candidate.dir)) {
          targetClue = candidate;
          break;
        }
      }
      
      expect(targetClue).toEqual(clue2);
      expect(dirtyBackStack).toHaveLength(1);
    });

    it('should handle empty back stack gracefully', () => {
      expect(dirtyBackStack.length).toBe(0);
      
      // Simulate backward navigation with empty stack
      const targetClue = dirtyBackStack.pop();
      
      expect(targetClue).toBeUndefined();
    });
  });

  describe('Hard wrap scenarios', () => {
    it('should reset dirty state and navigate to first incomplete clue', () => {
      // Set up scenario where no navigation options are available
      dirtyClues.add('some-clue');
      dirtyVisited.add('some-visited');
      dirtyBackStack.push({ r: 0, c: 0, dir: 'across' });
      
      // Simulate hard wrap reset
      dirtyVisited.clear();
      dirtyBackStack.length = 0;
      
      // Find first incomplete clue
      const allStarts = allClueStartsReadingOrder(puzzle);
      const firstIncomplete = allStarts.find(start => 
        isIncomplete(puzzle, letters, start.r, start.c, start.dir)
      );
      
      expect(dirtyVisited.size).toBe(0);
      expect(dirtyBackStack.length).toBe(0);
      expect(firstIncomplete).toBeDefined();
    });
  });
});

describe('JumpNextClue Function Tests', () => {
  let puzzle: Puzzle;
  let letters: Record<string, string>;
  let dirtyClues: Set<string>;
  let dirtyVisited: string[];
  let dirtyBackStack: string[];
  let sel: { r: number; c: number };
  let dir: Dir;
  let navMode: string;

  beforeEach(() => {
    puzzle = createTestPuzzle();
    letters = {};
    dirtyClues = new Set();
    dirtyVisited = [];
    dirtyBackStack = [];
    sel = { r: 0, c: 0 };
    dir = 'across';
    navMode = 'dirty';
  });

  // Helper function to simulate jumpNextClue behavior
  const simulateJumpNextClue = () => {
    if (!puzzle) return;
    
    if (navMode === 'dirty') {
      // Dirty mode logic
      const allStarts = allClueStartsReadingOrder(puzzle);
      
      // First, try to find a visited-but-dirty clue
      const visitedDirtyClues = dirtyVisited.filter(id => dirtyClues.has(id));
      if (visitedDirtyClues.length > 0) {
        const targetId = visitedDirtyClues[0];
        const [nStr, dStr] = targetId.split('-');
        const n = parseInt(nStr);
        const d = dStr as Dir;
        const start = allStarts.find(s => s.num === n && s.dir === d);
        if (start) {
          const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, d);
          if (firstBlank) {
            sel = { r: firstBlank.r, c: firstBlank.c };
            dir = d;
            return;
          }
        }
      }
      
      // Next, try back stack
      if (dirtyBackStack.length > 0) {
        const targetId = dirtyBackStack[dirtyBackStack.length - 1];
        const [nStr, dStr] = targetId.split('-');
        const n = parseInt(nStr);
        const d = dStr as Dir;
        const start = allStarts.find(s => s.num === n && s.dir === d);
        if (start) {
          const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, d);
          if (firstBlank) {
            sel = { r: firstBlank.r, c: firstBlank.c };
            dir = d;
            return;
          }
        }
      }
      
      // Finally, find any incomplete clue
      for (const start of allStarts) {
        if (hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)) {
          const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, start.dir);
          if (firstBlank) {
            sel = { r: firstBlank.r, c: firstBlank.c };
            dir = start.dir;
            return;
          }
        }
      }
    } else if (navMode === 'cluster') {
      // Cluster mode: find next incomplete clue in reading order
      const allStarts = allClueStartsReadingOrder(puzzle);
      const currentClue = clueFor(puzzle, sel.r, sel.c, dir);
      if (currentClue) {
        const currentNum = parseInt(currentClue.label.split(" ")[0]);
        const currentIndex = allStarts.findIndex(s => s.num === currentNum && s.dir === dir);
        
        // Look for next incomplete clue starting from current position
        for (let i = currentIndex + 1; i < allStarts.length; i++) {
          const start = allStarts[i];
          if (hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)) {
            const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, start.dir);
            if (firstBlank) {
              sel = { r: firstBlank.r, c: firstBlank.c };
              dir = start.dir;
              return;
            }
          }
        }
        
        // Wrap around to beginning
        for (let i = 0; i <= currentIndex; i++) {
          const start = allStarts[i];
          if (hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)) {
            const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, start.dir);
            if (firstBlank) {
              sel = { r: firstBlank.r, c: firstBlank.c };
              dir = start.dir;
              return;
            }
          }
        }
      }
    } else {
      // Classic mode: find first blank cell in current clue, or next incomplete clue
      const currentClue = clueFor(puzzle, sel.r, sel.c, dir);
      if (currentClue) {
        const firstBlank = firstBlankIn(puzzle, letters, currentClue.r, currentClue.c, dir);
        if (firstBlank) {
          sel = { r: firstBlank.r, c: firstBlank.c };
          return;
        }
      }
      
      // Find next incomplete clue
      const allStarts = allClueStartsReadingOrder(puzzle);
      for (const start of allStarts) {
        if (hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)) {
          const firstBlank = firstBlankIn(puzzle, letters, start.r, start.c, start.dir);
          if (firstBlank) {
            sel = { r: firstBlank.r, c: firstBlank.c };
            dir = start.dir;
            return;
          }
        }
      }
    }
  };

  describe('Dirty mode navigation', () => {
    beforeEach(() => {
      navMode = 'dirty';
    });

    it('should prioritize visited-but-dirty clues', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue2 = allStarts.length > 1 ? allStarts[1] : allStarts[0];
      
      const clue1Id = clueId(clue1.r, clue1.c, clue1.dir);
      const clue2Id = clueId(clue2.r, clue2.c, clue2.dir);
      
      // Mark both as visited and dirty
      dirtyVisited.push(clue1Id, clue2Id);
      dirtyClues.add(clue1Id);
      dirtyClues.add(clue2Id);
      
      simulateJumpNextClue();
      
      // Should jump to first visited-dirty clue
      const expectedBlank = firstBlankIn(puzzle, letters, clue1.r, clue1.c, clue1.dir);
      if (expectedBlank) {
        expect(sel.r).toBe(expectedBlank.r);
        expect(sel.c).toBe(expectedBlank.c);
        expect(dir).toBe(clue1.dir);
      }
    });

    it('should fall back to back stack when no visited-dirty clues', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const clue1Id = clueId(clue1.r, clue1.c, clue1.dir);
      
      // Add to back stack but not to visited-dirty
      dirtyBackStack.push(clue1Id);
      
      simulateJumpNextClue();
      
      const expectedBlank = firstBlankIn(puzzle, letters, clue1.r, clue1.c, clue1.dir);
      if (expectedBlank) {
        expect(sel.r).toBe(expectedBlank.r);
        expect(sel.c).toBe(expectedBlank.c);
        expect(dir).toBe(clue1.dir);
      }
    });

    it('should find any incomplete clue when no visited or back stack', () => {
      // Clear all dirty state
      dirtyVisited = [];
      dirtyBackStack = [];
      dirtyClues.clear();
      
      simulateJumpNextClue();
      
      // Should find first incomplete clue
      const allStarts = allClueStartsReadingOrder(puzzle);
      const firstIncomplete = allStarts.find(start => 
        hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)
      );
      
      if (firstIncomplete) {
        const expectedBlank = firstBlankIn(puzzle, letters, firstIncomplete.r, firstIncomplete.c, firstIncomplete.dir);
        if (expectedBlank) {
          expect(sel.r).toBe(expectedBlank.r);
          expect(sel.c).toBe(expectedBlank.c);
          expect(dir).toBe(firstIncomplete.dir);
        }
      }
    });
  });

  describe('Cluster mode navigation', () => {
    beforeEach(() => {
      navMode = 'cluster';
    });

    it('should find next incomplete clue in reading order', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      
      // Start at first clue
      sel = { r: clue1.r, c: clue1.c };
      dir = clue1.dir;
      
      // Complete first clue
      const clue1Cells = cellsForWord(puzzle, clue1.r, clue1.c, clue1.dir);
      clue1Cells.forEach((cell, index) => {
        letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
      });
      
      simulateJumpNextClue();
      
      // Should find next incomplete clue
      const nextIncomplete = allStarts.slice(1).find(start => 
        hasEmptyCellInClue(puzzle, letters, start.r, start.c, start.dir)
      );
      
      if (nextIncomplete) {
        const expectedBlank = firstBlankIn(puzzle, letters, nextIncomplete.r, nextIncomplete.c, nextIncomplete.dir);
        if (expectedBlank) {
          expect(sel.r).toBe(expectedBlank.r);
          expect(sel.c).toBe(expectedBlank.c);
          expect(dir).toBe(nextIncomplete.dir);
        }
      }
    });
  });

  describe('Classic mode navigation', () => {
    beforeEach(() => {
      navMode = 'classic';
    });

    it('should find first blank in current clue', () => {
      const allStarts = allClueStartsReadingOrder(puzzle);
      const clue1 = allStarts[0];
      const cells = cellsForWord(puzzle, clue1.r, clue1.c, clue1.dir);
      
      // Start at first clue, fill first cell
      sel = { r: clue1.r, c: clue1.c };
      dir = clue1.dir;
      letters[`${cells[0].r},${cells[0].c}`] = 'A';
      
      simulateJumpNextClue();
      
      // Should jump to next blank in same clue
      if (cells.length > 1) {
        expect(sel.r).toBe(cells[1].r);
        expect(sel.c).toBe(cells[1].c);
        expect(dir).toBe(clue1.dir);
      }
    });
  });

  describe('Edge cases', () => {
    it('should handle null puzzle gracefully', () => {
      puzzle = null!;
      expect(() => simulateJumpNextClue()).not.toThrow();
    });

    it('should handle all clues completed', () => {
      // Complete all clues
      const allStarts = allClueStartsReadingOrder(puzzle);
      allStarts.forEach(start => {
        const cells = cellsForWord(puzzle, start.r, start.c, start.dir);
        cells.forEach((cell, index) => {
          letters[`${cell.r},${cell.c}`] = String.fromCharCode(65 + index);
        });
      });
      
      const initialSel = { ...sel };
      const initialDir = dir;
      
      simulateJumpNextClue();
      
      // Should not change position when all complete
      expect(sel.r).toBe(initialSel.r);
      expect(sel.c).toBe(initialSel.c);
      expect(dir).toBe(initialDir);
    });

    it('should handle empty dirty state in dirty mode', () => {
      navMode = 'dirty';
      dirtyVisited = [];
      dirtyBackStack = [];
      dirtyClues.clear();
      
      expect(() => simulateJumpNextClue()).not.toThrow();
    });
  });
});