export const currencies=["USD","BRL","EUR","CAD"] as const;
export type Currency=typeof currencies[number];
export type Account={id:number;name:string;provider:string;kind:"ativo"|"passivo";currency:Currency;balanceCents:number;asOf:string;notes:string};
export type Rate={id:number;productId:string;name:string;currency:Currency;apyBps:number;feeMonthlyCents:number;capCents:number|null;fallbackBps:number|null;promoMonths:number;observedOn:string;validUntil:string;eligibility:"unknown"|"yes"|"no";sourceUrl:string;notes:string};
export const catalog=[
 ["Banking",["BANK_CHECKING:Checking","BANK_SAVINGS:Savings","BANK_PROMO:Savings promocional","BANK_PLUS:Savings Plus","BANK_VAULTS:Vaults","BANK_AUTO:Autopilot / Roundups","BANK_OD:Proteção de saldo","BANK_TRANSFERS:Transferências","BANK_CDS:CDs (monitorar disponibilidade)"]],
 ["Invest",["INVEST_CASH:Cash sweep","INVEST_STOCK:Ações e frações","INVEST_ETF:ETFs","INVEST_MUTUAL:Mutual funds","INVEST_ALT:Fundos alternativos","INVEST_IPO:IPO","INVEST_OPT:Opções","INVEST_MARGIN:Margin","INVEST_LENDING:Share lending","INVEST_DRIP:DRIP","INVEST_DCA:Aportes recorrentes","INVEST_ROBO:Robo Invest","INVEST_COMPOSER:Composer"]],
 ["Aposentadoria",["RET_TRAD:Traditional IRA","RET_ROTH:Roth IRA","RET_SEP:SEP IRA","RET_ROLL:Rollover IRA"]],
 ["Crypto",["CRYPTO_ASSET:Ativos digitais","CRYPTO_SOFIE:SoFi Earn (SOFIE)","CRYPTO_SOFID:SoFiUSD (SOFID)"]],
 ["Crédito e outros",["CREDIT_CARD:Cartões","LOAN_PERSONAL:Empréstimos pessoais","LOAN_STUDENT:Student loans","LOAN_AUTO:Financiamento auto","MORTGAGE:Mortgage e home equity","INSURANCE:Seguros","RELAY:Relay","COACH:Coach","BUSINESS:Business","WORK:SoFi at Work","MEMBERSHIP:SoFi Plus"]]
] as const;
export const rateProducts=["BANK_CHECKING","BANK_SAVINGS","BANK_PROMO","BANK_PLUS","BANK_VAULTS","INVEST_CASH","CRYPTO_SOFIE","BANK_CDS","OTHER"];
export function moneyInput(s:string):number|null{const v=s.trim().replace(",",".");if(!/^\d+(\.\d{1,2})?$/.test(v))return null;const n=Math.round(Number(v)*100);return Number.isSafeInteger(n)&&n<=100000000000000?n:null;}
export function summarize(accounts:Account[]){return currencies.map(currency=>{const a=accounts.filter(a=>a.currency===currency);const assets=a.filter(a=>a.kind==="ativo").reduce((s,a)=>s+a.balanceCents,0),debts=a.filter(a=>a.kind==="passivo").reduce((s,a)=>s+a.balanceCents,0);return {currency,assets,debts,net:assets-debts,count:a.length};}).filter(a=>a.count);}
export function freshness(r:Rate,today:string){return r.observedOn>today?"future":r.validUntil<today?"expired":"valid";}
export function estimateAnnual(principalCents:number,r:Rate){
 if(!Number.isSafeInteger(principalCents)||principalCents<0||principalCents>100000000000000)throw Error("Capital inválido");
 const tier=Math.min(principalCents,r.capCents??principalCents),rest=principalCents-tier,months=r.promoMonths;
 const first=(1+r.apyBps/10000)**(months/12),fallback=(1+(r.fallbackBps??r.apyBps)/10000);
 const growth=first*fallback**((12-months)/12);
 const grossCents=Math.round(tier*(growth-1)+rest*(fallback-1));
 const feesCents=r.feeMonthlyCents*12;return {grossCents,feesCents,netCents:grossCents-feesCents};
}
// Annual effective rate, contributions at month-end; no forecast, taxes or market execution.
export function compound(initial:number,monthly:number,annualBps:number,years:number){
 if(![initial,monthly].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000000000000)||!Number.isInteger(annualBps)||annualBps< -10000||annualBps>10000||!Number.isInteger(years)||years<1||years>50)throw Error("Parâmetros inválidos");
 const rate=(1+annualBps/10000)**(1/12)-1,months=years*12;
 let balance=initial;for(let i=0;i<months;i++)balance=balance*(1+rate)+monthly;
 const deposited=initial+monthly*months;if(!Number.isSafeInteger(Math.round(balance))||!Number.isSafeInteger(deposited))throw Error("Resultado excede limite numérico");
 return {balance:Math.round(balance),deposited,gain:Math.round(balance)-deposited};
}
