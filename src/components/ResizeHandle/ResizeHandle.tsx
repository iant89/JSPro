import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import styles from "./ResizeHandle.module.css";

export interface ResizeHandleProps {
  /** "vertical" is a vertical bar that resizes width; "horizontal" resizes height. */
  orientation: "vertical" | "horizontal";
  value: number;
  min: number;
  max: number;
  /** True when dragging toward the origin (left/up) grows the panel. */
  invert?: boolean;
  label: string;
  onChange: (value: number) => void;
}

const KEY_STEP = 16;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Pointer-driven (mouse, touch, pen) and keyboard-operable resize separator. */
export function ResizeHandle({ orientation, value, min, max, invert = false, label, onChange }: ResizeHandleProps) {
  const drag = useRef<{ start: number; startValue: number; pointerId: number } | null>(null);
  const isVertical = orientation === "vertical";
  const sign = invert ? -1 : 1;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      start: isVertical ? event.clientX : event.clientY,
      startValue: value,
      pointerId: event.pointerId,
    };
    event.preventDefault();
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d === null || d.pointerId !== event.pointerId) return;
    const pos = isVertical ? event.clientX : event.clientY;
    onChange(clamp(d.startValue + sign * (pos - d.start), min, max));
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const grow = isVertical ? (invert ? "ArrowLeft" : "ArrowRight") : invert ? "ArrowUp" : "ArrowDown";
    const shrink = isVertical ? (invert ? "ArrowRight" : "ArrowLeft") : invert ? "ArrowDown" : "ArrowUp";
    let next: number | null = null;
    if (event.key === grow) next = value + KEY_STEP;
    else if (event.key === shrink) next = value - KEY_STEP;
    else if (event.key === "Home") next = min;
    else if (event.key === "End") next = max;
    if (next === null) return;
    event.preventDefault();
    onChange(clamp(next, min, max));
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={isVertical ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuenow={clamp(value, min, max)}
      aria-valuemin={min}
      aria-valuemax={max}
      className={`${styles.handle} ${isVertical ? styles.vertical : styles.horizontal}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
    />
  );
}
