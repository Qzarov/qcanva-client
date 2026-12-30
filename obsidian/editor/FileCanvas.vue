<template>
  <div class="canvas-view" @dragover.prevent @drop.prevent="drop" @contextmenu.capture="linkMenu">
    <CanvasLoader
      ref="canvas"
      :initial-data="initial.payload"
      :readonly="initial.readonly"
      :file-host="host"
      @op="changed"
      @change="changed"
      @open-document="host.unavailable"
      @open-canvas="host.unavailable"
      @open-board="host.unavailable"
    />
    <CanvasNodeToolbar
      v-if="canvas"
      v-model:menu="menu"
      :canvas="canvas"
      :aligns="aligns"
      :role="initial.readonly ? 'read' : 'edit'"
    />
    <div v-if="canvas && !initial.readonly" class="draw-toolbar" @pointerdown.stop @click.stop>
      <button
        class="draw-toolbar-toggle"
        :class="{ active: drawing }"
        @click="toggleDraw"
        title="Инструменты рисования"
      >
        <PenTool :size="18" />
      </button>
      <div v-if="drawing" class="draw-toolbar-panel">
        <CanvasDrawingPanel
          :tool="canvas.drawTool"
          :color="canvas.drawColor"
          :width="canvas.drawWidth"
          v-model:popup="popup"
          include-select
          @update:tool="canvas.setDrawTool($event)"
          @update:color="canvas.setDrawColor($event)"
          @update:width="canvas.setDrawWidth($event)"
        />
      </div>
    </div>
    <button
      class="draw-toolbar-toggle canvas-side-chat"
      title="Чат доступен в Q Space"
      aria-label="Чат доступен в Q Space"
      @click="send('chat')"
    >
      <MessageCircle :size="19" />
    </button>
    <Transition name="file-pop">
      <div v-if="search" class="canvas-find-panel">
        <input
          ref="field"
          v-model="query"
          class="canvas-search-input"
          type="search"
          placeholder="Поиск по канвасу"
          aria-label="Поиск по канвасу"
          @keydown.enter.prevent="find(1)"
          @keydown.esc="toggleFind"
        />
        <span v-if="query" aria-live="polite">{{ matches.length ? index + 1 : 0 }}/{{ matches.length }}</span>
        <button type="button" aria-label="Закрыть" @click="toggleFind"><X :size="16" /></button>
      </div>
    </Transition>
    <Transition name="file-pop">
      <div v-if="peek" class="file-peek" :style="peek.style">
        <strong>{{ peek.title }}</strong
        >{{ peek.text }}
      </div>
    </Transition>
  </div>
</template>
<script setup lang="ts">
import { ref, shallowRef, reactive, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { MessageCircle, PenTool, X } from '@lucide/vue';
import CanvasLoader from '../../src/components/CanvasLoader.vue';
import CanvasNodeToolbar from '../../src/canvas/CanvasNodeToolbar.vue';
import CanvasDrawingPanel from '../../src/canvas/CanvasDrawingPanel.vue';
import { aligns } from '../../src/canvas/textAlignment';
import { useMinimapPreference } from '../../src/composables/useMinimapPreference';
import { renderCanvasMarkdown } from '../../src/canvas/nodePresentation';
import type { CanvasFileHost } from '../../src/canvas/fileHost';
import { findVaultLinks } from '../links';
import { effectiveTheme } from './offline';

const { port, initial } = defineProps<{ port: MessagePort; initial: any }>();
const canvas = shallowRef<InstanceType<typeof CanvasLoader>>();
const menu = ref(''),
  drawing = ref(false),
  popup = ref(null);
const search = ref(false),
  query = ref(''),
  field = ref<HTMLInputElement>();
const matches = ref<string[]>([]),
  index = ref(0);
const minimap = useMinimapPreference();
const send = (type: string, data: object = {}) => port.postMessage({ type, ...data });
const theme = (value: string) => {
  document.documentElement.dataset.theme = effectiveTheme.value = value;
};
theme(initial.theme);
minimap.setEnabled(initial.minimap);
function toggleDraw() {
  drawing.value = !drawing.value;
  if (!drawing.value) canvas.value?.setDrawTool('select');
}
function toggleFind() {
  search.value = !search.value;
  if (search.value) nextTick(() => field.value?.focus());
}
function find(step: number) {
  if (!matches.value.length) return;
  index.value = (index.value + step) % matches.value.length;
  canvas.value?.focusNode(matches.value[index.value]!);
}
watch(query, (q) => {
  matches.value = canvas.value?.searchNodes(q) ?? [];
  index.value = 0;
  find(0);
});

// The file is never rewritten to contain resource URLs. Resolve bytes lazily.
const images = reactive(new Map<string, string>());
const pending = new Set<string>();
const missingImage =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120"><rect width="320" height="120" fill="#727981" fill-opacity=".16"/><text x="160" y="64" fill="#858e99" font-family="system-ui" text-anchor="middle" font-size="16">Изображение недоступно</text></svg>',
  );
