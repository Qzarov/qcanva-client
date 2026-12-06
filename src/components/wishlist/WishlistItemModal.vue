<template>
  <WishlistModalShell :title="mode === 'create' ? t('wlItemNewTitle') : t('wlItemEditTitle')" @close="emit('close')">
    <form novalidate @submit.prevent="submit(false)" @keydown.enter.ctrl.prevent="submit(false)" @keydown.enter.meta.prevent="submit(false)">
      <div class="wl-field">
        <label :for="`${uid}-title`">{{ t('wlItemTitleLabel') }}</label>
        <input
          :id="`${uid}-title`"
          v-model="title"
          class="wl-input"
          :class="{ 'is-invalid': titleError }"
          data-testid="item-title"
          data-autofocus
          maxlength="160"
          :placeholder="t('wlItemTitlePlaceholder')"
          :aria-invalid="titleError"
          @input="titleError = false"
        />
        <p v-if="titleError" class="wl-error" role="alert">{{ t('wlItemTitleError') }}</p>
      </div>

      <div class="wl-field">
        <label :for="`${uid}-url`">{{ t('wlItemUrlLabel') }}</label>
        <input
          :id="`${uid}-url`"
          v-model="url"
          class="wl-input"
          :class="{ 'is-invalid': urlError }"
          data-testid="item-url"
          type="url"
          inputmode="url"
          placeholder="https://ozon.ru/..."
          :aria-invalid="urlError"
          @input="urlError = false"
        />
        <p v-if="urlError" class="wl-error" role="alert">{{ t('wlItemUrlError') }}</p>
      </div>

      <div class="wl-field">
        <span class="wl-label">{{ t('wlHowMany') }}</span>
        <div class="wl-segment" role="group" :aria-label="t('wlHowMany')">
          <button type="button" data-testid="qty-option" :aria-pressed="!allowMultiple" @click="allowMultiple = false">{{ t('wlOne') }}</button>
          <button type="button" data-testid="qty-option" :aria-pressed="allowMultiple" @click="allowMultiple = true">{{ t('wlMany') }}</button>
        </div>
      </div>

      <div class="wl-field">
        <span class="wl-label">{{ t('wlPhotoLabel') }}</span>
        <div v-if="previewSrc" class="wl-photo">
          <img :src="previewSrc" :alt="t('wlPhotoAlt')" data-testid="item-image" />
          <button type="button" class="wl-btn" data-testid="item-image-remove" @click="removePhoto">{{ t('wlPhotoRemove') }}</button>
        </div>
        <button
          v-else
          type="button"
          class="wl-dropzone"
          :class="{ 'is-over': dragOver }"
          :disabled="uploading"
          @click="fileInput?.click()"
          @dragover.prevent="dragOver = true"
          @dragleave="dragOver = false"
          @drop.prevent="onDrop"
        >{{ uploading ? t('wlPhotoUploading') : t('wlPhotoDrop') }}</button>
        <input ref="fileInput" class="wl-visually-hidden" type="file" accept="image/*" tabindex="-1" aria-hidden="true" @change="onPick" />
        <p v-if="photoError" class="wl-error" role="alert" data-testid="item-photo-error">{{ photoError }}</p>
      </div>

      <div class="wl-field">
        <label :for="`${uid}-desc`">{{ t('wlItemDescLabel') }}</label>
        <textarea
          :id="`${uid}-desc`"
          v-model="description"
          class="wl-textarea"
          data-testid="item-description"
          maxlength="2000"
          :placeholder="t('wlItemDescPlaceholder')"
        />
      </div>

      <button type="button" class="wl-hot-btn" data-testid="hot-toggle" :aria-pressed="hot" @click="hot = !hot">🔥 {{ t('wlHot') }}</button>

      <div class="wl-actions">
        <button type="button" class="wl-btn wl-btn-primary" data-testid="item-save" :disabled="busy || uploading" @click="submit(false)">
          {{ mode === 'create' ? t('wlItemAdd') : t('wlSave') }}
        </button>
        <button v-if="mode === 'create'" type="button" class="wl-btn" data-testid="item-save-more" :disabled="busy || uploading" @click="submit(true)">
          {{ t('wlSaveAndAdd') }}
        </button>
      </div>
    </form>
  </WishlistModalShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { uploadImage } from '../../api/client';
