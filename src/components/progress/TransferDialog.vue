<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { mdiCheck, mdiContentCopy, mdiSwapHorizontal } from '@mdi/js'
import AppButton from '@/components/ui/AppButton.vue'
import AppDialog from '@/components/ui/AppDialog.vue'
import Qrcode from '@/components/qrcode.vue'
import { groupCode, ProgressCodeError } from '@/scripts/progressCode'
import { importCode, progressCode, progressLink } from '@/scripts/transfer'
import { useCopy } from '@/scripts/useCopy'

const { t, locale } = useI18n()
const inputId = useId()

const open = ref(false)
const url = ref('')
const code = ref('')
const grouped = computed(() => groupCode(code.value))
const link = useCopy(() => url.value)
const codeCopy = useCopy(() => grouped.value)

const input = ref('')
// the outcome of the last import, shown under the field
const status = ref<'' | 'applied' | 'same' | 'invalid' | 'newer'>('')
const STATUS_TEXT = {
  applied: 'myProgress.codeApplied',
  same: 'myProgress.codeSame',
  invalid: 'myProgress.codeInvalid',
  newer: 'myProgress.codeNewer',
} as const

async function show() {
  // Built on click: the lists change while the page is open.
  code.value = progressCode()
  url.value = progressLink(location.origin, import.meta.env.BASE_URL, locale.value)
  link.reset()
  codeCopy.reset()
  input.value = ''
  status.value = ''
  open.value = true
  await link.copy()
}

function submit() {
  if (!input.value.trim()) return
  try {
    const result = importCode(input.value)
    // with progress on both devices the import dialog asks replace or merge, in place of this one
    if (result === 'asked') open.value = false
    else {
      status.value = result
      code.value = progressCode()
      url.value = progressLink(location.origin, import.meta.env.BASE_URL, locale.value)
    }
  } catch (e) {
    if (!(e instanceof ProgressCodeError)) throw e
    status.value = e.problem === 'version' ? 'newer' : 'invalid'
  }
}
</script>

<template>
  <AppButton :icon="mdiSwapHorizontal" @click="show">{{ t('myProgress.transferProgress') }}</AppButton>
  <AppDialog v-model:open="open" :title="t('myProgress.transferProgress')">
    <div class="body">
      <p class="info">{{ t('myProgress.transferInfo') }}</p>
      <div class="qr"><Qrcode v-if="url" :text="url" :size="200" /></div>
      <p class="link">{{ url }}</p>
      <AppButton :icon="link.copied.value ? mdiCheck : mdiContentCopy" @click="link.copy">
        <span aria-live="polite">{{ link.copied.value ? t('share.copied') : t('share.copy') }}</span>
      </AppButton>
      <p v-if="link.failed.value" class="fail" role="status">{{ t('share.copyFailed') }}</p>

      <section class="part">
        <h3>{{ t('myProgress.codeTitle') }}</h3>
        <p class="code">{{ grouped }}</p>
        <AppButton :icon="codeCopy.copied.value ? mdiCheck : mdiContentCopy" @click="codeCopy.copy">
          <span aria-live="polite">{{ codeCopy.copied.value ? t('myProgress.codeCopied') : t('myProgress.copyCode') }}</span>
        </AppButton>
        <p v-if="codeCopy.failed.value" class="fail" role="status">{{ t('myProgress.codeCopyFailed') }}</p>
      </section>

      <section class="part">
        <h3>{{ t('myProgress.enterCodeTitle') }}</h3>
        <label :for="inputId" class="label">{{ t('myProgress.enterCodeLabel') }}</label>
        <textarea
          :id="inputId"
          v-model="input"
          class="input"
          rows="3"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          @input="status = ''"
        />
        <AppButton :disabled="!input.trim()" @click="submit">{{ t('myProgress.importCode') }}</AppButton>
        <p class="status" role="status">{{ status ? t(STATUS_TEXT[status]) : '' }}</p>
      </section>
    </div>
  </AppDialog>
</template>

<style scoped>
.body { display: flex; flex-direction: column; align-items: center; gap: var(--space-4); }
.info { margin: 0; align-self: stretch; color: var(--text-muted); }
.fail { align-self: stretch; margin: 0; color: var(--text-muted); font-size: var(--t-sm); }
/* Black on white stays scannable in the dark theme. */
.qr { box-sizing: border-box; max-width: 100%; padding: var(--space-3); background: #fff; border-radius: var(--radius-m); line-height: 0; }
.link, .code {
  align-self: stretch;
  margin: 0;
  padding: var(--space-3);
  border-radius: var(--radius-s);
  background: var(--surface-2);
  font-size: var(--t-sm);
  overflow-wrap: anywhere;
  user-select: all;
}
.code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: 0.04em; }
.part {
  align-self: stretch;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-3);
  padding-top: var(--space-4);
  border-top: 1px solid var(--line);
}
h3 { margin: 0; font-size: var(--t-md); font-weight: 600; }
.label { font-size: var(--t-sm); color: var(--text-muted); }
.input {
  box-sizing: border-box;
  width: 100%;
  padding: var(--space-3);
  border: 1px solid var(--line);
  border-radius: var(--radius-s);
  background: var(--bg);
  color: var(--text);
  /* 16px keeps iOS from zooming in when the field takes focus */
  font: 1rem ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  resize: vertical;
}
.input:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.status { margin: 0; font-size: var(--t-sm); }
</style>
