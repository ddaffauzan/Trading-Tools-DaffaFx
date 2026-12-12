export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: "GEMINI_API_KEY belum dipasang pada Environment Variables Vercel." });
  try {
    const { type, symbol, timeframe, currentPrice, context, marketData } = req.body || {};
    if (!["technical", "fundamental"].includes(type) || !symbol) return res.status(400).json({ error: "Pilih jenis analisis, simbol, dan isi harga atau konteks data." });
    const mode = type === "technical" ? "analisis teknikal" : "analisis fundamental";
    const prompt = [
      "Anda adalah analis pasar profesional yang disiplin, kritis, dan berbasis bukti.",
      "Buat " + mode + " untuk " + symbol + " pada timeframe " + (timeframe || "tidak ditentukan") + ".",
      "Harga yang diberikan: " + (currentPrice || "tidak diberikan") + ".",
      "Konteks/data dari pengguna:\n" + (context || "Tidak ada konteks tambahan."),
      "DATA PASAR OTOMATIS (JSON dari server, jangan menganggapnya tick real-time):\n" + (marketData ? JSON.stringify({source:marketData.source,sourceSymbol:marketData.sourceSymbol,price:marketData.price,asOf:marketData.asOf,ageSeconds:marketData.ageSeconds,quality:marketData.quality,timeframes:marketData.timeframes,fundamental:marketData.fundamental}) : "Tidak tersedia."),
      "Jawab dalam Bahasa Indonesia dengan: 1) ringkasan dan bias bullish/bearish/neutral; 2) bukti dari data yang diberikan; 3) skenario BUY dan SELL dengan trigger/konfirmasi, entry jika valid, invalidasi/SL, target bertahap jika memadai; 4) risiko dan faktor pembatal; 5) keputusan WAIT / BUY SETUP / SELL SETUP beserta confidence 0-100% dan alasan.",
      "Prioritaskan data otomatis yang disertakan. Bandingkan D1/H4 sebagai bias besar, H1 sebagai struktur, M15/M5 sebagai timing. Gunakan EMA20/50, RSI14, ATR14, swing support/resistance sebagai bukti. Tandai data stale berdasarkan ageSeconds; jangan sebut sebagai real-time/tick. Fundamental Radar hanya boleh digunakan jika fundamental.available=true. Jangan mengarang BOS/CHoCH, OB, FVG, liquidity sweep, order flow, volume profile, kalender, atau berita jika data yang diperlukan tidak tersedia. Candle OHLC tidak membuktikan order flow. Jika data tidak cukup atau antar-timeframe konflik, pilih WAIT. Beri level entry/SL/TP hanya jika bisa dihitung dari candle aktual dan jelaskan asumsi. Jangan menjanjikan profit. Ini analisis skenario, bukan kepastian atau nasihat investasi."
    ].join("\n\n");
    // Normalize GEMINI_MODEL if Vercel contains "models/<id>" or a full resource path.
    const configuredModel = (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
    const model = configuredModel.split("/models/").pop().replace(/^models\//, "").replace(/:generateContent$/, "").trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(model)) {
      return res.status(500).json({ error: "Format GEMINI_MODEL tidak valid. Isi dengan gemini-3.5-flash-lite tanpa awalan models/." });
    }
    const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(key);
    const response = await fetch(url, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({contents:[{role:"user",parts:[{text:prompt}]}],generationConfig:{temperature:0.25,maxOutputTokens:1800}}) });
    const payload = await response.json();
    if (!response.ok) return res.status(502).json({ error: payload?.error?.message || "Gemini API request gagal." });
    const analysis = payload?.candidates?.[0]?.content?.parts?.map(p=>p.text||"").join("\n").trim();
    if (!analysis) return res.status(502).json({ error:"Gemini tidak mengembalikan teks analisis." });
    return res.status(200).json({analysis,model});
  } catch (error) { return res.status(500).json({error:"Kesalahan server saat analisis AI."}); }
}