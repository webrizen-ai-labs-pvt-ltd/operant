import { useCallback, useEffect, useState } from "react";

/*
 * The animated 3D scene on the sign-in pages. "auto" plays it unless this device looks
 * low-powered (or the person asked for less motion or data); "on" and "off" are the person's
 * own choice, remembered on this device.
 */

export type SceneMode = "auto" | "on" | "off";

const KEY = "operant:sign-in-animation";
const EVENT = "operant:scene-mode";

export function readSceneMode(): SceneMode {
  try {
    const v = localStorage.getItem(KEY);
    return v === "on" || v === "off" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function writeSceneMode(mode: SceneMode) {
  try {
    if (mode === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, mode);
  } catch {
    // Storage unavailable: the choice lasts for this page only.
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: mode }));
}

export function useSceneMode(): [SceneMode, (mode: SceneMode) => void] {
  const [mode, setMode] = useState<SceneMode>(readSceneMode);
  useEffect(() => {
    const sync = () => setMode(readSceneMode());
    const local = (e: Event) => setMode((e as CustomEvent<SceneMode>).detail);
    window.addEventListener("storage", sync);
    window.addEventListener(EVENT, local);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(EVENT, local);
    };
  }, []);
  const set = useCallback((m: SceneMode) => {
    writeSceneMode(m);
    setMode(m);
  }, []);
  return [mode, set];
}

/** Why this device should get the still scene in "auto", or null when it can play the animation. */
export function stillSceneReason(): "reduced-motion" | "save-data" | "low-power" | null {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return "reduced-motion";
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return "save-data";
  const memory = nav.deviceMemory;
  const cores = nav.hardwareConcurrency;
  if ((memory !== undefined && memory <= 2) || (cores !== undefined && cores <= 2)) return "low-power";
  if (memory !== undefined && memory <= 4 && cores !== undefined && cores <= 4) return "low-power";
  return null;
}
