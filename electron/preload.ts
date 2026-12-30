import { contextBridge, ipcRenderer, webFrame } from 'electron';

function clampZoomFactor(factor: number): number {
  if (!Number.isFinite(factor)) return 1;
  return Math.min(1.5, Math.max(0.7, factor));
}

contextBridge.exposeInMainWorld('vaultplayDesktop', {
  isElectron: true,
  setZoomFactor(factor: number): void {
    webFrame.setZoomFactor(clampZoomFactor(factor));
  },
  getZoomFactor(): number {
    return webFrame.getZoomFactor();
  },
  openExternal(url: string): Promise<boolean> {
    return ipcRenderer.invoke('vaultplay:open-external', url);
  },
});
