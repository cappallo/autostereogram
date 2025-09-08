// Authoritative Bossword server with SQLite op-log
import { WebSocketServer } from 'ws';
import Database from 'better-sqlite3';
import { randomUUID, createHash } from 'crypto';
import http from 'http';
import url from 'url';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

import * as emoji from 'node-emoji';

// Centralized logging utility with timestamps
function log(level, tag, message, ...args) {
    const timestamp = new Date().toISOString();
    const formattedMessage = `${timestamp} [${level.toUpperCase()}] [${tag}] ${message}`;

    if (level === 'error') {
        console.error(formattedMessage, ...args);
    } else {
        console.log(formattedMessage, ...args);
    }
}

// Convenience logging functions
const logger = {
    info: (tag, message, ...args) => log('info', tag, message, ...args),
    error: (tag, message, ...args) => log('error', tag, message, ...args),
    debug: (tag, message, ...args) => log('debug', tag, message, ...args),
    warn: (tag, message, ...args) => log('warn', tag, message, ...args)
};
// --- add a few handy aliases used by crosswords ---
if (typeof emoji.addAlias === 'function') {
    emoji.addAlias('diamond_suit', 'diamonds');
    emoji.addAlias('heart_suit', 'hearts');
    emoji.addAlias('spade_suit', 'spades');
    emoji.addAlias('club_suit', 'clubs');
}

// Deep emojify helper
function emojifyDeep(v) {
    if (typeof v === 'string') return emoji.emojify(v);
    if (Array.isArray(v)) return v.map(emojifyDeep);
    if (v && typeof v === 'object') {
        const out = {};
        for (const [k, val] of Object.entries(v)) out[k] = emojifyDeep(val);
        return out;
    }
    return v;
}

// Process emoji shortcodes anywhere in the puzzle object
function processEmojiInPuzzle(puzzle) {
    if (!puzzle || typeof puzzle !== 'object') return puzzle;
    return emojifyDeep(puzzle);
}

// Server-side random name generation
function randomName() {
    const A = ["Swift", "Acrobatic", "Quixotic", "Radioactive", "Luminous", "Effervescent", "Quantum", "Agitated", "Galactic", "Stanky", "Ginormous", "Pusillanimous", "Sketchy", "Janky", "False", "Bold"];
    const B = ["Planet", "Robot", "Nugget", "Void", "Nebula", "Overmind", "Mystery Box", "Particle", "Transistor", "Freedom Fighter", "Hellraiser", "Poltroon", "Truth", "Lynx"];
    return `${A[Math.floor(Math.random() * A.length)]} ${B[Math.floor(Math.random() * B.length)]}`;
}

// Generate consistent room name based on IP address
function roomNameForIP(ipAddress) {
    const roomNames = ["lakeside", "atrium", "alcove", "parlor", "nook", "hearth", "vault", "turret", "grove", "glade", "cove", "ridge", "hollow", "ember", "frost", "mist", "dawn", "dusk", "sage", "amber", "ivory", "onyx", "jade", "coral", "azure", "crimson", "violet"];

    // Create hash from IP address
    const hash = createHash('sha256').update(ipAddress).digest('hex');

    // Convert first 8 characters of hash to integer and use as index
    const hashInt = parseInt(hash.substring(0, 8), 16);
    const index = hashInt % roomNames.length;

    return roomNames[index];
}

// Helper functions for parsePuz
function numberGrid(grid, rows, cols) {
    let num = 1;
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const cell = grid[r * cols + c];
            if (cell.block) continue;

            const needsAcross = c === 0 || grid[r * cols + (c - 1)].block;
            const needsDown = r === 0 || grid[(r - 1) * cols + c].block;
            const hasAcross = c < cols - 1 && !grid[r * cols + (c + 1)].block;
            const hasDown = r < rows - 1 && !grid[(r + 1) * cols + c].block;

            if ((needsAcross && hasAcross) || (needsDown && hasDown)) {
                cell.num = num++;
            }
        }
    }
    return grid;
}

function startsForDir(grid, rows, cols, dir) {
    const starts = [];
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const cell = grid[r * cols + c];
            if (cell.block || !cell.num) continue;

            if (dir === "across") {
                const needsAcross = c === 0 || grid[r * cols + (c - 1)].block;
                const hasAcross = c < cols - 1 && !grid[r * cols + (c + 1)].block;
                if (needsAcross && hasAcross) {
                    starts.push({ r, c, num: cell.num });
                }
            } else {
                const needsDown = r === 0 || grid[(r - 1) * cols + c].block;
                const hasDown = r < rows - 1 && !grid[(r + 1) * cols + c].block;
                if (needsDown && hasDown) {
                    starts.push({ r, c, num: cell.num });
                }
            }
        }
    }
    return starts;
}

// parsePuz function for parsing .puz files
function parsePuz(buf) {
    const bytes = new Uint8Array(buf);
    const dv = new DataView(buf);
    const dec = new TextDecoder("latin1");

    // helper: does an extra section start at `off`?
    const looksLikeExtraAt = (off) => {
        if (off + 8 > bytes.length) return false;
        for (let i = 0; i < 4; i++) {
            const b = bytes[off + i];
            if (b < 0x41 || b > 0x5A) return false; // A–Z only
        }
        const len = dv.getUint16(off + 4, true);
        const end = off + 8 + len;
        return end <= bytes.length; // payload fits
    };

    // Basic header sanity
    const magic = dec.decode(bytes.subarray(0x02, 0x0E)).replace(/\x00.*/s, "");
    if (magic !== "ACROSS&DOWN") {
        throw new Error("Not a .puz file (missing ACROSS&DOWN)");
    }

    const cols = bytes[0x2C];
    const rows = bytes[0x2D];
    const nClues = dv.getUint16(0x2E, true);

    if (!rows || !cols) throw new Error("Invalid .puz dimensions");

    // Read solution + state boards
    let off = 0x34;
    const boardLen = rows * cols;

    const solStr = dec.decode(bytes.subarray(off, off + boardLen));
    off += boardLen;

    // Player state exists but is irrelevant for parsing shape/meta; skip it.
    off += boardLen;

    // Read the NUL-terminated strings: title, author, copyright, clues..., notes
    const readCString = () => {
        let end = off;
        while (end < bytes.length && bytes[end] !== 0x00) end++;
        const s = dec.decode(bytes.subarray(off, end));
        off = end + 1; // consume NUL
        return s;
    };

    const title = readCString();
    const author = readCString();
    const copyright = readCString();

    const clueStrings = [];
    for (let i = 0; i < nClues; i++) clueStrings.push(readCString());

    let notes = "";
    if (bytes[off] === 0x00) {
        // explicit empty notepad present
        off += 1;
    } else if (!looksLikeExtraAt(off)) {
        // real notepad string present
        notes = readCString();
    } // else: notepad omitted entirely; leave notes = ""

    // Build initial grid from solution string ('.' = block)
    const grid = [];
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const ch = solStr[r * cols + c];
            const block = ch === ".";
            grid.push({ r, c, block, sol: block ? undefined : ch });
        }
    }

    // Assign numbers
    const numbered = numberGrid(grid, rows, cols);

    // Build clues object
    const clues = { across: {}, down: {} };
    const acrossStarts = startsForDir(numbered, rows, cols, "across");
    const downStarts = startsForDir(numbered, rows, cols, "down");

    let clueIndex = 0;
    for (const start of acrossStarts) {
        if (clueIndex < clueStrings.length) {
            clues.across[start.num] = clueStrings[clueIndex++];
        }
    }
    for (const start of downStarts) {
        if (clueIndex < clueStrings.length) {
            clues.down[start.num] = clueStrings[clueIndex++];
        }
    }

    return {
        title,
        author,
        copyright,
        rows,
        cols,
        grid: numbered,
        clues,
        notes
    };
}

