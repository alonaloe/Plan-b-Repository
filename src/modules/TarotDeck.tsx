import { LayoutDashboard, MoonStar } from "lucide-react";
import { useApp } from "../store";
import { androidBridge } from "../api";
import { isAndroid, isDesktop } from "../net";
import { arcanaArt, visibleArcana, type ArcanaModule } from "../tarot";

const illustrations = import.meta.glob<string>("../assets/tarot/*.webp", {
  eager: true, query: "?url", import: "default",
});

function CardContent({ module, arcana, label, detail }: {
  module: ArcanaModule | "chatgpt"; arcana: string; label: string; detail: string;
}) {
  const art = arcanaArt(module);
  return <>
    <span className="arcana-name">{arcana}</span>
    <img className="arcana-art" data-art={art} src={illustrations[`../assets/tarot/${art}.webp`]} alt="" width={320} height={320} decoding="async" />
    <strong className="arcana-label">{label}</strong>
    <span className="arcana-detail">{detail}</span>
  </>;
}

export default function TarotDeck() {
  const { go, settings, theme, setTheme } = useApp();
  return <section className="tarot-section" aria-label="Navegação da Central">
    <header className="tarot-heading">
      <h2>{theme === "tarot" ? "Suas cartas" : "Central clássica"}</h2>
      <button type="button" className="btn btn-ghost btn-sm" data-testid="theme-toggle" onClick={() => setTheme(theme === "tarot" ? "classic" : "tarot")}>
        {theme === "tarot" ? <LayoutDashboard size={15}/> : <MoonStar size={15}/>} {theme === "tarot" ? "Modo clássico" : "Modo tarot"}
      </button>
    </header>
    {theme === "tarot" && <div className="arcana-grid" data-testid="tarot-deck">
      {isAndroid && <button type="button" data-module="chatgpt" className="arcana-card arcana-gold" onClick={() => androidBridge()?.openBrowser()}><CardContent module="chatgpt" arcana="A Lua" label="ChatGPT" detail="Navegador interno"/></button>}
      {!isAndroid && isDesktop && <a data-module="chatgpt" className="arcana-card arcana-gold" href="/chatgpt-workspace.html"><CardContent module="chatgpt" arcana="A Lua" label="ChatGPT" detail="Conversa vinculada"/></a>}
      {visibleArcana(isDesktop, settings.hiddenModules).map(card => <button type="button" key={card.module} className={"arcana-card arcana-" + card.tone} data-module={card.module} onClick={() => go({ module: card.module })}>
        <CardContent module={card.module} arcana={card.arcana} label={card.module === "nucleo" ? settings.assistantName || card.label : card.label} detail={isAndroid && card.module === "apps" ? "Registros de aplicativos" : isAndroid && card.module === "sistema" ? "Dados locais e informações" : card.detail}/>
      </button>)}
    </div>}
  </section>;
}
