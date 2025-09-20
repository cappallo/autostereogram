// Authoritative Bossword server with SQLite op-log
import { WebSocketServer } from 'ws';
import Database from 'better-sqlite3';
import { randomUUID, createHash } from 'crypto';
import http from 'http';
import url from 'url';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

// Keep node-emoji as a last-resort fallback, but prefer a richer mapping.
import * as emoji from 'node-emoji';

// Robust shortcode -> emoji mapping using Emojibase shortcodes
// We merge multiple shortcode datasets (CLDR, GitHub, Emojibase, JoyPixels, iamcal)
// to cover variants like :smirking_face:, :smirk:, etc.
import cldrShortcodes from 'emojibase-data/en/shortcodes/cldr.json' assert { type: 'json' };
import githubShortcodes from 'emojibase-data/en/shortcodes/github.json' assert { type: 'json' };
import emojibaseShortcodes from 'emojibase-data/en/shortcodes/emojibase.json' assert { type: 'json' };
import joypixelsShortcodes from 'emojibase-data/en/shortcodes/joypixels.json' assert { type: 'json' };
import iamcalShortcodes from 'emojibase-data/en/shortcodes/iamcal.json' assert { type: 'json' };

// Build a normalized map from shortcode (no surrounding colons) -> unicode string
function buildShortcodeMap() {
    const map = new Map();

    // Helper to add one mapping entry
    const add = (name, codepointKey) => {
        if (!name) return;
        const key = String(name).toLowerCase();
        if (!key) return;
        const seq = String(codepointKey).split('-').map(hex => parseInt(hex, 16));
        if (seq.some(n => Number.isNaN(n))) return;
        const char = String.fromCodePoint(...seq);
        if (!map.has(key)) map.set(key, char);
    };

    // Invert a map of codepoint -> shortcode (string)
    const invertSingle = (obj) => {
        for (const [cp, name] of Object.entries(obj)) add(name, cp);
    };
    // Invert a map of codepoint -> [shortcodes]
    const invertMultiple = (obj) => {
        for (const [cp, names] of Object.entries(obj)) {
            if (Array.isArray(names)) names.forEach(n => add(n, cp));
            else add(names, cp);
        }
    };

    invertMultiple(cldrShortcodes);
    invertMultiple(githubShortcodes);
    invertMultiple(emojibaseShortcodes);
    invertMultiple(joypixelsShortcodes);
    invertMultiple(iamcalShortcodes);

    // Add a few crossword-friendly aliases often seen online
    const EXTRA = {
        diamonds: '2666',
        hearts: '2764',
        spades: '2660',
        clubs: '2663',
    };
    for (const [name, cp] of Object.entries(EXTRA)) add(name, cp);

    return map;
}

const SHORTCODE_MAP = buildShortcodeMap();

function emojifyShortcodes(str) {
    if (!str || typeof str !== 'string') return str;
    // Replace :shortcode: with unicode using our map; leave unknowns intact
    const replaced = str.replace(/:([a-z0-9_+-]+):/gi, (m, p1) => {
        const key = String(p1).toLowerCase();
        const hit = SHORTCODE_MAP.get(key);
        return hit ? hit : m;
    });
    // Fallback to node-emoji for any remaining legacy names
    try {
        return emoji.emojify(replaced);
    } catch (_) {
        return replaced;
    }
}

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
// Deep emojify helper using robust shortcode replacement
function emojifyDeep(v) {
    if (typeof v === 'string') return emojifyShortcodes(v);
    if (Array.isArray(v)) return v.map(emojifyDeep);
    if (v && typeof v === 'object') {
        const out = {};
        for (const [k, val] of Object.entries(v)) out[k] = emojifyDeep(val);
        return out;
    }
    return v;
}

