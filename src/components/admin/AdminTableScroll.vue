<script setup lang="ts">
defineProps<{ label: string }>();
</script>

<template>
  <div class="admin-native-table" role="region" :aria-label="label">
    <el-scrollbar always :tabindex="0">
      <slot />
    </el-scrollbar>
  </div>
</template>
