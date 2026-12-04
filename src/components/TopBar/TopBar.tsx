import { Ellipsis, PanelLeft, PanelRight } from "lucide-react";
import { uiActions } from "../../app/appStore";
import { APP_NAME } from "../../app/appInfo";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { CommandButton } from "./CommandButton";
import { MenuBar } from "./MenuBar";
import styles from "./TopBar.module.css";

export interface TopBarProps {
  mobile: boolean;
}

/**
 * Desktop: explorer toggle, title, menu bar, preview toggle.
 * Mobile: explorer toggle, title, preview toggle, More (opens the menu drawer).
 * Run/Stop/Userscript controls are added with their commands (Phase 4+), not before.
 */
export function TopBar({ mobile }: TopBarProps) {
  const { store } = useAppServices();
  const explorerOpen = useStoreSelector((s) => s.layout.explorerOpen);
  const previewOpen = useStoreSelector((s) => s.layout.previewOpen);
  const menuOpen = useStoreSelector((s) => s.ui.mobileMenuOpen);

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