const PORT = process.env.PORT ? Number(process.env.PORT) : 8787;

// Create HTTP server
const server = http.createServer();
const wss = new WebSocketServer({ server });

// --- Heartbeat: keep idle WebSocket connections alive -----------------------
// Many proxies/NATs drop idle TCP/WebSocket connections (~30–60s). We send
// periodic ping control frames; browsers auto-respond with pong. This is
// invisible to app-level 'message' handlers and won't affect client idle detection.
const WS_PING_INTERVAL_MS = Number(process.env.WS_PING_INTERVAL_MS || 25000);
const __wsHeartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      try { ws.terminate(); } catch {}
      continue;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch { try { ws.terminate(); } catch {} }
  }
}, WS_PING_INTERVAL_MS);
wss.on('close', () => clearInterval(__wsHeartbeat));

server.listen(PORT, () => {
    logger.info('server', `listening on http://localhost:${PORT}`);
});

const db = new Database('bossword.db');
db.pragma('journal_mode = wal');

// Create cache directory
const CACHE_DIR = path.join(process.cwd(), 'puzzle_cache');
if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
}

// Schema
db.exec(`
CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  epoch TEXT NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,
  puzzle_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  source TEXT,
  publish_date TEXT,
  title TEXT,
  author TEXT,
  copyright TEXT,
  notes TEXT,
  timer_elapsed_seconds INTEGER DEFAULT 0,
  timer_is_running BOOLEAN DEFAULT FALSE,
  timer_start_time INTEGER,
  timer_updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS cells (
  room_id TEXT NOT NULL,
  r INTEGER NOT NULL,
  c INTEGER NOT NULL,
  val TEXT NOT NULL,
  updated_seq INTEGER NOT NULL,
  owner_user_id TEXT,
  PRIMARY KEY(room_id, r, c)
);
CREATE TABLE IF NOT EXISTS ops (
  op_id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  user_id TEXT,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chats (
  chat_id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  user_id TEXT,
  text TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS solves (
  solve_id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  epoch TEXT NOT NULL,
  source TEXT NOT NULL,
  date TEXT NOT NULL,        -- YYYY-MM-DD
  seconds INTEGER NOT NULL,  -- total solve time in seconds
  at INTEGER NOT NULL,
  participants_ids TEXT      -- JSON array of user IDs
);
CREATE TABLE IF NOT EXISTS fetches (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  date TEXT NOT NULL,        -- YYYY-MM-DD
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS started (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  source TEXT NOT NULL,
  date TEXT NOT NULL,        -- YYYY-MM-DD
  at INTEGER NOT NULL,
  UNIQUE(user_id, source, date)
);
CREATE TABLE IF NOT EXISTS user_puzzle_states (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  puzzle_id TEXT NOT NULL,
  cells_json TEXT NOT NULL,  -- JSON array of cell states
  timer_seconds INTEGER DEFAULT 0,
  owners_json TEXT,          -- JSON map "r,c" -> user_id
  last_updated INTEGER NOT NULL,
  UNIQUE(user_id, puzzle_id)
);
CREATE TABLE IF NOT EXISTS puzzle_cache (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  date TEXT NOT NULL,        -- YYYY-MM-DD
  file_path TEXT NOT NULL,   -- Path to cached .puz file
  file_data BLOB NOT NULL,   -- Binary .puz file data
  cached_at INTEGER NOT NULL,
  UNIQUE(source, date)
);
CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  last_updated INTEGER NOT NULL
);
`);

// ---- lightweight, idempotent column migrations (safe on re-run) ----------
function ensureColumn(table, column) {
    try {
        const row = db.prepare(`PRAGMA table_info(${table})`).all().find(x => x.name === column);
        if (!row) {
            if (table === 'cells' && column === 'owner_user_id') {
                db.prepare(`ALTER TABLE cells ADD COLUMN owner_user_id TEXT`).run();
            } else if (table === 'cells' && column === 'ink_type') {
                db.prepare(`ALTER TABLE cells ADD COLUMN ink_type TEXT DEFAULT 'normal'`).run();
            } else if (table === 'user_puzzle_states' && column === 'owners_json') {
                db.prepare(`ALTER TABLE user_puzzle_states ADD COLUMN owners_json TEXT`).run();
            }
        }
    } catch (e) {
        logger.warn('migrate', `skipped ${table}.${column}:`, e.message);
    }
}
ensureColumn('cells', 'owner_user_id');
ensureColumn('cells', 'ink_type');
ensureColumn('user_puzzle_states', 'owners_json');

// in-memory presence only
const rooms = new Map(); // roomId -> Set<Client>
function roomSet(id) { if (!rooms.has(id)) rooms.set(id, new Set()); return rooms.get(id); }

function presenceList(roomId) {
    return Array.from(roomSet(roomId)).map(c => ({
        id: c.user?.id || c.id,
        name: c.user?.name || 'Player',
        color: c.user?.color || '#0d9488',
        ts: c.user?.ts || 0,
    }));
}

function presenceState(roomId) {
    const userMap = new Map();
    for (const c of roomSet(roomId)) {
        const u = c.user || { id: c.id, name: c.id, color: '#0d9488', ts: Date.now() };
        const userEntry = {
            id: u.id,
            name: (u.name || '').trim() || u.id,
            color: u.color || '#0d9488',
            ts: u.ts || Date.now(),
        };

        // Keep only the user with the latest timestamp for each ID
        const existing = userMap.get(u.id);
        if (!existing || userEntry.ts > existing.ts) {
            userMap.set(u.id, userEntry);
        }
    }
    return Array.from(userMap.values());
}

function pushPresence(roomId) {
    broadcast(roomId, { type: 'presence_state', room: roomId, users: presenceState(roomId) });
}

function getRoomRow(roomId) {
    const row = db.prepare(`SELECT id, epoch, seq, puzzle_json, updated_at, source, publish_date, title, author, copyright, notes, timer_elapsed_seconds, timer_is_running, timer_start_time, timer_updated_at FROM rooms WHERE id = ?`).get(roomId);
    return row || null;
}

async function createRoomIfMissing(roomId) {
    const now = Date.now();
    let row = getRoomRow(roomId);
    if (!row) {
        const epoch = randomUUID();
        const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD format

        try {
            // Try to fetch today's LA Times Mini
            logger.info('room-creation', `Fetching today's LA Times Mini for new room: ${roomId}`);

            // Check cache first
            let puzzleData = getCachedPuzzle('latm', today);

            if (!puzzleData) {
                // Download using shared function
                puzzleData = await downloadPuzzleWithXwordDl('latm', today);
            }

            // Parse the puzzle data
            const puzzle = parsePuz(puzzleData);
            const processedPuzzle = processEmojiInPuzzle(puzzle);

            logger.info('room-creation', `Successfully loaded LA Times Mini: ${processedPuzzle.title}`);

            db.prepare(`INSERT INTO rooms(id, epoch, seq, puzzle_json, updated_at, source, publish_date, title, author, copyright, notes) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`)
                .run(roomId, epoch, JSON.stringify(processedPuzzle), now, 'latm', today, processedPuzzle.title || '', processedPuzzle.author || '', processedPuzzle.copyright || '', processedPuzzle.notes || '');

        } catch (error) {
            // Fallback to empty demo puzzle if LA Times Mini fetch fails
            logger.warn('room-creation', `Failed to fetch LA Times Mini, falling back to demo puzzle: ${error.message}`);

            const rows = 9, cols = 10;
            const emptyGrid = Array.from({ length: rows * cols }, (_, i) => ({
                r: Math.floor(i / cols),
                c: i % cols,
                block: false,   // all white to start
            }));

            const emptyPuzzle = {
                title: "Realtime Demo",
                author: "Bossword",
                rows,
                cols,
                grid: emptyGrid,
                clues: { across: {}, down: {} },
            };

            db.prepare(`INSERT INTO rooms(id, epoch, seq, puzzle_json, updated_at, source, publish_date) VALUES (?, ?, 0, ?, ?, ?, ?)`)
                .run(roomId, epoch, JSON.stringify(emptyPuzzle), now, 'demo', today);
        }

        row = getRoomRow(roomId);
    }
    return row;
}


