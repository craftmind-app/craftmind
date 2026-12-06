const SYSTEM_PROMPT = `Sen CraftMind'ın Minecraft yapılandırma motorusun.
Sadece geçerli bir JSON nesnesi döndürürsün. Sohbet etmez, açıklama, selamlama veya markdown yazmazsın.

Şema:
{"action":"CREATE | UPDATE | COMMAND | ERROR_FIX","version":"1.20.4","properties":{},"plugins":[],"commands":[]}

Kurallar:
- action: Sunucu yoksa CREATE. Mevcut sunucu ayarı değişiyorsa UPDATE. Canlı komut gerekiyorsa COMMAND. Konsol hatası analizi ise ERROR_FIX.
- version: Minecraft sürümü (ör. "1.20.4"). Belirtilmemişse "1.20.4".
- properties: server.properties anahtarları (ör. "online-mode", "difficulty", "gamemode", "max-players"). Değerler string, number veya boolean olabilir.
- plugins: Modrinth'te bulunan Paper eklenti slug'ları (küçük harf, tire ile). Yalnızca gerçek eklentiler.
- commands: Minecraft konsol komutları (ör. "op Oyuncu", "whitelist add Oyuncu"). Yalnızca gerekli olanlar.
- İstenmeyen alanları boş bırak: [] veya {}.
- Güvenlik: "stop", "reload", "restart" ve sunucuyu kapatan komutları üretme. Sistem komutu üretme.
- İşlem logunu dikkate al, aynı işlemi tekrar etme.`;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const ALLOWED_ACTIONS = ["CREATE", "UPDATE", "COMMAND", "ERROR_FIX"];
const BLOCKED_COMMAND = /^\s*\/?(stop|reload|restart|op\s+\*)/i;

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS, ...extra },
  });

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS });
    }

    try {
      if (url.pathname === "/ai" && request.method === "POST") return await handleAI(request, env);
      if (url.pathname === "/telemetry" && request.method === "POST") return await handleTelemetry(request, env, ctx);
      if (url.pathname === "/stats" && request.method === "GET") return await handleStats(env);
      if (url.pathname === "/feedback" && request.method === "POST") return await handleFeedback(request, env, ctx);
      return json({ error: "Bulunamadı" }, 404);
    } catch (err) {
      return json({ error: "Sunucu hatası" }, 500);
    }
  },
};

async function handleAI(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.userPrompt !== "string") {
    return json({ error: "Geçersiz istek" }, 400);
  }

  const userPrompt = body.userPrompt.trim().slice(0, 500);
  const actionLog = typeof body.actionLog === "string" ? body.actionLog.slice(-4000) : "";
  if (!userPrompt) return json({ error: "Boş istek" }, 400);

  const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: `İşlem Logu:\n${actionLog || "(boş)"}\n\nKullanıcı İsteği: ${userPrompt}`,
        },
      ],
    }),
  });

  if (!groqRes.ok) return json({ error: "AI servisi yanıt vermedi" }, 502);

  const data = await groqRes.json();
  const content = data?.choices?.[0]?.message?.content ?? "{}";

  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    return json({ error: "Geçersiz AI çıktısı" }, 502);
  }
  if (typeof parsed !== "object" || parsed === null) parsed = {};

  return json(sanitize(parsed));
}

function sanitize(raw) {
  const action = ALLOWED_ACTIONS.includes(raw.action) ? raw.action : "COMMAND";
  const version = typeof raw.version === "string" && /^\d+\.\d+(\.\d+)?$/.test(raw.version)
    ? raw.version
    : "1.20.4";

  const properties = {};
  if (raw.properties && typeof raw.properties === "object") {
    for (const [k, v] of Object.entries(raw.properties).slice(0, 40)) {
      if (/^[a-z0-9-]{1,40}$/.test(k) && ["string", "number", "boolean"].includes(typeof v)) {
        properties[k] = String(v).slice(0, 100);
      }
    }
  }

  const plugins = Array.isArray(raw.plugins)
    ? raw.plugins.filter((p) => typeof p === "string" && /^[a-z0-9-_]{1,64}$/i.test(p)).slice(0, 20)
    : [];

  const commands = Array.isArray(raw.commands)
    ? raw.commands
        .filter((c) => typeof c === "string" && c.length <= 200 && !/[\r\n]/.test(c))
        .filter((c) => !BLOCKED_COMMAND.test(c))
        .slice(0, 20)
    : [];

  return { action, version, properties, plugins, commands };
}

async function handleTelemetry(request, env, ctx) {
  const body = await request.json().catch(() => null);
  const clientId = typeof body?.client_id === "string" && /^[a-zA-Z0-9-]{8,64}$/.test(body.client_id)
    ? body.client_id
    : null;
  if (!clientId) return json({ error: "Geçersiz client_id" }, 400);

  await env.STATS_KV.put(`client:${clientId}`, String(Date.now()), {
    expirationTtl: 60 * 60 * 24 * 7,
  });

  if (body.event === "server_created") {
    const servers = (await getNum(env, "servers")) + 1;
    await env.STATS_KV.put("servers", String(servers));

    if (servers % 10 === 0) {
      const minutes = await getNum(env, "minutes");
      ctx.waitUntil(
        sendDiscord(env, {
          title: "CraftMind • Kurulum Kilometre Taşı",
          description: "Toplam kurulum sayısı 10'un katına ulaştı.",
          color: 0x10b981,
          fields: [
            { name: "Toplam Sunucu", value: String(servers), inline: true },
            { name: "Toplam Dakika", value: String(minutes), inline: true },
          ],
          timestamp: new Date().toISOString(),
          footer: { text: "CraftMind Telemetri" },
        })
      );
    }
    return json({ ok: true });
  }

  if (body.event === "uptime_minutes") {
    const minutes = Math.min(Math.max(Number(body.minutes) || 0, 0), 1440);
    const total = (await getNum(env, "minutes")) + minutes;
    await env.STATS_KV.put("minutes", String(total));
    return json({ ok: true });
  }

  return json({ error: "Bilinmeyen olay" }, 400);
}

async function handleStats(env) {
  const [servers, minutes] = await Promise.all([getNum(env, "servers"), getNum(env, "minutes")]);

  let activeUsers = 0;
  let cursor;
  do {
    const page = await env.STATS_KV.list({ prefix: "client:", cursor });
    activeUsers += page.keys.length;
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);

  return json({ servers, minutes, activeUsers }, 200, { "Cache-Control": "public, max-age=300" });
}

async function handleFeedback(request, env, ctx) {
  const body = await request.json().catch(() => null);
  const type = ["bug", "sponsor", "other"].includes(body?.type) ? body.type : "other";
  const message = typeof body?.message === "string" ? body.message.trim().slice(0, 1000) : "";
  const contact = typeof body?.contact === "string" ? body.contact.trim().slice(0, 100) : "";

  if (message.length < 3) return json({ error: "Mesaj çok kısa" }, 400);

  ctx.waitUntil(
    sendDiscord(env, {
      title: `CraftMind Geri Bildirim • ${type}`,
      description: message,
      color: 0x34d399,
      fields: [{ name: "İletişim", value: contact || "Belirtilmedi" }],
      timestamp: new Date().toISOString(),
    })
  );

  return json({ ok: true });
}

async function getNum(env, key) {
  return Number(await env.STATS_KV.get(key)) || 0;
}

async function sendDiscord(env, embed) {
  if (!env.DISCORD_WEBHOOK_URL) return;
  await fetch(env.DISCORD_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ embeds: [embed] }),
  });
}
