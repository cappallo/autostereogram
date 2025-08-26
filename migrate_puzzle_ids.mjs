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

function migratePuzzleIds() {
    console.log('Starting comprehensive puzzle ID migration...');
    
    const db = new Database('bossword.db');
    
    try {
        // Get all unique puzzle IDs currently stored in user_puzzle_states
        const existingPuzzleIds = db.prepare(`
            SELECT DISTINCT puzzle_id 
            FROM user_puzzle_states
        `).all().map(row => row.puzzle_id);
        
        console.log(`Found ${existingPuzzleIds.length} unique puzzle IDs in user_puzzle_states`);
        
        // Get all rooms with puzzle data to create mapping
        const rooms = db.prepare(`
            SELECT id, puzzle_json 
            FROM rooms 
            WHERE puzzle_json IS NOT NULL
        `).all();
        
        console.log(`Found ${rooms.length} rooms with puzzle data`);
        
        // Create a mapping of all possible puzzle ID variations to the correct processed ID
        const puzzleIdMapping = new Map();
        
        for (const room of rooms) {
            try {
                const puzzle = JSON.parse(room.puzzle_json);
                
                // Generate both original and processed IDs
                const originalId = getPuzzleId(puzzle);
                const processedPuzzle = processEmojiInPuzzle(puzzle);
                const processedId = getPuzzleId(processedPuzzle);
                
                // Map original to processed
                if (originalId !== processedId) {
                    puzzleIdMapping.set(originalId, processedId);
                    console.log(`Mapping: ${originalId} -> ${processedId}`);
                }
                
                // Also check if any existing puzzle IDs are variations that need updating
                for (const existingId of existingPuzzleIds) {
                    // Check if this existing ID could be an old version of this puzzle
                    if (existingId !== processedId && existingId !== originalId) {
                        // Try to match by title similarity or other heuristics
                        const existingParts = existingId.split('|');
                        const processedParts = processedId.split('|');
                        
                        // If titles are similar (accounting for emoji processing), map them
                        if (existingParts.length === 3 && processedParts.length === 3) {
                            const titleSimilar = existingParts[0].replace(/[^a-z0-9]/g, '') === 
                                                processedParts[0].replace(/[^a-z0-9]/g, '');
                            const authorSimilar = existingParts[1].replace(/[^a-z0-9]/g, '') === 
                                                 processedParts[1].replace(/[^a-z0-9]/g, '');
                            
                            if (titleSimilar && authorSimilar) {
                                puzzleIdMapping.set(existingId, processedId);
                                console.log(`Mapping similar: ${existingId} -> ${processedId}`);
                            }
                        }
                    }
                }
                
            } catch (e) {
                console.error(`Error processing room ${room.id}:`, e.message);
            }
        }
        
        console.log(`\nFound ${puzzleIdMapping.size} puzzle IDs that need migration`);
        
        if (puzzleIdMapping.size === 0) {
            console.log('No puzzle IDs need migration. All done!');
            return;
        }
        
        // Begin transaction for all updates
        db.exec('BEGIN TRANSACTION');
        
        let totalUpdated = 0;
        
        // Update user_puzzle_states table
        console.log('\nUpdating user_puzzle_states...');
        
        for (const [originalId, processedId] of puzzleIdMapping) {
            // First, check if there are any conflicts (same user_id with both old and new puzzle_id)
            const conflicts = db.prepare(`
                SELECT ups1.user_id, ups1.puzzle_id as old_id, ups2.puzzle_id as new_id
                FROM user_puzzle_states ups1
                JOIN user_puzzle_states ups2 ON ups1.user_id = ups2.user_id
                WHERE ups1.puzzle_id = ? AND ups2.puzzle_id = ?
            `).all(originalId, processedId);
            
            if (conflicts.length > 0) {
                console.log(`  Found ${conflicts.length} conflicts for ${originalId} -> ${processedId}`);
                // Delete the old entries to avoid conflicts
                const deleteResult = db.prepare(`
                    DELETE FROM user_puzzle_states 
                    WHERE puzzle_id = ?
                `).run(originalId);
                console.log(`  Deleted ${deleteResult.changes} old entries with ID: ${originalId}`);
                totalUpdated += deleteResult.changes;
            } else {
                // No conflicts, safe to update
                const updateResult = db.prepare(`
                    UPDATE user_puzzle_states 
                    SET puzzle_id = ? 
                    WHERE puzzle_id = ?
                `).run(processedId, originalId);
                if (updateResult.changes > 0) {
                    console.log(`  Updated ${updateResult.changes} user puzzle states: ${originalId} -> ${processedId}`);
                    totalUpdated += updateResult.changes;
                }
            }
        }
        
        // Check ops table for any operations that might contain puzzle IDs in payload
        console.log('\nChecking ops table for puzzle ID references...');
        const opsWithPuzzleIds = db.prepare(`
            SELECT op_id, payload_json 
            FROM ops 
            WHERE payload_json LIKE '%puzzle_id%'
        `).all();
        
        console.log(`Found ${opsWithPuzzleIds.length} ops with potential puzzle ID references`);
        
        const updateOpsStmt = db.prepare(`
            UPDATE ops 
            SET payload_json = ? 
            WHERE op_id = ?
        `);
        
        for (const op of opsWithPuzzleIds) {
            try {
                const payload = JSON.parse(op.payload_json);
                let updated = false;
                
                // Check if payload contains puzzle_id that needs updating
                if (payload.puzzle_id && puzzleIdMapping.has(payload.puzzle_id)) {
                    payload.puzzle_id = puzzleIdMapping.get(payload.puzzle_id);
                    updated = true;
                }
                
                // Check nested objects for puzzle_id
                function updateNestedPuzzleIds(obj) {
                    if (typeof obj === 'object' && obj !== null) {
                        for (const [key, value] of Object.entries(obj)) {
                            if (key === 'puzzle_id' && typeof value === 'string' && puzzleIdMapping.has(value)) {
                                obj[key] = puzzleIdMapping.get(value);
                                updated = true;
                            } else if (typeof value === 'object') {
                                updateNestedPuzzleIds(value);
                            }
                        }
                    }
                }
                
                updateNestedPuzzleIds(payload);
                
                if (updated) {
                    const result = updateOpsStmt.run(JSON.stringify(payload), op.op_id);
                    if (result.changes > 0) {
                        console.log(`  Updated op ${op.op_id}`);
                        totalUpdated += result.changes;
                    }
                }
            } catch (e) {
                console.error(`  Error processing op ${op.op_id}:`, e.message);
            }
        }
        
        // Commit all changes
        db.exec('COMMIT');
        
        console.log(`\nMigration complete! Updated ${totalUpdated} total records across all tables.`);
        
        // Show final state
        console.log('\nFinal puzzle ID state:');
        const finalPuzzleIds = db.prepare(`
            SELECT DISTINCT puzzle_id 
            FROM user_puzzle_states
        `).all();
        
        for (const row of finalPuzzleIds) {
            console.log(`  - ${row.puzzle_id}`);
        }
        
    } catch (error) {
        console.error('Migration failed:', error);
        try {
            db.exec('ROLLBACK');
            console.log('Transaction rolled back.');
        } catch (rollbackError) {
            console.error('Rollback failed:', rollbackError);
        }
        process.exit(1);
    } finally {
        db.close();
    }
}

// Run the migration
migratePuzzleIds();