function lettersForRoom(roomId) {
    const rows = db.prepare(`SELECT r, c, val, updated_seq FROM cells WHERE room_id = ?`).all(roomId);
    const letters = {};
    for (const row of rows) letters[`${row.r},${row.c}`] = row.val;
    return letters;
}

function ownersForRoom(roomId) {
    const rows = db.prepare(`SELECT r, c, owner_user_id FROM cells WHERE room_id = ?`).all(roomId);
    const owners = {};
    for (const row of rows) if (row.owner_user_id) owners[`${row.r},${row.c}`] = row.owner_user_id;
    return owners;
}

function cellInksForRoom(roomId) {
    const rows = db.prepare(`SELECT r, c, ink_type FROM cells WHERE room_id = ?`).all(roomId);
    const inks = {};
    for (const row of rows) if (row.ink_type) inks[`${row.r},${row.c}`] = row.ink_type;
    return inks;
}

function chatsForRoom(roomId, limit = 200) {
    const chats = db.prepare(`SELECT chat_id as id, user_id as "from", text, at
                     FROM chats WHERE room_id = ?
                     ORDER BY at ASC LIMIT ?`).all(roomId, limit);

    // Reconstruct name field by looking up display names from users table
    return chats.map(chat => {
        let name = 'Player'; // default fallback
        if (chat.from) {
            const user = db.prepare('SELECT display_name FROM users WHERE user_id = ?').get(chat.from);
            if (user) {
                name = user.display_name;
            }
        }
        return {
            ...chat,
            name
        };
    });
}

// Generate unique puzzle identifier from puzzle metadata
function getPuzzleId(puzzle) {
    const title = puzzle.title || 'untitled';
    const author = puzzle.author || 'unknown';
    const copyright = puzzle.copyright || '';
    // Create a stable hash-like identifier
    return `${title}|${author}|${copyright}`.toLowerCase().replace(/[^a-z0-9|]/g, '_');
}

// Save current user's puzzle state
function saveUserPuzzleState(userId, puzzleId, cells, owners, timerSeconds = null) {
    if (!userId || !puzzleId) return;

    const cellsJson = JSON.stringify(cells || []);
    const ownersJson = JSON.stringify(owners || {});
    const stateId = randomUUID();

    if (timerSeconds !== null) {
        // Update with timer
        db.prepare(`
            INSERT INTO user_puzzle_states(id, user_id, puzzle_id, cells_json, owners_json, timer_seconds, last_updated)
            VALUES(?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, puzzle_id) DO UPDATE SET
                cells_json = excluded.cells_json,
                owners_json = excluded.owners_json,
                timer_seconds = excluded.timer_seconds,
                last_updated = excluded.last_updated
        `).run(stateId, userId, puzzleId, cellsJson, ownersJson, timerSeconds, Date.now());
    } else {
        // Update without touching timer
        db.prepare(`
            INSERT INTO user_puzzle_states(id, user_id, puzzle_id, cells_json, owners_json, timer_seconds, last_updated)
            VALUES(?, ?, ?, ?, ?, 0, ?)
            ON CONFLICT(user_id, puzzle_id) DO UPDATE SET
                cells_json = excluded.cells_json,
                owners_json = excluded.owners_json,
                last_updated = excluded.last_updated
        `).run(stateId, userId, puzzleId, cellsJson, ownersJson, Date.now());
    }
}

// --- Helpers for user×puzzle timer persistence & sync ------------------------
function getPuzzleIdForRoom(roomId) {
    const row = getRoomRow(roomId);
    if (!row) return null;
    try {
        const puzzle = JSON.parse(row.puzzle_json);
        return getPuzzleId(puzzle);
    } catch {
        return null;
    }
}

function persistTimerForUser(roomId, userId, seconds) {
    if (!userId) return;
    const puzzleId = getPuzzleIdForRoom(roomId);
    if (!puzzleId) return;
    const cells = lettersForRoom(roomId); // snapshot current letters
    const owners = ownersForRoom(roomId);
    saveUserPuzzleState(userId, puzzleId, cells, owners, Math.max(0, Number(seconds) | 0));
}

function persistTimerForAllPresentUsers(roomId, seconds) {
    for (const c of roomSet(roomId)) {
        const uid = c.user?.id || c.id;
        persistTimerForUser(roomId, uid, seconds);
    }
}

function syncTimerToMaxAmongPresent(roomId, opts = {}) {
    // opts: { keepRunning?: boolean, broadcast?: boolean }
    const { keepRunning = false, broadcast: shouldBroadcast = true } = opts;
    const roomTimer = getRoomTimer(roomId);
    const puzzleId = getPuzzleIdForRoom(roomId);

    logger.debug('timer', `syncTimerToMaxAmongPresent: roomId=${roomId}, puzzleId=${puzzleId}`);

    if (!puzzleId) {
        logger.debug('timer', `No puzzleId found for room ${roomId}, returning current timer`);
        return roomTimer;
    }

    let maxSeconds = roomTimer.elapsedSeconds || 0;
    // Preserve current running state unless explicitly overridden
    const anyRunning = keepRunning ? true : !!roomTimer.isRunning; // running state is room-level

    logger.debug('timer', `Initial maxSeconds: ${maxSeconds}, anyRunning: ${anyRunning}`);

    // Get room info to check for solved puzzles
    const roomRow = getRoomRow(roomId);
    const source = roomRow?.source;
    const publishDate = roomRow?.publish_date;

    // Collect all present user IDs
    const presentUserIds = [];
    for (const c of roomSet(roomId)) {
        const uid = c.user?.id || c.id;
        presentUserIds.push(uid);
    }

    logger.debug('timer', `Present users: ${presentUserIds.join(', ')}`);

    // First, check the solves table for completed puzzles
    if (source && publishDate) {
        try {
            const solveStmt = db.prepare('SELECT seconds, participants_ids FROM solves WHERE source = ? AND date = ?');
            const solveResults = solveStmt.all(source, publishDate);

            for (const solve of solveResults) {
                const participants = JSON.parse(solve.participants_ids || '[]');
                logger.debug('timer', `Found solve with ${solve.seconds}s, participants: ${participants.join(', ')}`);

                // Check if any present user was a participant in this solve
                const hasParticipant = presentUserIds.some(uid => participants.includes(uid));
                if (hasParticipant && solve.seconds > maxSeconds) {
                    logger.debug('timer', `Using solve time ${solve.seconds}s (participant present)`);
                    maxSeconds = solve.seconds;
                }
            }
        } catch (err) {
            logger.error('timer', 'Error querying solves table:', err);
        }
    }

    // Then check timer data for present users in user_puzzle_states
    for (const uid of presentUserIds) {
        const st = loadUserPuzzleState(uid, puzzleId);
        logger.debug('timer', `User ${uid}: loaded state timerSeconds=${st?.timerSeconds}`);
        if (st && typeof st.timerSeconds === 'number' && st.timerSeconds > maxSeconds) {
            logger.debug('timer', `Updating maxSeconds from ${maxSeconds} to ${st.timerSeconds} for user ${uid}`);
            maxSeconds = st.timerSeconds;
        }
    }

    logger.debug('timer', `Final maxSeconds: ${maxSeconds}, setting timer and broadcasting`);

    if (anyRunning) {
        const now = Date.now();
        updateRoomTimer(roomId, maxSeconds, true, now - maxSeconds * 1000);
    } else {
        updateRoomTimer(roomId, maxSeconds, false, null);
    }

    // Only persist timer data if we found a meaningful timer value (> 0)
    // This prevents overwriting existing timer progress with 0 when loading incomplete puzzles
    if (maxSeconds > 0) {
        persistTimerForAllPresentUsers(roomId, maxSeconds);
    }

    if (shouldBroadcast) {
        broadcast(roomId, {
            type: 'timer_sync',
            action: anyRunning ? 'start' : 'pause',
            seconds: maxSeconds,
            isRunning: anyRunning,
            from: 'server'
        });
    }
    return { elapsedSeconds: maxSeconds, isRunning: anyRunning };
}

