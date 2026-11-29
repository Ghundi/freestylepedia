<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import AppButton from '@/components/ui/AppButton.vue'
import AppDialog from '@/components/ui/AppDialog.vue'
import { applyProgress, countMarks, readProgress, usePendingImport, type ImportMode } from '@/scripts/transfer'

// Progress from another device (a transfer link or a typed code) when this device has progress of its own:
// the user picks replace or merge. Also reports a transfer link whose code cannot be read.
const { t } = useI18n()
const pending = usePendingImport()

const open = computed({
  get: () => pending.value !== null,
  set: (value: boolean) => { if (!value) pending.value = null },
})
const here = computed(() => countMarks(readProgress()))
const incoming = computed(() => pending.value?.progress ? countMarks(pending.value.progress) : null)

function choose(mode: ImportMode) {
  if (pending.value?.progress) applyProgress(pending.value.progress, mode)
  pending.value = null
}
</script>

<template>
  <AppDialog v-model:open="open" :title="t('myProgress.importTitle')">
    <div v-if="incoming" class="body">
      <p class="info">{{ t('myProgress.importInfo') }}</p>
      <dl class="compare">
        <dt>{{ t('myProgress.importHere') }}</dt>
        <dd>{{ t('myProgress.importCounts', here) }}</dd>
        <dt>{{ t('myProgress.importIncoming') }}</dt>
        <dd>{{ t('myProgress.importCounts', incoming) }}</dd>
      </dl>
      <div class="choice">
        <AppButton variant="primary" @click="choose('merge')">{{ t('myProgress.merge') }}</AppButton>
        <p>{{ t('myProgress.mergeInfo') }}</p>
      </div>
      <div class="choice">
        <AppButton @click="choose('replace')">{{ t('myProgress.replace') }}</AppButton>
        <p>{{ t('myProgress.replaceInfo') }}</p>
      </div>
    </div>
    <p v-else-if="pending" class="info" role="alert">
      {{ t(pending.problem === 'version' ? 'myProgress.codeNewer' : 'myProgress.codeInvalid') }}
    </p>
  </AppDialog>
</template>

<style scoped>
.body { display: flex; flex-direction: column; gap: var(--space-4); }
.info { margin: 0; }
.compare { margin: 0; display: grid; gap: var(--space-1) var(--space-4); grid-template-columns: auto 1fr; }
.compare dt { font-weight: 600; }
.compare dd { margin: 0; color: var(--text-muted); font-variant-numeric: tabular-nums; }
@media (max-width: 480px) {
  .compare { grid-template-columns: 1fr; }
  .compare dd + dt { margin-top: var(--space-2); }
}
.choice { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-2); }
.choice p { margin: 0; font-size: var(--t-sm); color: var(--text-muted); }
</style>