// Attempt to repair common mojibake (UTF-8 interpreted as latin1) in strings
function fixMojibakeString(str) {
    if (typeof str !== 'string' || str.length === 0) return str;
    // Heuristic: only attempt if we see telltale bytes rendered as chars
    if (!(/[ÂÃ]|A~\(|A\^\(|A`\(|A¨\(|A¸\(/.test(str))) return str;
    try {
        const repaired = Buffer.from(str, 'latin1').toString('utf8');
        // Avoid introducing replacement characters
        if (repaired && !repaired.includes('\uFFFD')) return repaired;
    } catch { }
    return str;
}

function fixMojibakeDeep(v) {
    if (typeof v === 'string') return fixMojibakeString(v);
    if (Array.isArray(v)) return v.map(fixMojibakeDeep);
    if (v && typeof v === 'object') {
        const out = {};
        for (const [k, val] of Object.entries(v)) out[k] = fixMojibakeDeep(val);
        return out;
    }
    return v;
}

// Process emoji shortcodes anywhere in the puzzle object, after fixing mojibake
function processEmojiInPuzzle(puzzle) {
    if (!puzzle || typeof puzzle !== 'object') return puzzle;
    const repaired = fixMojibakeDeep(puzzle);
    return emojifyDeep(repaired);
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
    const tryDecode = (raw) => {
        // Many modern .puz files actually store UTF-8 in the string table.
        // Try UTF-8 first (with fatal to catch true latin1), then fall back to latin1.
        try {
            return new TextDecoder('utf-8', { fatal: true }).decode(raw);
        } catch {
            return dec.decode(raw);
        }
    };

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
        const s = tryDecode(bytes.subarray(off, end));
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
            try { ws.terminate(); } catch { }
            continue;
        }
        ws.isAlive = false;
        try { ws.ping(); } catch { try { ws.terminate(); } catch { } }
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

// Create uploads directory (for UP source)
const UPLOADS_DIR = path.join(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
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
CREATE TABLE IF NOT EXISTS cell_status (
  room_id TEXT NOT NULL,
  r INTEGER NOT NULL,
  c INTEGER NOT NULL,
  locked INTEGER DEFAULT 0,
  incorrect INTEGER DEFAULT 0,
  PRIMARY KEY(room_id, r, c)
);
CREATE TABLE IF NOT EXISTS rebus (
  room_id TEXT NOT NULL,
  r INTEGER NOT NULL,
  c INTEGER NOT NULL,
  text TEXT NOT NULL,
  updated_seq INTEGER NOT NULL,
  owner_user_id TEXT,
  PRIMARY KEY(room_id, r, c)
);
CREATE TABLE IF NOT EXISTS cell_letter_owners (
  room_id TEXT NOT NULL,
  r INTEGER NOT NULL,
  c INTEGER NOT NULL,
  letter TEXT NOT NULL,
  owner_user_id TEXT NOT NULL,
  PRIMARY KEY(room_id, r, c, letter)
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
CREATE TABLE IF NOT EXISTS cheat_actions (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  epoch TEXT NOT NULL,
  source TEXT,
  date TEXT,
  user_id TEXT,
  type TEXT NOT NULL,
  target_json TEXT,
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
  participants_ids TEXT,     -- JSON array of user IDs
  has_cheated INTEGER DEFAULT 0,
  rejections INTEGER DEFAULT 0,
  owner_counts_json TEXT,
  total_cells INTEGER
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
  source TEXT NOT NULL,
  date TEXT NOT NULL,        -- YYYY-MM-DD
  cells_json TEXT NOT NULL,  -- JSON array of cell states
  timer_seconds INTEGER DEFAULT 0,
  owners_json TEXT,          -- JSON map "r,c" -> user_id
  last_updated INTEGER NOT NULL,
  last_change_at INTEGER,    -- timestamp of most recent cell change/reset
  rebuses_json TEXT,         -- JSON map "r,c" -> rebus text
  UNIQUE(user_id, source, date)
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
            } else if (table === 'user_puzzle_states' && column === 'last_change_at') {
                db.prepare(`ALTER TABLE user_puzzle_states ADD COLUMN last_change_at INTEGER`).run();
            } else if (table === 'solves' && column === 'owner_counts_json') {
                db.prepare(`ALTER TABLE solves ADD COLUMN owner_counts_json TEXT`).run();
            } else if (table === 'solves' && column === 'total_cells') {
                db.prepare(`ALTER TABLE solves ADD COLUMN total_cells INTEGER`).run();
            } else if (table === 'solves' && column === 'has_cheated') {
                db.prepare(`ALTER TABLE solves ADD COLUMN has_cheated INTEGER DEFAULT 0`).run();
            } else if (table === 'solves' && column === 'rejections') {
                db.prepare(`ALTER TABLE solves ADD COLUMN rejections INTEGER DEFAULT 0`).run();
            } else if (table === 'users' && column === 'color') {
                db.prepare(`ALTER TABLE users ADD COLUMN color TEXT`).run();
            }
        }
    } catch (e) {
        logger.warn('migrate', `skipped ${table}.${column}:`, e.message);
    }
}
ensureColumn('cells', 'owner_user_id');
ensureColumn('cells', 'ink_type');
ensureColumn('rebus', 'owner_user_id');
// rebus table is created above if missing (no column migrations required)
ensureColumn('user_puzzle_states', 'owners_json');
ensureColumn('user_puzzle_states', 'source');
ensureColumn('user_puzzle_states', 'date');
ensureColumn('user_puzzle_states', 'last_change_at');
ensureColumn('user_puzzle_states', 'rebuses_json');
ensureColumn('solves', 'owner_counts_json');
ensureColumn('solves', 'total_cells');
ensureColumn('solves', 'has_cheated');
ensureColumn('solves', 'rejections');
ensureColumn('users', 'color');

// in-memory presence only
const rooms = new Map(); // roomId -> Set<Client>
function roomSet(id) { if (!rooms.has(id)) rooms.set(id, new Set()); return rooms.get(id); }

function presenceList(roomId) {
    return Array.from(roomSet(roomId)).map(c => ({
        id: c.user?.id || c.id,
        name: c.user?.name || 'Player',
        color: c.user?.color || (getUserColorSync(c.user?.id || c.id) || '#0d9488'),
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
            color: u.color || (getUserColorSync(u.id) || '#0d9488'),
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

// Try a set of default sources for a given date, returning first success
async function loadDefaultPuzzleForDate(date) {
    const candidates = [
        { src: 'latm', name: 'LA Times Mini' },
        { src: 'lat', name: 'LA Times' },
        { src: 'uni', name: 'Universal' },
        { src: 'usa', name: 'USA Today' },
    ];

    for (const cand of candidates) {
        try {
            logger.info('room-creation', `Attempting default puzzle: ${cand.name} (${cand.src}) ${date}`);
            let data = getCachedPuzzle(cand.src, date);
            if (!data) data = await downloadPuzzleWithXwordDl(cand.src, date);
            const puzzle = parsePuz(data);
            const processed = processEmojiInPuzzle(puzzle);
            logger.info('room-creation', `Loaded default puzzle: ${cand.name} — ${processed.title}`);
            return { source: cand.src, processed };
        } catch (e) {
            logger.warn('room-creation', `Failed to load ${cand.name}: ${e?.message || e}`);
        }
    }
    return null;
}

async function createRoomIfMissing(roomId) {
    const now = Date.now();
    let row = getRoomRow(roomId);
    if (!row) {
        const epoch = randomUUID();
        const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD format
        const loaded = await loadDefaultPuzzleForDate(today);

        if (loaded) {
            db.prepare(`INSERT INTO rooms(id, epoch, seq, puzzle_json, updated_at, source, publish_date, title, author, copyright, notes)
                VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`)
                .run(
                    roomId,
                    epoch,
                    JSON.stringify(loaded.processed),
                    now,
                    loaded.source,
                    today,
                    loaded.processed.title || '',
                    loaded.processed.author || '',
                    loaded.processed.copyright || '',
                    loaded.processed.notes || ''
                );
        } else {
            // Last-resort demo grid if all downloads failed
            logger.warn('room-creation', `All default puzzle downloads failed; using demo grid`);
            const rows = 9, cols = 10;
            const emptyGrid = Array.from({ length: rows * cols }, (_, i) => ({
                r: Math.floor(i / cols),
                c: i % cols,
                block: false,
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
    } else {
        // Auto-upgrade preexisting demo rooms to a real daily puzzle for today
        try {
            const isDemo = !row.source || row.source === 'demo';
            const hasEmptyMeta = !row.publish_date && !row.title && !row.author;
            if (isDemo || hasEmptyMeta) {
                const today = new Date().toISOString().split('T')[0];
                const upgrade = await loadDefaultPuzzleForDate(today);
                if (upgrade) {
                    const nextEpoch = randomUUID();
                    db.prepare(`UPDATE rooms SET epoch = ?, seq = 0, puzzle_json = ?, updated_at = ?, source = ?, publish_date = ?, title = ?, author = ?, copyright = ?, notes = ? WHERE id = ?`)
                        .run(
                            nextEpoch,
                            JSON.stringify(upgrade.processed),
                            Date.now(),
                            upgrade.source,
                            today,
                            upgrade.processed.title || '',
                            upgrade.processed.author || '',
                            upgrade.processed.copyright || '',
                            upgrade.processed.notes || '',
                            roomId
                        );
                    row = getRoomRow(roomId);
                    logger.info('room-creation', `Upgraded demo room ${roomId} to ${upgrade.source} ${today}`);
                }
            }
        } catch (e) {
            logger.warn('room-creation', `Demo upgrade check failed for ${roomId}: ${e?.message || e}`);
        }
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
    const owners = {};
    // Primary: owners from cells
    const cellRows = db.prepare(`SELECT r, c, owner_user_id FROM cells WHERE room_id = ?`).all(roomId);
    for (const row of cellRows) if (row.owner_user_id) owners[`${row.r},${row.c}`] = row.owner_user_id;
    // Secondary: owners from rebus if cell owner not present
    try {
        const rebusRows = db.prepare(`SELECT r, c, owner_user_id FROM rebus WHERE room_id = ?`).all(roomId);
        for (const row of rebusRows) {
            const k = `${row.r},${row.c}`;
            if (!owners[k] && row.owner_user_id) owners[k] = row.owner_user_id;
        }
    } catch { }
    return owners;
}

function cellInksForRoom(roomId) {
    const rows = db.prepare(`SELECT r, c, ink_type FROM cells WHERE room_id = ?`).all(roomId);
    const inks = {};
    for (const row of rows) if (row.ink_type) inks[`${row.r},${row.c}`] = row.ink_type;
    return inks;
}

function rebusForRoom(roomId) {
    try {
        const rows = db.prepare(`SELECT r, c, text FROM rebus WHERE room_id = ?`).all(roomId);
        const out = {};
        for (const row of rows) {
            const t = (row.text || '').toString();
            if (t && t.trim()) out[`${row.r},${row.c}`] = t;
        }
        return out;
    } catch {
        return {};
    }
}

function cellFlagsForRoom(roomId) {
    try {
        const rows = db.prepare(`SELECT r, c, locked, incorrect FROM cell_status WHERE room_id = ?`).all(roomId);
        const out = {};
        for (const row of rows) {
            const locked = Number(row.locked || 0) ? true : false;
            const incorrect = Number(row.incorrect || 0) ? true : false;
            if (locked || incorrect) out[`${row.r},${row.c}`] = { locked, incorrect };
        }
        return out;
    } catch {
        return {};
    }
}

function setCellFlags(roomId, r, c, flags) {
    const current = db.prepare(`SELECT locked, incorrect FROM cell_status WHERE room_id = ? AND r = ? AND c = ?`).get(roomId, r, c);
    const locked = typeof flags.locked === 'boolean' ? (flags.locked ? 1 : 0) : (current?.locked || 0);
    const incorrect = typeof flags.incorrect === 'boolean' ? (flags.incorrect ? 1 : 0) : (current?.incorrect || 0);
    db.prepare(`
      INSERT INTO cell_status(room_id, r, c, locked, incorrect)
      VALUES(?,?,?,?,?)
      ON CONFLICT(room_id, r, c) DO UPDATE SET
        locked = excluded.locked,
        incorrect = excluded.incorrect
    `).run(roomId, r, c, locked, incorrect);
}

// Determine the timestamp of the most recent actual board mutation for this room's
// current puzzle epoch (either a cell change or an explicit reset).
function lastChangeAtForRoom(roomId) {
    try {
        // Find the most recent epoch boundary (load/reset) and look for changes after it
        const load = db.prepare(`
            SELECT seq FROM ops
            WHERE room_id = ? AND type IN ('load_puzzle','reset_puzzle')
            ORDER BY seq DESC LIMIT 1
        `).get(roomId);
        const startSeq = load?.seq || 0;
        const last = db.prepare(`
            SELECT at FROM ops
            WHERE room_id = ? AND seq >= ? AND type IN ('set_cell','set_rebus','reset_puzzle')
            ORDER BY seq DESC LIMIT 1
        `).get(roomId, startSeq);
        return last?.at || null;
    } catch {
        return null;
    }
}

function chatsForRoom(roomId, limit = 200) {
    const chats = db.prepare(`SELECT chat_id as id, user_id as "from", text, at
                     FROM chats WHERE room_id = ?
                     ORDER BY at ASC LIMIT ?`).all(roomId, limit);

    // Reconstruct name field by looking up display names from users table
    return chats.map(chat => {
        let name = 'Player'; // default fallback
        let color = null;
        if (chat.from) {
            const user = db.prepare('SELECT display_name, color FROM users WHERE user_id = ?').get(chat.from);
            if (user) {
                name = user.display_name;
                color = user.color || null;
            }
        }
        return {
            ...chat,
            name,
            color
        };
    });
}

// Generate unique puzzle identifier from puzzle metadata
// function getPuzzleId(puzzle) {
//     const title = puzzle.title || 'untitled';
//     const author = puzzle.author || 'unknown';
//     const copyright = puzzle.copyright || '';
//     // Create a stable hash-like identifier
//     return `${title}|${author}|${copyright}`.toLowerCase().replace(/[^a-z0-9|]/g, '_');
// }

// Save current user's puzzle state
// changeAt is the timestamp of the most recent real cell change or reset for this snapshot
function saveUserPuzzleState(userId, source, date, cells, owners, timerSeconds = undefined, changeAt = undefined, rebuses = undefined) {
    if (!userId || !source || !date) return;

    // Normalize inputs
    const incomingCells = cells && typeof cells === 'object' ? cells : {};
    const incomingOwners = owners && typeof owners === 'object' ? owners : {};
    const incomingRebuses = rebuses && typeof rebuses === 'object' ? rebuses : {};
    const incomingChangeAt = (typeof changeAt === 'number' && isFinite(changeAt)) ? Number(changeAt) : null;

    // Load any existing saved state for this user×puzzle
    const existing = db.prepare(`
        SELECT cells_json, owners_json, timer_seconds, last_change_at, rebuses_json FROM user_puzzle_states
        WHERE user_id = ? AND source = ? AND date = ?
    `).get(userId, source, date);

    let mergedCells = {};
    let mergedOwners = {};
    let finalTimerSeconds;
    let prevChangeAt = 0;
    let nextChangeAt = incomingChangeAt || 0;
    let mergedRebuses = {};

    if (existing) {
        try {
            const prevCells = JSON.parse(existing.cells_json || '{}') || {};
            const prevOwners = existing.owners_json ? (JSON.parse(existing.owners_json) || {}) : {};
            const prevRebuses = existing.rebuses_json ? (JSON.parse(existing.rebuses_json) || {}) : {};
            prevChangeAt = Number(existing.last_change_at || 0);

            // Decide precedence: if incoming snapshot reflects a more recent actual change/reset,
            // prefer incoming on conflicts (or wholesale overwrite).
            const preferIncoming = incomingChangeAt != null && incomingChangeAt > prevChangeAt;

            if (preferIncoming) {
                // Overwrite with the newer snapshot
                mergedCells = { ...incomingCells };
                mergedOwners = { ...incomingOwners };
                mergedRebuses = { ...incomingRebuses };
                nextChangeAt = incomingChangeAt;
            } else {
                // Conservative merge: never lose filled cells; prefer existing when both non-empty
                const keys = new Set([...Object.keys(prevCells), ...Object.keys(incomingCells)]);
                for (const k of keys) {
                    const a = (incomingCells[k] || '').trim();
                    const b = (prevCells[k] || '').trim();
                    if (b) {
                        mergedCells[k] = b;
                        mergedOwners[k] = prevOwners[k] || null;
                    } else if (a) {
                        mergedCells[k] = a;
                        mergedOwners[k] = incomingOwners[k] || prevOwners[k] || null;
                    } // else leave empty
                }
                // Merge rebuses similarly (treat non-empty as filled)
                const rkeys = new Set([...Object.keys(prevRebuses), ...Object.keys(incomingRebuses)]);
                for (const k of rkeys) {
                    const a = (incomingRebuses[k] || '').trim();
                    const b = (prevRebuses[k] || '').trim();
                    if (b) mergedRebuses[k] = b;
                    else if (a) mergedRebuses[k] = a;
                }
                // Keep previous change timestamp if we didn't take incoming precedence
                nextChangeAt = prevChangeAt;
            }

            // Timer: only update if we were provided a numeric value; keep max
            if (typeof timerSeconds === 'number' && isFinite(timerSeconds)) {
                finalTimerSeconds = Math.max(Number(existing.timer_seconds || 0), Number(timerSeconds));
            } else {
                finalTimerSeconds = Number(existing.timer_seconds || 0);
            }
        } catch (e) {
            // If parsing fails, fall back to incoming snapshot
            mergedCells = { ...incomingCells };
            mergedOwners = { ...incomingOwners };
            mergedRebuses = { ...incomingRebuses };
            finalTimerSeconds = typeof timerSeconds === 'number' && isFinite(timerSeconds) ? Number(timerSeconds) : 0;
            nextChangeAt = incomingChangeAt || Date.now();
        }
    } else {
        // First save for this user×puzzle
        mergedCells = { ...incomingCells };
        mergedOwners = { ...incomingOwners };
        mergedRebuses = { ...incomingRebuses };
        finalTimerSeconds = typeof timerSeconds === 'number' && isFinite(timerSeconds) ? Number(timerSeconds) : 0;
        nextChangeAt = incomingChangeAt || 0;
    }

    const stateId = randomUUID();
    const cellsJson = JSON.stringify(mergedCells);
    const ownersJson = JSON.stringify(mergedOwners);
    const rebusesJson = JSON.stringify(mergedRebuses);
    const now = Date.now();

    // Upsert with merged snapshot and safe timer handling
    try {
        db.prepare(`
            INSERT INTO user_puzzle_states(id, user_id, source, date, cells_json, owners_json, timer_seconds, last_updated, last_change_at, rebuses_json)
            VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, source, date) DO UPDATE SET
                cells_json = excluded.cells_json,
                owners_json = excluded.owners_json,
                timer_seconds = excluded.timer_seconds,
                last_updated = excluded.last_updated,
                last_change_at = excluded.last_change_at,
                rebuses_json = excluded.rebuses_json
        `).run(stateId, userId, source, date, cellsJson, ownersJson, finalTimerSeconds, now, nextChangeAt, rebusesJson);
    } catch (e) {
        // Backward-compat: older DBs without rebuses_json column
        db.prepare(`
            INSERT INTO user_puzzle_states(id, user_id, source, date, cells_json, owners_json, timer_seconds, last_updated, last_change_at)
            VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, source, date) DO UPDATE SET
                cells_json = excluded.cells_json,
                owners_json = excluded.owners_json,
                timer_seconds = excluded.timer_seconds,
                last_updated = excluded.last_updated,
                last_change_at = excluded.last_change_at
        `).run(stateId, userId, source, date, cellsJson, ownersJson, finalTimerSeconds, now, nextChangeAt);
    }
}

// --- Helpers for user×puzzle timer persistence & sync ------------------------
// function getPuzzleIdForRoom(roomId) {
//     const row = getRoomRow(roomId);
//     if (!row) return null;
//     try {
//         const puzzle = JSON.parse(row.puzzle_json);
//         return getPuzzleId(puzzle);
//     } catch {
//         return null;
//     }
// }

function persistTimerForUser(roomId, userId, seconds) {
    if (!userId) return;
    const roomRow = getRoomRow(roomId);
    if (!roomRow || !roomRow.source || !roomRow.publish_date) return;
    const cells = lettersForRoom(roomId); // snapshot current letters
    const owners = ownersForRoom(roomId);
    const rebuses = rebusForRoom(roomId);
    const changeAt = lastChangeAtForRoom(roomId);
    saveUserPuzzleState(
        userId,
        roomRow.source,
        roomRow.publish_date,
        cells,
        owners,
        Math.max(0, Number(seconds) | 0),
        changeAt,
        rebuses
    );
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
    // const puzzleId = getPuzzleIdForRoom(roomId);

    // logger.debug('timer', `syncTimerToMaxAmongPresent: roomId=${roomId}, puzzleId=${puzzleId}`);

    // if (!puzzleId) {
    //     logger.debug('timer', `No puzzleId found for room ${roomId}, returning current timer`);
    //     return roomTimer;
    // }

    let maxSeconds = roomTimer.elapsedSeconds || 0;
    // Preserve current running state unless explicitly overridden
    const anyRunning = keepRunning ? true : !!roomTimer.isRunning; // running state is room-level

    logger.debug('timer', `Initial maxSeconds: ${maxSeconds}, anyRunning: ${anyRunning}`);

    // Get room info to check for solved puzzles
    const roomRow = getRoomRow(roomId);
    const source = roomRow?.source;
    const publishDate = roomRow?.publish_date;

    // If the board has no letters, keep timer at 0 and do not hydrate from user state/solves
    try {
        const letters = lettersForRoom(roomId);
        const hasAnyLetter = Object.values(letters || {}).some(v => v && String(v).trim() !== '');
        if (!hasAnyLetter) {
            updateRoomTimer(roomId, 0, false, null);
            if (shouldBroadcast) {
                broadcast(roomId, { type: 'timer_sync', action: 'pause', seconds: 0, isRunning: false, from: 'server' });
            }
            return { elapsedSeconds: 0, isRunning: false };
        }
    } catch { }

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
        const st = loadUserPuzzleState(uid, source, publishDate);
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
function loadUserPuzzleState(userId, source, date) {
    if (!userId || !source || !date) return null;

    let state = null;
    try {
        // Prefer newer schema including rebuses_json
        state = db.prepare(`
            SELECT cells_json, timer_seconds, owners_json, rebuses_json FROM user_puzzle_states
            WHERE user_id = ? AND source = ? AND date = ?
        `).get(userId, source, date);
    } catch (e) {
        // Backward-compat: older DBs without rebuses_json
        try {
            state = db.prepare(`
                SELECT cells_json, timer_seconds, owners_json FROM user_puzzle_states
                WHERE user_id = ? AND source = ? AND date = ?
            `).get(userId, source, date);
            if (state) state.rebuses_json = null;
        } catch { state = null; }
    }

    if (!state) return null;

    try {
        const parsed = JSON.parse(state.cells_json);
        const owners = state.owners_json ? JSON.parse(state.owners_json) : {};
        const rebuses = state.rebuses_json ? JSON.parse(state.rebuses_json) : {};
        return {
            cells: (parsed && typeof parsed === 'object') ? parsed : {},
            owners: (owners && typeof owners === 'object') ? owners : {},
            rebuses: (rebuses && typeof rebuses === 'object') ? rebuses : {},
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

// Save user color (persist most recent custom color)
async function saveUserColor(userId, color) {
    if (!userId || !color) return;
    const trimmed = String(color).trim();
    // Only accept hex colors like #RRGGBB
    if (!/^#([0-9a-fA-F]{6})$/.test(trimmed)) return;
    db.prepare(`
        INSERT INTO users(user_id, color, last_updated)
        VALUES(?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
            color = excluded.color,
            last_updated = excluded.last_updated
    `).run(userId, trimmed, Date.now());
}

// Load last known user color
async function loadUserColor(userId) {
    if (!userId) return null;
    const row = db.prepare(`SELECT color FROM users WHERE user_id = ?`).get(userId);
    return row?.color || null;
}

// Synchronous color lookup for presence fallback
function getUserColorSync(userId) {
    try {
        const row = db.prepare(`SELECT color FROM users WHERE user_id = ?`).get(userId);
        return row?.color || null;
    } catch { return null; }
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

// Heuristic: verify a buffer looks like an Across Lite .puz file
function looksLikePuz(bufLike) {
    try {
        const buf = bufLike instanceof ArrayBuffer ? Buffer.from(bufLike) : Buffer.from(bufLike);
        if (buf.length < 0x0E) return false;
        const sig = buf.subarray(0x02, 0x0E).toString('latin1').replace(/\x00.*/s, '');
        return sig === 'ACROSS&DOWN';
    } catch {
        return false;
    }
}

// Shared function to download puzzle using xword-dl
function downloadPuzzleWithXwordDl(source, date) {
    return new Promise((resolve, reject) => {
        logger.info('download', `Downloading puzzle: ${source} ${date}`);

        // Create an isolated temp directory to avoid littering CWD with .puz files
        let tmpDir = null;
        try {
            // mkdtemp requires a suffix with a trailing Xs pattern; emulate with randomUUID
            const prefix = path.join(CACHE_DIR, 'dl-');
            // ensure CACHE_DIR exists (should already be created at boot)
            if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
            tmpDir = fs.mkdtempSync(prefix);
        } catch (e) {
            logger.warn('download', `Failed to create temp dir under CACHE_DIR, falling back to CACHE_DIR: ${e?.message || e}`);
            tmpDir = CACHE_DIR;
        }

        const child = spawn('xword-dl', [source, '--date', date], {
            stdio: ['pipe', 'pipe', 'pipe'],
            cwd: tmpDir,
            env: {
                ...process.env,
                PATH: `${process.env.PATH || ''}:/home/tc/.local/bin:/usr/local/bin:/usr/bin`
            }
        });

        let errorData = '';
        const chunks = [];

        child.stdout.on('data', (data) => {
            chunks.push(data);
        });

        child.stderr.on('data', (data) => {
            errorData += data.toString();
        });

        const cleanupTmp = () => {
            if (!tmpDir || tmpDir === CACHE_DIR) return;
            try {
                // Remove any .puz artifacts inside tmpDir, then remove the directory
                for (const f of fs.readdirSync(tmpDir)) {
                    try { fs.unlinkSync(path.join(tmpDir, f)); } catch { }
                }
                fs.rmdirSync(tmpDir);
            } catch { }
        };

        child.on('close', async (code) => {
            if (code === 0) {
                try {
                    // Prefer stdout only if it looks like a real .puz binary
                    const stdoutBuf = chunks.length ? Buffer.concat(chunks) : null;
                    if (stdoutBuf && stdoutBuf.length > 0 && looksLikePuz(stdoutBuf)) {
                        cachePuzzle(source, date, stdoutBuf);
                        cleanupTmp();
                        return resolve(stdoutBuf);
                    }

                    // Otherwise, find a .puz file emitted to tmpDir and verify header
                    const files = fs.readdirSync(tmpDir).filter(f => f.toLowerCase().endsWith('.puz'));

                    // Rank candidates: prefer matching YYYYMMDD, then YYYY-MM-DD, then most recent mtime
                    const targetCompact = String(date).replace(/-/g, '');
                    const targetDashed = String(date);
                    const ranked = files
                        .map(name => ({
                            name,
                            score: (name.includes(targetCompact) ? 2 : 0) + (name.includes(targetDashed) ? 1 : 0),
                            path: path.join(tmpDir, name)
                        }))
                        .sort((a, b) => b.score - a.score || (fs.statSync(b.path).mtimeMs - fs.statSync(a.path).mtimeMs));

                    for (const cand of ranked) {
                        try {
                            const fileBuf = fs.readFileSync(cand.path);
                            if (looksLikePuz(fileBuf)) {
                                cachePuzzle(source, date, fileBuf);
                                cleanupTmp();
                                return resolve(fileBuf);
                            }
                        } catch { }
                    }

                    // Nothing valid found
                    const stdoutPreview = stdoutBuf ? stdoutBuf.toString('utf8').slice(0, 200) : '';
                    cleanupTmp();
                    return reject(new Error(`Puzzle data not found or invalid. stdout preview: ${stdoutPreview}`));
                } catch (fileError) {
                    cleanupTmp();
                    return reject(new Error(`Failed to read puzzle data: ${fileError.message}`));
                }
            }
            cleanupTmp();
            return reject(new Error(`Failed to download puzzle: ${errorData || `exit ${code}`}`));
        });

        child.on('error', (err) => {
            cleanupTmp();
            if (err && err.code === 'ENOENT') {
                return reject(new Error(`xword-dl not found in PATH. Install it (e.g., \`pipx install xword-dl\` or \`pip3 install xword-dl\`) and ensure the service user can execute it.`));
            }
            return reject(new Error(`xword-dl process error: ${err.message}`));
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
    const rawPuzzle = JSON.parse(roomRow.puzzle_json);
    const puzzle = processEmojiInPuzzle(rawPuzzle);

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
        rebusEntries: rebusForRoom(roomId),
        cellOwners: ownersForRoom(roomId),
        cellInks: cellInksForRoom(roomId),
        cellFlags: cellFlagsForRoom(roomId),
        chats: chatsForRoom(roomId),
        timerSeconds: timer.elapsedSeconds,
        timerIsRunning: timer.isRunning,
        source: safeSource,
        publishDate: safeDate,
        // Ensure any metadata columns with lingering shortcodes get emojified too
        copyright: emojifyShortcodes(roomRow.copyright || ''),
        author: emojifyShortcodes(roomRow.author || ''),
        title: emojifyShortcodes(roomRow.title || ''),
        notes: emojifyShortcodes(roomRow.notes || '')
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
            const trimmed = String(val || '').trim();
            let resolvedOwner = null;
            let inkType = null;
            if (trimmed) {
                const valU = String(trimmed).toUpperCase();
                // First, consult per-letter owner cache for this room/cell/letter
                const cached = db.prepare(`
                    SELECT owner_user_id FROM cell_letter_owners
                    WHERE room_id = ? AND r = ? AND c = ? AND letter = ?
                `).get(roomId, Number(r), Number(c), valU);

                if (cached && cached.owner_user_id) {
                    resolvedOwner = cached.owner_user_id;
                } else {
                    // Fall back to scanning ops history within current epoch
                    const load = db.prepare(`
                        SELECT seq FROM ops 
                        WHERE room_id = ? AND type IN ('load_puzzle','reset_puzzle') 
                        ORDER BY seq DESC LIMIT 1
                    `).get(roomId);
                    const startSeq = load?.seq || 0;
                    const earliest = db.prepare(`
                        SELECT user_id FROM ops
                        WHERE room_id = ?
                          AND type = 'set_cell'
                          AND seq >= ?
                          AND TRIM(json_extract(payload_json,'$.val')) != ''
                          AND CAST(json_extract(payload_json,'$.r') AS INTEGER) = ?
                          AND CAST(json_extract(payload_json,'$.c') AS INTEGER) = ?
                          AND UPPER(json_extract(payload_json,'$.val')) = ?
                        ORDER BY seq ASC
                        LIMIT 1
                    `).get(roomId, startSeq, Number(r), Number(c), valU);
                    resolvedOwner = earliest?.user_id || userId;

                    // Seed cache for future lookups; do not overwrite existing
                    try {
                        db.prepare(`
                            INSERT OR IGNORE INTO cell_letter_owners(room_id, r, c, letter, owner_user_id)
                            VALUES(?,?,?,?,?)
                        `).run(roomId, Number(r), Number(c), valU, resolvedOwner);
                    } catch (e) {
                        logger.warn('commitOp', 'Failed to seed cell_letter_owners:', e?.message || e);
                    }
                }
                inkType = (ink || 'normal');
            }
            const result = db.prepare(`
        INSERT INTO cells(room_id, r, c, val, updated_seq, owner_user_id, ink_type) VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(room_id, r, c) DO UPDATE SET val=excluded.val, updated_seq=excluded.updated_seq, owner_user_id=excluded.owner_user_id, ink_type=excluded.ink_type
      `).run(roomId, r, c, trimmed, nextSeq, resolvedOwner, inkType);
            logger.debug('commitOp', `Database insert result:`, result);
        } else if (type === 'set_rebus') {
            const { r, c, text } = payload;
            const t = String(text || '').toUpperCase().trim();
            logger.debug('commitOp', `Saving rebus: room=${roomId} r=${r} c=${c} text='${t}' seq=${nextSeq}`);
            if (t) {
                db.prepare(`
                    INSERT INTO rebus(room_id, r, c, text, updated_seq, owner_user_id)
                    VALUES(?,?,?,?,?,?)
                    ON CONFLICT(room_id, r, c) DO UPDATE SET text=excluded.text, updated_seq=excluded.updated_seq, owner_user_id=excluded.owner_user_id
                `).run(roomId, Number(r), Number(c), t, nextSeq, userId || null);
            } else {
                db.prepare(`DELETE FROM rebus WHERE room_id = ? AND r = ? AND c = ?`).run(roomId, Number(r), Number(c));
            }
        } else if (type === 'load_puzzle') {
            const { puzzle, source, publishDate } = payload;

            // Save current user's puzzle state before loading new puzzle
            if (userId) {
                const currentRoom = getRoomRow(roomId);
                if (currentRoom && currentRoom.puzzle_json) {
                    try {
                        const currentCells = lettersForRoom(roomId);
                        const currentOwners = ownersForRoom(roomId);
                        const currentRebuses = rebusForRoom(roomId);

                        // Persist the *actual* current timer on the puzzle we are leaving
                        const roomTimerSeconds = getRoomTimer(roomId).elapsedSeconds || 0;

                        // Use current room's source and publish_date for saving state
                        const currentSource = currentRoom.source;
                        const currentPublishDate = currentRoom.publish_date;

                        // Only save timer if it's meaningful (> 0), otherwise don't overwrite existing timer
                        if (currentSource && currentPublishDate) {
                            const changeAt = lastChangeAtForRoom(roomId);
                            saveUserPuzzleState(
                                userId,
                                currentSource,
                                currentPublishDate,
                                currentCells,
                                currentOwners,
                                roomTimerSeconds > 0 ? roomTimerSeconds : undefined,
                                changeAt,
                                currentRebuses
                            );
                        }
                    } catch (e) {
                        logger.error('commitOp', 'Error saving current puzzle state:', e);
                    }
                }
            }

            // Process emoji shortcodes in puzzle data
            const processedPuzzle = processEmojiInPuzzle(puzzle);

            // Generate puzzle ID from processed puzzle (with emojis converted)
            // This ensures consistent puzzle IDs for saved state matching
            // const processedPuzzleId = getPuzzleId(processedPuzzle);

            // new epoch, clear letters, write puzzle with metadata
            const epoch = randomUUID();
            db.prepare(`DELETE FROM cells WHERE room_id = ?`).run(roomId);
            try { db.prepare(`DELETE FROM cell_status WHERE room_id = ?`).run(roomId); } catch { }
            try { db.prepare(`DELETE FROM rebus WHERE room_id = ?`).run(roomId); } catch { }
            // Also clear per-letter owner cache for this room
            try { db.prepare(`DELETE FROM cell_letter_owners WHERE room_id = ?`).run(roomId); } catch { }
            db.prepare(`UPDATE rooms SET epoch = ?, seq = ?, puzzle_json = ?, updated_at = ?, source = ?, publish_date = ?, title = ?, author = ?, copyright = ?, notes = ? WHERE id = ?`)
                .run(epoch, nextSeq, JSON.stringify(processedPuzzle), Date.now(), source || null, publishDate || null, processedPuzzle.title || '', processedPuzzle.author || '', processedPuzzle.copyright || '', processedPuzzle.notes || '', roomId);

            // Try to restore user's saved state for this puzzle
            if (userId && source && publishDate) {
                const savedState = loadUserPuzzleState(userId, source, publishDate);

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
                if (savedState && savedState.rebuses && typeof savedState.rebuses === 'object') {
                    const entries = Object.entries(savedState.rebuses);
                    for (const [key, text] of entries) {
                        const t = (text || '').toString().trim();
                        if (t) {
                            const [r, c] = key.split(',').map(Number);
                            const ownerId = savedState.owners && savedState.owners[key] ? savedState.owners[key] : null;
                            db.prepare(`
                                INSERT INTO rebus(room_id, r, c, text, updated_seq, owner_user_id)
                                VALUES(?,?,?,?,?,?)
                                ON CONFLICT(room_id, r, c) DO UPDATE SET text=excluded.text, updated_seq=excluded.updated_seq, owner_user_id=COALESCE(owner_user_id, excluded.owner_user_id)
                            `).run(roomId, r, c, t.toUpperCase(), nextSeq, ownerId);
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
            try { db.prepare(`DELETE FROM cell_status WHERE room_id = ?`).run(roomId); } catch { }
            try { db.prepare(`DELETE FROM rebus WHERE room_id = ?`).run(roomId); } catch { }
            // Also clear per-letter owner cache for this room
            try { db.prepare(`DELETE FROM cell_letter_owners WHERE room_id = ?`).run(roomId); } catch { }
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

// server.mjs — HTTP router refactor (drop-in)

// ---------- tiny helpers ----------
const toURL = (req) => new URL(req.url, 'http://local'); // base ignored
const send = (res, status, headers, body) => {
    res.writeHead(status, headers);
    res.end(body);
};
const sendJSON = (res, status, obj) =>
    send(res, status, { 'Content-Type': 'application/json' }, JSON.stringify(obj));
const sendText = (res, status, text) =>
    send(res, status, { 'Content-Type': 'text/plain' }, text);
const sendBytes = (res, bufLike) => {
    const buf = bufLike instanceof ArrayBuffer ? Buffer.from(bufLike) : bufLike;
    send(res, 200, { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length }, buf);
};
const readBinary = (req) => new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
});
const readBody = (req) =>
    new Promise((resolve, reject) => {
        let b = '';
        req.on('data', (c) => (b += c));
        req.on('end', () => resolve(b));
        req.on('error', reject);
    });
const readJSON = async (req) => {
    const raw = await readBody(req);
    try { return JSON.parse(raw); } catch { return null; }
};

const applyCORS = (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return true; }
    return false;
};

const getClientIP = (req) => {
    // Prefer proxy headers if present (nginx sets these)
    // x-forwarded-for can be a comma-separated list: client, proxy1, proxy2
    const xffRaw = req.headers?.['x-forwarded-for'];
    if (xffRaw) {
        const first = Array.isArray(xffRaw) ? xffRaw[0] : String(xffRaw).split(',')[0].trim();
        if (first) {
            let ip = first;
            if (ip.startsWith('::ffff:')) ip = ip.slice(7);
            if (!ip || ip === '::1') ip = '127.0.0.1';
            return ip;
        }
    }

    const xReal = req.headers?.['x-real-ip'];
    if (xReal) {
        let ip = Array.isArray(xReal) ? xReal[0] : String(xReal).trim();
        if (ip.startsWith('::ffff:')) ip = ip.slice(7);
        if (!ip || ip === '::1') ip = '127.0.0.1';
        return ip;
    }

    // Fallback to connection-derived addresses
    let ip = req.connection?.remoteAddress || req.socket?.remoteAddress || req.connection?.socket?.remoteAddress || null;
    if (ip && ip.startsWith('::ffff:')) ip = ip.slice(7);
    if (!ip || ip === '127.0.0.1' || ip === '::1') ip = '127.0.0.1';
    return ip;
};

// ---------- route handlers ----------
// POST /api/download-puzzle
async function postDownloadPuzzle(req, res, query) {
    const body = await readJSON(req);
    if (!body) return sendJSON(res, 400, { error: 'Invalid request body' });
    const { source, date } = body;

    const src = String(source || '').toLowerCase();
    // Special handling for Uploads (UP) source: read from ./uploads instead of xword-dl
    if (src === 'up' || src === 'upload' || src === 'uploads') {
        try {
            // First, serve from cache if present
            const cached = getCachedPuzzle('up', date);
            if (cached) {
                logger.info('cache', `Serving cached uploaded puzzle: up ${date}`);
                return sendBytes(res, cached);
            }

            const fileBuf = findUploadedPuzzleByDate(date);
            if (!fileBuf) {
                return sendJSON(res, 404, { error: `No uploaded puzzle found for date ${date}` });
            }
            // Cache for future
            cachePuzzle('up', date, fileBuf);
            try { db.prepare(`INSERT INTO fetches(id, source, date, at) VALUES(?,?,?,?)`).run(randomUUID(), 'up', String(date), Date.now()); } catch { }
            return sendBytes(res, fileBuf);
        } catch (e) {
            return sendJSON(res, 500, { error: String(e?.message || e) });
        }
    }

    const cached = getCachedPuzzle(source, date);
    if (cached) {
        logger.info('cache', `Serving cached puzzle: ${source} ${date}`);
        return sendBytes(res, cached);
    }

    try {
        const data = await downloadPuzzleWithXwordDl(source, date);
        return sendBytes(res, data);
    } catch (downloadError) {
        // best-effort marker for calendar dots
        try {
            db.prepare(`INSERT INTO fetches(id, source, date, at) VALUES(?,?,?,?)`)
                .run(randomUUID(), String(source), String(date), Date.now());
        } catch { }
        return sendJSON(res, 500, { error: downloadError.message });
    }
}

// Helper: normalize YYYY,MM,DD to YYYY-MM-DD
function normalizeDate(parts) {
    const [y, m, d] = parts.map((s) => String(s).padStart(2, '0'));
    return `${y}-${m}-${d}`;
}

// Extract a date from filename if possible (YYYY-MM-DD, YYYYMMDD, YYYY_MM_DD)
function extractDateFromFilename(name) {
    if (!name) return null;
    const base = String(name);
    const m = base.match(/(20\d{2})[-_ ]?(\d{2})[-_ ]?(\d{2})/);
    if (!m) return null;
    const y = m[1], mo = m[2], d = m[3];
    try { return normalizeDate([y, mo, d]); } catch { return null; }
}

// Find uploaded .puz buffer by date by scanning ./uploads
function findUploadedPuzzleByDate(date) {
    if (!date) return null;
    const normDate = String(date);
    if (!fs.existsSync(UPLOADS_DIR)) return null;
    const files = fs.readdirSync(UPLOADS_DIR).filter(f => f.toLowerCase().endsWith('.puz'));
    // First pass: filename contains date
    for (const f of files) {
        const d = extractDateFromFilename(f);
        if (d === normDate) {
            const p = path.join(UPLOADS_DIR, f);
            try { return fs.readFileSync(p); } catch { /* ignore */ }
        }
    }
    // Second pass: fallback to mtime day
    for (const f of files) {
        const p = path.join(UPLOADS_DIR, f);
        try {
            const st = fs.statSync(p);
            const dt = new Date(st.mtime);
            const d = dt.toISOString().slice(0, 10);
            if (d === normDate) return fs.readFileSync(p);
        } catch { /* ignore */ }
    }
    return null;
}

// POST /api/upload-puzzle — body is raw .puz bytes; ?date=&filename=
async function postUploadPuzzle(req, res, query) {
    try {
        const raw = await readBinary(req);
        if (!raw || raw.length === 0) return sendJSON(res, 400, { error: 'Empty upload body' });
        const dateQ = (query.get('date') || '').trim();
        const filenameQ = (query.get('filename') || '').trim();

        // Resolve date: prefer explicit query param; else try filename; else today
        const today = new Date().toISOString().slice(0, 10);
        const inferred = extractDateFromFilename(filenameQ);
        const date = (dateQ && /\d{4}-\d{2}-\d{2}/.test(dateQ)) ? dateQ : (inferred || today);

        // Save as YYYY-MM-DD.puz (overwrite if exists)
        const target = path.join(UPLOADS_DIR, `${date}.puz`);
        fs.writeFileSync(target, raw);
        logger.info('upload', `Saved uploaded puzzle to ${target}`);

        // Cache the puzzle to DB
        cachePuzzle('up', date, raw);
        try { db.prepare(`INSERT INTO fetches(id, source, date, at) VALUES(?,?,?,?)`).run(randomUUID(), 'up', String(date), Date.now()); } catch { }
        return sendJSON(res, 200, { success: true, source: 'up', date });
    } catch (e) {
        return sendJSON(res, 500, { error: String(e?.message || e) });
    }
}

// GET /api/room-for-ip
async function getRoomForIP(req, res) {
    try {
        const ip = getClientIP(req);
        const room = roomNameForIP(ip);
        return sendJSON(res, 200, { room, ip });
    } catch (e) {
        return sendJSON(res, 500, { error: String(e?.message || e) });
    }
}

// GET /api/solves
async function getSolves(req, res, query) {
    try {
        const { user_id, source, month } = Object.fromEntries(query);
        const where = [];
        const params = [];
        if (user_id) { where.push(`json_extract(participants_ids, '$') LIKE '%' || ? || '%'`); params.push(String(user_id)); }
        if (source) { where.push(`source = ?`); params.push(String(source)); }
        if (month) { where.push(`substr(date,1,7) = ?`); params.push(String(month)); }

        const sql = `
      SELECT solve_id as id, room_id, epoch, source, date, seconds, at, participants_ids
      FROM solves
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY at DESC
      LIMIT 1000`;
        const rows = db.prepare(sql).all(...params);

        const processed = await Promise.all(rows.map(async (row) => {
            let participants = null;
            if (row.participants_ids) {
                try {
                    const ids = JSON.parse(row.participants_ids);
                    participants = await Promise.all(ids.map(async (id) => ({
                        id,
                        name: (await loadUserDisplayName(id)) || 'Unknown User',
                        color: (await loadUserColor(id)) || null
                    })));
                } catch (e) {
                    console.warn(`Failed to parse participants_ids for solve ${row.id}:`, e);
                }
            }
            const first = participants?.[0];
            return { ...row, user_id: first?.id || null, name: first?.name || 'Unknown User', participants };
        }));

        return sendJSON(res, 200, { solves: processed });
    } catch (e) {
        return sendJSON(res, 500, { error: String(e?.message || e) });
    }
}

// GET /api/puzzle-progress
async function getPuzzleProgress(req, res, query) {
    try {
        const { source, month, current_user_id } = Object.fromEntries(query);

        if (!source || !month) {
            logger.error('puzzle-progress', `source: ${source}, month: ${month}, current_user_id: ${current_user_id}`);
            return sendJSON(res, 400, { error: 'source and month are required' });
        }
        logger.info('puzzle-progress', `source: ${source}, month: ${month}, current_user_id: ${current_user_id}`);

        // Get all puzzle dates for the month
        const puzzleDates = [];
        const year = parseInt(month.substring(0, 4));
        const monthNum = parseInt(month.substring(5, 7));
        const daysInMonth = new Date(year, monthNum, 0).getDate();

        for (let day = 1; day <= daysInMonth; day++) {
            const date = `${month}-${String(day).padStart(2, '0')}`;
            puzzleDates.push(date);
        }

        const progressData = {};

        for (const date of puzzleDates) {
            progressData[date] = {
                currentUserSolved: false,
                currentUserProgress: null,
                currentUserTime: null,
                currentUserCollaborated: false,
                otherUsersSolved: false,
                otherUsersPartial: false,
                solvesCount: 0
            };

            // Check solves table for this puzzle
            const solveRows = db.prepare(`
                SELECT seconds, participants_ids 
                FROM solves 
                WHERE source = ? AND date = ?
            `).all(source, date);

            // Count unique solves for the day/source
            progressData[date].solvesCount = (solveRows || []).length;

            let currentUserInSolve = false;
            let otherUsersInSolve = false;
            let solveTime = null;
            let collaborators = 0;

            for (const solve of solveRows) {
                try {
                    const participants = JSON.parse(solve.participants_ids || '[]');
                    const hasCurrentUser = current_user_id && participants.includes(current_user_id);
                    const hasOtherUsers = participants.some(p => p !== current_user_id);

                    if (hasCurrentUser) {
                        currentUserInSolve = true;
                        solveTime = solve.seconds;
                        collaborators = participants.length;
                    }
                    if (hasOtherUsers) {
                        otherUsersInSolve = true;
                    }
                } catch (e) {
                    console.warn(`Failed to parse participants for solve ${solve.solve_id}:`, e);
                }
            }

            if (currentUserInSolve) {
                progressData[date].currentUserSolved = true;
                progressData[date].currentUserTime = solveTime;
                progressData[date].currentUserCollaborated = collaborators > 1;
            } else if (otherUsersInSolve) {
                progressData[date].otherUsersSolved = true;
            }

            // Check for partial progress using simple source/date lookup
            if (current_user_id) {
                // Check user_puzzle_states for current user's progress using source/date
                const userState = loadUserPuzzleState(current_user_id, source, date);
                let cells = {};
                let owners = {};

                if (userState && userState.cells) {
                    cells = userState.cells;
                    if (userState.owners) {
                        owners = userState.owners;
                    }
                    if (userState.rebuses) {
                        for (const [k, v] of Object.entries(userState.rebuses)) {
                            if (!cells[k] || !String(cells[k]).trim()) cells[k] = v;
                        }
                    }
                }

                // Also check current room state for this puzzle
                const currentRooms = db.prepare(`
                    SELECT id, puzzle_json 
                    FROM rooms 
                    WHERE source = ? AND publish_date = ?
                `).all(source, date);

                for (const room of currentRooms) {
                    try {
                        // Get current room letters and owners
                        const roomLetters = lettersForRoom(room.id);
                        const roomOwners = ownersForRoom(room.id);
                        const roomRebuses = rebusForRoom(room.id);

                        // Merge room data with saved state
                        Object.assign(cells, roomLetters);
                        Object.assign(cells, roomRebuses);
                        Object.assign(owners, roomOwners);
                    } catch (e) {
                        // Ignore parsing errors
                    }
                }

                // Get puzzle metadata to calculate progress
                let totalCells = 225; // Default 15x15 grid
                const roomRows = db.prepare(`
                    SELECT puzzle_json 
                    FROM rooms 
                    WHERE source = ? AND publish_date = ?
                    LIMIT 1
                `).all(source, date);

                if (roomRows.length > 0) {
                    try {
                        const puzzle = JSON.parse(roomRows[0].puzzle_json);
                        totalCells = puzzle.grid.filter(cell => !cell.block).length;
                    } catch (e) {
                        // Use default if parsing fails
                    }
                }

                const filledCells = Object.keys(cells).filter(key => cells[key] && cells[key].trim() !== '').length;

                if (filledCells > 0) {
                    const percentage = Math.floor((filledCells / totalCells) * 100);
                    // Only set progress if user hasn't solved, otherwise keep solve data
                    if (!currentUserInSolve) {
                        progressData[date].currentUserProgress = percentage;
                    }

                    // Check if others have contributed
                    const hasOtherOwners = Object.values(owners).some(owner => owner !== current_user_id);
                    if (!currentUserInSolve) {
                        progressData[date].currentUserCollaborated = hasOtherOwners;
                    }
                }

                // Check if other users have partial progress using source/date
                let otherUserStates = [];
                try {
                    // Prefer newer schema with rebuses_json
                    otherUserStates = db.prepare(`
                        SELECT cells_json, owners_json, rebuses_json 
                        FROM user_puzzle_states 
                        WHERE source = ? AND date = ? AND user_id != ?
                    `).all(source, date, current_user_id || '');
                } catch (e) {
                    // Backward-compat: schema without rebuses_json
                    try {
                        otherUserStates = db.prepare(`
                            SELECT cells_json, owners_json 
                            FROM user_puzzle_states 
                            WHERE source = ? AND date = ? AND user_id != ?
                        `).all(source, date, current_user_id || '');
                        for (const s of otherUserStates) s.rebuses_json = null;
                    } catch { otherUserStates = []; }
                }

                for (const state of otherUserStates) {
                    try {
                        const cells = JSON.parse(state.cells_json || '{}') || {};
                        const rebuses = state.rebuses_json ? (JSON.parse(state.rebuses_json) || {}) : {};
                        // Merge rebuses into cells proxy for counting
                        for (const [k, v] of Object.entries(rebuses)) {
                            if (!cells[k] || !String(cells[k]).trim()) cells[k] = v;
                        }
                        const filledCells = Object.keys(cells).filter(key => cells[key] && String(cells[key]).trim() !== '').length;
                        if (filledCells > 0) {
                            progressData[date].otherUsersPartial = true;
                            break;
                        }
                    } catch (e) {
                        console.warn('Failed to parse user state cells for others:', e);
                    }
                }
            }
        }

        return sendJSON(res, 200, { progress: progressData });
    } catch (e) {
        console.error('Error in getPuzzleProgress:', e);
        return sendJSON(res, 500, { error: String(e?.message || e) });
    }
}

// GET /api/puzzle-day-details
// Returns unique solves for a given source+date with per-participant contributions
async function getPuzzleDayDetails(req, res, query) {
    try {
        const { source, date } = Object.fromEntries(query);
        if (!source || !date) {
            return sendJSON(res, 400, { error: 'source and date are required' });
        }

        // Determine total non-block cells to compute percentages
        let totalCells = 225; // sensible default for 15x15

        try {
            // Prefer a room puzzle_json if available
            const roomRow = db.prepare(`
                SELECT puzzle_json FROM rooms
                WHERE source = ? AND publish_date = ?
                ORDER BY updated_at DESC
                LIMIT 1
            `).get(source, date);
            if (roomRow && roomRow.puzzle_json) {
                const puzzle = JSON.parse(roomRow.puzzle_json);
                if (puzzle && puzzle.grid && Array.isArray(puzzle.grid)) {
                    totalCells = puzzle.grid.filter(c => !c.block).length || totalCells;
                }
            } else {
                // Fallback to cached .puz if present
                const buf = getCachedPuzzle(source, date);
                if (buf) {
                    try {
                        const parsed = parsePuz(buf);
                        if (parsed && parsed.grid && Array.isArray(parsed.grid)) {
                            totalCells = parsed.grid.filter(c => !c.block).length || totalCells;
                        }
                    } catch { /* ignore parse errors */ }
                }
            }
        } catch { /* ignore */ }

        // Helper to load display name
        const nameFor = (uid) => {
            try {
                const row = db.prepare(`SELECT display_name FROM users WHERE user_id = ?`).get(uid);
                return row?.display_name || 'Player';
            } catch { return 'Player'; }
        };

        // Fetch solves for this source/date
        const solveRows = db.prepare(`
            SELECT solve_id, room_id, epoch, seconds, at, participants_ids, owner_counts_json, total_cells
            FROM solves
            WHERE source = ? AND date = ?
            ORDER BY at ASC
        `).all(source, date);

        const solves = [];

        for (const s of solveRows) {
            let participants = [];
            try { participants = JSON.parse(s.participants_ids || '[]') || []; } catch { participants = []; }
            const participantsSet = new Set(participants);

            // Find the load_puzzle op for this room/source/date that occurred at/before solve time
            const loads = db.prepare(`
                SELECT seq, at, payload_json FROM ops
                WHERE room_id = ? AND type = 'load_puzzle'
                ORDER BY seq ASC
            `).all(s.room_id);

            let startSeq = null; let endSeq = null;
            for (let i = 0; i < loads.length; i++) {
                const p = loads[i];
                let ok = false;
                try {
                    const pl = JSON.parse(p.payload_json || '{}');
                    ok = (pl?.publishDate === date && pl?.source === source);
                } catch { ok = false; }
                if (ok && p.at <= s.at) {
                    startSeq = p.seq;
                    endSeq = null;
                    for (let j = i + 1; j < loads.length; j++) { endSeq = loads[j].seq; break; }
                }
            }
            // Fallback: pick the latest load before or at solve time, regardless of payload metadata
            if (startSeq == null) {
                const prev = loads.filter(l => l.at <= s.at).slice(-1)[0];
                if (prev) {
                    startSeq = prev.seq;
                    const idx = loads.findIndex(l => l.seq === startSeq);
                    endSeq = (idx >= 0 && idx + 1 < loads.length) ? loads[idx + 1].seq : null;
                }
            }
            if (startSeq == null) {
                // If still unknown, attribute using whatever ops exist up to solve time
                startSeq = 0;
            }

            // Walk set_cell ops within [startSeq, endSeq) and up to solve time.
            let setOpsStmt;
            if (endSeq) {
                setOpsStmt = db.prepare(`
                    SELECT seq, payload_json, user_id, at FROM ops
                    WHERE room_id = ? AND type = 'set_cell' AND seq > ? AND seq < ? AND at <= ?
                    ORDER BY seq ASC
                `);
            } else {
                setOpsStmt = db.prepare(`
                    SELECT seq, payload_json, user_id, at FROM ops
                    WHERE room_id = ? AND type = 'set_cell' AND seq > ? AND at <= ?
                    ORDER BY seq ASC
                `);
            }
            const setOps = endSeq ? setOpsStmt.all(s.room_id, startSeq, endSeq, s.at) : setOpsStmt.all(s.room_id, startSeq, s.at);

            const firstByLetter = new Map(); // key -> Map(letter -> user)
            const finalVal = new Map(); // key -> letter

            // Seed with initial state from user_puzzle_states for the solve's participants only,
            // choosing the most recent snapshot per cell across those users.
            try {
                const states = db.prepare(`
                    SELECT user_id, cells_json, owners_json, last_updated
                    FROM user_puzzle_states
                    WHERE source = ? AND date = ?
                `).all(source, date);
                // Track latest updated letter per cell
                const latestAt = new Map(); // key -> ts
                for (const st of states) {
                    if (!participantsSet.has(st.user_id)) continue;
                    let cells = {}; let owners = {};
                    try { cells = JSON.parse(st.cells_json || '{}') || {}; } catch { }
                    try { owners = JSON.parse(st.owners_json || '{}') || {}; } catch { }
                    for (const [key, val] of Object.entries(cells)) {
                        const letter = (val || '').toString().trim().toUpperCase();
                        if (!letter) continue;
                        const prevTs = latestAt.get(key) || -Infinity;
                        const ts = Number(st.last_updated || 0);
                        if (ts >= prevTs) {
                            finalVal.set(key, letter);
                            latestAt.set(key, ts);
                        }
                        const owner = owners[key] || null;
                        if (owner && participantsSet.has(owner)) {
                            if (!firstByLetter.has(key)) firstByLetter.set(key, new Map());
                            const m = firstByLetter.get(key);
                            if (!m.has(letter)) m.set(letter, owner);
                        }
                    }
                }
            } catch { }

            for (const op of setOps) {
                let payload = null; try { payload = JSON.parse(op.payload_json || '{}'); } catch { payload = null; }
                if (!payload) continue;
                const rr = Number(payload.r), cc = Number(payload.c);
                const raw = (payload.val ?? '').toString();
                const t = raw.trim();
                const key = `${rr},${cc}`;
                if (!t) { finalVal.set(key, ''); continue; }
                const letter = t.toUpperCase();
                if (!firstByLetter.has(key)) firstByLetter.set(key, new Map());
                const map = firstByLetter.get(key);
                if (!map.has(letter)) map.set(letter, op.user_id);
                finalVal.set(key, letter);
            }

            const counts = new Map(); // user id -> filled count
            for (const [key, letter] of finalVal) {
                if (!letter) continue;
                const owner = firstByLetter.get(key)?.get(letter) || null;
                if (!owner || !participantsSet.has(owner)) continue;
                counts.set(owner, (counts.get(owner) || 0) + 1);
            }

            // Prefer stored snapshot if available
            let countsMap = counts;
            let cellsTotal = totalCells;
            if (s.owner_counts_json) {
                try {
                    const stored = JSON.parse(s.owner_counts_json || '{}') || {};
                    countsMap = new Map(Object.entries(stored).map(([k, v]) => [k, Number(v) || 0]));
                } catch { }
            }
            if (s.total_cells && Number(s.total_cells) > 0) cellsTotal = Number(s.total_cells);

            // If single participant and counts underflow, attribute remainder to them
            if (participants.length === 1 && cellsTotal > 0) {
                const sum = Array.from(countsMap.values()).reduce((a, b) => a + b, 0);
                if (sum < cellsTotal) {
                    countsMap.set(participants[0], cellsTotal);
                }
            }

            // Filter participants by non-zero contribution to avoid phantom names
            const contributors = participants.filter(id => (countsMap.get(id) || 0) > 0);
            const colorFor = (uid) => {
                try {
                    const row = db.prepare(`SELECT color FROM users WHERE user_id = ?`).get(uid);
                    return row?.color || null;
                } catch { return null; }
            };
            const participantList = contributors.map(id => ({ id, name: nameFor(id), color: colorFor(id) }));

            const contributions = contributors.map(id => {
                const filled = countsMap.get(id) || 0;
                const pct = cellsTotal > 0 ? Math.round((filled / cellsTotal) * 100) : 0;
                return { user_id: id, display_name: nameFor(id), color: colorFor(id), filled, percent: Math.min(100, pct) };
            }).sort((a, b) => b.filled - a.filled);

            // Load hint/cheat actions for this solve epoch
            const cheatRows = db.prepare(`
                SELECT type, COUNT(1) as n
                FROM cheat_actions
                WHERE room_id = ? AND epoch = ?
                GROUP BY type
            `).all(s.room_id, s.epoch);
            const cheatCounts = {};
            let rejections = 0; // legacy; no longer used
            for (const row of cheatRows) {
                const t = String(row.type || '').toLowerCase();
                const n = Number(row.n || 0) | 0;
                if (t === 'rejection') {
                    // Treat legacy 'rejection' as a count_mistakes usage
                    cheatCounts['count_mistakes'] = (cheatCounts['count_mistakes'] || 0) + n;
                } else {
                    cheatCounts[t] = n;
                }
            }

            const entry = { seconds: s.seconds, at: s.at, participants: participantList, contributions, cheatCounts };
            solves.push(entry);
        }

        return sendJSON(res, 200, { totalCells, solves });
    } catch (e) {
        logger.error('puzzle-day-details', 'Error building day details:', e);
        return sendJSON(res, 500, { error: String(e?.message || e) });
    }
}

// GET /api/fetches
async function getFetches(req, res, query) {
    try {
        const { source, month } = Object.fromEntries(query);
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
        return sendJSON(res, 200, { fetches: rows });
    } catch (e) {
        return sendJSON(res, 500, { error: String(e?.message || e) });
    }
}

// GET /api/started
async function getStarted(req, res, query) {
    try {
        const { user_id, source, month } = Object.fromEntries(query);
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
        return sendJSON(res, 200, { started: rows });
    } catch (e) {
        return sendJSON(res, 500, { error: String(e?.message || e) });
    }
}

// POST /api/started
async function postStarted(req, res) {
    try {
        const body = await readJSON(req);
        if (!body) return sendJSON(res, 400, { error: 'Invalid JSON' });
        const { user_id, source, date } = body;
        if (!user_id || !source || !date) return sendJSON(res, 400, { error: 'Missing required fields' });

        db.prepare(`INSERT OR IGNORE INTO started(id, user_id, source, date, at) VALUES(?,?,?,?,?)`)
            .run(randomUUID(), String(user_id), String(source), String(date), Date.now());

        return sendJSON(res, 200, { success: true });
    } catch (e) {
        return sendJSON(res, 500, { error: String(e?.message || e) });
    }
}

// GET /api/user
async function getUser(req, res, query) {
    try {
        const { user_id } = Object.fromEntries(query);
        if (!user_id) return sendJSON(res, 400, { error: 'Missing user_id parameter' });
        const uid = String(user_id);
        const displayName = await loadUserDisplayName(uid);
        const color = await loadUserColor(uid);
        return sendJSON(res, 200, { user_id: uid, display_name: displayName, color });
    } catch (e) {
        return sendJSON(res, 500, { error: String(e?.message || e) });
    }
}

// POST /api/user
async function postUser(req, res) {
    try {
        const body = await readJSON(req);
        if (!body) return sendJSON(res, 400, { error: 'Invalid JSON' });
        const { user_id, display_name, color } = body;
        if (!user_id) return sendJSON(res, 400, { error: 'Missing required fields' });
        const uid = String(user_id);
        if (display_name) await saveUserDisplayName(uid, String(display_name));
        if (color) await saveUserColor(uid, String(color));
        const latest = {
            user_id: uid,
            display_name: await loadUserDisplayName(uid),
            color: await loadUserColor(uid)
        };
        return sendJSON(res, 200, { success: true, user: latest });
    } catch (e) {
        return sendJSON(res, 500, { error: String(e?.message || e) });
    }
}

// ---------- tiny router ----------
const ROUTES = new Map([
    ['POST /api/download-puzzle', postDownloadPuzzle],
    ['POST /api/upload-puzzle', postUploadPuzzle],
    ['GET  /api/room-for-ip', getRoomForIP],
    ['GET  /api/solves', getSolves],
    ['GET  /api/puzzle-progress', getPuzzleProgress],
    ['GET  /api/puzzle-day-details', getPuzzleDayDetails],
    ['GET  /api/fetches', getFetches],
    ['GET  /api/started', getStarted],
    ['POST /api/started', postStarted],
    ['GET  /api/user', getUser],
    ['POST /api/user', postUser],
]);

server.on('request', async (req, res) => {
    if (applyCORS(req, res)) return;

    const { pathname, searchParams } = toURL(req);
    // Normalize to the exact keys we registered: pad method to 4 chars ("GET ", "POST")
    const key = `${req.method.padEnd(4, ' ')} ${pathname}`;
    const handler = ROUTES.get(key);

    if (!handler) return sendText(res, 404, 'Not Found');

    try {
        await handler(req, res, searchParams);
    } catch (e) {
        sendJSON(res, 500, { error: String(e?.message || e) });
    }
});


wss.on('connection', (ws, req) => {
    // Mark each new connection alive and refresh on pong
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    const client = { id: randomUUID(), ws, room: null, user: null };

    // --- tiny helpers (top of file or a nearby util) ---
    const safeParseJSON = (d) => { try { return JSON.parse(d); } catch { return null; } };
    const send = (ws, o) => ws.send(JSON.stringify(o));
    const sendSnapshot = async (ws, room, uid) => send(ws, await snapshot(room, uid));

    const REQUIRES_ROOM = new Set([
        'op:set_cell', 'op:set_rebus', 'op:load_puzzle', 'op:reset_puzzle', 'op:hint', 'state', 'cursor', 'chat', 'clear_chat',
        'solved', 'timer_update', 'timer_sync', 'emoji', 'user_update'
    ]);

    // Shared timer side-effects
    const broadcastTimer = (room, action) => {
        const t = getRoomTimer(room);
        broadcast(room, {
            type: 'timer_sync',
            action,
            seconds: t.elapsedSeconds,
            isRunning: t.isRunning,
            from: 'server'
        });
    };

    // room membership change
    function leaveRoom(oldRoomId, client) {
        roomSet(oldRoomId).delete(client);
        if (roomSet(oldRoomId).size === 0) {
            pauseRoomTimer(oldRoomId);
            rooms.delete(oldRoomId);
        } else {
            pushPresence(oldRoomId);
        }
    }

    function joinRoom(newRoomId, client) {
        client.room = newRoomId;
        roomSet(newRoomId).add(client);
    }

    // --- message handlers ---
    // Each handler signature: async ({ ws, client, logger }, msg)

    async function handleHello(ctx, msg) {
        const { ws, client, logger } = ctx;
        const { room, user } = msg;

        const userId = user?.id || client.id;
        logger.debug('[hello]', `Processing hello for userId: ${userId}`);

        let userName = (await loadUserDisplayName(userId))?.trim();
        if (!userName) {
            userName = randomName();
            await saveUserDisplayName(userId, userName);
            logger.debug('[hello]', `Generated+saved new name: ${userName}`);
        }

        // Resolve color: prefer provided custom color, else last known from DB
        let resolvedColor = null;
        const provided = (user?.color || '').trim();
        if (/^#([0-9a-fA-F]{6})$/.test(provided)) {
            resolvedColor = provided;
            try { await saveUserColor(userId, resolvedColor); } catch { }
        } else {
            try { resolvedColor = await loadUserColor(userId); } catch { resolvedColor = null; }
        }

        client.user = {
            id: userId,
            name: userName.toString().slice(0, 50),
            color: resolvedColor || undefined,
            ts: Date.now(),
        };

        // move rooms if needed
        if (client.room && client.room !== room) leaveRoom(client.room, client);
        joinRoom(room, client);

        // sync timer then snapshot+presence
        try { syncTimerToMaxAmongPresent(room, { broadcast: true }); } catch (e) { logger.error('timer', 'join sync failed:', e); }
        send(ws, await snapshot(room, client.user?.id));
        pushPresence(room);
    }

    async function handleSetCell(ctx, msg) {
        const { ws, client, logger } = ctx;
        const { opId, epoch, r, c, val, ink } = msg;

        const roomRow = getRoomRow(client.room);
        if (!roomRow || roomRow.epoch !== epoch) {
            sendSnapshot(ws, client.room, client.user?.id);
            return;
        }

        const res = commitOp(client.room, 'set_cell', { r, c, val, ink: ink || 'normal' }, client.user?.id, opId);
        if (res.skipped) return;

        // start timer if needed
        const started = startRoomTimer(client.room);
        if (started) broadcastTimer(client.room, 'start');

        // persist timer for all present
        try {
            const t = getRoomTimer(client.room);
            persistTimerForAllPresentUsers(client.room, t.elapsedSeconds);
        } catch (e) { logger.error('timer', 'persist after set_cell failed:', e); }

        // Look up the resolved owner for this cell after commit (first-to-type letter owner)
        let resolvedOwnerUserId = null;
        try {
            const cellRow = db.prepare(`SELECT owner_user_id FROM cells WHERE room_id = ? AND r = ? AND c = ?`).get(client.room, r, c);
            if (cellRow && cellRow.owner_user_id) resolvedOwnerUserId = cellRow.owner_user_id;
        } catch (e) {
            logger.warn('commit', `failed to read resolved owner for (${r},${c}) in room ${client.room}: ${e?.message || e}`);
        }

        // ordered reconciliation: include sender
        const commitMsg = {
            type: 'commit',
            room: client.room,
            seq: res.seq,
            op: { type: 'set_cell', r, c, val, ink: ink || 'normal', userId: client.user?.id, ownerUserId: resolvedOwnerUserId }
        };
        broadcast(client.room, commitMsg, ws);
        send(ws, commitMsg);
    }

    function getRoomPuzzle(roomId) {
        const row = getRoomRow(roomId);
        if (!row || !row.puzzle_json) return null;
        try { return JSON.parse(row.puzzle_json); } catch { return null; }
    }

    function cellsForWordServer(puzzle, r, c, dir) {
        if (!puzzle) return [];
        const rows = puzzle.rows, cols = puzzle.cols, grid = puzzle.grid;
        if (r < 0 || c < 0 || r >= rows || c >= cols) return [];
        const startCell = grid[r * cols + c];
        if (!startCell || startCell.block) return [];
        let startR = r, startC = c;
        if (dir === 'across') {
            while (startC - 1 >= 0 && !grid[r * cols + (startC - 1)].block) startC--;
        } else {
            while (startR - 1 >= 0 && !grid[(startR - 1) * cols + c].block) startR--;
        }
        const out = [];
        if (dir === 'across') {
            for (let cc = startC; cc < cols && !grid[r * cols + cc].block; cc++) out.push({ r, c: cc });
        } else {
            for (let rr = startR; rr < rows && !grid[rr * cols + c].block; rr++) out.push({ r: rr, c });
        }
        return out;
    }

    async function handleHint(ctx, msg) {
        const { ws, client, logger } = ctx;
        const action = String(msg.action || '').toLowerCase();
        const scope = String(msg.scope || '').toLowerCase(); // 'square'|'word'|'puzzle'
        const enabled = msg.enabled === true; // for toggle_show_mistakes

        const roomId = client.room;
        const userId = client.user?.id || client.id;
        const roomRow = getRoomRow(roomId);
        const source = roomRow?.source || null;
        const date = roomRow?.publish_date || null;
        const epoch = roomRow?.epoch || null;

        const now = Date.now();

        // Always log the action first (except for no-op disable show mistakes)
        const logAction = (type, targetObj) => {
            try {
                const id = randomUUID();
                db.prepare(`INSERT INTO cheat_actions(id, room_id, epoch, source, date, user_id, type, target_json, at)
                            VALUES(?,?,?,?,?,?,?,?,?)`)
                    .run(id, roomId, epoch || '', source || '', date || '', userId, String(type), JSON.stringify(targetObj || null), now);
            } catch (e) {
                logger.warn('hint', 'failed to log cheat_action:', e?.message || e);
            }
        };

        if (action === 'toggle_show_mistakes') {
            if (enabled) logAction('toggle_show_mistakes', { enabled: true });
            // nothing else to do; client-only visualization
            return;
        }
        if (action === 'rejection') {
            // Legacy: map to count_mistakes
            logAction('count_mistakes', { via: 'rejection_legacy' });
            return;
        }

        const puzzle = getRoomPuzzle(roomId);
        if (!puzzle) return;

        const targets = [];
        if (scope === 'square') {
            targets.push({ r: Number(msg.r), c: Number(msg.c) });
        } else if (scope === 'word') {
            const r = Number(msg.r), c = Number(msg.c);
            const dir = String(msg.dir) === 'down' ? 'down' : 'across';
            cellsForWordServer(puzzle, r, c, dir).forEach(t => targets.push(t));
        } else if (scope === 'puzzle') {
            for (const cell of puzzle.grid) {
                if (!cell.block) targets.push({ r: cell.r, c: cell.c });
            }
        }

        // Log the action with a concise target descriptor
        logAction(`${action}_${scope}`, scope === 'word' ? { r: msg.r, c: msg.c, dir: msg.dir } : (scope === 'square' ? { r: msg.r, c: msg.c } : { all: true }));

        const letters = lettersForRoom(roomId);
        for (const t of targets) {
            const key = `${t.r},${t.c}`;
            const idx = t.r * puzzle.cols + t.c;
            const cell = puzzle.grid[idx];
            if (!cell || cell.block) continue;
            const expected = (cell.rebus ? String(cell.rebus) : (cell.sol || '')).toUpperCase();
            const cur = (letters[key] || '').toUpperCase().trim();

            if (action === 'check') {
                if (!cur) continue; // nothing to check
                if (expected && cur === expected) {
                    // mark locked true, incorrect false, and set ink to locked via a system commit to update client styling
                    setCellFlags(roomId, t.r, t.c, { locked: true, incorrect: false });
                    const flagsRes = commitOp(roomId, 'set_cell_flags', { r: t.r, c: t.c, locked: true, incorrect: false }, userId, randomUUID());
                    const flagsMsg = { type: 'commit', room: roomId, seq: flagsRes.seq, op: { type: 'set_cell_flags', r: t.r, c: t.c, locked: true, incorrect: false } };
                    broadcast(roomId, flagsMsg);
                    send(ws, flagsMsg);
                    // bump ink to locked without attributing to participants
                    const cellRes = commitOp(roomId, 'set_cell', { r: t.r, c: t.c, val: cur, ink: 'locked' }, userId, randomUUID());
                    let resolvedOwnerUserId = null;
                    try {
                        const cellRow = db.prepare(`SELECT owner_user_id FROM cells WHERE room_id = ? AND r = ? AND c = ?`).get(roomId, t.r, t.c);
                        if (cellRow && cellRow.owner_user_id) resolvedOwnerUserId = cellRow.owner_user_id;
                    } catch { }
                    const cellMsg = { type: 'commit', room: roomId, seq: cellRes.seq, op: { type: 'set_cell', r: t.r, c: t.c, val: cur, ink: 'locked', userId: userId, ownerUserId: resolvedOwnerUserId } };
                    broadcast(roomId, cellMsg);
                    send(ws, cellMsg);
                } else {
                    setCellFlags(roomId, t.r, t.c, { incorrect: true });
                    const flagsRes = commitOp(roomId, 'set_cell_flags', { r: t.r, c: t.c, locked: false, incorrect: true }, userId, randomUUID());
                    const flagsMsg = { type: 'commit', room: roomId, seq: flagsRes.seq, op: { type: 'set_cell_flags', r: t.r, c: t.c, locked: false, incorrect: true } };
                    broadcast(roomId, flagsMsg);
                    send(ws, flagsMsg);
                }
            } else if (action === 'reveal') {
                if (expected) {
                    // write solution letter; do not attribute to real users
                    const cellRes = commitOp(roomId, 'set_cell', { r: t.r, c: t.c, val: expected, ink: 'locked' }, userId, randomUUID());
                    let resolvedOwnerUserId = null;
                    try {
                        const cellRow = db.prepare(`SELECT owner_user_id FROM cells WHERE room_id = ? AND r = ? AND c = ?`).get(roomId, t.r, t.c);
                        if (cellRow && cellRow.owner_user_id) resolvedOwnerUserId = cellRow.owner_user_id;
                    } catch { }
                    const cellMsg = { type: 'commit', room: roomId, seq: cellRes.seq, op: { type: 'set_cell', r: t.r, c: t.c, val: expected, ink: 'locked', userId: userId, ownerUserId: resolvedOwnerUserId } };
                    broadcast(roomId, cellMsg);
                    send(ws, cellMsg);
                    setCellFlags(roomId, t.r, t.c, { locked: true, incorrect: false });
                    const flagsRes = commitOp(roomId, 'set_cell_flags', { r: t.r, c: t.c, locked: true, incorrect: false }, userId, randomUUID());
                    const flagsMsg = { type: 'commit', room: roomId, seq: flagsRes.seq, op: { type: 'set_cell_flags', r: t.r, c: t.c, locked: true, incorrect: false } };
                    broadcast(roomId, flagsMsg);
                    send(ws, flagsMsg);
                }
            }
        }
    }

    async function handleSetRebus(ctx, msg) {
        const { ws, client } = ctx;
        const { opId, epoch, r, c, text } = msg;

        const roomRow = getRoomRow(client.room);
        if (!roomRow || roomRow.epoch !== epoch) {
            sendSnapshot(ws, client.room, client.user?.id);
            return;
        }

        const res = commitOp(client.room, 'set_rebus', { r, c, text }, client.user?.id, opId);
        if (res.skipped) return;

        // Lookup owner for rebus
        let resolvedOwnerUserId = null;
        try {
            const row = db.prepare(`SELECT owner_user_id FROM rebus WHERE room_id = ? AND r = ? AND c = ?`).get(client.room, r, c);
            if (row && row.owner_user_id) resolvedOwnerUserId = row.owner_user_id;
        } catch { }

        const commitMsg = {
            type: 'commit',
            room: client.room,
            seq: res.seq,
            op: { type: 'set_rebus', r, c, text: (text || '').toUpperCase().trim(), ownerUserId: resolvedOwnerUserId }
        };
        broadcast(client.room, commitMsg, ws);
        send(ws, commitMsg);
    }

    async function handleLoadPuzzle(ctx, msg) {
        const { ws, client, logger } = ctx;
        const { opId, puzzle, source, publishDate } = msg;

        const wasRunning = getRoomTimer(client.room).isRunning;
        resetRoomTimer(client.room);

        commitOp(client.room, 'load_puzzle', { puzzle, source, publishDate }, client.user?.id, opId);

        const hasAnyLetter = Object.values(lettersForRoom(client.room) || {}).some(v => v && String(v).trim() !== '');
        if (!hasAnyLetter) {
            updateRoomTimer(client.room, 0, false, null);
            persistTimerForAllPresentUsers(client.room, 0);
        } else {
            try { syncTimerToMaxAmongPresent(client.room, { keepRunning: wasRunning, broadcast: false }); }
            catch (e) { logger.error('timer', 'load sync failed:', e); }
        }

        const snap = await snapshot(client.room, client.user?.id);
        const epochMsg = { type: 'epoch', ...snap };
        broadcast(client.room, epochMsg, ws);
        send(ws, epochMsg);
    }

    async function handleResetPuzzle(ctx, msg) {
        const { ws, client } = ctx;
        const { opId } = msg;
        // Reset room timer to zero and persist reset for all present users
        resetRoomTimer(client.room);
        // Also hard-reset saved timers for present users in user_puzzle_states now
        // (letters will be cleared by the subsequent persist after the reset op commits)
        try {
            const roomRow = getRoomRow(client.room);
            if (roomRow && roomRow.source && roomRow.publish_date) {
                const source = roomRow.source;
                const date = roomRow.publish_date;
                for (const c of roomSet(client.room)) {
                    const uid = c.user?.id || c.id;
                    try {
                        db.prepare(`UPDATE user_puzzle_states SET timer_seconds = 0 WHERE user_id = ? AND source = ? AND date = ?`)
                            .run(uid, source, date);
                    } catch { }
                }
            }
        } catch { }

        // Commit reset to ops and clear cells, then persist blank snapshot with a fresh change timestamp
        commitOp(client.room, 'reset_puzzle', {}, client.user?.id, opId);
        try { persistTimerForAllPresentUsers(client.room, 0); } catch { }
        const snap = await snapshot(client.room, client.user?.id);
        broadcast(client.room, { type: 'epoch', ...snap });
    }

    async function handleState(ctx) {
        const { ws, client } = ctx;
        send(ws, await snapshot(client.room, client.user?.id));
    }

    async function handleCursor(ctx, msg) {
        const { client } = ctx;
        msg.room = client.room;
        broadcast(client.room, msg);
    }

    async function handleChat(ctx, msg) {
        const { client } = ctx;
        const chatId = msg.opId || randomUUID();
        const seen = db.prepare(`SELECT 1 FROM chats WHERE chat_id = ?`).get(chatId);
        if (!seen) {
            if (client.user?.id && client.user?.name) await saveUserDisplayName(client.user.id, client.user.name);
            db.prepare(`INSERT INTO chats(chat_id, room_id, user_id, text, at) VALUES(?,?,?,?,?)`)
                .run(chatId, client.room, client.user?.id || null, String(msg.text || ''), Number(msg.at) || Date.now());
        }
        broadcast(client.room, {
            type: 'chat',
            room: client.room,
            opId: chatId,
            from: client.user?.id || client.id,
            name: client.user?.name || 'Player',
            text: String(msg.text || ''),
            at: Number(msg.at) || Date.now()
        });
    }

    async function handleClearChat(ctx) {
        const { client } = ctx;
        db.prepare(`DELETE FROM chats WHERE room_id = ?`).run(client.room);
        broadcast(client.room, { type: 'clear_chat', room: client.room, from: client.user?.id || client.id, at: Date.now() });
    }

    async function handleSolved(ctx, msg) {
        const { client, logger } = ctx;
        const solveId = msg.solveId || randomUUID();
        const seen = db.prepare(`SELECT 1 FROM solves WHERE solve_id = ?`).get(solveId);
        if (seen) return;

        if (!msg.source || !msg.date) {
            logger.error('solve', 'Cannot log solve: missing puzzle metadata', { solveId, source: msg.source, date: msg.date, roomId: client.room });
            return;
        }
        const source = String(msg.source);
        const date = String(msg.date);
        const roomRow = getRoomRow(client.room);
        const epoch = String(msg.epoch || roomRow?.epoch || '');
        const seconds = Math.max(0, Number(msg.seconds || 0) | 0);

        // participants
        let participantIds = Array.isArray(msg.participants) ? msg.participants.map(p => p.id).filter(Boolean) : [];
        const participantSet = new Set(participantIds);
        const ensureParticipant = (userId) => {
            if (!userId || participantSet.has(userId)) return;
            participantSet.add(userId);
            participantIds.push(userId);
        };

        const currentUserId = client.user?.id || client.id;
        ensureParticipant(currentUserId);
        if (Array.isArray(msg.participants)) {
            for (const p of msg.participants) {
                if (p.id && p.name) await saveUserDisplayName(p.id, p.name);
                ensureParticipant(p.id);
            }
        }

        // Compute contribution counts snapshot at solve-time from current room state
        let ownerCounts = {};
        let totalCells = 0;
        try {
            const puzzle = JSON.parse(roomRow?.puzzle_json || '{}');
            if (puzzle && puzzle.grid && Array.isArray(puzzle.grid)) {
                totalCells = puzzle.grid.filter(c => !c.block).length || 0;
            }
        } catch { }
        try {
            const counted = new Set();
            const rows = db.prepare(`SELECT r, c, val, owner_user_id FROM cells WHERE room_id = ?`).all(client.room);
            for (const row of rows) {
                const k = `${row.r},${row.c}`;
                const val = (row.val || '').toString().trim();
                if (!val) continue;
                const owner = row.owner_user_id;
                counted.add(k);
                if (!owner) continue;
                ensureParticipant(owner);
                ownerCounts[owner] = (ownerCounts[owner] || 0) + 1;
            }
            // Include rebus-only filled cells
            const rrows = db.prepare(`SELECT r, c, text as val, owner_user_id FROM rebus WHERE room_id = ?`).all(client.room);
            for (const row of rrows) {
                const k = `${row.r},${row.c}`;
                if (counted.has(k)) continue; // don't double count cells that also have letters
                const val = (row.val || '').toString().trim();
                if (!val) continue;
                const owner = row.owner_user_id;
                if (!owner) continue;
                ensureParticipant(owner);
                ownerCounts[owner] = (ownerCounts[owner] || 0) + 1;
            }
        } catch (e) { logger.warn('solve', 'count snapshot failed:', e.message); }

        // If single participant and counts don't cover all cells, attribute remainder to them
        if (participantIds.length === 1 && totalCells > 0) {
            const sum = Object.values(ownerCounts).reduce((a, b) => a + (Number(b) || 0), 0);
            if (sum < totalCells) {
                ownerCounts[participantIds[0]] = totalCells;
            }
        }

        // Compute cheat flags for this epoch
        let hasCheated = 0;
        let rejections = 0; // legacy; no longer used
        try {
            const acts = db.prepare(`SELECT type FROM cheat_actions WHERE room_id = ? AND epoch = ?`).all(client.room, epoch);
            for (const a of acts) {
                const t = String(a.type || '').toLowerCase();
                if (t === 'rejection') { hasCheated = 1; /* map to count_mistakes conceptually */ }
                else hasCheated = 1;
            }
        } catch { }

        db.prepare(`INSERT INTO solves(solve_id, room_id, epoch, source, date, seconds, at, participants_ids, owner_counts_json, total_cells, has_cheated, rejections)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
            .run(solveId, client.room, epoch, source, date, seconds, Date.now(), JSON.stringify(participantIds), JSON.stringify(ownerCounts), totalCells || null, hasCheated, 0);

        pauseRoomTimer(client.room);
        const t = getRoomTimer(client.room);
        persistTimerForAllPresentUsers(client.room, t.elapsedSeconds);
        broadcastTimer(client.room, 'pause');
    }

    async function handleTimerUpdate(ctx, msg) {
        const { client } = ctx;
        if (client.room == null || msg.seconds == null) return;

        const timerSeconds = Math.max(0, Number(msg.seconds || 0));
        const isRunning = Boolean(msg.isRunning);
        const current = getRoomTimer(client.room);

        if (timerSeconds > current.elapsedSeconds || (!current.isRunning && isRunning)) {
            if (isRunning) {
                const startTime = Date.now() - timerSeconds * 1000;
                updateRoomTimer(client.room, timerSeconds, true, startTime);
            } else {
                updateRoomTimer(client.room, timerSeconds, false, null);
            }
            const t = getRoomTimer(client.room);
            broadcast(client.room, { type: 'timer_update', seconds: t.elapsedSeconds, isRunning: t.isRunning, from: 'server' });
        }
    }

    async function handleTimerSync(ctx, msg) {
        const { client } = ctx;
        const actions = { start: startRoomTimer, pause: pauseRoomTimer, reset: resetRoomTimer };
        const fn = actions[msg.action];
        if (fn) fn(client.room);
        const t = getRoomTimer(client.room);
        broadcast(client.room, {
            type: 'timer_sync',
            action: msg.action,
            seconds: t.elapsedSeconds,
            isRunning: t.isRunning,
            from: client.user?.id || client.id
        });
        try { persistTimerForAllPresentUsers(client.room, t.elapsedSeconds); } catch { }
    }

    async function handleEmoji(ctx, msg) {
        const { client } = ctx;
        broadcast(client.room, {
            type: 'emoji',
            emoji: msg.emoji, r: msg.r, c: msg.c,
            from: client.user?.id || client.id,
            name: client.user?.name || 'Anonymous',
            timestamp: Date.now()
        });
    }

    async function handlePing(ctx) {
        send(ctx.ws, { type: 'pong' });
    }

    async function handleUserUpdate(ctx, msg) {
        const { client, logger } = ctx;
        client.user = msg.user || client.user;
        if (client.user?.id && client.user?.name && client.user.name.trim() !== client.user.id) {
            await saveUserDisplayName(client.user.id, client.user.name);
            logger.debug('[user_update]', `Saved display name: ${client.user.name} for userId: ${client.user.id}`);
        }
        if (client.user?.id && client.user?.color && /^#([0-9a-fA-F]{6})$/.test(client.user.color)) {
            try { await saveUserColor(client.user.id, client.user.color); } catch { }
        }
        pushPresence(client.room);
        broadcast(client.room, { type: 'user_update', room: client.room, user: client.user });
    }

    // --- registry ---
    const HANDLERS = {
        hello: handleHello,
        'op:set_cell': handleSetCell,
        'op:set_rebus': handleSetRebus,
        'op:load_puzzle': handleLoadPuzzle,
        'op:reset_puzzle': handleResetPuzzle,
        'op:hint': handleHint,
        state: handleState,
        cursor: handleCursor,
        chat: handleChat,
        clear_chat: handleClearChat,
        solved: handleSolved,
        timer_update: handleTimerUpdate,
        timer_sync: handleTimerSync,
        emoji: handleEmoji,
        ping: handlePing,
        user_update: handleUserUpdate,
    };

    // --- the tiny dispatcher (this replaces your long on('message') body) ---
    ws.on('message', async (data) => {
        const msg = safeParseJSON(data);
        if (!msg || !msg.type) return;

        if (REQUIRES_ROOM.has(msg.type) && !client.room) return;

        const handler = HANDLERS[msg.type];
        if (!handler) { logger.warn('ws', 'unknown message type', msg.type); return; }

        const ctx = { ws, client, logger };
        try {
            await handler(ctx, msg);
        } catch (e) {
            logger.error('ws', `handler failed for ${msg.type}:`, e);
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
