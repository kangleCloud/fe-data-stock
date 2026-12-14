<script setup lang="ts">
import { Check, Monitor, Moon, Sunny } from "@element-plus/icons-vue";
import { useThemeStore } from "@/stores/theme";

const theme = useThemeStore();
const choices = {
  light: { label: "浅色", icon: Sunny },
  dark: { label: "深色", icon: Moon },
  system: { label: "跟随系统", icon: Monitor },
};
</script>

<template>
  <el-dropdown trigger="click" placement="bottom-end" popper-class="admin-theme-menu" @command="theme.select">
    <button
      type="button"
      class="theme-switch"
      :aria-label="`外观设置，当前${choices[theme.mode].label}`"
      :title="`外观设置 · ${choices[theme.mode].label}`"
    >
      <el-icon :size="20"><component :is="choices[theme.mode].icon" /></el-icon>
      <slot />
    </button>
    <template #dropdown>
      <el-dropdown-menu>
        <el-dropdown-item
          v-for="(choice, key) in choices"
          :key="key"
          :command="key"
          :icon="choice.icon"
          class="theme-choice"
          :aria-current="theme.mode === key"
        >
          {{ choice.label }}
          <el-icon v-if="theme.mode === key" class="theme-check"><Check /></el-icon>
        </el-dropdown-item>
      </el-dropdown-menu>
    </template>
  </el-dropdown>
</template>

<style scoped>
.theme-switch {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 44px;
  min-height: 44px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 14px;
  cursor: pointer;
}

.theme-switch:hover,
.theme-switch:focus-visible {
  color: var(--color-primary);
  background: var(--color-primary-soft);
}

:global(.admin-theme-menu .theme-choice[aria-current="true"]) {
  color: var(--color-primary);
  background: var(--color-primary-soft);
}

:global(.admin-theme-menu .theme-choice) {
  min-width: 152px;
  min-height: 44px;
}

:global(.admin-theme-menu .theme-check) {
  margin-inline: auto 0;
}
</style>
