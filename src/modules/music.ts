/* Teoria e som do violão. Afinação padrão: Mi Lá Ré Sol Si Mi. */
export type ChordShape = { name: string; frets: string; tag?: string; mood?: string };

/** frets: 6 caracteres/valores do Mi grave ao Mi agudo; x = abafada. Números >9 separados por espaço. */
export const BEAUTIFUL: ChordShape[] = [
  { name: "Cmaj7", frets: "x32000", mood: "Luminoso, sonhador. A porta de entrada para a bossa." },
  { name: "Fmaj7", frets: "xx3210", mood: "Suave e aberto, flutua sem resolver." },
  { name: "Fmaj7#11", frets: "xx3200", mood: "Etéreo, cinematográfico. Cordas soltas brilhando." },
  { name: "Am9", frets: "x02413", mood: "Melancolia elegante." },
  { name: "Am(add9)", frets: "x02410", mood: "Tristeza com esperança." },
  { name: "Em9", frets: "022032", mood: "Profundo e moderno, soa enorme no violão." },
  { name: "Emaj7", frets: "021100", mood: "Quente, romântico." },
  { name: "Gmaj7", frets: "320002", mood: "Calmo, de fim de tarde." },
  { name: "G6", frets: "320000", mood: "Doce e folk." },
  { name: "Cadd9", frets: "x32033", mood: "Pop acústico cheio, ótimo com G e D." },
  { name: "Csus2", frets: "x30013", mood: "Aberto, em suspensão." },
  { name: "Dsus2", frets: "xx0230", mood: "Claro e espaçoso." },
  { name: "Dmaj7", frets: "xx0222", mood: "Brilho delicado." },
  { name: "Asus2", frets: "x02200", mood: "Leve, quase etéreo." },
  { name: "Amaj7", frets: "x02120", mood: "Sol entrando pela janela." },
  { name: "A7sus4", frets: "x02030", mood: "Tensão gostosa antes de resolver." },
  { name: "Bm11", frets: "x20200", mood: "Misterioso, sem pestana." },
  { name: "Bm7", frets: "x20202", mood: "Suave e versátil." },
  { name: "E7#9", frets: "076780", mood: "O acorde do Hendrix. Atitude pura." },
  { name: "G/B", frets: "x20003", mood: "Baixo caminhante, liga C e Am." },
];
export const BASICS: ChordShape[] = [
  { name: "C", frets: "x32010" }, { name: "D", frets: "xx0232" }, { name: "E", frets: "022100" }, { name: "F", frets: "133211" },
  { name: "G", frets: "320003" }, { name: "A", frets: "x02220" }, { name: "B", frets: "x24442" },
  { name: "Am", frets: "x02210" }, { name: "Bm", frets: "x24432" }, { name: "Dm", frets: "xx0231" }, { name: "Em", frets: "022000" },
  { name: "F#m", frets: "244222" }, { name: "Cm", frets: "x35543" }, { name: "Gm", frets: "355333" },
  { name: "A7", frets: "x02020" }, { name: "B7", frets: "x21202" }, { name: "C7", frets: "x32310" }, { name: "D7", frets: "xx0212" },
  { name: "E7", frets: "020100" }, { name: "G7", frets: "320001" }, { name: "Dm7", frets: "xx0211" }, { name: "Em7", frets: "022030" },
  { name: "Am7", frets: "x02010" }, { name: "Dsus4", frets: "xx0233" }, { name: "Asus4", frets: "x02230" }, { name: "E5", frets: "022xxx" },
];

export function parseFrets(s: string): Array<number | null> {
  const parts = s.includes(" ") || s.includes(",") ? s.split(/[ ,]+/) : s.split("");
  return parts.slice(0, 6).map((p) => (p.toLowerCase() === "x" ? null : Number(p)));
}

const OPEN = [82.41, 110.0, 146.83, 196.0, 246.94, 329.63];
let ctx: AudioContext | null = null;
const cache = new Map<number, AudioBuffer>();

function pluckBuffer(a: AudioContext, freq: number) {
  const key = Math.round(freq * 100);
  const hit = cache.get(key);
  if (hit) return hit;
  const sr = a.sampleRate;
  const len = Math.floor(sr * 2.6);
  const buf = a.createBuffer(1, len, sr);
  const out = buf.getChannelData(0);
  const n = Math.max(2, Math.round(sr / freq));
  const ring = new Float32Array(n);
  for (let i = 0; i < n; i++) ring[i] = Math.random() * 2 - 1;
  const decay = 0.4965 + Math.min(0.0034, freq / 120000);
  let idx = 0;
  for (let i = 0; i < len; i++) {
    const next = (idx + 1) % n;
    const v = ring[idx];
    out[i] = v;
    ring[idx] = decay * (v + ring[next]);
    idx = next;
  }
  cache.set(key, buf);
  return buf;
}

/** Toca o acorde como uma palhetada para baixo (Karplus-Strong). */
export function strum(frets: string, capo = 0, down = true) {
  ctx ??= new AudioContext();
  const a = ctx;
  if (a.state === "suspended") a.resume();
  const f = parseFrets(frets);
  const master = a.createGain();
  master.gain.value = 0.32;
  const lp = a.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 4200;
  master.connect(lp).connect(a.destination);
  const order = down ? [0, 1, 2, 3, 4, 5] : [5, 4, 3, 2, 1, 0];
  order.forEach((s, i) => {
    const fr = f[s];
    if (fr === null || fr === undefined || isNaN(fr)) return;
    const src = a.createBufferSource();
    src.buffer = pluckBuffer(a, OPEN[s] * Math.pow(2, (fr + capo) / 12));
    const g = a.createGain();
    g.gain.value = 0.9 - s * 0.04;
    src.connect(g).connect(master);
    src.start(a.currentTime + i * 0.028);
  });
}

/* ---------- Transposição ---------- */
const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
function shiftNote(n: string, by: number, preferFlat: boolean) {
  const i = SHARP.indexOf(n) >= 0 ? SHARP.indexOf(n) : FLAT.indexOf(n);
  if (i < 0) return n;
  const j = (((i + by) % 12) + 12) % 12;
  return (preferFlat ? FLAT : SHARP)[j];
}
export function transposeChord(ch: string, by: number) {
  if (!by) return ch;
  return ch.replace(/([A-G](?:#|b)?)/g, (m) => shiftNote(m, by, m.includes("b")));
}
export function transposeText(content: string, by: number) {
  return content.replace(/\[([^\]]+)\]/g, (_m, c) => `[${transposeChord(c, by)}]`);
}

export type Segment = { chord?: string; text: string };
export type Line = { kind: "section"; text: string } | { kind: "line"; segs: Segment[] } | { kind: "blank" };
export function parseSong(content: string): Line[] {
  return content.split(/\r?\n/).map((raw): Line => {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) return { kind: "blank" };
    const sec = line.match(/^\{(.+)\}$/);
    if (sec) return { kind: "section", text: sec[1] };
    const segs: Segment[] = [];
    const re = /\[([^\]]+)\]/g;
    let last = 0, m: RegExpExecArray | null, pending: string | undefined;
    while ((m = re.exec(line))) {
      const before = line.slice(last, m.index);
      if (before || pending) segs.push({ chord: pending, text: before });
      pending = m[1];
      last = m.index + m[0].length;
    }
    segs.push({ chord: pending, text: line.slice(last) });
    return { kind: "line", segs: segs.filter((s) => s.chord || s.text) };
  });
}
export const chordsIn = (content: string) => [...new Set([...content.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]))];
