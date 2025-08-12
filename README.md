# Bossword - Collaborative Crossword Puzzle Solver

A real-time collaborative crossword puzzle application built with React, TypeScript, and WebSockets. Load .puz files and solve crosswords together with friends!

## Features

- **Real-time collaboration**: Multiple users can solve puzzles simultaneously
- **Live cursor tracking**: See where other users are working
- **Chat functionality**: Communicate with other solvers
- **Answer checking**: Verify solutions as you type
- **File upload**: Support for .puz crossword puzzle files
- **Responsive design**: Works on desktop and mobile devices

## Getting Started

### Prerequisites

- Node.js (v18 or higher)
- npm or yarn

### Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd bossword
```

2. Install dependencies:
```bash
npm install
```

3. Start the development server:
```bash
npm run dev
```

4. Start the WebSocket server (in a separate terminal):
```bash
node server.mjs
```

5. Open your browser and navigate to `http://localhost:5173`

## .PUZ File Format

This application supports the standard .puz crossword puzzle file format, originally created by Literate Software for Across Lite. Here's how the format works:

### File Structure

The .puz format consists of three main sections:

1. **Fixed-size header** (52 bytes) - Contains puzzle metadata like dimensions, checksum, and clue count
2. **Grid data** - Solution and current state stored as ASCII strings
3. **Variable-length strings** - Title, author, copyright, clues, and notes

### Header Format

| Offset | Length | Type | Description |
|--------|--------|------|-------------|
| 0x00 | 2 | short | Overall file checksum |
| 0x02 | 12 | string | Magic string: "ACROSS&DOWN\0" |
| 0x2C | 1 | byte | Grid width |
| 0x2D | 1 | byte | Grid height |
| 0x2E | 2 | short | Number of clues |

### Grid Storage

- **Solution**: Stored as a single ASCII string, reading left-to-right, top-to-bottom
- **Black cells**: Represented by '.' (period) characters
- **Player state**: Empty cells stored as '-' (dash) characters

### Clue Ordering

**Important**: Clues in .puz files are stored in numerical order with a specific rule:

> "The clues are arranged numerically. When two clues have the same number, the Across clue comes before the Down clue."

This means:
- 1 Across, 1 Down, 2 Across, 3 Across, 3 Down, 4 Down, etc.
- NOT all across clues first, then all down clues
- NOT down clues first, then across clues

### String Section

Strings appear in this exact order:
1. Title
2. Author
3. Copyright
4. Clue #1
5. Clue #2
6. ...
7. Clue #n
8. Notes (optional)

All strings are:
- Encoded in ISO-8859-1 (Latin-1)
- Null-terminated (\0)
- Present even if empty (just the null terminator)

### Clue Assignment Algorithm

To correctly map clues to grid positions:

1. Number the grid cells (starting from 1) based on word starts
2. Collect all unique clue numbers in ascending order
3. For each number:
   - If an across word starts at this number, assign the next clue
   - If a down word starts at this number, assign the next clue
4. Continue sequentially through the clue list

### Example

For a grid with clues numbered 1, 3, 4 where:
- 1 has both across and down
- 3 has only across
- 4 has only down

Clue assignment would be:
1. Clue[0] → 1 Across
2. Clue[1] → 1 Down
3. Clue[2] → 3 Across
4. Clue[3] → 4 Down

## Technical Stack

- **Frontend**: React 18, TypeScript, Vite
- **Styling**: Tailwind CSS, shadcn/ui components
- **Real-time**: WebSockets
- **File Processing**: Binary .puz file parsing
- **State Management**: React hooks

## File Structure

```
src/
├── App.tsx           # Main application component with puzzle logic
├── components/ui/     # Reusable UI components
├── lib/              # Utility functions
└── assets/           # Static assets
```

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

## License

MIT License - see LICENSE file for details

## References

- [.puz File Format Documentation](https://gist.github.com/sliminality/dab21fa834eae0a70193c7cd69c356d5)
- [Across Lite Format Specification](https://code.google.com/archive/p/puz/wikis/FileFormat.wiki)
- [PUZ Format on Just Solve](http://fileformats.archiveteam.org/wiki/PUZ_(crossword_puzzles))