const host: CanvasFileHost = {
  pick: (kind) => send('pick', { kind }),
  exportCopy: () => send('export'),
  unavailable: () => send('offline'),
  image(file, id) {
    const key = JSON.stringify([id, file]);
    if (file && !pending.has(key)) {
      pending.add(key);
      send('image', { id, file, key });
    }
    return images.get(key) || missingImage;
  },
  markdown(text) {
    let md = '',
      at = 0;
    for (const link of findVaultLinks(text)) {
      const i = text.indexOf(link.raw, at);
      if (i < 0) continue;
      const label = link.label.replace(/[\\[\]<>`*_]/g, '\\$&');
      md +=
        text.slice(at, i) +
        '[' +
        label +
        '](#vault/' +
        encodeURIComponent(link.raw).replaceAll('(', '%28').replaceAll(')', '%29') +
        ')';
      at = i + link.raw.length;
    }
    return renderCanvasMarkdown(md + text.slice(at));
  },
};
let last = JSON.stringify(initial.payload);
function snapshot() {
  const c = canvas.value;
  if (!c || initial.readonly) return;
  const payload = c.getCanvasData(),
    now = JSON.stringify(payload);
  if (now !== last) {
    last = now;
    send('edit', { payload });
  }
}
function changed() {
  nextTick(() => {
    if (!canvas.value?.isManipulatingNode) snapshot();
  });
}
const atPoint = (x: number, y: number) => {
  const { x: dx, y: dy, scale } = canvas.value!.camera;
  return { x: (x - dx) / scale, y: (y - dy) / scale };
};
function drop(e: DragEvent) {
  if (!initial.readonly)
    send('drop', { point: atPoint(e.clientX, e.clientY), raw: e.dataTransfer?.getData('text/plain') });
}
function insert(item: any, point = atPoint(innerWidth / 2, innerHeight / 2)) {
  const width = 280,
    height = item.type === 'image' ? 180 : 116;
  canvas.value?.insertFileNode({
    id: crypto.randomUUID(),
    type: item.type,
    width,
    height,
    x: Math.round(point.x - width / 2),
    y: Math.round(point.y - height / 2),
    ...(item.type === 'image' ? { file: item.src } : { text: item.text }),
  });
  snapshot();
}
const peek = ref<any>(null);
let ticket = 0,
  hover: ReturnType<typeof setTimeout>;
function hide() {
  clearTimeout(hover);
  ticket++;
  peek.value = null;
}
function anchor(e: Event) {
  return (e.target as Element).closest?.('a');
}
function target(el: Element) {
  const href = el.getAttribute('href') ?? '';
  if (!href.startsWith('#vault/')) return null;
  try {
    return {
      raw: decodeURIComponent(href.slice(7)),
      id: el.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId,
    };
  } catch {
    return null;
  }
}
function linkMenu(e: MouseEvent) {
  const a = anchor(e),
    link = a && target(a);
  if (!link) return;
  e.preventDefault();
  e.stopPropagation();
  hide();
  send('linkMenu', { ...link, x: e.clientX, y: e.clientY });
}
function start() {
  const c = canvas.value!;
  if (initial.camera) Object.assign(c.camera, initial.camera);
  last = JSON.stringify(c.getCanvasData());
  send('ready', { camera: { ...c.camera } });
  watch(
    () => ({ ...c.camera }),
    (camera) => send('camera', { camera }),
  );
  watch(
    () => [c.selectedNodeId, c.editingNodeId, c.textNodes.find((n) => n.id === c.selectedNodeId)?.text],
    () => {
      const links = findVaultLinks(c.textNodes.find((n) => n.id === c.selectedNodeId)?.text ?? '');
      send('selection', {
        link: links.length === 1 && !c.editingNodeId ? { id: c.selectedNodeId, raw: links[0]!.raw } : null,
      });
    },
  );
}
onMounted(() => {
  nextTick(start);
  document.addEventListener('input', changed);
  document.addEventListener('mouseup', changed);
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!(e.target as Element).closest('[data-node-toolbar]')) menu.value = '';
      if (anchor(e)) e.stopPropagation();
    },
    true,
  );
  document.addEventListener(
    'mousedown',
    (e) => {
      if (anchor(e)) e.stopPropagation();
    },
    true,
  );
  document.addEventListener(
    'click',
    (e) => {
      const a = anchor(e);
      if (!a) return;
      e.stopPropagation();
      e.preventDefault();
      hide();
      const link = target(a);
      if (link) send('open', { ...link, tab: e.ctrlKey || e.metaKey });
      else send('offline');
    },
    true,
  );
  document.addEventListener('mouseover', (e) => {
    const a = anchor(e),
      link = a && target(a);
    if (!link) return;
    hide();
    hover = setTimeout(() => send('hover', { ...link, ticket }), 300);
  });
  document.addEventListener('mouseout', (e) => {
    if (anchor(e)) hide();
  });
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        hide();
        menu.value = '';
        if (drawing.value) toggleDraw();
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === 's') {
        e.preventDefault();
        snapshot();
        send('save');
      }
      if (e.key === 'f') {
        e.preventDefault();
        toggleFind();
      }
    },
    true,
  );
  port.onmessage = ({ data: m }) => {
    switch (m.type) {
      case 'theme':
        theme(m.theme);
        break;
      case 'find':
        toggleFind();
        break;
      case 'minimap':
        minimap.setEnabled(m.value);
        break;
      case 'dropAt':
        insert(m.item, atPoint(m.x, m.y));
        break;
      case 'insert':
        insert(m.item, m.point);
        break;
      case 'flush':
        snapshot();
        send('flushed', { token: m.token });
        break;
      case 'image':
        images.set(m.key, URL.createObjectURL(new Blob([m.bytes], { type: m.mime })));
        break;
      case 'peek': {
        const a = document.querySelector('a:hover');
        if (m.ticket !== ticket || !a) break;
        const r = a.getBoundingClientRect();
        peek.value = {
          title: m.title,
          text: m.text,
          style: {
            left: Math.max(6, Math.min(innerWidth - 350, r.left)) + 'px',
            top: (r.bottom + 170 > innerHeight ? Math.max(4, r.top - 165) : r.bottom + 7) + 'px',
          },
        };
        break;
      }
    }
  };
});
onBeforeUnmount(() => {
  // The workspace can detach the iframe before FileView.onUnloadFile is called.
  snapshot();
  send('released');
  hide();
  images.forEach((url) => URL.revokeObjectURL(url));
  port.close();
});
</script>
