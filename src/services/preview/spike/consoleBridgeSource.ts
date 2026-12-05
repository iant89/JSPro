/**
 * P4-01 spike: the classic (non-module) script injected first into the preview
 * srcdoc. It forwards console.* and errors to the parent with a per-render
 * token. The iframe has an opaque origin, so the parent cannot check
 * `event.origin`; it checks `event.source` and the token instead.
 */
export const PREVIEW_MESSAGE_SOURCE = "jspro-preview";

export type PreviewLevel = "log" | "info" | "warn" | "error" | "debug";

export interface PreviewConsoleMessage {
  source: typeof PREVIEW_MESSAGE_SOURCE;
  token: string;
  type: "console" | "error";
  level: PreviewLevel;
  text: string;
}

export function consoleBridgeSource(token: string): string {
  const t = JSON.stringify(token);
  return `(function(){
var TOKEN=${t},SRC=${JSON.stringify(PREVIEW_MESSAGE_SOURCE)};
function fmt(v){
  if(typeof v==="string")return v;
  if(v instanceof Error)return v.name+": "+v.message;
  try{var j=JSON.stringify(v);return j===undefined?String(v):j;}catch(e){return String(v);}
}
function send(type,level,text){
  try{parent.postMessage({source:SRC,token:TOKEN,type:type,level:level,text:text},"*");}catch(e){}
}
["log","info","warn","error","debug"].forEach(function(level){
  var orig=console[level];
  console[level]=function(){
    send("console",level,Array.prototype.map.call(arguments,fmt).join(" "));
    if(orig)orig.apply(console,arguments);
  };
});
window.addEventListener("error",function(e){send("error","error",e.message||"Script error");});
window.addEventListener("unhandledrejection",function(e){send("error","error","Unhandled rejection: "+fmt(e.reason));});
})();`;
}

/** Parent side: accepts only messages from this iframe carrying this render's token. */
export function listenForPreviewMessages(
  frame: HTMLIFrameElement,
  token: string,
  onMessage: (m: PreviewConsoleMessage) => void,
): () => void {
  const handler = (e: MessageEvent): void => {
    if (e.source !== frame.contentWindow) return;
    const d = e.data as Partial<PreviewConsoleMessage> | null;
    if (d === null || typeof d !== "object") return;
    if (d.source !== PREVIEW_MESSAGE_SOURCE || d.token !== token) return;
    onMessage(d as PreviewConsoleMessage);
  };
  window.addEventListener("message", handler);
  return () => window.removeEventListener("message", handler);
}
