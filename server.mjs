// server.mjs — ultra-small WebSocket relay for the crossword app
import { WebSocketServer } from 'ws';
import { randomUUID } from 'crypto';

const PORT = process.env.PORT ? Number(process.env.PORT) : 8787;
const wss = new WebSocketServer({ port: PORT });
console.log(`[ws] listening on ws://localhost:${PORT}`);

const rooms = new Map(); // roomId -> Set<Client>

function roomSet(id) {
    if (!rooms.has(id)) rooms.set(id, new Set());
    return rooms.get(id);
}

function broadcast(room, obj, except) {
    const payload = JSON.stringify(obj);
    for (const c of room) {
        if (c.ws !== except && c.ws.readyState === 1) c.ws.send(payload);
    }
}

function presenceSnapshot(room) {
    // Deduplicate by user.id, keep the latest ts
    const latestById = new Map();
    for (const c of room) {
        const u = c.user || {};
        const prev = latestById.get(u.id);
        if (!prev || (u.ts || 0) > (prev.ts || 0)) latestById.set(u.id, u);
    }
    return { type: 'presence_state', users: [...latestById.values()] };
}

wss.on('connection', (ws, req) => {
    console.log(`[ws] client connected from ${req?.socket?.remoteAddress || 'unknown'}`);
    const client = { id: randomUUID(), ws, room: null, user: null };

    ws.on('message', (data) => {
        let msg;
        try { msg = JSON.parse(data); } catch { return; }
        const { type, room } = msg;

        if (type === 'join') {
            console.log(`[ws] join: room=${msg.room} user=${msg.user?.id || 'unknown'} name=${msg.user?.name || ''}`);
            // place client in room
            if (client.room) {
                const prev = roomSet(client.room);
                prev.delete(client);
                broadcast(prev, presenceSnapshot(prev));
            }
            client.room = msg.room;
            client.user = msg.user;
            const set = roomSet(client.room);
            set.add(client);
            // announce full presence
            broadcast(set, presenceSnapshot(set));
            // also send snapshot to the joiner (so they see everyone)
            ws.send(JSON.stringify(presenceSnapshot(set)));
            return;
        }

        // relay events to others in room
        if (!client.room) return;
        const set = roomSet(client.room);

        switch (type) {
            case 'user_update':
                // update current client's user info and broadcast new presence
                client.user = { ...client.user, ...msg.user };
                broadcast(set, presenceSnapshot(set));
                break;
            case 'state_request':
            case 'state_full':
            case 'cell':
            case 'cursor':
            case 'chat':
            case 'puzzle':
                // forward to everyone except sender
                broadcast(set, msg, ws);
                break;
            default:
                // ignore unknown
                break;
        }
    });

    ws.on('close', () => {
        if (!client.room) return;
        const set = roomSet(client.room);
        set.delete(client);
        broadcast(set, presenceSnapshot(set));
        if (set.size === 0) rooms.delete(client.room);
    });

    // keep-alive (optional)
    ws.on('pong', () => { client.alive = true; });
});

// heartbeat cleanup (optional)
setInterval(() => {
    wss.clients.forEach((ws) => {
        if (ws.alive === false) return ws.terminate();
        ws.alive = false;
        ws.ping();
    });
}, 30000);
