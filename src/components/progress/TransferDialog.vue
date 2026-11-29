<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { mdiCheck, mdiContentCopy, mdiSwapHorizontal } from '@mdi/js'
import AppButton from '@/components/ui/AppButton.vue'
import AppDialog from '@/components/ui/AppDialog.vue'
import Qrcode from '@/components/qrcode.vue'
import { useIrrelevantStore, useMasteredStore, useTodoStore } from '@/scripts/store'
import { useCopy } from '@/scripts/useCopy'

const { t, locale } = useI18n()
const mastered = useMasteredStore()
const todo = useTodoStore()
const irrelevant = useIrrelevantStore()

const open = ref(false)
const url = ref('')
const { copied, failed, copy, reset } = useCopy(() => url.value)

async function show() {
  // Built on click: the lists change while the page is open.
  // not-interested marks only when there are some, so the QR code stays as small as before for everyone else
  const skipped = irrelevant.getHash()
  url.value = `${location.origin}${import.meta.env.BASE_URL}${locale.value}/?todo=${todo.getHash()}&mastered=${mastered.getHash()}`
    + (skipped ? `&irrelevant=${skipped}` : '')
  reset()
  open.value = true
  await copy()
}
</script>

<template>
  <AppButton :icon="mdiSwapHorizontal" @click="show">{{ t('myProgress.transferProgress') }}</AppButton>
  <AppDialog v-model:open="open" :title="t('myProgress.transferProgress')">
    <div class="body">
      <p class="info">{{ t('myProgress.transferInfo') }}</p>
      <div class="qr"><Qrcode v-if="url" :text="url" :size="200" /></div>
      <p class="link">{{ url }}</p>
      <AppButton :icon="copied ? mdiCheck : mdiContentCopy" @click="copy">
        <span aria-live="polite">{{ copied ? t('share.copied') : t('share.copy') }}</span>
      </AppButton>
      <p v-if="failed" class="fail" role="status">{{ t('share.copyFailed') }}</p>
    </div>
  </AppDialog>
</template>

<style scoped>
.body { display: flex; flex-direction: column; align-items: center; gap: var(--space-4); }
.info { margin: 0; align-self: stretch; color: var(--text-muted); }
/* Black on white stays scannable in the dark theme. */
.fail { align-self: stretch; margin: 0; color: var(--text-muted); font-size: var(--t-sm); }
.qr { padding: var(--space-3); background: #fff; border-radius: var(--radius-m); line-height: 0; }
.link {
  align-self: stretch;
  margin: 0;
  padding: var(--space-3);
  border-radius: var(--radius-s);
  background: var(--surface-2);
  font-size: var(--t-sm);
  overflow-wrap: anywhere;
  user-select: all;
}
</style>
