const { contextBridge, ipcRenderer } = require("electron");

const INVOKE_CHANNELS = [
  "system:info",
  "status:get",
  "settings:get",
  "settings:set",
  "ai:prompt",
  "server:start",
  "server:stop",
  "server:command",
  "tunnel:toggle",
  "log:read",
  "plugins:list",
  "external:open",
];

const EVENT_CHANNELS = ["console:line", "log:append", "status:update"];

contextBridge.exposeInMainWorld("craft", {
  invoke: (channel, data) => {
    if (!INVOKE_CHANNELS.includes(channel)) {
      return Promise.reject(new Error("Yetkisiz kanal"));
    }
    return ipcRenderer.invoke(channel, data);
  },
  on: (channel, callback) => {
    if (!EVENT_CHANNELS.includes(channel)) return;
    ipcRenderer.on(channel, (_event, payload) => callback(payload));
  },
});
