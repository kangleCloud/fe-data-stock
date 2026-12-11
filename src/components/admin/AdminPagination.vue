<script setup lang="ts">
const props = defineProps<{
  currentPage: number;
  pageSize: number;
  total: number;
  label: string;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  "update:currentPage": [page: number];
  "update:pageSize": [size: number];
  change: [];
}>();

function changePage(page: number) {
  if (page === props.currentPage) return;
  emit("update:currentPage", page);
  emit("change");
}

function changeSize(size: number) {
  if (size === props.pageSize) return;
  const lastPage = Math.max(1, Math.ceil(props.total / size));
  emit("update:pageSize", size);
  if (props.currentPage > lastPage) emit("update:currentPage", lastPage);
  emit("change");
}
</script>

<template>
  <nav class="pagination-bar" :aria-label="label">
    <el-pagination
      class="admin-pagination"
      :current-page="currentPage"
      :page-size="pageSize"
      :total="total"
      :disabled="disabled"
      :page-sizes="[10, 20, 50, 100]"
      :pager-count="5"
      layout="total, sizes, prev, pager, next, jumper"
      @current-change="changePage"
      @size-change="changeSize"
    />
  </nav>
</template>