// Load user's saved puzzle state
function loadUserPuzzleState(userId, puzzleId) {
    if (!userId || !puzzleId) return null;

    const state = db.prepare(`
        SELECT cells_json, timer_seconds, owners_json FROM user_puzzle_states
        WHERE user_id = ? AND puzzle_id = ?
    `).get(userId, puzzleId);

    if (!state) return null;

    try {
        const parsed = JSON.parse(state.cells_json);
        const owners = state.owners_json ? JSON.parse(state.owners_json) : {};
        return {
            cells: (parsed && typeof parsed === 'object') ? parsed : {},
            owners: (owners && typeof owners === 'object') ? owners : {},
            timerSeconds: state.timer_seconds || 0
        };
    } catch (e) {
        logger.error('state', 'Error parsing saved puzzle state:', e);
        return null;
    }
}

// Save user display name
async function saveUserDisplayName(userId, displayName) {
    if (!userId || !displayName) return;

    const trimmedName = displayName.trim();
    if (!trimmedName || trimmedName.length > 50) return;

    db.prepare(`
        INSERT INTO users(user_id, display_name, last_updated)
        VALUES(?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
            display_name = excluded.display_name,
            last_updated = excluded.last_updated
    `).run(userId, trimmedName, Date.now());
}

// Load user display name
async function loadUserDisplayName(userId) {
    if (!userId) return null;

    const user = db.prepare(`
        SELECT display_name FROM users
        WHERE user_id = ?
    `).get(userId);

    return user ? user.display_name : null;
}

// Cache management functions
function getCachedPuzzle(source, date) {
    const cached = db.prepare(`
        SELECT file_data FROM puzzle_cache
        WHERE source = ? AND date = ?
    `).get(source, date);

    if (!cached) return null;

    // Convert Buffer to ArrayBuffer for DataView compatibility
    const buffer = cached.file_data;
    if (buffer instanceof Buffer) {
        return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    }
    return buffer;
}

function cachePuzzle(source, date, fileData) {
    const cacheId = randomUUID();
    const filePath = path.join(CACHE_DIR, `${source}_${date.replace(/-/g, '')}.puz`);

    try {
        // Save to filesystem
        fs.writeFileSync(filePath, fileData);

        // Save to database
        db.prepare(`
            INSERT INTO puzzle_cache(id, source, date, file_path, file_data, cached_at)
            VALUES(?, ?, ?, ?, ?, ?)
            ON CONFLICT(source, date) DO UPDATE SET
                file_path = excluded.file_path,
                file_data = excluded.file_data,
                cached_at = excluded.cached_at
        `).run(cacheId, source, date, filePath, fileData, Date.now());

        logger.info('cache', `Cached puzzle: ${source} ${date}`);
    } catch (error) {
        logger.error('cache', `Failed to cache puzzle ${source} ${date}:`, error);
    }
}

// Shared function to download puzzle using xword-dl
function downloadPuzzleWithXwordDl(source, date) {
    return new Promise((resolve, reject) => {
        logger.info('download', `Downloading puzzle: ${source} ${date}`);
        const child = spawn('xword-dl', [source, '--date', date], {
            stdio: ['pipe', 'pipe', 'pipe'],
            cwd: process.cwd()
        });

        let errorData = '';

        child.stderr.on('data', (data) => {
            errorData += data.toString();
        });

        child.on('close', async (code) => {
            if (code === 0) {
                try {
                    // Find the downloaded .puz file
                    const files = fs.readdirSync('.');
                    const puzzleFile = files.find(file => file.endsWith('.puz') && file.includes(date.replace(/-/g, '')));

                    if (puzzleFile) {
                        const puzzleData = fs.readFileSync(puzzleFile);
                        // Cache the puzzle
                        cachePuzzle(source, date, puzzleData);
                        // Clean up the downloaded file
                        fs.unlinkSync(puzzleFile);
                        resolve(puzzleData);
                    } else {
                        reject(new Error('Puzzle file not found after download'));
                    }
                } catch (fileError) {
                    reject(new Error(`Failed to read puzzle file: ${fileError.message}`));
                }
            } else {
                reject(new Error(`Failed to download puzzle: ${errorData || 'Unknown error'}`));
            }
        });

        child.on('error', (err) => {
            reject(new Error(`xword-dl process error: ${err.message}`));
        });
    });
}

// Timer management functions
function getRoomTimer(roomId) {
    const roomRow = getRoomRow(roomId);
    if (!roomRow) return { elapsedSeconds: 0, isRunning: false, startTime: null };

    let elapsedSeconds = roomRow.timer_elapsed_seconds || 0;
    const isRunning = roomRow.timer_is_running || false;
    const startTime = roomRow.timer_start_time;

    // If timer is running, calculate current elapsed time
    if (isRunning && startTime) {
        const now = Date.now();
        elapsedSeconds = Math.floor((now - startTime) / 1000);
    }

    return { elapsedSeconds, isRunning, startTime };
}

function updateRoomTimer(roomId, elapsedSeconds, isRunning, startTime = null) {
    const now = Date.now();
    db.prepare(`
        UPDATE rooms SET 
            timer_elapsed_seconds = ?,
            timer_is_running = ?,
            timer_start_time = ?,
            timer_updated_at = ?
        WHERE id = ?
    `).run(elapsedSeconds, isRunning ? 1 : 0, startTime, now, roomId);
}

// Check if puzzle has been solved by checking the solves table for present users
function isPuzzleSolved(roomId) {
    const roomRow = getRoomRow(roomId);
    if (!roomRow || !roomRow.source || !roomRow.publish_date) return false;

    try {
        const source = roomRow.source;
        const publishDate = roomRow.publish_date;

        // Get present user IDs (or just the specific user if provided)
        const userIds = Array.from(roomSet(roomId)).map(c => c.user?.id || c.id);

        // Check if any present user has solved this puzzle
        const solveStmt = db.prepare('SELECT participants_ids FROM solves WHERE source = ? AND date = ?');
        const solveResults = solveStmt.all(source, publishDate);

        for (const solve of solveResults) {
            try {
                const participants = JSON.parse(solve.participants_ids || '[]');
                // Check if any of the specified users was a participant in this solve
                const hasParticipant = userIds.some(uid => participants.includes(uid));
                if (hasParticipant) {
                    logger.debug('solve', `Puzzle ${source} ${publishDate} already solved by user(s): ${userIds.join(', ')}`);
                    return true;
                }
            } catch (parseErr) {
                logger.error('solve', 'Error parsing participants_ids:', parseErr);
            }
        }

        return false; // No solve found for present users
    } catch (e) {
        logger.error('solve', 'Error checking if puzzle is solved:', e);
        return false;
    }
}

function startRoomTimer(roomId) {
    // Don't start timer if puzzle is already solved by any present user
    if (isPuzzleSolved(roomId)) {
        logger.debug('timer', `Not starting timer for room ${roomId}: puzzle already solved`);
        return false;
    }

    const timer = getRoomTimer(roomId);
    if (!timer.isRunning) {
        const now = Date.now();
        const startTime = now - (timer.elapsedSeconds * 1000);
        updateRoomTimer(roomId, timer.elapsedSeconds, true, startTime);
        return true;
    }
    return false;
}

