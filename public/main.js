const qs = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);

const socket = io(); // к тому же хосту/порту

const state = {
  roomId: qs.get("room") || "",
  username: null,
  joined: false
};

const roomInput = $("roomInput");
const nameInput = $("nameInput");
const passInput = $("passInput");
const joinBtn = $("joinBtn");
const joinStatus = $("joinStatus");
const usersEl = $("users");
const messagesEl = $("messages");
const typingEl = $("typing");
const messageInput = $("messageInput");
const sendBtn = $("sendBtn");
const inviteLink = $("inviteLink");
const createRoomBtn = $("createRoomBtn");
const copyLinkBtn = $("copyLinkBtn");

function setInviteLink(roomId) {
  const url = new URL(location.href);
  url.searchParams.set("room", roomId);
  inviteLink.value = url.toString();
}

function renderUsers(list) {
  usersEl.innerHTML = "";
  list.forEach((u) => {
    const li = document.createElement("li");
    li.textContent = u;
    usersEl.appendChild(li);
  });
}

function fmtTime(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function addMessage({ user, text, ts, id }) {
  const wrap = document.createElement("div");
  wrap.className = "message" + (user === state.username ? " you" : "");
  wrap.dataset.id = id;

  const meta = document.createElement("div");
  meta.className = "meta";
  meta.textContent = `${user} • ${fmtTime(ts)}`;

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = text;

  wrap.appendChild(meta);
  wrap.appendChild(bubble);
  messagesEl.appendChild(wrap);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function setJoinStatus(msg, ok=false) {
  joinStatus.textContent = msg || "";
  joinStatus.className = "status " + (ok ? "ok" : (msg ? "err" : ""));
}

function toggleChat(enabled) {
  messageInput.disabled = !enabled;
  sendBtn.disabled = !enabled;
}

async function createRoom() {
  try {
    const res = await fetch("/api/rooms", { method: "POST" });
    const data = await res.json();
    state.roomId = data.roomId;
    roomInput.value = state.roomId;
    setInviteLink(state.roomId);
    setJoinStatus("Создана новая комната. Введите имя и пароль и нажмите «Войти».", true);
  } catch (e) {
    setJoinStatus("Не удалось создать комнату.", false);
  }
}

async function join() {
  const roomId = (roomInput.value || state.roomId || "").trim();
  const username = (nameInput.value || "").trim();
  const password = passInput.value;

  if (!roomId) return setJoinStatus("Укажите ID комнаты или создайте новую.");
  if (!username) return setJoinStatus("Введите имя.");
  if (!password) return setJoinStatus("Введите пароль.");

  setJoinStatus("Вход...", true);

  socket.emit("join", { roomId, username, password }, (resp) => {
    if (!resp || !resp.ok) {
      return setJoinStatus(resp?.error || "Не удалось войти.", false);
    }
    state.roomId = roomId;
    state.username = username;
    state.joined = true;

    setInviteLink(roomId);
    renderUsers(resp.users);
    messagesEl.innerHTML = "";
    resp.history.forEach(addMessage);

    toggleChat(true);
    setJoinStatus("Вы в чате. Ссылку можно отправлять друзьям.", true);
  });
}

function sendMessage() {
  const text = messageInput.value;
  if (!text.trim()) return;
  socket.emit("chat:message", { text }, (resp) => {
    if (resp?.ok) {
      messageInput.value = "";
      socket.emit("chat:typing", false);
    }
  });
}

// === Инициализация UI ===
roomInput.value = state.roomId;
setInviteLink(state.roomId || (qs.get("room") || ""));

createRoomBtn.addEventListener("click", createRoom);
copyLinkBtn.addEventListener("click", async () => {
  if (!inviteLink.value) return;
  try { await navigator.clipboard.writeText(inviteLink.value); } catch {}
});

joinBtn.addEventListener("click", join);
passInput.addEventListener("keydown", (e) => { if (e.key === "Enter") join(); });
nameInput.addEventListener("keydown", (e) => { if (e.key === "Enter") join(); });
roomInput.addEventListener("keydown", (e) => { if (e.key === "Enter") join(); });

sendBtn.addEventListener("click", sendMessage);
messageInput.addEventListener("keydown", (e) => {
  socket.emit("chat:typing", true);
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});
messageInput.addEventListener("blur", () => socket.emit("chat:typing", false));

// === Сокет-события ===
socket.on("presence:update", ({ users }) => {
  renderUsers(users);
});
socket.on("chat:message", (msg) => addMessage(msg));
socket.on("chat:typing", ({ user, isTyping }) => {
  if (isTyping && user !== state.username) {
    typingEl.textContent = `${user} печатает...`;
  } else {
    typingEl.textContent = "";
  }
});
