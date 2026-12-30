import { Sparkles, Compass, Scale, CircleDollarSign, Crown, BookOpen, HeartHandshake, Music2, LayoutGrid, Globe, Car, Sun, Bell, AppWindow, Settings, MoonStar, ArrowUpRight, LayoutDashboard, MessagesSquare } from "lucide-react";
import { useApp, type ModuleId } from "../store";
import { androidBridge } from "../api";
import { isAndroid, isDesktop } from "../net";
import { arcanaArt, visibleArcana } from "../tarot";
const symbols: Partial<Record<ModuleId, typeof Sparkles>> = {
  nucleo: Sparkles, mapas: Compass, obrigacoes: Scale, financas: CircleDollarSign,
  trabalho: Crown, captura: BookOpen, contatos: HeartHandshake, conversas: MessagesSquare, espiritualidade: BookOpen, musica: Music2,
  paineis: LayoutGrid, geografia: Globe, veiculos: Car, mamon: Sun,
  autopilot: Bell, apps: AppWindow, sistema: Settings,
};
function Art({ Icon, module }: { Icon: typeof Sparkles; module: ModuleId | "chatgpt" }) {
  return <span className="arcana-art" data-art={arcanaArt(module)} aria-hidden="true"><span className="arcana-orbit"><Icon size={38} strokeWidth={1.15}/></span></span>;
}
export default function TarotDeck() {
  const { go, settings, theme, setTheme } = useApp();
  return <section className="tarot-section" aria-label="Navegação da Central">
    <header className="tarot-heading">
      <div><h2>{theme === "tarot" ? "Suas cartas" : "Central clássica"}</h2>{theme === "tarot" && <p className="small muted">Escolha uma carta para abrir o módulo.</p>}</div>
      <button type="button" className="btn btn-ghost btn-sm" data-testid="theme-toggle" onClick={() => setTheme(theme === "tarot" ? "classic" : "tarot")}>
        {theme === "tarot" ? <LayoutDashboard size={15}/> : <MoonStar size={15}/>} {theme === "tarot" ? "Modo clássico" : "Modo tarot"}
      </button>
    </header>
    {theme === "tarot" && <div className="arcana-grid" data-testid="tarot-deck">
      {isAndroid && <button className="arcana-card arcana-gold" onClick={() => androidBridge()?.openBrowser()}><span className="arcana-name">A Lua</span><Art Icon={MoonStar} module="chatgpt"/><strong>ChatGPT</strong><span className="arcana-detail">Navegador interno</span><ArrowUpRight size={14} className="arcana-arrow" aria-hidden/></button>}
      {!isAndroid && isDesktop && <a className="arcana-card arcana-gold" href="/chatgpt-workspace.html"><span className="arcana-name">A Lua</span><Art Icon={MoonStar} module="chatgpt"/><strong>ChatGPT</strong><span className="arcana-detail">Conversa vinculada</span><ArrowUpRight size={14} className="arcana-arrow" aria-hidden/></a>}
      {visibleArcana(isDesktop, settings.hiddenModules).map(card => <button key={card.module} className={"arcana-card arcana-" + card.tone} data-module={card.module} onClick={() => go({ module: card.module })}>
        <span className="arcana-name">{card.arcana}</span><Art Icon={symbols[card.module] ?? Sparkles} module={card.module}/>
        <strong>{card.module === "nucleo" ? settings.assistantName || card.label : card.label}</strong><span className="arcana-detail">{isAndroid && card.module === "apps" ? "Registros de aplicativos" : isAndroid && card.module === "sistema" ? "Dados locais e informações" : card.detail}</span><ArrowUpRight size={14} className="arcana-arrow" aria-hidden/>
      </button>)}
    </div>}
  </section>;
}
