#!/usr/bin/env node

import Database from 'better-sqlite3';

const db = new Database('bossword.db');

console.log('Starting migration of user_puzzle_states to use source/date...');

// Get all unique puzzle_ids from user_puzzle_states
const puzzleIds = db.prepare('SELECT DISTINCT puzzle_id FROM user_puzzle_states WHERE source IS NULL').all();

console.log(`Found ${puzzleIds.length} unique puzzle_ids to migrate`);

// Get all rooms data for matching
const rooms = db.prepare('SELECT source, publish_date, title, author, copyright FROM rooms').all();

// Helper function to parse puzzle_id and extract source/date
function parsePuzzleId(puzzleId) {
    // Handle demo puzzles
    if (puzzleId.includes('realtime_demo|bossword|')) {
        return { source: 'demo', date: '2025-08-26' }; // Default demo date
    }
    
    // Handle L.A. Times format: l__a__times__thu__jan_2__2025|...
    if (puzzleId.startsWith('l__a__times__')) {
        const match = puzzleId.match(/l__a__times__\w+__([a-z]+)_(\d+)__(\d{4})/);
        if (match) {
            const [, month, day, year] = match;
            const monthMap = {
                'jan': '01', 'feb': '02', 'mar': '03', 'apr': '04',
                'may': '05', 'jun': '06', 'jul': '07', 'aug': '08',
                'sep': '09', 'oct': '10', 'nov': '11', 'dec': '12'
            };
            const monthNum = monthMap[month] || '01';
            const dayPadded = day.padStart(2, '0');
            return { source: 'lat', date: `${year}-${monthNum}-${dayPadded}` };
        }
    }
    
    // Handle date formats like august_21__2025|...
    const dateMatch = puzzleId.match(/^([a-z]+)_(\d+)__(\d{4})/);
    if (dateMatch) {
        const [, month, day, year] = dateMatch;
        const monthMap = {
            'january': '01', 'february': '02', 'march': '03', 'april': '04',
            'may': '05', 'june': '06', 'july': '07', 'august': '08',
            'september': '09', 'october': '10', 'november': '11', 'december': '12'
        };
        const monthNum = monthMap[month] || '01';
        const dayPadded = day.padStart(2, '0');
        
        // Determine source based on content
        if (puzzleId.includes('elizabeth_c__gorski')) {
            return { source: 'latm', date: `${year}-${monthNum}-${dayPadded}` };
        }
    }
    
    // Handle full date formats like monday__august_25__2025|...
    const fullDateMatch = puzzleId.match(/\w+__([a-z]+)_(\d+)__(\d{4})/);
    if (fullDateMatch) {
        const [, month, day, year] = fullDateMatch;
        const monthMap = {
            'january': '01', 'february': '02', 'march': '03', 'april': '04',
            'may': '05', 'june': '06', 'july': '07', 'august': '08',
            'september': '09', 'october': '10', 'november': '11', 'december': '12'
        };
        const monthNum = monthMap[month] || '01';
        const dayPadded = day.padStart(2, '0');
        return { source: 'pzm', date: `${year}-${monthNum}-${dayPadded}` }; // Default to pzm
    }
    
    return null;
}

// Update user_puzzle_states with source/date
const updateStmt = db.prepare('UPDATE user_puzzle_states SET source = ?, date = ? WHERE puzzle_id = ?');

let updated = 0;
let notFound = 0;

for (const { puzzle_id } of puzzleIds) {
    const parsed = parsePuzzleId(puzzle_id);
    
    if (parsed) {
        updateStmt.run(parsed.source, parsed.date, puzzle_id);
        updated++;
        console.log(`Updated puzzle_id: ${puzzle_id} -> source: ${parsed.source}, date: ${parsed.date}`);
    } else {
        notFound++;
        console.log(`No mapping found for puzzle_id: ${puzzle_id}`);
    }
}

console.log(`Migration complete: ${updated} updated, ${notFound} not found`);

// Verify the migration
const verification = db.prepare('SELECT COUNT(*) as total, COUNT(source) as with_source FROM user_puzzle_states').get();
console.log(`Verification: ${verification.with_source}/${verification.total} records have source/date`);

db.close();