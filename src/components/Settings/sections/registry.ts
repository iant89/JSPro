import { Bug, Code2, FileText, Palette, Settings2, ShieldCheck, Stethoscope, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import type { SettingsSectionId } from "../../../app/appStore";
import { AppearanceSection } from "./AppearanceSection";
import { DiagnosticsSection } from "./DiagnosticsSection";
import { EditorSection } from "./EditorSection";
import { FilesSection } from "./FilesSection";
import { GeneralSection } from "./GeneralSection";
import { RunSection } from "./RunSection";
import { SecuritySection } from "./SecuritySection";

export interface SettingsSectionDef {
  id: SettingsSectionId;
  label: string;
  Icon: LucideIcon;
  Component: ComponentType;
}

/** The Settings sections in display order (D-L). Add a section by adding a file here; the dialog needs no change. */
export const SETTINGS_SECTIONS: readonly SettingsSectionDef[] = [
  { id: "appearance", label: "Appearance", Icon: Palette, Component: AppearanceSection },
  { id: "editor", label: "Editor", Icon: Code2, Component: EditorSection },
  { id: "files", label: "Files", Icon: FileText, Component: FilesSection },
  { id: "run", label: "Run & Debug", Icon: Bug, Component: RunSection },
  { id: "diagnostics", label: "Diagnostics", Icon: Stethoscope, Component: DiagnosticsSection },
  { id: "security", label: "Security", Icon: ShieldCheck, Component: SecuritySection },
  { id: "general", label: "General", Icon: Settings2, Component: GeneralSection },
];

export function findSettingsSection(id: SettingsSectionId): SettingsSectionDef {
  return SETTINGS_SECTIONS.find((s) => s.id === id) ?? SETTINGS_SECTIONS[0]!;
}
