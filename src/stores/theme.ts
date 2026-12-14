import { useEventListener, usePreferredDark } from "@vueuse/core";
import { defineStore } from "pinia";
import { computed, ref, watch } from "vue";

export type ThemeMode = "light" | "dark" | "system";

const storageKey = "vita-stock-admin:theme";

function readMode(): ThemeMode {
  try {
    const value = localStorage.getItem(storageKey);
    if (value === "light" || value === "dark") return value;
  } catch {
    // Private browsing can disable storage. Keep the choice in memory.
  }
  return "system";
}

export const useThemeStore = defineStore("adminTheme", () => {
  const mode = ref(readMode());
  const systemDark = usePreferredDark();
  const dark = computed(() => mode.value === "system" ? systemDark.value : mode.value === "dark");

  watch(dark, (active) => {
    const root = document.documentElement;
    root.classList.toggle("dark", active);
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      "content", getComputedStyle(root).getPropertyValue("--color-background").trim(),
    );
  }, { immediate: true, flush: "sync" });

  useEventListener(window, "storage", (event) => {
    if (event.key === storageKey || event.key === null) mode.value = readMode();
  });

  function select(value: ThemeMode) {
    mode.value = value;
    try {
      localStorage.setItem(storageKey, value);
    } catch {
      // The active theme still applies to this tab.
    }
  }

  return { mode, dark, select };
});
