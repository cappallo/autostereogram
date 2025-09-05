#!/usr/bin/env node

import Database from 'better-sqlite3';

const db = new Database('bossword.db');
db.pragma('journal_mode = wal');

console.log('Starting chats table normalization migration...');

// Function to save user display name (same as in server.mjs)
async function saveUserDisplayName(userId, displayName) {
    if (!userId || !displayName) return;
    
    const existing = db.prepare('SELECT display_name, last_updated FROM users WHERE user_id = ?').get(userId);
    const now = Date.now();
    
    if (existing) {
        // Only update if the new name is different and we have a more recent timestamp
        if (existing.display_name !== displayName) {
            db.prepare('UPDATE users SET display_name = ?, last_updated = ? WHERE user_id = ?')
                .run(displayName, now, userId);
            console.log(`Updated user ${userId}: ${existing.display_name} -> ${displayName}`);
        }
    } else {
        db.prepare('INSERT INTO users (user_id, display_name, last_updated) VALUES (?, ?, ?)')
            .run(userId, displayName, now);
        console.log(`Added new user ${userId}: ${displayName}`);
    }
}

try {
    // Start transaction
    const transaction = db.transaction(() => {
        // Step 1: Collect all users from chats table
        console.log('Step 1: Collecting users from chats table...');
        const chatUsers = db.prepare(`
            SELECT DISTINCT user_id, name, MAX(at) as latest_at
            FROM chats 
            WHERE user_id IS NOT NULL AND name IS NOT NULL
            GROUP BY user_id
        `).all();
        
        console.log(`Found ${chatUsers.length} unique users in chats`);
        
        // Step 2: Ensure all users exist in users table
        console.log('Step 2: Ensuring all users exist in users table...');
        let updatedUsers = 0;
        for (const user of chatUsers) {
            const existing = db.prepare('SELECT display_name, last_updated FROM users WHERE user_id = ?').get(user.user_id);
            
            if (existing) {
                // Update if this chat entry has a more recent timestamp and different name
                if (existing.display_name !== user.name && user.latest_at > existing.last_updated) {
                    db.prepare('UPDATE users SET display_name = ?, last_updated = ? WHERE user_id = ?')
                        .run(user.name, user.latest_at, user.user_id);
                    updatedUsers++;
                }
            } else {
                db.prepare('INSERT INTO users (user_id, display_name, last_updated) VALUES (?, ?, ?)')
                    .run(user.user_id, user.name, user.latest_at);
                updatedUsers++;
            }
        }
        console.log(`Updated/added ${updatedUsers} users in users table`);
        
        // Step 3: Check if migration is needed
        console.log('Step 3: Checking if chats table needs migration...');
        const columns = db.prepare("PRAGMA table_info(chats)").all();
        const hasNameColumn = columns.some(col => col.name === 'name');
        
        if (!hasNameColumn) {
            console.log('Chats table already migrated (no name column found)');
            return;
        }
        
        console.log('Migration needed - proceeding with chats table restructure...');
        
        // Step 4: Rename old table
        console.log('Step 4: Renaming old chats table...');
        db.prepare('ALTER TABLE chats RENAME TO chats_old').run();
        
        // Step 5: Create new chats table without name column
        console.log('Step 5: Creating new chats table...');
        db.prepare(`
            CREATE TABLE chats (
                chat_id TEXT PRIMARY KEY,
                room_id TEXT NOT NULL,
                user_id TEXT,
                text TEXT NOT NULL,
                at INTEGER NOT NULL
            )
        `).run();
        
        // Step 6: Migrate data
        console.log('Step 6: Migrating chat data...');
        const chatEntries = db.prepare(`
            SELECT chat_id, room_id, user_id, text, at
            FROM chats_old
        `).all();
        
        const insertChat = db.prepare(`
            INSERT INTO chats (chat_id, room_id, user_id, text, at)
            VALUES (?, ?, ?, ?, ?)
        `);
        
        for (const chat of chatEntries) {
            insertChat.run(
                chat.chat_id,
                chat.room_id,
                chat.user_id,
                chat.text,
                chat.at
            );
        }
        
        console.log(`Migrated ${chatEntries.length} chat entries`);
        
        // Step 7: Drop old table
        console.log('Step 7: Dropping old chats table...');
        db.prepare('DROP TABLE chats_old').run();
        
        console.log('Chats table migration completed successfully!');
    });
    
    // Execute transaction
    transaction();
    
} catch (error) {
    console.error('Migration failed:', error);
    process.exit(1);
} finally {
    db.close();
}

console.log('Chats normalization migration completed!');