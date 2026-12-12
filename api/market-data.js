const YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/";
const FUNDAMENTAL_BASE = "https://fundamental-radar-by-daffafx.vercel.app";

async function yahooChart(symbol, range, interval) {
  const url = YAHOO + encodeURIComponent(symbol) + "?range=" + range + "&interval=" + interval;
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; DaffaFXTradingTools/1.0)", "Accept": "application/json" },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error("Yahoo Finance HTTP " + response.status);
  const json = await response.json();
  const result = json?.chart?.result?.[0];
  if (!result) throw new Error(json?.chart?.error?.description || "Tidak ada data candle dari Yahoo Finance.");
  const q = result.indicators?.quote?.[0] || {};
  const bars = (result.timestamp || []).map((t, i) => ({
    time: t * 1000,
    open: q.open?.[i] ?? null,
    high: q.high?.[i] ?? null,
    low: q.low?.[i] ?? null,
    close: q.close?.[i] ?? null,
    volume: q.volume?.[i] ?? null
  })).filter(x => [x.open, x.high, x.low, x.close].every(Number.isFinite));
  return { meta: result.meta || {}, bars };
}

function ema(values, period) {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let v = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) v = values[i] * k + v * (1 - k);
  return v;
}
function rsi(values, period = 14) {
  if (values.length <= period) return null;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= period; loss /= period;
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (loss === 0) return 100;
  return 100 - 100 / (1 + gain / loss);
}
function atr(bars, period = 14) {
  if (bars.length <= period) return null;
  const tr = bars.slice(1).map((b, i) => Math.max(
    b.high - b.low,
    Math.abs(b.high - bars[i].close),
    Math.abs(b.low - bars[i].close)
  ));
  return tr.slice(-period).reduce((a, b) => a + b, 0) / Math.min(period, tr.length);
}
function analyzeBars(bars) {
  const c = bars.map(x => x.close);
  const recent = bars.slice(-60);
  const highs = recent.map(x => x.high), lows = recent.map(x => x.low);
  const last = c[c.length - 1];
  const e20 = ema(c, 20), e50 = ema(c, 50), r = rsi(c), a = atr(bars);
  const swingHighs = [], swingLows = [];
  for (let i = Math.max(2, bars.length - 80); i < bars.length - 2; i++) {
    if (bars[i].high > bars[i-1].high && bars[i].high > bars[i-2].high && bars[i].high >= bars[i+1].high && bars[i].high >= bars[i+2].high) swingHighs.push(bars[i].high);
    if (bars[i].low < bars[i-1].low && bars[i].low < bars[i-2].low && bars[i].low <= bars[i+1].low && bars[i].low <= bars[i+2].low) swingLows.push(bars[i].low);
  }
  return {
    bars: bars.length, last,
    ema20: e20, ema50: e50, rsi14: r, atr14: a,
    support: swingLows.slice(-3).sort((x,y)=>y-x),
    resistance: swingHighs.slice(-3).sort((x,y)=>x-y),
    recentHigh: Math.max(...highs), recentLow: Math.min(...lows),
    trend: e20 == null || e50 == null ? "data tidak cukup" : last > e20 && e20 > e50 ? "bullish" : last < e20 && e20 < e50 ? "bearish" : "mixed"
  };
}
function aggregate4h(bars) {
  const out = [];
  for (let i = 0; i + 3 < bars.length; i += 4) {
    const x = bars.slice(i, i + 4);
    out.push({ time:x[0].time, open:x[0].open, high:Math.max(...x.map(b=>b.high)), low:Math.min(...x.map(b=>b.low)), close:x[3].close, volume:x.reduce((s,b)=>s+(b.volume||0),0) });
  }
  return out;
}
async function safeFundamental() {
  try {
    const r = await fetch(FUNDAMENTAL_BASE + "/api/live", { headers: { "Accept":"application/json" }, signal: AbortSignal.timeout(9000) });
    if (!r.ok) throw new Error("Fundamental Radar HTTP " + r.status);
    const d = await r.json();
    if (!d || d.ok === false) throw new Error(d?.error || "Snapshot Fundamental Radar tidak tersedia");
    return { available:true, timestamp:d.timestamp || Date.now(), quotes:d.quotes || {}, calendar:(d.calendarLive || d.calendar || []).slice(0,18), news:(d.news || []).slice(0,10), apiStatus:d.apiStatus || {} };
  } catch (e) {
    return { available:false, error:String(e.message || e), quotes:{}, calendar:[], news:[] };
  }
}
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0, must-revalidate");
  if (req.method !== "GET") return res.status(405).json({ ok:false, error:"Gunakan GET." });
  try {
    const requestedSymbol = String(req.query?.symbol || "XAUUSD").toUpperCase();
    const instruments = {
      XAUUSD: { yahoo:["XAUUSD=X","GC=F"], label:"Gold spot / COMEX futures proxy" },
      BTCUSD: { yahoo:["BTC-USD"], label:"Bitcoin / USD spot proxy" },
      EURUSD: { yahoo:["EURUSD=X"], label:"EUR/USD forex proxy" },
      GBPUSD: { yahoo:["GBPUSD=X"], label:"GBP/USD forex proxy" },
      USDJPY: { yahoo:["JPY=X"], label:"USD/JPY forex proxy" },
      DXY: { yahoo:["DX-Y.NYB"], label:"US Dollar Index proxy" },
      US10Y: { yahoo:["^TNX"], label:"US 10-Year Treasury yield proxy" },
      NAS100: { yahoo:["^NDX"], label:"Nasdaq 100 index proxy" },
      US30: { yahoo:["^DJI"], label:"Dow Jones index proxy" }
    };
    const instrument = instruments[requestedSymbol];
    if (!instrument) return res.status(400).json({ok:false,error:"Instrumen tidak didukung: "+requestedSymbol});
    let sourceSymbol, sourceLabel, spot, lastFetchError;
    for (const candidate of instrument.yahoo) {
      try {
        spot = await yahooChart(candidate, "1d", "5m");
        sourceSymbol = candidate;
        sourceLabel = "Yahoo Finance "+instrument.label;
        break;
      } catch (e) { lastFetchError = e; }
    }
    if (!spot) throw lastFetchError || new Error("Data instrumen tidak tersedia.");
    const [m15, h1, d1, fundamental] = await Promise.all([
      yahooChart(sourceSymbol, "5d", "15m"),
      yahooChart(sourceSymbol, "1mo", "60m"),
      yahooChart(sourceSymbol, "6mo", "1d"),
      requestedSymbol === "XAUUSD"
        ? safeFundamental()
        : Promise.resolve({available:false,error:"Data Fundamental Radar yang terhubung saat ini khusus XAUUSD; tidak digunakan untuk "+requestedSymbol+".",quotes:{},calendar:[],news:[]})
    ]);
    const h4bars = aggregate4h(h1.bars);
    const datasets = {
      M5:{...analyzeBars(spot.bars), lastCandle:spot.bars.at(-1)?.time || null},
      M15:{...analyzeBars(m15.bars), lastCandle:m15.bars.at(-1)?.time || null},
      H1:{...analyzeBars(h1.bars), lastCandle:h1.bars.at(-1)?.time || null},
      H4:{...analyzeBars(h4bars), lastCandle:h4bars.at(-1)?.time || null},
      D1:{...analyzeBars(d1.bars), lastCandle:d1.bars.at(-1)?.time || null}
    };
    const last = spot.bars.at(-1);
    const prev = spot.bars.at(-2);
    const price = Number(last?.close);
    if (!Number.isFinite(price)) throw new Error("Harga XAUUSD tidak valid dari provider.");
    const dayReference = Number(spot.meta.chartPreviousClose || spot.meta.previousClose || prev?.close);
    const changePercent = dayReference > 0 ? ((price - dayReference) / dayReference) * 100 : null;
    const lines = [
      "INSTRUMEN YANG DIMINTA: " + requestedSymbol,
      "SUMBER TEKNIKAL: " + sourceLabel + " (" + sourceSymbol + "). Ini proxy Yahoo Finance, bukan feed broker dan bukan tick real-time.",
      "WAKTU DATA CANDLE TERAKHIR: " + new Date(last.time).toISOString(),
      "HARGA TERBARU PROVIDER " + requestedSymbol + ": " + price,
      ...Object.entries(datasets).map(([tf,v]) => tf + ": trend=" + v.trend + ", close=" + v.last + ", EMA20=" + v.ema20 + ", EMA50=" + v.ema50 + ", RSI14=" + v.rsi14 + ", ATR14=" + v.atr14 + ", support=" + JSON.stringify(v.support) + ", resistance=" + JSON.stringify(v.resistance) + ", range60 high/low=" + v.recentHigh + "/" + v.recentLow),
      "FUNDAMENTAL RADAR: " + (fundamental.available ? "tersedia; timestamp " + new Date(fundamental.timestamp).toISOString() + "; quotes=" + JSON.stringify(fundamental.quotes) + "; kalender=" + JSON.stringify(fundamental.calendar) + "; berita=" + JSON.stringify(fundamental.news) : "tidak tersedia: " + fundamental.error)
    ];
    const ageSeconds = Math.max(0, Math.round((Date.now() - last.time) / 1000));
    return res.status(200).json({
      ok:true, symbol:requestedSymbol, price, changePercent, asOf:last.time,
      fetchedAt:Date.now(), ageSeconds, quality:ageSeconds < 900 ? "fresh" : "delayed",
      source:sourceLabel, sourceSymbol, timeframes:datasets,
      fundamental, aiContext:lines.join("\n"), summary:"Provider: "+sourceLabel+" · umur candle terakhir "+Math.round(ageSeconds/60)+" menit · timeframe M5/M15/H1/H4/D1 diproses.",
      candleCounts:{M5:spot.bars.length,M15:m15.bars.length,H1:h1.bars.length,H4:h4bars.length,D1:d1.bars.length}
    });
  } catch (e) {
    return res.status(502).json({ ok:false, error:"Gagal mengambil data pasar: "+String(e.message || e) });
  }
}