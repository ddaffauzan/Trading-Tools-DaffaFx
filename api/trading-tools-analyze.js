export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: "GEMINI_API_KEY belum dipasang pada Environment Variables Vercel." });
  try {
    const { type, symbol, timeframe, currentPrice, context, marketData } = req.body || {};
    if (!["technical", "fundamental"].includes(type) || !symbol) return res.status(400).json({ error: "Pilih jenis analisis, simbol, dan isi harga atau konteks data." });
    const isTechnical = type === "technical";
    const dataForAI = marketData ? {symbol:marketData.symbol,source:marketData.source,sourceSymbol:marketData.sourceSymbol,price:marketData.price,asOf:marketData.asOf,ageSeconds:marketData.ageSeconds,quality:marketData.quality,timeframes:marketData.timeframes,fundamental:marketData.fundamental} : null;
    const prompt = isTechnical ? [
      "PERAN: Senior technical market analyst. Disiplin, kritis, objektif, berbasis data.",
      "TUGAS: Analisis TEKNIKAL "+symbol+"; timeframe fokus "+(timeframe||"H1")+". Jangan membahas fundamental kecuali sebagai catatan keterbatasan.",
      "Harga input: "+(currentPrice||"tidak diberikan")+". Konteks pengguna: "+(context||"Tidak ada.")+".",
      "DATA PASAR OTOMATIS: "+JSON.stringify(dataForAI||"Tidak tersedia."),
      "Tulis laporan Markdown rapi dengan heading: ## 1. MARKET SNAPSHOT, ## 2. MULTI-TIMEFRAME BIAS, ## 3. LEVEL TEKNIKAL PENTING, ## 4. TRADE PLAN, ## 5. RISIKO & INVALIDASI, ## 6. AI MARKET DECISION.",
      "Sebut simbol, harga, sumber, waktu candle dan umur data. Bandingkan D1/H4 (arah besar), H1 (struktur), M15/M5 (timing) menggunakan EMA20/50, RSI14, ATR14 dan swing support/resistance.",
      "Buat tabel BUY dan SELL berisi trigger, entry hanya setelah konfirmasi, SL/invalidation, TP1/TP2. Jika angka tidak dapat dihitung dari data aktual, tulis belum dapat ditentukan; jangan mengarang.",
      "Keputusan akhir WAIT / BUY SETUP / SELL SETUP dengan confidence 0-100%. Bedakan setup dari sinyal entry aktif.",
      "Jangan mengarang BOS/CHoCH, OB, FVG, liquidity sweep, DOM, order flow, volume profile, berita atau kalender. OHLC bukan bukti order flow. Jika data stale, konflik timeframe atau tidak cukup, utamakan WAIT. Jangan menjanjikan profit.",
      "Bahasa Indonesia profesional, padat, tanpa pengulangan, gunakan bullet dan tabel Markdown valid."
    ].join("\n\n") : [
      "PERAN: Senior macro/fundamental market analyst. Kritis, objektif, berbasis sumber yang benar-benar tersedia.",
      "TUGAS: Analisis FUNDAMENTAL "+symbol+"; horizon "+(timeframe||"H1")+". Ini mode fundamental, bukan analisis indikator teknikal.",
      "Harga referensi sekunder: "+(currentPrice||"tidak diberikan")+". Konteks pengguna: "+(context||"Tidak ada.")+".",
      "DATA FUNDAMENTAL OTOMATIS: "+JSON.stringify(dataForAI?.fundamental||{available:false,error:"Tidak ada data fundamental terhubung."}),
      "DATA PASAR TAMBAHAN: "+JSON.stringify(dataForAI?{symbol:dataForAI.symbol,price:dataForAI.price,source:dataForAI.source,asOf:dataForAI.asOf,quality:dataForAI.quality}:null),
      "Tulis laporan Markdown rapi dengan heading: ## 1. FUNDAMENTAL SNAPSHOT, ## 2. KATALIS & DATA EKONOMI, ## 3. DAMPAK TERHADAP "+symbol+", ## 4. BULLISH VS BEARISH SCENARIO, ## 5. RISIKO & DATA GAP, ## 6. AI FUNDAMENTAL VERDICT.",
      "Evaluasi hanya berita, kalender ekonomi, suku bunga/yield, USD, kebijakan bank sentral, data makro, sentimen risiko dan faktor spesifik aset yang benar-benar tersedia. Jelaskan waktu rilis dan dampaknya hanya jika ada dalam data.",
      "Jangan mengarang headline, jadwal, angka inflasi, suku bunga, data on-chain, ETF flow, arus institusi atau katalis. Jika fundamental.available=false atau data tidak relevan, nyatakan data fundamental langsung tidak tersedia.",
      "Jika data tidak cukup, verdict WAIT / INSUFFICIENT FUNDAMENTAL DATA dengan confidence rendah dan daftar data yang dibutuhkan. Jangan mengganti fundamental dengan EMA/RSI. Harga teknikal hanya konteks sekunder.",
      "Bahasa Indonesia profesional, ringkas, gunakan bullet/tabel Markdown valid. Jangan menjanjikan profit."
    ].join("\n\n");
    // Normalize GEMINI_MODEL if Vercel contains "models/<id>" or a full resource path.
    const configuredModel = (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
    const model = configuredModel.split("/models/").pop().replace(/^models\//, "").replace(/:generateContent$/, "").trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(model)) {
      return res.status(500).json({ error: "Format GEMINI_MODEL tidak valid. Isi dengan gemini-3.5-flash-lite tanpa awalan models/." });
    }
    const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(key);
    const response = await fetch(url, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({contents:[{role:"user",parts:[{text:prompt}]}],generationConfig:{temperature:0.2,maxOutputTokens:2600}}) });
    const payload = await response.json();
    if (!response.ok) return res.status(502).json({ error: payload?.error?.message || "Gemini API request gagal." });
    const analysis = payload?.candidates?.[0]?.content?.parts?.map(p=>p.text||"").join("\n").trim();
    if (!analysis) return res.status(502).json({ error:"Gemini tidak mengembalikan teks analisis." });
    return res.status(200).json({analysis,model});
  } catch (error) { return res.status(500).json({error:"Kesalahan server saat analisis AI."}); }
}