export type MobileModuleKey = "capture"|"documents"|"chat"|"memory"|"voice"|"archives"|"alerts";
export type MobileCapabilities={schema:1;capture:true;documents:true;chatModel:string|null;memory:boolean;voice:boolean;archives:boolean;alerts:boolean};
export const mobileModules:ReadonlyArray<Readonly<{key:MobileModuleKey;label:string;target:string;local?:boolean}>>;
export function mobileCapabilities(device:{chatModel?:string|null;memoryAllowed?:boolean;voiceAllowed?:boolean;archiveReadAllowed?:boolean;alertsAllowed?:boolean}):MobileCapabilities;
export function isMobileModuleAllowed(c:MobileCapabilities|null,key:MobileModuleKey):boolean;
