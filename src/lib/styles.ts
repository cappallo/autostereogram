/**
 * Crossword styling constants to match NYT style
 * This centralizes all font and styling choices for the crossword grid
 * Includes grid line styling functions for consistent appearance
 */

// Grid line styling
export const getGridLineStyles = () => {
  return {
    borderColor: 'var(--color-grid-line)',
    borderWidth: '0.5px',  // Thinner lines like NYT
    borderStyle: 'solid'
  };
};

// No longer needed as we've removed the outer border
export const getGridBorderStyles = () => {
  // Return empty object as we no longer need the outer border
  return {};
};

// Font family - Using Libre Franklin from Google Fonts which closely matches NYT's Franklin font
export const CROSSWORD_FONT_FAMILY = '"Libre Franklin", Franklin, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

// Font weights
export const CROSSWORD_FONT_WEIGHT = '400'; // NYT uses a semi-bold weight for letters
export const CROSSWORD_NUMBER_WEIGHT = '400'; // Lighter weight for cell numbers

// Font sizing calculations
export const getCellFontSize = (cellSize: number, isRebus: boolean): string => {
  if (isRebus) {
    return `${Math.max(8, cellSize * 0.2)}px`;
  }
  // NYT uses proportionally larger letters that fill most of the cell
  return `${Math.max(12, cellSize * 0.7)}px`;
};

export const getCellNumberSize = (cellSize: number, cols: number): string => {
  // NYT uses smaller, more subtle numbers
  return `${Math.max(6, cellSize * (cols > 15 ? 0.12 : 0.24))}px`;
};

// Letter styling
export const getLetterStyles = (cellSize: number, isRebus: boolean, colorByPlayer?: boolean, playerColor?: string, inkType?: 'normal' | 'locked' | 'pencil') => {
  const baseStyles = {
    fontFamily: CROSSWORD_FONT_FAMILY,
    fontWeight: CROSSWORD_FONT_WEIGHT,
    fontSize: getCellFontSize(cellSize, isRebus),
    // Apply player color if enabled
    ...(colorByPlayer && playerColor ? { color: playerColor } : {}),
    // NYT uses uppercase letters
    textTransform: 'uppercase' as const,
    // Letter spacing and alignment adjustments to match NYT
    letterSpacing: '-0.02em',
    // Slight vertical adjustment to center letters better
    paddingTop: '0.3em',
    paddingBottom: '0.0em',
  };

  // Apply ink-specific styling
   switch (inkType) {
     case 'locked':
       return {
         ...baseStyles,
         fontWeight: '700', // Extra bold for locked cells
       };
     case 'pencil':
       return {
         ...baseStyles,
         fontFamily: 'Walter Turncoat',
         opacity: 0.25, // Lighter appearance
        //  filter: 'blur(0.25px)', // Slight fuzziness
         fontWeight: '400', // Lighter weight
       };
     default:
       return baseStyles;
   }
 };

// Cell number styling
export const getCellNumberStyles = (cellSize: number, cols: number) => {
  return {
    fontFamily: CROSSWORD_FONT_FAMILY,
    fontWeight: CROSSWORD_NUMBER_WEIGHT,
    fontSize: getCellNumberSize(cellSize, cols),
    lineHeight: '1',
    // NYT positions numbers tightly in the corner
    paddingLeft: '1px',
    paddingTop: '1px',
  };
};