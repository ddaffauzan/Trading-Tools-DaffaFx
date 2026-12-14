export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: "GEMINI_API_KEY belum dipasang pada Environment Variables Vercel." });
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const c = body.calculation || {};
    const required = ["symbol", "currency", "balance", "sl", "tp", "riskPct", "riskBudget", "minLot", "maxLot", "suggestedLot", "lossPerLot"];
    if (required.some(k => c[k] === undefined || c[k] === null) ||
        !["XAUUSD", "BTCUSD"].includes(c.symbol) ||
        !["USD", "USC"].includes(c.currency) ||
        ![c.balance,c.sl,c.tp,c.riskPct,c.riskBudget,c.minLot,c.maxLot,c.suggestedLot,c.lossPerLot].every(v => Number.isFinite(Number(v)) && Number(v) >= 0)) {
      return res.status(400).json({ error: "Data kalkulasi risiko tidak lengkap atau tidak valid." });
    }
    const prompt = [
      "Kamu adalah DaffaFX AI Risk Advisor, asisten manajemen risiko trading yang sangat disiplin. Beri evaluasi berdasarkan angka yang diberikan saja; jangan mengarang data market atau menjanjikan profit.",
      "DATA KALKULASI: " + JSON.stringify(c),
      "Tugas: (1) cek apakah rentang lot konservatif dan batas maksimum konsisten dengan anggaran risiko; (2) jelaskan estimasi kerugian pada SL untuk lot konservatif, tengah, dan maksimum; (3) nilai risk/reward; (4) sebutkan faktor yang belum masuk perhitungan seperti spread aktual, komisi, swap, slippage, gap, perubahan contract size dan volume step broker; (5) beri rekomendasi disiplin: pilih lot konservatif, turunkan risiko, atau NO TRADE bila tidak masuk akal.",
      "PENTING: Kalkulasi memakai asumsi XAUUSD kontrak 100 oz/lot dan pip 0,10 bernilai USD 10 per lot; BTCUSD 1 BTC/lot dan pip 0,10 bernilai USD 0,10 per lot. USD/USC dihitung sebagai unit nominal terpisah, bukan konversi kurs. Perhitungan lot memakai cadangan biaya estimasi 10%, bukan biaya broker yang terverifikasi.",
      "Jangan menyatakan lot pasti aman untuk semua broker. Ingatkan pengguna mengecek minimum/maximum volume, volume step, contract size, margin dan leverage broker. Bila angka tidak konsisten atau maksimum lot nol, rekomendasikan jangan memaksakan entry.",
      "Jawab Bahasa Indonesia, ringkas namun informatif dengan heading: PENILAIAN RISIKO, EVALUASI LOT, HAL YANG PERLU DIPERIKSA, SARAN AI. Akhiri dengan status DISIPLIN: AMAN SECARA PERHITUNGAN / PERLU DIKURANGI / NO TRADE. Status ini hanya penilaian matematis, bukan jaminan hasil."
    ].join("\n\n");
    const configured = (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
    const model = configured.split("/models/").pop().replace(/^models\//, "").replace(/:generateContent$/, "").trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(model)) return res.status(500).json({ error: "Format GEMINI_MODEL tidak valid." });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const upstream = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(key), {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 900 } })
      });
      const payload = await upstream.json().catch(() => ({}));
      if (!upstream.ok) return res.status(502).json({ error: payload?.error?.message || "Gemini API request gagal." });
      const analysis = payload?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("\n").trim();
      if (!analysis) return res.status(502).json({ error: "Gemini tidak mengembalikan analisis." });
      return res.status(200).json({ analysis, model });
    } finally { clearTimeout(timer); }
  } catch (error) {
    return res.status(500).json({ error: error.name === "AbortError" ? "AI Risk Advisor melewati batas waktu. Coba lagi." : "Kesalahan server saat mengevaluasi risiko." });
  }
}
