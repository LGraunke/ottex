/* Ottex – Online-Bestenliste über Supabase (optional).
 * Trage unten deine Projekt-URL und den ÖFFENTLICHEN anon-Key ein.
 * Solange beide leer sind, ist die Online-Liste aus und das Spiel nutzt die lokale Liste.
 * Der anon-Key darf öffentlich im Code stehen – Schreibrechte werden per Datenbank-Regel (RLS) begrenzt.
 */
const Leaderboard = (function () {
  // ▼▼▼ HIER EINTRAGEN ▼▼▼
  const SUPABASE_URL = 'https://jvxwvskqunetvjqikjtg.supabase.co';
  const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp2eHd2c2txdW5ldHZqcWlranRnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYzMDI5ODEsImV4cCI6MjEwMTg3ODk4MX0.FDT5jiRnx0aENaHshNvNd_IG8dM_x97IsrfvOKhDVA8';
  // ▲▲▲ HIER EINTRAGEN ▲▲▲

  const REST = SUPABASE_URL ? SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/scores' : '';
  function on() { return !!(SUPABASE_URL && SUPABASE_KEY); }
  function headers(extra) {
    return Object.assign({ apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY }, extra || {});
  }

  // Punkt einreichen (fehlertolerant – bei Problemen einfach nichts tun)
  async function submit(name, score) {
    if (!on()) return false;
    try {
      const r = await fetch(REST, {
        method: 'POST',
        headers: headers({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
        body: JSON.stringify({ name: String(name).slice(0, 12), score: Math.max(0, Math.round(score)) })
      });
      return r.ok;
    } catch (e) { return false; }
  }

  // Top-N (bester Wert pro Name). Gibt null zurück, wenn offline/Fehler -> Aufrufer nutzt lokale Liste.
  async function top(n) {
    if (!on()) return null;
    try {
      const url = REST + '?select=name,score&order=score.desc&limit=100';
      const r = await fetch(url, { headers: headers() });
      if (!r.ok) return null;
      const rows = await r.json();
      const seen = {}, out = [];
      for (const row of rows) {              // bereits absteigend sortiert -> erster Treffer pro Name = bester
        if (seen[row.name]) continue;
        seen[row.name] = true;
        out.push({ name: row.name, score: row.score });
        if (out.length >= (n || 10)) break;
      }
      return out;
    } catch (e) { return null; }
  }

  return { online: on, submit: submit, top: top };
})();
