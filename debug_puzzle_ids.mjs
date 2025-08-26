#!/usr/bin/env node

import Database from 'better-sqlite3';
import * as emoji from 'node-emoji';

// Process emoji shortcodes in puzzle data using node-emoji library
function processEmojiInPuzzle(puzzle) {
    if (!puzzle || typeof puzzle !== 'object') return puzzle;

    const processed = { ...puzzle };

    // Process text fields that might contain emoji shortcodes
    if (processed.title) processed.title = emoji.emojify(processed.title);
    if (processed.author) processed.author = emoji.emojify(processed.author);
    if (processed.copyright) processed.copyright = emoji.emojify(processed.copyright);
    if (processed.notes) processed.notes = emoji.emojify(processed.notes);

    // Process clues
    if (processed.clues) {
        processed.clues = { ...processed.clues };

        // Process across clues
        if (processed.clues.across) {
            processed.clues.across = { ...processed.clues.across };
            for (const [key, clue] of Object.entries(processed.clues.across)) {
                if (clue && clue.text) {
                    processed.clues.across[key] = {
                        ...clue,
                        text: emoji.emojify(clue.text)
                    };
                }
            }
        }

        // Process down clues
        if (processed.clues.down) {
            processed.clues.down = { ...processed.clues.down };
            for (const [key, clue] of Object.entries(processed.clues.down)) {
                if (clue && clue.text) {
                    processed.clues.down[key] = {
                        ...clue,
                        text: emoji.emojify(clue.text)
                    };
                }
            }
        }
    }

    return processed;
}

// Generate unique puzzle identifier from puzzle metadata
function getPuzzleId(puzzle) {
    const title = puzzle.title || 'untitled';
    const author = puzzle.author || 'unknown';
    const copyright = puzzle.copyright || '';
    // Create a stable hash-like identifier
    return `${title}|${author}|${copyright}`.toLowerCase().replace(/[^a-z0-9|]/g, '_');
}

function debugPuzzleIds() {
    console.log('Debugging puzzle ID generation...');
    
    const db = new Database('bossword.db');
    
    try {
        // Get all rooms with puzzle data
        const rooms = db.prepare(`
            SELECT id, puzzle_json, title, author, copyright 
            FROM rooms 
            WHERE puzzle_json IS NOT NULL
        `).all();
        
        console.log(`\nFound ${rooms.length} rooms with puzzle data\n`);
        
        for (const room of rooms) {
            console.log(`Room: ${room.id}`);
            console.log(`  Stored metadata: title="${room.title}", author="${room.author}", copyright="${room.copyright}"`);
            
            try {
                const puzzle = JSON.parse(room.puzzle_json);
                console.log(`  Puzzle JSON metadata: title="${puzzle.title}", author="${puzzle.author}", copyright="${puzzle.copyright}"`);
                
                const originalId = getPuzzleId(puzzle);
                console.log(`  Original puzzle ID: ${originalId}`);
                
                const processedPuzzle = processEmojiInPuzzle(puzzle);
                console.log(`  Processed metadata: title="${processedPuzzle.title}", author="${processedPuzzle.author}", copyright="${processedPuzzle.copyright}"`);
                
                const processedId = getPuzzleId(processedPuzzle);
                console.log(`  Processed puzzle ID: ${processedId}`);
                
                if (originalId !== processedId) {
                    console.log(`  ⚠️  IDs DIFFER!`);
                } else {
                    console.log(`  ✅ IDs match`);
                }
                
                // Check what saved states exist for this puzzle
                const savedStates = db.prepare(`
                    SELECT puzzle_id, user_id 
                    FROM user_puzzle_states 
                    WHERE puzzle_id IN (?, ?)
                `).all(originalId, processedId);
                
                console.log(`  Saved states found: ${savedStates.length}`);
                for (const state of savedStates) {
                    console.log(`    - User ${state.user_id}: puzzle_id="${state.puzzle_id}"`);
                }
                
            } catch (e) {
                console.error(`  Error processing room ${room.id}:`, e.message);
            }
            
            console.log('');
        }
        
    } catch (error) {
        console.error('Debug failed:', error);
        process.exit(1);
    } finally {
        db.close();
    }
}

// Run the debug
debugPuzzleIds();