import express from "express";
import http from "http";
import { Server } from "socket.io";
import { nanoid } from "nanoid";
import bcrypt from "bcryptjs";

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

const PORT = process.env.PORT || 3000;

// Статика
app.use(express.json());
app.use(express.static("public"));

const rooms = new Map();

function ensureRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      users: new Map(),
      messages: []
    });
  }
  return rooms.get(roomId);
}

// API для создания новой комнаты
app.post("/api/rooms", (_req, res) => {
  const roomId = nanoid(10);
  ensureRoom(roomId);
  res.json({ roomId, joinUrl: `/?room=${roomId}` });
});

io.on("connection", (socket) => {
  socket.on("join", async ({ roomId, username, password }, cb) => {
    try {
      if (!roomId || !username || !password) {
        return cb({ ok: false, error: "Укажите комнату, имя и пароль." });
      }
      if (username.length > 32) {
        return cb({ ok: false, error: "Имя слишком длинное." });
      }

      const room = ensureRoom(roomId);
      const existing = room.users.get(username);

      if (!existing) {
        const passHash = await bcrypt.hash(password, 10);
        room.users.set(username, { passHash, socketId: socket.id });
      } else {
        const ok = await bcrypt.compare(password, existing.passHash);
        if (!ok) return cb({ ok: false, error: "Имя занято: неверный пароль." });
        existing.socketId = socket.id;
      }

      socket.data.roomId = roomId;
      socket.data.username = username;
      socket.join(roomId);

      cb({ ok: true, users: Array.from(room.users.keys()), history: room.messages.slice(-50) });
      io.to(roomId).emit("presence:update", { users: Array.from(room.users.keys()) });
    } catch (e) {
      cb({ ok: false, error: "Ошибка сервера" });
    }
  });

  socket.on("chat:message", ({ text }, cb) => {
    const roomId = socket.data.roomId;
    const username = socket.data.username;
    if (!roomId || !username) return cb && cb({ ok: false });

    if (typeof text !== "string" || text.trim() === "") {
      return cb && cb({ ok: false, error: "Пустое сообщение." });
    }

    const safe = text.slice(0, 2000);
    const msg = { id: nanoid(12), user: username, text: safe, ts: Date.now() };
    const room = ensureRoom(roomId);
    room.messages.push(msg);
    if (room.messages.length > 5000) room.messages.splice(0, room.messages.length - 5000);

    io.to(roomId).emit("chat:message", msg);
    cb && cb({ ok: true });
  });

  socket.on("chat:typing", (isTyping) => {
    const { roomId, username } = socket.data;
    if (!roomId || !username) return;
    socket.to(roomId).emit("chat:typing", { user: username, isTyping: !!isTyping });
  });

  socket.on("disconnect", () => {
    const { roomId, username } = socket.data;
    if (!roomId || !username) return;
    const room = rooms.get(roomId);
    if (!room) return;

    const user = room.users.get(username);
    if (user && user.socketId === socket.id) {
      user.socketId = null;
    }
    io.to(roomId).emit("presence:update", { users: Array.from(room.users.keys()) });
  });
});

server.listen(PORT, () => {
  console.log(`✅ Server running on port ${PORT}`);
});
