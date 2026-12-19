// Visit counter for the Ai4Moksha site.
//
// POST /api/visits  -> counts one visit (body: { source: "youtube" }) and returns the totals
// GET  /api/visits  -> returns the totals without counting
// GET  /api/visits?sources=1 -> also lists where visitors came from (YouTube, Google, WhatsApp…)
//
// The count is kept in a free Upstash Redis database. In Vercel, add it from
// Storage → Create Database → Upstash (Redis), and connect it to this project.
// That sets KV_REST_API_URL and KV_REST_API_TOKEN (or the UPSTASH_REDIS_REST_*
// names) for you. Until it is connected, this returns { total: null } and the
// site simply hides the counter.

const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

function istDate() {
  // Day boundary in India time, so "today" matches what kasinath sees.
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

async function redis(commands) {
  const r = await fetch(REDIS_URL.replace(/\/$/, "") + "/pipeline", {
    method: "POST",
    headers: { Authorization: "Bearer " + REDIS_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify(commands),
  });
  if (!r.ok) throw new Error("Redis HTTP " + r.status);
  const out = await r.json();
  return out.map((x) => (x && x.result !== undefined ? x.result : null));
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!REDIS_URL || !REDIS_TOKEN) {
    return res.status(200).json({ total: null, today: null });
  }

  const dayKey = "visits:day:" + istDate();
  try {
    let total, today;
    if (req.method === "POST") {
      const raw = String((req.body && req.body.source) || "direct").toLowerCase();
      const source = raw.replace(/[^a-z0-9._-]/g, "").slice(0, 40) || "other";
      [total, today] = await redis([
        ["INCR", "visits:total"],
        ["INCR", dayKey],
        ["EXPIRE", dayKey, String(400 * 86400)],
        ["HINCRBY", "visits:sources", source, "1"],
      ]);
    } else {
      [total, today] = await redis([
        ["GET", "visits:total"],
        ["GET", dayKey],
      ]);
    }
    const out = { total: Number(total) || 0, today: Number(today) || 0 };
    if (req.method === "GET" && req.query && req.query.sources) {
      const [flat] = await redis([["HGETALL", "visits:sources"]]);
      const sources = {};
      for (let i = 0; flat && i < flat.length; i += 2) sources[flat[i]] = Number(flat[i + 1]);
      out.sources = Object.fromEntries(Object.entries(sources).sort((x, y) => y[1] - x[1]));
    }
    return res.status(200).json(out);
  } catch (err) {
    console.error("Visit counter failed:", err);
    return res.status(200).json({ total: null, today: null });
  }
};
