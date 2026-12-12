export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: "GEMINI_API_KEY belum dipasang pada Environment Variables Vercel." });
  try {
    const { type, symbol, timeframe, currentPrice, context, marketData } = req.body || {};
    if (!["technical", "fundamental"].includes(type) || !symbol) return res.status(400).json({ error: "Pilih jenis analisis dan simbol." });
    const isTechnical = type === "technical";
    const dataForAI = marketData ? {symbol:marketData.symbol,source:marketData.source,sourceSymbol:marketData.sourceSymbol,price:marketData.price,asOf:marketData.asOf,ageSeconds:marketData.ageSeconds,quality:marketData.quality,timeframes:marketData.timeframes,fundamental:marketData.fundamental} : null;
    const commonRules = [
      "ATURAN FORMAT WAJIB: Bahasa Indonesia. Maksimal 180 kata untuk teknikal dan 150 kata untuk fundamental. Jawaban harus ringkas, mudah dipindai, tidak seperti artikel.",
      "Jangan mengulang angka indikator satu per satu. Jangan membuat paragraf panjang. Maksimal 1 kalimat penjelasan per bagian.",
      "Gunakan heading Markdown sederhana dan bullet pendek. Jangan gunakan tabel, emoji, simbol dekoratif, backslash, karakter escape, atau garis pemisah. Jangan menulis karakter literal \\* atau \\_ di jawaban.",
      "Jangan mengarang angka, level, berita, katalis, struktur, atau konfirmasi. Jika data tidak tersedia/tidak cukup/stale, katakan dengan jelas. Bedakan bias, setup, dan sinyal entry aktif.",
      "Akhiri dengan satu keputusan tegas: BUY, SELL, atau WAIT, disertai alasan singkat dan confidence yang realistis. Tidak menjanjikan profit."
    ];
    const prompt = isTechnical ? [
      "PERAN: Analis teknikal senior yang disiplin, objektif, dan berbasis data.",
      "Analisis teknikal "+symbol+" dengan timeframe fokus "+(timeframe||"H1")+". Harga input: "+(currentPrice||"tidak diberikan")+". Konteks pengguna: "+(context||"Tidak ada.")+".",
      "DATA PASAR OTOMATIS: "+JSON.stringify(dataForAI||"Tidak tersedia."),
      "WAJIB jelaskan arah timeframe dengan jelas: TF BESAR = D1 dan H4; TF MENENGAH = H1; TF KECIL = M15 dan M5. Sebut masing-masing BULLISH, BEARISH, MIXED, atau DATA TIDAK TERSEDIA. Jangan gabungkan semua timeframe menjadi satu bias tanpa penjelasan.",
      "Gunakan format persis berikut dan isi secara singkat:",
      "## BIAS MARKET",
      "- TF Besar (D1/H4): BULLISH/BEARISH/MIXED — alasan singkat.",
      "- TF Menengah (H1): BULLISH/BEARISH/MIXED — alasan singkat.",
      "- TF Kecil (M15/M5): BULLISH/BEARISH/MIXED — alasan singkat.",
      "## PEMBACAAN",
      "Maksimal 2 bullet tentang kondisi utama dan konflik timeframe.",
      "## AREA PENTING",
      "- Resistance: level aktual atau Tidak tersedia.",
      "- Support: level aktual atau Tidak tersedia.",
      "## RENCANA",
      "- BUY: syarat konfirmasi singkat; jika belum valid tulis Tunggu konfirmasi.",
      "- SELL: syarat konfirmasi singkat; jika belum valid tulis Tunggu konfirmasi.",
      "## KEPUTUSAN AI",
      "WAIT / BUY SETUP / SELL SETUP — alasan satu kalimat. Confidence: angka persen.",
      "Bias besar ditentukan D1/H4, struktur menengah H1, timing entry M15/M5. Jika TF kecil bullish tetapi TF besar bearish, jelaskan bahwa kenaikan bisa hanya pullback; jangan menyebut BUY sebagai sinyal aktif. Jika arah bertentangan, keputusan default WAIT.",
      "Jangan mengarang BOS/CHoCH, OB, FVG, liquidity sweep, DOM, order flow, volume profile, atau berita. OHLC dan EMA/RSI bukan data order flow."
    ].concat(commonRules).join("\n\n") : [
      "PERAN: Analis makro/fundamental senior yang kritis dan objektif.",
       "Analisis fundamental "+symbol+" secara menyeluruh; bukan dibatasi satu timeframe. Harga referensi: "+(currentPrice||"tidak diberikan")+". Konteks pengguna: "+(context||"Tidak ada.")+".",
      "DATA FUNDAMENTAL: "+JSON.stringify(dataForAI?.fundamental||{available:false,error:"Tidak ada data fundamental terhubung."}),
      "DATA PASAR: "+JSON.stringify(dataForAI?{symbol:dataForAI.symbol,price:dataForAI.price,source:dataForAI.source,asOf:dataForAI.asOf,quality:dataForAI.quality}:null),
      "Gunakan format persis berikut:",
      "## KONDISI FUNDAMENTAL",
      "Satu atau dua kalimat tentang apakah data fundamental tersedia dan kualitasnya.",
      "## KATALIS UTAMA",
      "Maksimal 3 bullet berisi katalis aktual dan dampaknya. Jika tidak ada data, katakan tidak tersedia.",
      "## DAMPAK KE "+symbol.toUpperCase(),
      "Bias BULLISH, BEARISH, atau NETRAL dengan alasan singkat.",
      "## KEPUTUSAN AI",
      "BUY / SELL / WAIT — alasan satu kalimat. Confidence: angka persen.",
      "Jangan mengganti analisis fundamental dengan EMA/RSI. Jangan mengarang headline, kalender, inflasi, suku bunga, yield, data on-chain, ETF flow, arus institusi, atau katalis. Jika fundamental.available=false atau tidak relevan, keputusan WAIT dan confidence rendah."
    ].concat(commonRules).join("\n\n");
    const configuredModel = (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
    const model = configuredModel.split("/models/").pop().replace(/^models\//, "").replace(/:generateContent$/, "").trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(model)) {
      return res.status(500).json({ error: "Format GEMINI_MODEL tidak valid. Isi dengan nama model tanpa awalan models/." });
    }
    const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(key);
    const response = await fetch(url, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({contents:[{role:"user",parts:[{text:prompt}]}],generationConfig:{temperature:0.1,maxOutputTokens:1200}}) });
    const payload = await response.json();
    if (!response.ok) return res.status(502).json({ error: payload?.error?.message || "Gemini API request gagal." });
    const analysis = payload?.candidates?.[0]?.content?.parts?.map(p=>p.text||"").join("\n").trim();
    if (!analysis) return res.status(502).json({ error:"Gemini tidak mengembalikan teks analisis." });
    return res.status(200).json({analysis,model});
  } catch (error) { return res.status(500).json({error:"Kesalahan server saat analisis AI."}); }
}