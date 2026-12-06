import type { NavKeyId } from "./navKeys";

export const NAV_KEYS: readonly { id: NavKeyId; name: string }[] = [
  { id: "left", name: "Left" },
  { id: "right", name: "Right" },
  { id: "up", name: "Up" },
  { id: "down", name: "Down" },
  { id: "delete", name: "Delete" },
  { id: "home", name: "Home" },
  { id: "end", name: "End" },
  { id: "pageUp", name: "Page Up" },
  { id: "pageDown", name: "Page Down" },
];
