<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import type { CoordinateExtent, Edge, Node } from '@vue-flow/core';
import { useWideScreen } from '@/scripts/useWideScreen';
import type { Trick } from '@/scripts/trickStore';
import { focusHeadingIfRequested, requestHeadingFocus } from '@/scripts/ui';
import SegmentedControl from '@/components/ui/SegmentedControl.vue';
import PathList from '@/components/paths/PathList.vue';
import PathSheet from '@/components/paths/PathSheet.vue';

// The graph and Vue Flow (about 150 KB) load only once the screen is wide: phones get the lists.
const TreeGraph = defineAsyncComponent(() => import('@/components/paths/TreeGraph.vue'));

const props = defineProps<{
  active: 'TrickTree' | 'CategoryTree';
  // the graph, built by the page only on wide screens
  nodes: Node[];
  edges: Edge[];
  extent: CoordinateExtent;
  description: string;
}>();

const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const wide = useWideScreen();
const sheetTrick = ref<Trick | null>(null);
// a sheet left open when the screen turns wide would be an orphan modal over the graph
watch(wide, w => { if (w) sheetTrick.value = null; });

const views = computed(() => [
  { value: 'CategoryTree', label: t('paths.byCategory') },
  { value: 'TrickTree', label: t('paths.byLevel') },
]);
const heading = ref<HTMLElement>();
onMounted(() => focusHeadingIfRequested(heading.value));

function switchView(name: string) {
  if (name === props.active) return;
  requestHeadingFocus();
  router.replace({ name, params: route.params });
}
</script>

<template>
  <section class="tree-page">
    <header class="tree-head">
      <h1 ref="heading" tabindex="-1">{{ t('tabs.paths') }}</h1>
      <SegmentedControl :model-value="active" :options="views" :label="t('tabs.paths')" @update:model-value="switchView" />
      <p v-if="wide" class="desc">{{ description }}</p>
      <p v-else class="desc">{{ t('paths.hint') }}</p>
    </header>
    <template v-if="!wide">
      <PathList :mode="active === 'CategoryTree' ? 'category' : 'level'" @open="sheetTrick = $event" />
      <PathSheet v-model:trick="sheetTrick" />
    </template>
    <div v-else class="zone">
      <TreeGraph :id="active" :nodes="nodes" :edges="edges" :extent="extent" />
    </div>
  </section>
</template>

<style scoped>
.tree-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  /* phone: the page scrolls; AppFooter already clears the fixed tab bar */
  padding-top: var(--space-3);
  padding-bottom: var(--space-3);
}
.tree-head { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-2); }
.tree-head h1 { margin: 0; font-size: var(--t-xl); }
.tree-head h1:focus { outline: none; }
.desc {
  margin: 0;
  max-width: 70ch;
  color: var(--text-muted);
  font-size: var(--t-sm);
  line-height: 1.5;
}
.zone {
  position: relative;
  flex: 1;
  min-height: 0;
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: var(--radius-m);
  overflow: hidden;
}
@media (min-width: 900px) {
  /* the graph ends a step above the window edge rather than flush with it */
  .tree-page { height: calc(100dvh - var(--header-h)); padding-bottom: var(--space-4); }
}
/* short wide window: title and switch share one row and the description goes, so the graph keeps its room */
@media (min-width: 900px) and (max-height: 560px) {
  .tree-head { flex-direction: row; flex-wrap: wrap; align-items: center; column-gap: var(--space-4); }
  .tree-head h1 { font-size: var(--t-lg); }
  .desc { display: none; }
}
</style>
