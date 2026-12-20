/* Voz do Núcleo: reconhecimento (pt-BR) e fala com voz feminina quando disponível. */
type Rec = any;

export const voiceSupported = () =>
  typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

export function listen(opts: { onPartial?: (t: string) => void; onFinal: (t: string) => void; onEnd: () => void; onError?: (e: string) => void }) {
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!Ctor) {
    opts.onError?.("Reconhecimento de voz indisponível neste navegador. Use Chrome ou Edge.");
    opts.onEnd();
    return () => {};
  }
  const rec: Rec = new Ctor();
  rec.lang = "pt-BR";
  rec.interimResults = true;
  rec.continuous = false;
  let finalText = "";
  rec.onresult = (ev: any) => {
    let interim = "";
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    opts.onPartial?.((finalText + " " + interim).trim());
  };
  rec.onerror = (ev: any) => {
    if (ev.error !== "no-speech" && ev.error !== "aborted") opts.onError?.(ev.error === "not-allowed" ? "Permita o uso do microfone para falar com o Núcleo." : `Erro de voz: ${ev.error}`);
  };
  rec.onend = () => {
    if (finalText.trim()) opts.onFinal(finalText.trim());
    opts.onEnd();
  };
  rec.start();
  return () => rec.stop();
}

let cachedVoice: SpeechSynthesisVoice | null = null;
function pickVoice() {
  if (cachedVoice) return cachedVoice;
  const voices = speechSynthesis.getVoices();
  const pt = voices.filter((v) => v.lang.toLowerCase().startsWith("pt"));
  const female = /francisca|maria|luciana|vit[oó]ria|thalita|helo[ií]sa|camila|fernanda|raquel|joana|female|feminina|google português/i;
  cachedVoice =
    pt.find((v) => v.lang.toLowerCase() === "pt-br" && female.test(v.name)) ??
    pt.find((v) => female.test(v.name)) ??
    pt.find((v) => v.lang.toLowerCase() === "pt-br") ??
    pt[0] ?? null;
  return cachedVoice;
}
if (typeof window !== "undefined" && "speechSynthesis" in window) {
  speechSynthesis.onvoiceschanged = () => { cachedVoice = null; pickVoice(); };
}

let rate = 1.04;
export const setVoiceRate = (r: number) => { if (r >= 0.6 && r <= 1.6) rate = r; };

export function speak(text: string, onEnd?: () => void) {
  if (!("speechSynthesis" in window)) return onEnd?.();
  speechSynthesis.cancel();
  const clean = text
    .replace(/```[\s\S]*?```/g, " (código na tela) ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/[*_#`>|]/g, "")
    .replace(/\s+-\s+/g, ". ")
    .slice(0, 1200);
  const u = new SpeechSynthesisUtterance(clean);
  const v = pickVoice();
  if (v) u.voice = v;
  u.lang = v?.lang ?? "pt-BR";
  u.rate = rate;
  u.pitch = 1.08;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  speechSynthesis.speak(u);
}
export const stopSpeaking = () => "speechSynthesis" in window && speechSynthesis.cancel();
