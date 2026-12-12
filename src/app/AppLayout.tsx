import { lazy, Suspense, useLayoutEffect, type CSSProperties } from "react";
import { LookupDialogsMount } from "../components/Dialogs/LookupDialogsMount";
import { AboutDialog } from "../components/Dialogs/AboutDialog";
import { ChoiceHost } from "../components/Dialogs/ChoiceHost";
import { ConfirmHost } from "../components/Dialogs/ConfirmHost";
import { NamePromptDialog } from "../components/Dialogs/NamePromptDialog";
import { VaultDialogMount } from "../components/Vault/VaultDialogMount";
import { ProjectDialogsMount } from "../components/Projects/ProjectDialogsMount";
import { CommitPushMount } from "../components/Git/CommitPushMount";
import { Drawer } from "../components/Drawer/Drawer";
import { BottomDock } from "../components/BottomDock/BottomDock";
import { EditorWorkspace } from "../components/Editor/EditorWorkspace";
import { FileExplorer } from "../components/FileExplorer/FileExplorer";
import { PreviewHandle, PreviewPanel } from "../components/PreviewPanel/PreviewPanel";
import { QuickSymbolToolbar } from "../components/QuickSymbolToolbar/QuickSymbolToolbar";
import { ResizeHandle } from "../components/ResizeHandle/ResizeHandle";
import { SettingsDialog } from "../components/Settings/SettingsDialog";
import { StorageBanner } from "../components/StorageBanner/StorageBanner";
import { StatusBar } from "../components/StatusBar/StatusBar";
import { UserscriptEditorHost } from "../components/UserscriptEditor/UserscriptEditorHost";
import { UpdateDialog } from "../components/Dialogs/UpdateDialog";
import { ToastHost } from "../components/Toasts/ToastHost";
import { MobileMenuDrawer } from "../components/TopBar/MobileMenuDrawer";
import { TopBar } from "../components/TopBar/TopBar";
import { useHideDockOnKeyboard } from "../hooks/useHideDockOnKeyboard";
import { useIsMobileLayout } from "../hooks/useMediaQuery";
import { useStoreSelector } from "../hooks/useStoreSelector";
import { useVisualViewport } from "../hooks/useVisualViewport";
import { effectiveEditorFontSize } from "../utils/fontSize";
import { LAYOUT_LIMITS } from "../services/layout/LayoutPersistence";
import { layoutActions, uiActions } from "./appStore";
import { useAppServices } from "./StoreContext";
import styles from "./AppLayout.module.css";

const NewFileDialog = lazy(() => import("../components/Dialogs/NewFileDialog").then((m) => ({ default: m.NewFileDialog })));

export function AppLayout() {
  const { store, commands } = useAppServices();
  const mobile = useIsMobileLayout();
  const viewport = useVisualViewport();
  const hideDock = useHideDockOnKeyboard(store, mobile, viewport.keyboardInset);
  const explorerOpen = useStoreSelector((s) => s.layout.explorerOpen);
  const explorerWidth = useStoreSelector((s) => s.layout.explorerWidth);
  const previewOpen = useStoreSelector((s) => s.layout.previewOpen);
  const previewWidth = useStoreSelector((s) => s.layout.previewWidth);
  const newFileOpen = useStoreSelector((s) => s.projectDialogs.newFileOpen);

  const editorFontSize = useStoreSelector((s) => s.settings.editorFontSize);
  const effectiveFontSize = effectiveEditorFontSize(editorFontSize, mobile).size;

  // Layout effect so the store knows the breakpoint before first paint.
  useLayoutEffect(() => {
    uiActions.setMobileLayout(store, mobile);
  }, [store, mobile]);

  const closeExplorer = () => void commands.execute("view.toggleExplorer");
  const closePreview = () => void commands.execute("view.togglePreview");
  const { explorerWidth: ew, previewWidth: pw } = LAYOUT_LIMITS;

  return (
    <div className={styles.shell} data-layout={mobile ? "mobile" : "desktop"}
      style={{ "--editor-font-size": `${effectiveFontSize}px` } as CSSProperties}
    >
      <TopBar mobile={mobile} />
      <StorageBanner />
      <div className={styles.workspace}>
        <div className={styles.main}>
          {!mobile && explorerOpen && (
            <>
              <aside className={styles.sidebar} style={{ width: explorerWidth }} aria-label="Explorer sidebar">
                <FileExplorer />
              </aside>
              <ResizeHandle
                orientation="vertical"
                label="Resize Explorer"
                value={explorerWidth}
                min={ew.min}
                max={ew.max}
                onChange={(value) => layoutActions.patch(store, { explorerWidth: value })}
              />
            </>
          )}
          <EditorWorkspace />
          {!mobile && previewOpen && (
            <>
              <ResizeHandle
                orientation="vertical"
                invert
                label="Resize Preview"
                value={previewWidth}
                min={pw.min}
                max={pw.max}
                onChange={(value) => layoutActions.patch(store, { previewWidth: value })}
              />
              <aside className={styles.preview} style={{ width: previewWidth }} aria-label="Preview sidebar">
                <PreviewPanel />
              </aside>
            </>
          )}
          {!mobile && !previewOpen && <PreviewHandle />}
        </div>
        <BottomDock availableHeight={viewport.height} hidden={hideDock} />
      </div>
      <StatusBar />
      <QuickSymbolToolbar />
      {mobile && explorerOpen && (
        <Drawer side="left" label="Explorer" onClose={closeExplorer}>
          <FileExplorer />
        </Drawer>
      )}
      {mobile && previewOpen && (
        <Drawer side="right" label="Preview" onClose={closePreview}>
          <PreviewPanel />
        </Drawer>
      )}
      {mobile && <MobileMenuDrawer />}
      <SettingsDialog />
      <UserscriptEditorHost />
      <AboutDialog />
      <ChoiceHost />
      <ConfirmHost />
      <NamePromptDialog />
      {newFileOpen && (
        <Suspense fallback={null}>
          <NewFileDialog />
        </Suspense>
      )}
      <ProjectDialogsMount />
      <LookupDialogsMount />
      <VaultDialogMount />
      <CommitPushMount />
      <UpdateDialog />
      <ToastHost />
    </div>
  );
}