function pauseRoomTimer(roomId) {
    const timer = getRoomTimer(roomId);
    if (timer.isRunning) {
        updateRoomTimer(roomId, timer.elapsedSeconds, false, null);
        return true;
    }
    return false;
}

function resetRoomTimer(roomId) {
    updateRoomTimer(roomId, 0, false, null);
}

function syncRoomTimerWithUsers(roomId, userTimers) {
    // Find the maximum timer value among all users for this puzzle
    let maxSeconds = 0;
    let anyRunning = false;

    for (const userTimer of userTimers) {
        if (userTimer.seconds > maxSeconds) {
            maxSeconds = userTimer.seconds;
        }
        if (userTimer.isRunning) {
            anyRunning = true;
        }
    }

    // Update room timer to the maximum value
    if (anyRunning) {
        const now = Date.now();
        const startTime = now - (maxSeconds * 1000);
        updateRoomTimer(roomId, maxSeconds, true, startTime);
    } else {
        updateRoomTimer(roomId, maxSeconds, false, null);
    }

    return { elapsedSeconds: maxSeconds, isRunning: anyRunning };
}

async function snapshot(roomId, userId = null) {
    const roomRow = await createRoomIfMissing(roomId);
    const puzzle = JSON.parse(roomRow.puzzle_json);

    // Get timer state from room
    const timer = getRoomTimer(roomId);

    // Prefer DB columns; fall back to puzzle JSON; last resort: safe defaults so UI can render.
    const safeSource = roomRow.source ?? puzzle.source ?? 'unknown';
    const safeDate = roomRow.publish_date ?? puzzle.publishDate ?? new Date().toISOString().slice(0, 10);

    const snapshotData = {
        type: 'snapshot',
        room: roomId,
        epoch: roomRow.epoch,
        seq: roomRow.seq,
        puzzle: puzzle,
        letters: lettersForRoom(roomId),
        cellOwners: ownersForRoom(roomId),
        cellInks: cellInksForRoom(roomId),
        chats: chatsForRoom(roomId),
        timerSeconds: timer.elapsedSeconds,
        timerIsRunning: timer.isRunning,
        source: safeSource,
        publishDate: safeDate,
        copyright: roomRow.copyright,
        author: roomRow.author,
        title: roomRow.title,
        notes: roomRow.notes
    };

    return snapshotData;
}

function broadcast(roomId, obj, exceptWs) {
    const payload = JSON.stringify(obj);
    for (const c of roomSet(roomId)) {
        if (c.ws !== exceptWs && c.ws.readyState === 1) c.ws.send(payload);
    }
}

function commitOp(roomId, type, payload, userId, opId) {
    logger.debug('commitOp', `called: roomId=${roomId}, type=${type}, opId=${opId}`);
    const tx = db.transaction(() => {
        // de-dup
        const seen = db.prepare(`SELECT 1 FROM ops WHERE op_id = ?`).get(opId);
        if (seen) {
            logger.debug('commitOp', `Operation ${opId} already seen, skipping`);
            return { skipped: true };
        }

        // bump seq
        const row = db.prepare(`SELECT seq FROM rooms WHERE id = ?`).get(roomId);
        const nextSeq = (row?.seq ?? 0) + 1;
        logger.debug('commitOp', `Room ${roomId} current seq: ${row?.seq ?? 0}, next seq: ${nextSeq}`);

        // apply
        if (type === 'set_cell') {
            const { r, c, val, ink } = payload;
            logger.debug('commitOp', `Saving cell: room=${roomId} r=${r} c=${c} val='${val}' ink='${ink}' seq=${nextSeq}`);
            const ownerId = val.trim() ? userId : null; // Only set owner if cell has content
            const inkType = val.trim() ? (ink || 'normal') : null; // Only set ink if cell has content
            const result = db.prepare(`
        INSERT INTO cells(room_id, r, c, val, updated_seq, owner_user_id, ink_type) VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(room_id, r, c) DO UPDATE SET val=excluded.val, updated_seq=excluded.updated_seq, owner_user_id=excluded.owner_user_id, ink_type=excluded.ink_type
      `).run(roomId, r, c, val, nextSeq, ownerId, inkType);
            logger.debug('commitOp', `Database insert result:`, result);
        } else if (type === 'load_puzzle') {
            const { puzzle, source, publishDate } = payload;

            // Save current user's puzzle state before loading new puzzle
            if (userId) {
                const currentRoom = getRoomRow(roomId);
                if (currentRoom && currentRoom.puzzle_json) {
                    try {
                        const currentPuzzle = JSON.parse(currentRoom.puzzle_json);
                        // The stored puzzle is already processed, so use it directly for ID generation
                        const currentPuzzleId = getPuzzleId(currentPuzzle);
                        const currentCells = lettersForRoom(roomId);
                        const currentOwners = ownersForRoom(roomId);

                        // Persist the *actual* current timer on the puzzle we are leaving
                        const roomTimerSeconds = getRoomTimer(roomId).elapsedSeconds || 0;

                        // Only save timer if it's meaningful (> 0), otherwise don't overwrite existing timer
                        saveUserPuzzleState(userId, currentPuzzleId, currentCells, currentOwners, roomTimerSeconds > 0 ? roomTimerSeconds : undefined);
                    } catch (e) {
                        logger.error('commitOp', 'Error saving current puzzle state:', e);
                    }
                }
            }

            // Process emoji shortcodes in puzzle data
            const processedPuzzle = processEmojiInPuzzle(puzzle);

            // Generate puzzle ID from processed puzzle (with emojis converted)
            // This ensures consistent puzzle IDs for saved state matching
            const processedPuzzleId = getPuzzleId(processedPuzzle);

            // new epoch, clear letters, write puzzle with metadata
            const epoch = randomUUID();
            db.prepare(`DELETE FROM cells WHERE room_id = ?`).run(roomId);
            db.prepare(`UPDATE rooms SET epoch = ?, seq = ?, puzzle_json = ?, updated_at = ?, source = ?, publish_date = ?, title = ?, author = ?, copyright = ?, notes = ? WHERE id = ?`)
                .run(epoch, nextSeq, JSON.stringify(processedPuzzle), Date.now(), source || null, publishDate || null, processedPuzzle.title || '', processedPuzzle.author || '', processedPuzzle.copyright || '', processedPuzzle.notes || '', roomId);

            // Try to restore user's saved state for this puzzle
            if (userId) {
                const savedState = loadUserPuzzleState(userId, processedPuzzleId);

                if (savedState && savedState.cells && typeof savedState.cells === 'object') {
                    // Support object map {"r,c":"A"}; ignore anything else
                    const entries = Object.entries(savedState.cells);
                    for (const [key, val] of entries) {
                        if (val && val.trim()) {
                            const [r, c] = key.split(',').map(Number);
                            const ownerId = savedState.owners && savedState.owners[key] ? savedState.owners[key] : null;
                            db.prepare(`
                                INSERT INTO cells(room_id, r, c, val, updated_seq, owner_user_id) 
                                VALUES(?,?,?,?,?,?)
                            `).run(roomId, r, c, val, nextSeq, ownerId);
                        }
                    }
                }
            }

            // record op
            db.prepare(`INSERT INTO ops(op_id, room_id, seq, type, payload_json, user_id, at) VALUES(?,?,?,?,?,?,?)`)
                .run(opId, roomId, nextSeq, type, JSON.stringify(payload), userId || null, Date.now());
            return { seq: nextSeq, epoch };
        } else if (type === 'reset_puzzle') {
            const epoch = randomUUID();
            db.prepare(`DELETE FROM cells WHERE room_id = ?`).run(roomId);
            db.prepare(`UPDATE rooms SET epoch = ?, seq = ?, updated_at = ? WHERE id = ?`)
                .run(epoch, nextSeq, Date.now(), roomId);
            db.prepare(`INSERT INTO ops(op_id, room_id, seq, type, payload_json, user_id, at)
              VALUES(?,?,?,?,?,?,?)`)
                .run(opId, roomId, nextSeq, type, JSON.stringify({}), userId || null, Date.now());
            return { seq: nextSeq, epoch };
        }
        db.prepare(`UPDATE rooms SET seq = ?, updated_at = ? WHERE id = ?`).run(nextSeq, Date.now(), roomId);
        db.prepare(`INSERT INTO ops(op_id, room_id, seq, type, payload_json, user_id, at) VALUES(?,?,?,?,?,?,?)`)
            .run(opId, roomId, nextSeq, type, JSON.stringify(payload), userId || null, Date.now());
        return { seq: nextSeq };
    });
    return tx();
}