import { useI18n } from '../../composables/useI18n';
import WishlistModalShell from './WishlistModalShell.vue';

export type WishlistItemFormPayload = {
  title: string;
  description: string;
  url: string | null;
  imageUrl: string | null;
  priority: 'normal' | 'high';
  allowMultiple: boolean;
};

const props = defineProps<{
  mode: 'create' | 'edit';
  item?: Partial<WishlistItemFormPayload>;
  busy?: boolean;
  /** Turns a stored image URL into one the browser can load (tokenized route). */
  resolveImage?: (url: string) => string;
}>();
/** `more` = «Сохранить и добавить ещё»: the parent calls `reset()` once the save went through. */
const emit = defineEmits<{ save: [payload: WishlistItemFormPayload, more: boolean]; close: [] }>();
const { t } = useI18n();

const uid = `wl-item-${Math.random().toString(36).slice(2, 9)}`;
const title = ref(props.item?.title ?? '');
const url = ref(props.item?.url ?? '');
const description = ref(props.item?.description ?? '');
const imageUrl = ref<string | null>(props.item?.imageUrl ?? null);
// A freshly picked file is shown from memory: its stored URL is served only once the wish is saved.
const localPreview = ref<string | null>(null);
const previewSrc = computed(() => localPreview.value
  ?? (imageUrl.value ? (props.resolveImage ? props.resolveImage(imageUrl.value) : imageUrl.value) : ''));
function setLocalPreview(file: File | null) {
  if (localPreview.value && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(localPreview.value);
  localPreview.value = file && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null;
}
function removePhoto() {
  imageUrl.value = null;
  setLocalPreview(null);
}
const allowMultiple = ref(Boolean(props.item?.allowMultiple));
const hot = ref(props.item?.priority === 'high');
const titleError = ref(false);
const urlError = ref(false);
const photoError = ref('');
const uploading = ref(false);
const dragOver = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);

const isHttpUrl = (value: string) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

function reset() {
  title.value = '';
  url.value = '';
  description.value = '';
  removePhoto();
  allowMultiple.value = false;
  hot.value = false;
  photoError.value = '';
}

function submit(more: boolean) {
  if (uploading.value) return;
  const cleanTitle = title.value.trim();
  const cleanUrl = url.value.trim();
  titleError.value = !cleanTitle || cleanTitle.length > 160;
  urlError.value = Boolean(cleanUrl) && !isHttpUrl(cleanUrl);
  if (titleError.value || urlError.value) return;
  emit('save', {
    title: cleanTitle,
    description: description.value.trim(),
    url: cleanUrl || null,
    imageUrl: imageUrl.value,
    priority: hot.value ? 'high' : 'normal',
    allowMultiple: allowMultiple.value,
  }, more);
}
defineExpose({ reset });

async function attach(file: File) {
  if (!file.type.startsWith('image/')) return;
  photoError.value = '';
  uploading.value = true;
  setLocalPreview(file);
  try {
    imageUrl.value = (await uploadImage(file)).url;
  } catch (cause) {
    setLocalPreview(null);
    photoError.value = cause instanceof Error && cause.message ? cause.message : t('wlPhotoFailed');
  } finally {
    uploading.value = false;
  }
}

function onPick(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) void attach(file);
}
function onDrop(event: DragEvent) {
  dragOver.value = false;
  const file = event.dataTransfer?.files?.[0];
  if (file) void attach(file);
}

// Ctrl/Cmd+V anywhere while the modal is open attaches a picture from the clipboard.
function onPaste(event: ClipboardEvent) {
  const entry = Array.from(event.clipboardData?.items ?? []).find((item) => item.kind === 'file' && item.type.startsWith('image/'));
  const file = entry?.getAsFile();
  if (!file) return;
  event.preventDefault();
  void attach(file);
}
onMounted(() => document.addEventListener('paste', onPaste));
onBeforeUnmount(() => {
  document.removeEventListener('paste', onPaste);
  setLocalPreview(null);
});
</script>
