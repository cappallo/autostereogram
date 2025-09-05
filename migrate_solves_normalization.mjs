#!/usr/bin/env node

import Database from 'better-sqlite3';
import { randomUUID } from 'crypto';

function migrateSolvesNormalization() {
    console.log('Starting solves table normalization migration...');

    const db = new Database('bossword.db');

    try {
        // Step 1: Collect all user IDs and names from solves table
        console.log('\n1. Collecting user data from solves table...');
        
        const userDataMap = new Map(); // user_id -> {name, lastSeen}
        
        // Get primary users from solves table
        const primaryUsers = db.prepare(`
            SELECT DISTINCT user_id, name, at
            FROM solves 
            WHERE user_id IS NOT NULL
        `).all();
        
        console.log(`Found ${primaryUsers.length} primary user entries`);
        
        for (const user of primaryUsers) {
            if (!userDataMap.has(user.user_id) || userDataMap.get(user.user_id).lastSeen < user.at) {
                userDataMap.set(user.user_id, {
                    name: user.name,
                    lastSeen: user.at
                });
            }
        }
        
        // Get participants from participants_json
        const solvesWithParticipants = db.prepare(`
            SELECT participants_json, at
            FROM solves 
            WHERE participants_json IS NOT NULL AND participants_json != ''
        `).all();
        
        console.log(`Found ${solvesWithParticipants.length} solves with participants data`);
        
        for (const solve of solvesWithParticipants) {
            try {
                const participants = JSON.parse(solve.participants_json);
                for (const participant of participants) {
                    if (participant.id && participant.name) {
                        if (!userDataMap.has(participant.id) || userDataMap.get(participant.id).lastSeen < solve.at) {
                            userDataMap.set(participant.id, {
                                name: participant.name,
                                lastSeen: solve.at
                            });
                        }
                    }
                }
            } catch (e) {
                console.warn(`Failed to parse participants_json: ${solve.participants_json}`);
            }
        }
        
        console.log(`Total unique users found: ${userDataMap.size}`);
        
        // Step 2: Ensure all users exist in users table
        console.log('\n2. Ensuring all users exist in users table...');
        
        let usersInserted = 0;
        let usersUpdated = 0;
        
        for (const [userId, userData] of userDataMap) {
            const existingUser = db.prepare(`
                SELECT user_id, display_name, last_updated
                FROM users 
                WHERE user_id = ?
            `).get(userId);
            
            if (!existingUser) {
                // Insert new user
                db.prepare(`
                    INSERT INTO users (user_id, display_name, last_updated)
                    VALUES (?, ?, ?)
                `).run(userId, userData.name, userData.lastSeen);
                usersInserted++;
            } else if (existingUser.last_updated < userData.lastSeen) {
                // Update user with more recent name
                db.prepare(`
                    UPDATE users 
                    SET display_name = ?, last_updated = ?
                    WHERE user_id = ?
                `).run(userData.name, userData.lastSeen, userId);
                usersUpdated++;
            }
        }
        
        console.log(`Users inserted: ${usersInserted}`);
        console.log(`Users updated: ${usersUpdated}`);
        
        // Step 3: Check if migration is needed
        console.log('\n3. Checking if solves table migration is needed...');
        
        const tableInfo = db.prepare(`PRAGMA table_info(solves)`).all();
        const hasNameColumn = tableInfo.some(col => col.name === 'name');
        
        if (!hasNameColumn) {
            console.log('Solves table already migrated. Skipping table restructure.');
            return;
        }
        
        console.log('Solves table needs migration. Proceeding...');
        
        // Step 4: Create new solves table structure
        console.log('\n4. Creating new solves table structure...');
        
        db.exec('BEGIN TRANSACTION');
        
        // Rename existing table
        db.exec('ALTER TABLE solves RENAME TO solves_old');
        
        // Create new table without user_id, name columns and with participants_ids
        db.exec(`
            CREATE TABLE solves (
                solve_id TEXT PRIMARY KEY,
                room_id TEXT NOT NULL,
                epoch TEXT NOT NULL,
                source TEXT NOT NULL,
                date TEXT NOT NULL,        -- YYYY-MM-DD
                seconds INTEGER NOT NULL,  -- total solve time in seconds
                at INTEGER NOT NULL,
                participants_ids TEXT      -- JSON array of user IDs
            )
        `);
        
        // Step 5: Migrate data
        console.log('\n5. Migrating solve data...');
        
        const oldSolves = db.prepare(`
            SELECT solve_id, room_id, epoch, source, date, seconds, at, user_id, participants_json
            FROM solves_old
        `).all();
        
        console.log(`Migrating ${oldSolves.length} solve records...`);
        
        let migratedCount = 0;
        
        for (const solve of oldSolves) {
            let participantIds = [];
            
            // Extract participant IDs from participants_json
            if (solve.participants_json) {
                try {
                    const participants = JSON.parse(solve.participants_json);
                    participantIds = participants.map(p => p.id).filter(id => id);
                } catch (e) {
                    console.warn(`Failed to parse participants_json for solve ${solve.solve_id}`);
                }
            }
            
            // If no participants found but we have a primary user_id, use that
            if (participantIds.length === 0 && solve.user_id) {
                participantIds = [solve.user_id];
            }
            
            // Insert into new table
            db.prepare(`
                INSERT INTO solves (
                    solve_id, room_id, epoch, source, date, seconds, at, participants_ids
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                solve.solve_id,
                solve.room_id,
                solve.epoch,
                solve.source,
                solve.date,
                solve.seconds,
                solve.at,
                JSON.stringify(participantIds)
            );
            
            migratedCount++;
        }
        
        console.log(`Successfully migrated ${migratedCount} solve records`);
        
        // Step 6: Drop old table
        console.log('\n6. Cleaning up old table...');
        db.exec('DROP TABLE solves_old');
        
        // Commit transaction
        db.exec('COMMIT');
        
        console.log('\n✅ Migration completed successfully!');
        console.log('\nSummary:');
        console.log(`- Users inserted: ${usersInserted}`);
        console.log(`- Users updated: ${usersUpdated}`);
        console.log(`- Solve records migrated: ${migratedCount}`);
        console.log('- Removed redundant user_id and name columns from solves table');
        console.log('- Converted participants_json to participants_ids (array of user IDs)');
        
    } catch (error) {
        console.error('Migration failed:', error);
        try {
            db.exec('ROLLBACK');
            console.log('Transaction rolled back');
        } catch (rollbackError) {
            console.error('Failed to rollback transaction:', rollbackError);
        }
        throw error;
    } finally {
        db.close();
    }
}

if (import.meta.url === `file://${process.argv[1]}`) {
    migrateSolvesNormalization();
}

export { migrateSolvesNormalization };