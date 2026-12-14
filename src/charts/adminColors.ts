import { computed } from "vue";
import { pinia } from "@/stores";
import { useThemeStore } from "@/stores/theme";

// Canvas cannot resolve CSS variables. Re-read the active palette on theme changes.
export const adminColors = computed(() => {
  const dark = useThemeStore(pinia).dark;
  const style = getComputedStyle(document.documentElement);
  const color = (name: string) => style.getPropertyValue("--color-" + name).trim();
  const text = color("text-secondary");
  const border = color("border");
  return {
    rise: color("danger"),
    fall: color("success"),
    text,
    palette: [color("primary"), color("success"), color("warning"), color("danger"),
      ...(dark ? ["#bf9cff", "#49c8ec"] : ["#7954cf", "#087e9e"])],
    axis: {
      nameTextStyle: { color: text },
      axisLine: { lineStyle: { color: color("control-border") } },
    },
    splitLine: { lineStyle: { color: border } },
    tooltip: {
      backgroundColor: color("surface"),
      borderColor: border,
      textStyle: { color: color("text") },
    },
  };
});
