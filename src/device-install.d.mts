export type InstallState = "native"|"standalone"|"added"|"insecure"|"busy"|"prompt"|"manual";
export type InstallResult = "accepted"|"dismissed"|"failed"|"unavailable";
export function createInstallController(win: Window, options?: {native?:boolean}): {
  state():InstallState;
  subscribe(fn:()=>void):()=>void;
  install():Promise<InstallResult>;
  dispose():void;
};
export const installMessages: Record<InstallState,string>;
export const installResults: Record<InstallResult,string>;
