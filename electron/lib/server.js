const { spawn } = require("child_process");
const EventEmitter = require("events");
const path = require("path");
const fs = require("fs");

const bus = new EventEmitter();
bus.setMaxListeners(100);

let proc = null;
let startedAt = null;
const buffer = [];
const hooks = { log() {}, line() {}, status() {}, error() {}, exit() {} };

function init(h) {
  Object.assign(hooks, h);
}

const isRunning = () => !!proc;
const getStartedAt = () => startedAt;
const recentLines = (n = 20) => buffer.slice(-n);

function onLine(line) {
  buffer.push(line);
  if (buffer.length > 300) buffer.shift();
  bus.emit("line", line);
  hooks.line(line);
  if (/ERROR|Exception/.test(line)) hooks.error(line);
}

function makeReader() {
  let leftover = "";
  return (chunk) => {
    const parts = (leftover + chunk.toString()).split(/\r?\n/);
    leftover = parts.pop();
    parts.filter(Boolean).forEach(onLine);
  };
}

function start(dir, memory, launch = ["-jar", "paper.jar", "nogui"]) {
  if (proc) return;

  const p = spawn("java", [...memory, ...launch], { cwd: dir, windowsHide: true });
  proc = p;
  startedAt = Date.now();
  p.stdout.on("data", makeReader());
  p.stderr.on("data", makeReader());

  p.on("error", (err) => {
    hooks.log(`Java başlatılamadı: ${err.message}`);
    if (proc === p) {
      proc = null;
      startedAt = null;
    }
    hooks.status();
  });

  p.on("exit", (code) => {
    const started = startedAt;
    if (proc === p) {
      proc = null;
      startedAt = null;
    }
    hooks.log(`Sunucu durdu (kod ${code})`);
    hooks.exit({ code, dir, startedAt: started });
    bus.emit("exit", code);
    hooks.status();
  });

  hooks.status();
}

function stop() {
  if (!proc) return;
  const p = proc;
  // stdin kapanmış olabilir (süreç zaten ölmüşse); EPIPE fırlatmasın.
  try {
    p.stdin.write("stop\n");
  } catch {}
  setTimeout(() => {
    if (p.exitCode === null) p.kill();
  }, 20000);
}

function waitExit(ms = 60000) {
  if (!proc) return Promise.resolve(true);
  return new Promise((resolve) => {
    const h = () => {
      clearTimeout(t);
      bus.off("exit", h);
      resolve(true);
    };
    const t = setTimeout(() => {
      bus.off("exit", h);
      resolve(false);
    }, ms);
    bus.on("exit", h);
  });
}

function waitFor(pattern, ms = 30000) {
  return new Promise((resolve, reject) => {
    const h = (line) => {
      if (pattern.test(line)) {
        clearTimeout(t);
        bus.off("line", h);
        resolve(line);
      }
    };
    const t = setTimeout(() => {
      bus.off("line", h);
      reject(new Error("Zaman aşımı"));
    }, ms);
    bus.on("line", h);
  });
}

function sendCommand(cmd) {
  if (!proc) throw new Error("Sunucu çalışmıyor");
  const clean = String(cmd).replace(/[\r\n]/g, "").slice(0, 1000);
  // stdin kapanmış olabilir; EPIPE fırlatıp main process'i düşürmesin.
  try {
    proc.stdin.write(clean + "\n");
  } catch {
    throw new Error("Sunucu komutu alamadı (giriş akışı kapalı)");
  }
  hooks.log(`Komut: ${clean}`);
}

function subscribe(fn) {
  bus.on("line", fn);
  return () => bus.off("line", fn);
}

module.exports = {
  subscribe, init, start, stop, waitExit, waitFor, sendCommand, isRunning, getStartedAt, recentLines };
