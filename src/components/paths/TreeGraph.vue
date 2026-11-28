<script setup lang="ts">
// The graph of the Paths tab on wide screens, with its zoom controls. Everything that needs Vue Flow
// (about 150 KB) is in here, and TreePage loads this component only when the screen is wide:
// phones show the lists and never download the graph library.
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';
import { VueFlow, getRectOfNodes, useVueFlow, type CoordinateExtent, type Edge, type Node } from '@vue-flow/core';
import { mdiFitToScreenOutline, mdiMagnifyMinusOutline, mdiMagnifyPlusOutline } from '@mdi/js';
import { getOrientation } from '@/scripts/helpers';
import { useThemeMode } from '@/scripts/theme';
import AppIcon from '@/components/ui/AppIcon.vue';
import IconButton from '@/components/ui/IconButton.vue';
import ClickableNode from '@/components/mindMap/ClickableNode.vue';
import CategoryNode from '@/components/mindMap/CategoryNode.vue';
import DifficultyNode from '@/components/mindMap/DifficultyNode.vue';

const props = defineProps<{
  id: 'TrickTree' | 'CategoryTree';
  nodes: Node[];
  edges: Edge[];
  // how far the graph can be panned
  extent: CoordinateExtent;
}>();

const { t } = useI18n();
const { resolved } = useThemeMode();
// the VueFlow below carries the same id, so both use one store
const { zoomIn, zoomOut, fitView, onNodesInitialized, setViewport, getNodes } = useVueFlow(props.id);

// The whole graph only fits at a zoom where labels are a few pixels high, so it opens on its
// top-left corner at a readable size (12-14px labels); the fit button still shows all of it.
const START_ZOOM = getOrientation() === 'Portrait' ? 0.6 : 0.5;
let placed = false;
onNodesInitialized(() => {
  if (placed) return;
  placed = true;
  const rect = getRectOfNodes(getNodes.value);
  setViewport({ x: 16 - rect.x * START_ZOOM, y: 16 - rect.y * START_ZOOM, zoom: START_ZOOM });
});

// Edge colours follow the theme (computed, so they update when `resolved` changes)
const themedEdges = computed(() => {
  const stroke = resolved.value === 'dark' ? '#5a5e66' : '#9a9ea6';
  return props.edges.map((edge: Edge) => ({ ...edge, style: { ...edge.style, stroke } }));
});
</script>

<template>
  <VueFlow
    :id="id"
    class="basic-flow"
    :nodes="nodes"
    :edges="themedEdges"
    :nodes-draggable="false"
    :nodes-connectable="false"
    :pan-on-drag="true"
    :zoom-on-pinch="true"
    :zoom-on-scroll="true"
    :zoom-on-double-click="false"
    :edges-focusable="false"
    :nodes-focusable="false"
    :prevent-scrolling="true"
    :translate-extent="extent"
    :min-zoom="0.05"
    :max-zoom="1"
  >
    <template #node-clickable="node">
      <ClickableNode v-bind="node.data" />
    </template>
    <template #node-category="node">
      <CategoryNode v-bind="node.data" />
    </template>
    <template #node-difficulty="node">
      <DifficultyNode v-bind="node.data" />
    </template>
  </VueFlow>
  <div class="controls">
    <IconButton :label="t('paths.zoomIn')" @click="zoomIn()"><AppIcon :path="mdiMagnifyPlusOutline" /></IconButton>
    <IconButton :label="t('paths.zoomOut')" @click="zoomOut()"><AppIcon :path="mdiMagnifyMinusOutline" /></IconButton>
    <IconButton :label="t('paths.fit')" @click="fitView({ padding: 0.1 })"><AppIcon :path="mdiFitToScreenOutline" /></IconButton>
  </div>
</template>

<style scoped>
.basic-flow { background: var(--bg); }
.controls {
  position: absolute;
  top: var(--space-2);
  right: var(--space-2);
  z-index: 5;
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-m);
}
/* short wide window: the controls sit in a row */
@media (min-width: 900px) and (max-height: 560px) {
  .controls { flex-direction: row; }
}
</style>
