# DaffaFX Trading Tools

Proyek mandiri untuk workspace Trading Tools DaffaFX.

## Modul
- Trading Journal (penyimpanan lokal browser dan ekspor PDF)
- SL & TP Calculator (konvensi XAUUSD DaffaFX: 1 pip = 0,10)
- Trading Calculator / Risk Management
- Super AI Analysis (teknikal dan fundamental melalui Gemini)

## Deploy ke Vercel
1. Import repository `ddaffauzan/Trading-Tools-DaffaFx` sebagai proyek Vercel baru.
2. Framework: Other / static + Vercel Functions.
3. Tambahkan Environment Variable `GEMINI_API_KEY`.
4. Opsional: `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).
5. Deploy dari root repository.

Endpoint AI: `POST /api/trading-tools-analyze`.

Endpoint data pasar: `GET /api/market-data?symbol=XAUUSD` (Yahoo Finance sebagai proxy harga/candle, bukan feed broker tick real-time). Data Fundamental XAUUSD terhubung ke `/api/live` milik Fundamental Radar jika endpoint tersedia.

## Catatan
Jurnal tersimpan di browser/perangkat yang digunakan, bukan cloud sync. Analisis AI hanya menggunakan input dan konteks yang diberikan; tanpa data harga/feed real-time, AI tidak boleh mengklaim memiliki data live. Kalkulator adalah estimasi dan spesifikasi kontrak broker perlu diverifikasi.