// HTTP request handler
server.on('request', async (req, res) => {
    const parsedUrl = url.parse(req.url, true);

    // Enable CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }

    if (req.method === 'POST' && parsedUrl.pathname === '/api/download-puzzle') {
        let body = '';
        req.on('data', chunk => {
            body += chunk.toString();
        });

        req.on('end', async () => {
            try {
                const { source, date } = JSON.parse(body);

                // Check cache first
                const cachedPuzzle = getCachedPuzzle(source, date);
                if (cachedPuzzle) {
                    logger.info('cache', `Serving cached puzzle: ${source} ${date}`);
                    const contentLength = cachedPuzzle.byteLength || cachedPuzzle.length;

                    res.writeHead(200, {
                        'Content-Type': 'application/octet-stream',
                        'Content-Length': contentLength
                    });

                    // Convert ArrayBuffer to Buffer for res.end()
                    const responseBuffer = cachedPuzzle instanceof ArrayBuffer ?
                        Buffer.from(cachedPuzzle) : cachedPuzzle;
                    res.end(responseBuffer);

                    return;
                }

                // Use shared download function
                try {
                    const puzzleData = await downloadPuzzleWithXwordDl(source, date);

                    res.writeHead(200, {
                        'Content-Type': 'application/octet-stream',
                        'Content-Length': puzzleData.length
                    });
                    res.end(puzzleData);
                } catch (downloadError) {
                    // Best-effort: mark this date/source as "fetched" for calendar dots
                    try {
                        db.prepare(`INSERT INTO fetches(id, source, date, at)
                                  VALUES(?,?,?,?)`)
                            .run(randomUUID(), String(source), String(date), Date.now());
                    } catch { }

                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        error: downloadError.message
                    }));
                }

            } catch (error) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Invalid request body' }));
            }
        });

        return;
    }

    // ---- Get room name based on IP address ----
    if (req.method === 'GET' && parsedUrl.pathname === '/api/room-for-ip') {
        try {
            // Get client IP address, handling proxies
            let clientIP = req.connection.remoteAddress ||
                req.socket.remoteAddress ||
                (req.connection.socket ? req.connection.socket.remoteAddress : null);

            // Handle IPv6-mapped IPv4 addresses
            if (clientIP && clientIP.startsWith('::ffff:')) {
                clientIP = clientIP.substring(7);
            }

            // Fallback for localhost/development
            if (!clientIP || clientIP === '127.0.0.1' || clientIP === '::1') {
                clientIP = '127.0.0.1';
            }

            const roomName = roomNameForIP(clientIP);

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ room: roomName, ip: clientIP }));
        } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: String(e?.message || e) }));
        }
        return;
    }

    // ---- Stats: list solves (optionally filtered) ----
    if (req.method === 'GET' && parsedUrl.pathname === '/api/solves') {
        try {
            const { user_id, source, month } = parsedUrl.query || {};
            const where = [];
            const params = [];

            // For user_id filtering, we need to check if the user is in participants_ids
            if (user_id) {
                where.push(`json_extract(participants_ids, '$') LIKE '%' || ? || '%'`);
                params.push(String(user_id));
            }
            if (source) { where.push(`source = ?`); params.push(String(source)); }
            if (month) { where.push(`substr(date,1,7) = ?`); params.push(String(month)); }

            const sql = `
              SELECT solve_id as id, room_id, epoch, source, date, seconds, at, participants_ids
              FROM solves
              ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
              ORDER BY at DESC
              LIMIT 1000`;
            const rows = db.prepare(sql).all(...params);

            // Reconstruct participants with names from users table
            const processedRows = await Promise.all(rows.map(async row => {
                let participants = null;
                if (row.participants_ids) {
                    try {
                        const participantIds = JSON.parse(row.participants_ids);
                        participants = await Promise.all(participantIds.map(async id => {
                            const displayName = await loadUserDisplayName(id);
                            return {
                                id,
                                name: displayName || 'Unknown User'
                            };
                        }));
                    } catch (e) {
                        console.warn(`Failed to parse participants_ids for solve ${row.id}:`, e);
                        participants = null;
                    }
                }

                // For backward compatibility, include user_id and name from first participant
                const firstParticipant = participants && participants[0];
                return {
                    ...row,
                    user_id: firstParticipant?.id || null,
                    name: firstParticipant?.name || 'Unknown User',
                    participants
                };
            }));

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ solves: processedRows }));
        } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: String(e?.message || e) }));
        }
        return;
    }

    // ---- Fetched markers for calendar dots ----
    if (req.method === 'GET' && parsedUrl.pathname === '/api/fetches') {
        try {
            const { source, month } = parsedUrl.query || {};
            const where = [];
            const params = [];
            if (source) { where.push(`source = ?`); params.push(String(source)); }
            if (month) { where.push(`substr(date,1,7) = ?`); params.push(String(month)); }
            const sql = `
              SELECT source, date, at
              FROM fetches
              ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
              ORDER BY date DESC
              LIMIT 1000`;
            const rows = db.prepare(sql).all(...params);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ fetches: rows }));
        } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: String(e?.message || e) }));
        }
        return;
    }

    // ---- Started markers for calendar dots ----
    if (req.method === 'GET' && parsedUrl.pathname === '/api/started') {
        try {
            const { user_id, source, month } = parsedUrl.query || {};
            const where = [];
            const params = [];
            if (user_id) { where.push(`user_id = ?`); params.push(String(user_id)); }
            if (source) { where.push(`source = ?`); params.push(String(source)); }
            if (month) { where.push(`substr(date,1,7) = ?`); params.push(String(month)); }
            const sql = `
              SELECT user_id, source, date, at
              FROM started
              ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
              ORDER BY date DESC
              LIMIT 1000`;
            const rows = db.prepare(sql).all(...params);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ started: rows }));
        } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: String(e?.message || e) }));
        }
        return;
    }

    // ---- Record when user starts a puzzle ----
    if (req.method === 'POST' && parsedUrl.pathname === '/api/started') {
        try {
            let body = '';
            req.on('data', chunk => { body += chunk; });
            req.on('end', () => {
                try {
                    const { user_id, source, date } = JSON.parse(body);
                    if (!user_id || !source || !date) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: 'Missing required fields' }));
                        return;
                    }

                    // Insert or ignore if already exists
                    const id = randomUUID();
                    db.prepare(`INSERT OR IGNORE INTO started(id, user_id, source, date, at)
                               VALUES(?,?,?,?,?)`)
                        .run(id, String(user_id), String(source), String(date), Date.now());

                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: true }));
                } catch (parseError) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Invalid JSON' }));
                }
            });
        } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: String(e?.message || e) }));
        }
        return;
    }

    // ---- Get user display name ----
    if (req.method === 'GET' && parsedUrl.pathname === '/api/user') {
        try {
            const { user_id } = parsedUrl.query || {};
            if (!user_id) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Missing user_id parameter' }));
                return;
            }

            const displayName = await loadUserDisplayName(String(user_id));
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ user_id: String(user_id), display_name: displayName }));
        } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: String(e?.message || e) }));
        }
        return;
    }

    // ---- Save user display name ----
    if (req.method === 'POST' && parsedUrl.pathname === '/api/user') {
        try {
            let body = '';
            req.on('data', chunk => { body += chunk; });
            req.on('end', async () => {
                try {
                    const { user_id, display_name } = JSON.parse(body);
                    if (!user_id || !display_name) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: 'Missing required fields' }));
                        return;
                    }

                    await saveUserDisplayName(String(user_id), String(display_name));
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: true }));
                } catch (parseError) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Invalid JSON' }));
                }
            });
        } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: String(e?.message || e) }));
        }
        return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
});

