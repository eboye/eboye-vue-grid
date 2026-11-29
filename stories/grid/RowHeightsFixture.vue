<script setup lang="ts">
import { VGrid, columnPinningFeature, virtualScrollingFeature } from '@nocopypaste/vue-grid'
import { ref } from 'vue'

defineProps<{ virtual?: boolean }>()

interface Task {
  id: number
  name: string
}

const rows: Task[] = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `Task ${i + 1}` }))
const columns = [
  { key: 'name', header: 'Task', pinned: 'left', width: '8rem' },
  { key: 'steps', header: 'Steps', width: '11rem' },
  { key: 'notes', header: 'Notes', width: '11rem' },
  { key: 'reference', header: 'Reference', width: '14rem' },
] as const
const showSteps = ref(false)
const showNotes = ref(false)
const rowHeight = (row: Task) => (row.id === 5 ? 'auto' : 32)
</script>

<template>
  <VGrid
    :rows="rows"
    :columns="columns"
    :features="[columnPinningFeature, virtualScrollingFeature]"
    row-key="id"
    :row-height="rowHeight"
    :virtual="virtual ? { rowHeight: 40 } : false"
    aria-label="Task list"
    class="task-list"
    :class="{ 'task-list-virtual': virtual }"
  >
    <template #cell-steps="{ row }">
      <div v-if="row.id === 5">
        <button type="button" :aria-expanded="showSteps" @click="showSteps = !showSteps">
          Steps
        </button>
        <ul v-if="showSteps">
          <li>Draft</li>
          <li>Review</li>
          <li>Approve</li>
        </ul>
      </div>
    </template>
    <template #cell-notes="{ row }">
      <div v-if="row.id === 5">
        <button type="button" :aria-expanded="showNotes" @click="showNotes = !showNotes">
          Notes
        </button>
        <ul v-if="showNotes">
          <li>Scope</li>
          <li>Owner</li>
          <li>Timing</li>
          <li>Dependencies</li>
          <li>Follow-up</li>
        </ul>
      </div>
    </template>
  </VGrid>
</template>

<style scoped>
.task-list {
  inline-size: min(100%, 36rem);
}

.task-list-virtual {
  block-size: 15rem;
}
</style>
