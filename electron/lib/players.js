const server = require("./server");

const NAME = /^[A-Za-z0-9_]{3,16}$/;
const MODES = ["survival", "creative", "spectator", "adventure"];
let online = new Set();

function handleLine(line) {
  let m = line.match(/\]: (\w{3,16}) joined the game/);
  if (m) return void online.add(m[1]);
  m = line.match(/\]: (\w{3,16}) left the game/);
  if (m) return void online.delete(m[1]);
  m = line.match(/There are \d+ of a max of \d+ players online:\s*(.*)$/);
  if (m) online = new Set(m[1].split(",").map((s) => s.trim()).filter((s) => NAME.test(s)));
}

function reset() {
  online = new Set();
}

function list() {
  return [...online].sort();
}

function refresh() {
  server.sendCommand("list");
  return true;
}

function clean(s, max) {
  return String(s ?? "").replace(/[^\w ,.!?'-]/g, "").trim().slice(0, max);
}

function act({ name, type, arg }) {
  const n = String(name ?? "");
  if (!NAME.test(n)) throw new Error("Geçersiz oyuncu adı");
  let cmd;
  let label;
  switch (type) {
    case "op": cmd = `op ${n}`; label = "OP yapıldı"; break;
    case "deop": cmd = `deop ${n}`; label = "OP alındı"; break;
    case "gamemode":
      if (!MODES.includes(arg)) throw new Error("Geçersiz oyun modu");
      cmd = `gamemode ${arg} ${n}`;
      label = `Oyun modu: ${arg}`;
      break;
    case "kick": cmd = `kick ${n} ${clean(arg, 80) || "Yönetici tarafından çıkarıldı"}`; label = "Oyuncu atıldı"; break;
    case "ban": cmd = `ban ${n} ${clean(arg, 80) || "CraftMind yönetici kararı"}`; label = "Oyuncu yasaklandı"; break;
    case "clear": cmd = `clear ${n}`; label = "Envanter temizlendi"; break;
    default: throw new Error("Bilinmeyen işlem");
  }
  server.sendCommand(cmd);
  return label;
}

module.exports = { handleLine, reset, list, refresh, act };