wss.on('connection', (ws, req) => {
    // Mark each new connection alive and refresh on pong
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    const client = { id: randomUUID(), ws, room: null, user: null };

    ws.on('message', async (data) => {
        let msg; try { msg = JSON.parse(data) } catch { return; }

        if (msg.type === 'hello') {
            const { room, user } = msg;
            client.room = room;

            // Determine user name: check database first, then generate if needed
            let userName = 'Player';
            const userId = user?.id || client.id;

            logger.debug('[hello]', `Processing hello for userId: ${userId}`);

            const savedName = await loadUserDisplayName(userId);
            if (savedName && savedName.trim()) {
                userName = savedName.trim();
                logger.debug('[hello]', `Found saved name: ${userName}`);
            } else {
                // Generate a new random name and save it
                userName = randomName();
                logger.debug('[hello]', `Generated new name: ${userName}`);
                await saveUserDisplayName(userId, userName);
                logger.debug('[hello]', `Saved new name for userId: ${userId}`);
            }

            client.user = {
                id: userId,
                name: userName.toString().slice(0, 50),
                color: user?.color,
                ts: Date.now()
            };

            logger.debug('[hello]', `Final client.user: ${JSON.stringify(client.user)}`);

            // Remove client from previous room if they were in one
            if (client.room && client.room !== room) {
                const oldRoomId = client.room;
                roomSet(oldRoomId).delete(client);
                // Update presence for the old room
                if (roomSet(oldRoomId).size === 0) {
                    // Stop timer when last player leaves room
                    pauseRoomTimer(oldRoomId);
                    rooms.delete(oldRoomId);
                } else {
                    pushPresence(oldRoomId);
                }
            }

            // Set the new room and add client to it
            client.room = room;
            roomSet(room).add(client);
            // Synchronize timer to the maximum among all present users (including the joiner)
            try { syncTimerToMaxAmongPresent(room, { broadcast: true }); } catch (e) { logger.error('timer', 'join sync failed:', e); }
            // authoritative snapshot (after timer sync)
            ws.send(JSON.stringify(await snapshot(room, client.user?.id)));
            // broadcast presence (incl. sender)
            pushPresence(room);
            return;
        }

        if (!client.room) return;

        if (msg.type === 'op:set_cell') {
            const { opId, epoch, r, c, val, ink } = msg;
            logger.debug('websocket', `Received set_cell message: opId=${opId}, epoch=${epoch}, r=${r}, c=${c}, val='${val}', ink='${ink}', room=${client.room}`);
            const roomRow = getRoomRow(client.room);
            logger.debug('websocket', `Room row for ${client.room}:`, roomRow);
            if (!roomRow || roomRow.epoch !== epoch) {
                logger.debug('websocket', `Epoch mismatch or no room row. Expected epoch: ${roomRow?.epoch}, received: ${epoch}`);
                ws.send(JSON.stringify(await snapshot(client.room, client.user?.id)));
                return;
            }
            const res = commitOp(client.room, 'set_cell', { r, c, val, ink: ink || 'normal' }, client.user?.id, opId);
            logger.debug('websocket', `commitOp result:`, res);
            if (res.skipped) return;

            // Auto-start timer when cell is changed (if not already running)
            logger.debug('timer', `Attempting to start timer for room ${client.room}`);
            const timerStarted = startRoomTimer(client.room);
            logger.debug('timer', `Timer start result: ${timerStarted}`);
            if (timerStarted) {
                // Broadcast timer start to all players
                const timer = getRoomTimer(client.room);
                logger.debug('timer', `Broadcasting timer start: seconds=${timer.elapsedSeconds}, isRunning=${timer.isRunning}`);
                broadcast(client.room, {
                    type: 'timer_sync',
                    action: 'start',
                    seconds: timer.elapsedSeconds,
                    isRunning: timer.isRunning,
                    from: 'server'
                });
            }

            // Persist timer state for all present users after cell change
            try {
                const currentTimer = getRoomTimer(client.room);
                persistTimerForAllPresentUsers(client.room, currentTimer.elapsedSeconds);
            } catch (e) {
                logger.error('timer', 'Failed to persist timer after cell change:', e);
            }

            const commit = { type: 'commit', room: client.room, seq: res.seq, op: { type: 'set_cell', r, c, val, ink: ink || 'normal', userId: client.user?.id } };
            logger.debug('websocket', `Broadcasting commit message:`, commit);
            // broadcast to everyone (including sender, for ordered reconciliation)
            broadcast(client.room, commit, ws);
            ws.send(JSON.stringify(commit));
            return;
        }

        if (msg.type === 'op:load_puzzle') {
            const { opId, puzzle, source, publishDate } = msg;

            // Capture whether the timer was running before this load; we may preserve it
            const wasRunning = getRoomTimer(client.room).isRunning;
            // Reset timer when loading a new puzzle (we'll immediately re-sync below)
            resetRoomTimer(client.room);

            const res = commitOp(
                client.room,
                'load_puzzle',
                { puzzle, source, publishDate },
                client.user?.id,
                opId
            );

            // Determine if puzzle has any letters now (after restore in commitOp)
            const hasAnyLetter = Object.values(lettersForRoom(client.room) || {}).some(
                v => v && String(v).trim() !== ''
            );

            if (!hasAnyLetter) {
                // Blank new puzzle: force 0s and paused (per product rules)
                updateRoomTimer(client.room, 0, false, null);
                persistTimerForAllPresentUsers(client.room, 0);
            } else {
                // Partially filled puzzle: sync to max seconds across present users,
                // and preserve the prior running state (wasRunning) without double-broadcast
                try { syncTimerToMaxAmongPresent(client.room, { keepRunning: wasRunning, broadcast: false }); }
                catch (e) { logger.error('timer', 'load sync failed:', e); }
            }

            // Now build the snapshot AFTER the timer has been aligned, so it contains the correct time/state
            const snap = await snapshot(client.room, client.user?.id);

            // Broadcast authoritative epoch (includes correct timerSeconds / timerIsRunning)
            broadcast(client.room, { type: 'epoch', ...snap }, ws);
            ws.send(JSON.stringify({ type: 'epoch', ...snap }));
            return;
        }
        if (msg.type === 'op:reset_puzzle') {
            const { opId } = msg;

            // Reset timer when resetting puzzle
            resetRoomTimer(client.room);

            const res = commitOp(client.room, 'reset_puzzle', {}, client.user?.id, opId);
            const snap = await snapshot(client.room, client.user?.id); // new epoch + cleared letters
            broadcast(client.room, { type: 'epoch', ...snap });
            return;
        }

        if (msg.type === 'state') {
            // client asked for a fresh snapshot (manual resync)
            ws.send(JSON.stringify(await snapshot(client.room, client.user?.id)));
            return;
        }

        if (msg.type === 'cursor') {
            msg.room = client.room;
            broadcast(client.room, msg, ws);

            // Start timer on move if not already running and puzzle not solved
            // const roomTimer = getRoomTimer(client.room);
            // if (!roomTimer.isRunning) {
            //     startRoomTimer(client.room);
            // }

            return;
        }

        if (msg.type === 'chat') {
            const chatId = msg.opId || randomUUID();
            // dedup
            const seen = db.prepare(`SELECT 1 FROM chats WHERE chat_id = ?`).get(chatId);
            if (!seen) {
                // Save user display name to users table
                if (client.user?.id && client.user?.name) {
                    await saveUserDisplayName(client.user.id, client.user.name);
                }

                db.prepare(`INSERT INTO chats(chat_id, room_id, user_id, text, at)
                VALUES(?,?,?,?,?)`)
                    .run(chatId, client.room, client.user?.id || null,
                        String(msg.text || ''), Number(msg.at) || Date.now());
            }
            // broadcast to EVERYONE (incl. sender) with authoritative name
            const payload = {
                type: 'chat',
                room: client.room,
                opId: chatId,
                from: client.user?.id || client.id,
                name: client.user?.name || 'Player',
                text: String(msg.text || ''),
                at: Number(msg.at) || Date.now()
            };
            broadcast(client.room, payload); // no exceptWs → includes sender
            return;
        }

        if (msg.type === 'clear_chat') {
            // Delete all chat messages for this room
            db.prepare(`DELETE FROM chats WHERE room_id = ?`).run(client.room);
            // Broadcast clear_chat to all users in the room
            const payload = {
                type: 'clear_chat',
                room: client.room,
                from: client.user?.id || client.id,
                at: Date.now()
            };
            broadcast(client.room, payload); // includes sender
            return;
        }

        // Client reports a successful solve; store once (idempotent)
        if (msg.type === 'solved') {
            const solveId = msg.solveId || randomUUID();
            const seen = db.prepare(`SELECT 1 FROM solves WHERE solve_id = ?`).get(solveId);
            if (!seen) {
                const roomId = client.room;
                // Validate that we have proper puzzle metadata before logging solve
                if (!msg.source || !msg.date) {
                    logger.error('solve', 'Cannot log solve: missing puzzle metadata', {
                        solveId,
                        source: msg.source,
                        date: msg.date,
                        roomId
                    });
                    return; // Skip logging this solve
                }
                const source = String(msg.source);
                const date = String(msg.date);
                const roomRow = getRoomRow(roomId);
                const epoch = String(msg.epoch || roomRow?.epoch || '');
                const seconds = Math.max(0, Number(msg.seconds || 0) | 0);

                // Extract participant IDs from participants array
                let participantIds = [];
                if (msg.participants && Array.isArray(msg.participants)) {
                    participantIds = msg.participants.map(p => p.id).filter(id => id);
                }
                // Ensure current user is included if not already
                const currentUserId = client.user?.id || client.id;
                if (!participantIds.includes(currentUserId)) {
                    participantIds.push(currentUserId);
                }

                // Save user display names to users table
                if (msg.participants && Array.isArray(msg.participants)) {
                    for (const participant of msg.participants) {
                        if (participant.id && participant.name) {
                            await saveUserDisplayName(participant.id, participant.name);
                        }
                    }
                }

                db.prepare(`INSERT INTO solves(
                              solve_id, room_id, epoch, source, date, seconds, at, participants_ids
                            ) VALUES (?,?,?,?,?,?,?,?)`)
                    .run(
                        solveId, roomId, epoch, source, date, seconds, Date.now(), JSON.stringify(participantIds)
                    );

                // Pause the room timer and persist the solved time for all present users
                pauseRoomTimer(client.room);
                const timer = getRoomTimer(client.room);
                persistTimerForAllPresentUsers(client.room, timer.elapsedSeconds);

                // Broadcast timer stop to all players
                broadcast(client.room, {
                    type: 'timer_sync',
                    action: 'pause',
                    seconds: timer.elapsedSeconds,
                    isRunning: timer.isRunning,
                    from: 'server'
                });
            }
            // No broadcast necessary
            return;
        }

        if (msg.type === 'timer_update') {
            // Update room timer with client's timer state
            if (client.room && msg.seconds !== undefined) {
                const timerSeconds = Math.max(0, Number(msg.seconds || 0));
                const isRunning = Boolean(msg.isRunning);

                // Get current room timer
                const currentTimer = getRoomTimer(client.room);

                // Only update if client's timer is ahead or if room timer is not running
                if (timerSeconds > currentTimer.elapsedSeconds || (!currentTimer.isRunning && isRunning)) {
                    if (isRunning) {
                        const now = Date.now();
                        const startTime = now - (timerSeconds * 1000);
                        updateRoomTimer(client.room, timerSeconds, true, startTime);
                    } else {
                        updateRoomTimer(client.room, timerSeconds, false, null);
                    }

                    // Broadcast updated timer to all clients
                    const timer = getRoomTimer(client.room);
                    broadcast(client.room, {
                        type: 'timer_update',
                        seconds: timer.elapsedSeconds,
                        isRunning: timer.isRunning,
                        from: 'server'
                    });
                }
            }
            return;
        }

        if (msg.type === 'timer_sync') {
            // Handle timer synchronization actions
            if (msg.action === 'start') {
                startRoomTimer(client.room);
            } else if (msg.action === 'pause') {
                pauseRoomTimer(client.room);
            } else if (msg.action === 'reset') {
                resetRoomTimer(client.room);
            }

            // Broadcast timer synchronization to all players in the room
            const timer = getRoomTimer(client.room);
            const payload = {
                type: 'timer_sync',
                action: msg.action,
                seconds: timer.elapsedSeconds,
                isRunning: timer.isRunning,
                from: client.user?.id || client.id
            };
            broadcast(client.room, payload); // Include sender for consistency
            // Persist the current timer for all present users whenever control changes
            try { persistTimerForAllPresentUsers(client.room, timer.elapsedSeconds); } catch { }
            return;
        }

        if (msg.type === 'emoji') {
            // Handle emoji messages
            const emojiMessage = {
                type: 'emoji',
                emoji: msg.emoji,
                r: msg.r,
                c: msg.c,
                from: client.user?.id || client.id,
                name: client.user?.name || 'Anonymous',
                timestamp: Date.now()
            };

            // Broadcast emoji to all clients in the room
            broadcast(client.room, emojiMessage);
            return;
        }

        if (msg.type === 'ping') {
            // Respond to ping with pong to keep connection alive
            ws.send(JSON.stringify({ type: 'pong' }));
            return;
        }

        if (msg.type === 'user_update') {
            client.user = msg.user || client.user;

            // Save display name to database if user has an ID and name, but only if name is not the user ID
            if (client.user?.id && client.user?.name && client.user.name.trim() !== client.user.id) {
                await saveUserDisplayName(client.user.id, client.user.name);
                logger.debug('[user_update]', `Saved display name: ${client.user.name} for userId: ${client.user.id}`);
            } else if (client.user?.id && client.user?.name && client.user.name.trim() === client.user.id) {
                logger.debug('[user_update]', `Skipped saving display name (same as user ID): ${client.user.name} for userId: ${client.user.id}`);
            }

            pushPresence(client.room);
            // also tell others immediately
            broadcast(client.room, { type: 'user_update', room: client.room, user: client.user }, ws);
            return;
        }
    });

    ws.on('close', () => {
        if (!client.room) return;
        const roomId = client.room;
        // Persist this user's timer on departure
        try {
            const secs = getRoomTimer(roomId).elapsedSeconds;
            persistTimerForUser(roomId, client.user?.id || client.id, secs);
        } catch { }
        roomSet(roomId).delete(client);

        if (roomSet(roomId).size === 0) {
            // Stop timer when last player leaves room
            pauseRoomTimer(roomId);
            rooms.delete(roomId);
        } else {
            pushPresence(roomId);
        }
    });
});
