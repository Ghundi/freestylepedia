<script setup lang="ts">
import { computed } from 'vue';
import type { CoordinateExtent } from '@vue-flow/core';
import { useTrickStore } from '@/scripts/trickStore';
import { getOrientation } from '@/scripts/helpers';
import { useWideScreen } from '@/scripts/useWideScreen';
import TreePage from '@/components/paths/TreePage.vue';

const trickStore = useTrickStore();
const wide = useWideScreen();
// the graph is only built where it is shown; phones get the list instead
const graph = computed(() => {
  if (!wide.value) return [[], []] as ReturnType<typeof trickStore.getConnectionsGraph>;
  return trickStore.getConnectionsGraph(getOrientation());
});
const extent: CoordinateExtent = [[-3000, -2000], [3000, 13000]];
</script>

<template>
  <TreePage
    active="CategoryTree"
    :nodes="graph[0]"
    :edges="graph[1]"
    :extent="extent"
    :description="$t('categoryTree.description')"
  />
</template>
