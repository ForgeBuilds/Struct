/*
 * Minimal typings for noVNC's RFB client (the package ships plain JS).
 * Only the surface the app uses is declared.
 */
declare module "@novnc/novnc" {
  export interface RFBOptions {
    shared?: boolean;
    credentials?: { password?: string; username?: string };
    repeaterID?: string;
    wsProtocols?: string[];
  }

  export default class RFB {
    constructor(target: HTMLElement, url: string, options?: RFBOptions);
    viewOnly: boolean;
    focusOnClick: boolean;
    clipViewport: boolean;
    dragViewport: boolean;
    scaleViewport: boolean;
    resizeSession: boolean;
    showDotCursor: boolean;
    background: string;
    qualityLevel: number;
    compressionLevel: number;
    disconnect(): void;
    sendCredentials(credentials: { password?: string; username?: string }): void;
    sendKey(keysym: number, code: string | null, down?: boolean): void;
    sendCtrlAltDel(): void;
    focus(): void;
    clipboardPasteFrom(text: string): void;
    addEventListener(
      type: "connect" | "disconnect" | "securityfailure" | "credentialsrequired" | "clipboard",
      listener: (event: Event) => void,
    ): void;
    removeEventListener(type: string, listener: (event: Event) => void): void;
  }
}
