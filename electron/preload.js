const { contextBridge, ipcRenderer } = require("electron");

const INVOKE_CHANNELS = [
  "system:info", "status:get", "settings:get", "settings:set",
  "ai:prompt", "ai:yaml-edit", "plan:apply", "plan:discard",
  "server:start", "server:stop", "server:command", "tunnel:toggle",
  "log:read", "plugins:list", "plugins:details", "external:open",
  "yaml:list", "yaml:read",
  "backups:list", "backups:create", "backups:restore", "backups:delete",
  "profiles:list", "profiles:create", "profiles:switch", "profiles:update", "profiles:delete",
  "players:list", "players:refresh", "player:action",
  "spark:analyze", "spark:install",
  "modpack:search", "modpack:versions", "modpack:install",
  "discord:get", "discord:save", "discord:test",
  "updater:state", "integrity:get", "updater:check", "updater:download", "updater:install",
];

const EVENT_CHANNELS = ["console:line", "log:append", "status:update", "plan:new", "updater:state", "integrity:state"];

contextBridge.exposeInMainWorld("craft", {
  invoke: (channel, data) => {
    if (!INVOKE_CHANNELS.includes(channel)) return Promise.reject(new Error("Yetkisiz kanal"));
    return ipcRenderer.invoke(channel, data);
  },
  on: (channel, callback) => {
    if (!EVENT_CHANNELS.includes(channel)) return;
    ipcRenderer.on(channel, (_event, payload) => callback(payload));
  },
});
