#!/usr/bin/env node

import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const db = new Database('bossword.db');

// Parse room name to extract source and date (e.g., "lat20250528" -> { source: "lat", date: "2025-05-27" })
function parseRoomName(roomName) {
  // Match pattern: source + YYYYMMDD
  const match = roomName.match(/^([a-z]+)(\d{8})$/);
  if (!match) return null;
  
  const [, source, dateStr] = match;
  const year = dateStr.substring(0, 4);
  const month = dateStr.substring(4, 6);
  const day = dateStr.substring(6, 8);
  
  // Validate date components
  const yearNum = parseInt(year);
  const monthNum = parseInt(month);
  const dayNum = parseInt(day);
  
  if (yearNum < 1900 || yearNum > 2100 || monthNum < 1 || monthNum > 12 || dayNum < 1 || dayNum > 31) {
    return null;
  }
  
  // Convert to the day before (as per user's example: lat20250528 -> 2025-05-27)
  const date = new Date(yearNum, monthNum - 1, dayNum);
  date.setDate(date.getDate() - 1);
  
  const formattedDate = date.toISOString().split('T')[0]; // YYYY-MM-DD format
  
  return { source, date: formattedDate };
}

function backfillMetadata() {
  console.log('Starting metadata backfill...');
  
  // Get all rooms that need metadata backfill
  const rooms = db.prepare(`
    SELECT id, puzzle_json, source, publish_date, title, author, copyright, notes 
    FROM rooms
  `).all();
  
  console.log(`Found ${rooms.length} rooms to process`);
  
  let updatedCount = 0;
  
  for (const room of rooms) {
    console.log(`\nProcessing room: ${room.id}`);
    
    let needsUpdate = false;
    const updates = {
      source: room.source,
      publish_date: room.publish_date,
      title: room.title,
      author: room.author,
      copyright: room.copyright,
      notes: room.notes
    };
    
    // Extract metadata from puzzle_json
    try {
      const puzzle = JSON.parse(room.puzzle_json);
      
      // Update title, author, copyright, notes from puzzle if missing
      if (!updates.title && puzzle.title) {
        updates.title = puzzle.title;
        needsUpdate = true;
        console.log(`  - Setting title: ${puzzle.title}`);
      }
      
      if (!updates.author && puzzle.author) {
        updates.author = puzzle.author;
        needsUpdate = true;
        console.log(`  - Setting author: ${puzzle.author}`);
      }
      
      if (!updates.copyright && puzzle.copyright) {
        updates.copyright = puzzle.copyright;
        needsUpdate = true;
        console.log(`  - Setting copyright: ${puzzle.copyright}`);
      }
      
      if (!updates.notes && puzzle.notes) {
        updates.notes = puzzle.notes;
        needsUpdate = true;
        console.log(`  - Setting notes: ${puzzle.notes}`);
      }
      
    } catch (e) {
      console.log(`  - Error parsing puzzle_json: ${e.message}`);
    }
    
    // Extract source and date from room name if missing
    if (!updates.source || !updates.publish_date) {
      const parsed = parseRoomName(room.id);
      if (parsed) {
        if (!updates.source) {
          updates.source = parsed.source;
          needsUpdate = true;
          console.log(`  - Setting source from room name: ${parsed.source}`);
        }
        if (!updates.publish_date) {
          updates.publish_date = parsed.date;
          needsUpdate = true;
          console.log(`  - Setting publish_date from room name: ${parsed.date}`);
        }
      } else {
        console.log(`  - Could not parse room name for source/date`);
      }
    }
    
    // Update the database if needed
    if (needsUpdate) {
      try {
        db.prepare(`
          UPDATE rooms 
          SET source = ?, publish_date = ?, title = ?, author = ?, copyright = ?, notes = ?
          WHERE id = ?
        `).run(
          updates.source || null,
          updates.publish_date || null, 
          updates.title || '',
          updates.author || '',
          updates.copyright || '',
          updates.notes || '',
          room.id
        );
        
        updatedCount++;
        console.log(`  - Updated room ${room.id}`);
      } catch (e) {
        console.error(`  - Error updating room ${room.id}: ${e.message}`);
      }
    } else {
      console.log(`  - No updates needed for room ${room.id}`);
    }
  }
  
  console.log(`\nBackfill complete. Updated ${updatedCount} rooms.`);
}

// Run the backfill
try {
  backfillMetadata();
} catch (e) {
  console.error('Backfill failed:', e);
  process.exit(1);
} finally {
  db.close();
}