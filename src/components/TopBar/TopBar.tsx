import { Ellipsis, PanelLeft, PanelRight, Play, ScrollText, Square } from "lucide-react";
import { uiActions } from "../../app/appStore";
import { APP_NAME } from "../../app/appInfo";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { VaultIndicator } from "../Vault/VaultIndicator";
import { CommandButton } from "./CommandButton";
import { MenuBar } from "./MenuBar";
import styles from "./TopBar.module.css";

export interface TopBarProps {
  mobile: boolean;
}

/**
 * Desktop: explorer toggle, title, menu bar, preview toggle.
 * Mobile: explorer toggle, title, preview toggle, More (opens the menu drawer).
 * Run and Stop sit beside the title on both layouts; Desktop also shows the Userscript Editor button (mobile reaches it through the menu drawer).
 */
export function TopBar({ mobile }: TopBarProps) {
  const { store } = useAppServices();
  const explorerOpen = useStoreSelector((s) => s.layout.explorerOpen);
  const previewOpen = useStoreSelector((s) => s.layout.previewOpen);
  const menuOpen = useStoreSelector((s) => s.ui.mobileMenuOpen);
  // Run/Stop enabled states depend on these; subscribing re-renders the buttons when they change.
  useStoreSelector((s) => s.execution.status);
  useStoreSelector((s) => s.execution.workerActive);
  useStoreSelector((s) => s.workspace.activeFileId);
  useStoreSelector((s) => s.projects.nodes);
  useStoreSelector((s) => s.settings.entryFile);

  return (
    <header className={styles.bar}>
      <CommandButton
        commandId="view.toggleExplorer"
        pressed={explorerOpen}
        icon={<PanelLeft size={20} aria-hidden="true" />}
      />
      <h1 className={styles.title}>{APP_NAME}</h1>
      {!mobile && <MenuBar />}
      <span className={styles.spacer} />
      <VaultIndicator />
      {!mobile && <CommandButton commandId="userscript.openEditor" icon={<ScrollText size={20} aria-hidden="true" />} />}
      <CommandButton commandId="run.run" icon={<Play size={20} aria-hidden="true" />} />
      <CommandButton commandId="run.stop" icon={<Square size={20} aria-hidden="true" />} />
      <CommandButton
        commandId="view.togglePreview"
        pressed={previewOpen}
        icon={<PanelRight size={20} aria-hidden="true" />}
      />
      {mobile && (
        <button
          type="button"
          className={styles.iconButton}
          aria-label="More"
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          onClick={() => uiActions.setMobileMenuOpen(store, !menuOpen)}
        >
          <Ellipsis size={20} aria-hidden="true" />
        </button>
      )}
    </header>
  );
}
