const server = require("./server");
const install = require("./install");
const ai = require("./ai");

const LAG_HINT = /tps|tick|spark|entit|chunk|cpu|memory|mspt|profil|gc|lag|\bms\b/i;

function installed(dir) {
  return install.listPlugins(dir).some((f) => /spark/i.test(f));
}

async function ensure(dir, version, loader) {
  if (installed(dir)) return false;
  await install.installPlugin(dir, version, "spark", loader);
  return true;
}

function collect(ms) {
  return new Promise((resolve) => {
    const lines = [];
    const off = server.subscribe((l) => {
      if (LAG_HINT.test(l)) lines.push(l);
    });
    setTimeout(() => {
      off();
      resolve(lines);
    }, ms);
  });
}

async function analyze(dir) {
  if (!server.isRunning()) throw new Error("Sunucu çalışmıyor");
  if (!installed(dir)) throw new Error("Spark kurulu değil. Önce 'Spark Kur' ile kurup sunucuyu yeniden başlatın");

  const tpsP = collect(12000);
  server.sendCommand("spark tps");
  const tps = await tpsP;

  const profP = collect(30000);
  server.sendCommand("spark profiler --timeout 20");
  const prof = await profP;

  const text = [...tps, ...prof].slice(-200).join("\n");
  if (!text.trim()) throw new Error("Spark çıktısı alınamadı");

  const result = await ai.callAI(
    "Lagın ana sebebi ne ve nasıl çözülür? Türkçe, aksiyon alınabilir kısa bir özet üret.",
    "",
    { lag: text }
  );
  if (result.action !== "REPORT") throw new Error("Rapor üretilemedi");
  return result.summary || "Rapor boş döndü";
}

module.exports = { installed, ensure, analyze };
