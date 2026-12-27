// Shared installation lifecycle for the universal web shell and private PC gateway.
// Does not store identities, migrate data, or request permissions automatically.
export function createInstallController(win, {native=false}={}) {
  const subs=new Set();
  const media=["(display-mode: standalone)","(display-mode: window-controls-overlay)"].map(q=>win.matchMedia(q));
  let deferred=null, added=false, busy=false;
  const state=()=>native?"native":media.some(m=>m.matches)||win.navigator.standalone===true?"standalone":added?"added":!win.isSecureContext?"insecure":busy?"busy":deferred?"prompt":"manual";
  const notify=()=>subs.forEach(fn=>fn());
  const before=e=>{
    if(["native","standalone","added","insecure"].includes(state())||typeof e.prompt!=="function")return;
    e.preventDefault();deferred=e;notify();
  };
  const installed=()=>{added=true;deferred=null;notify();};
  const refresh=()=>notify();
  win.addEventListener("beforeinstallprompt",before);
  win.addEventListener("appinstalled",installed);
  win.addEventListener("pageshow",refresh);
  media.forEach(m=>m.addEventListener?.("change",refresh));
  return {
    state,
    subscribe(fn){subs.add(fn);return()=>{subs.delete(fn);};},
    async install(){
      if(state()!=="prompt")return "unavailable";
      const event=deferred;deferred=null;busy=true;notify();
      try{
        await event.prompt();
        const choice=await event.userChoice;
        // A choice is not proof that installation actually completed.
        return choice?.outcome==="accepted"?"accepted":"dismissed";
      }catch{return "failed";}
      finally{busy=false;notify();}
    },
    dispose(){win.removeEventListener("beforeinstallprompt",before);win.removeEventListener("appinstalled",installed);win.removeEventListener("pageshow",refresh);media.forEach(m=>m.removeEventListener?.("change",refresh));subs.clear();}
  };
}
export const installMessages={
  native:"Você está usando a janela do Plan-B com servidor local. Não precisa instalar pelo navegador.",
  standalone:"Plan-B aberto na janela instalada deste aparelho.",
  added:"Instalação confirmada pelo navegador. Abra o Plan-B pelo ícone do aparelho.",
  insecure:"A instalação pelo navegador exige HTTPS ou acesso local confiável. Use o endereço autorizado.",
  busy:"Aguardando a decisão na janela de instalação…",
  prompt:"Instale o Plan-B neste aparelho, sem baixar um ZIP.",
  manual:"Use o menu do navegador para instalar ou adicionar à tela inicial, se disponível."
};
export const installResults={
  accepted:"Pedido aceito. Aguarde a confirmação do navegador ou procure o ícone.",
  dismissed:"Instalação cancelada. Você pode continuar usando pelo navegador.",
  failed:"Não foi possível abrir o instalador. Use o menu do navegador.",
  unavailable:"O navegador não disponibilizou o instalador. Use o menu, se disponível."
};
