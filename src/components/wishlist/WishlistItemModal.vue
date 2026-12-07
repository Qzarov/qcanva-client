<template>
  <UiModal ref="modal" class="wl-modal" backdrop-class="wl-modal-backdrop" :label="modalTitle" @close="emit('close')" @keydown.tab="trapTab">
    <header class="wl-modal-head">
      <h2>{{ modalTitle }}</h2>
      <UiIconButton :label="t('wlClose')" variant="clear" class="wl-close-btn" data-testid="modal-close" @click="emit('close')">
        <X :size="20" aria-hidden="true" />
      </UiIconButton>
    </header>
    <form novalidate @submit.prevent="submit(false)" @keydown.enter.ctrl.prevent="submit(false)" @keydown.enter.meta.prevent="submit(false)">
      <div class="wl-field">
        <label :for="`${uid}-title`">{{ t('wlItemTitleLabel') }}</label>
        <UiInput
          :id="`${uid}-title`"
          v-model="title"
          input-class="wl-field-control"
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
        <UiInput
          :id="`${uid}-url`"
          v-model="url"
          input-class="wl-field-control"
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
        <UiSegmentedControl v-model="qtyMode" class="wl-segment" :label="t('wlHowMany')" :options="qtyOptions" />
      </div>

      <div class="wl-field">
        <span class="wl-label">{{ t('wlPhotoLabel') }}</span>
        <div v-if="previewSrc" class="wl-photo">
          <img :src="previewSrc" :alt="t('wlPhotoAlt')" data-testid="item-image" />
          <UiButton variant="subtle" data-testid="item-image-remove" @click="removePhoto">{{ t('wlPhotoRemove') }}</UiButton>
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
        <UiTextarea
          :id="`${uid}-desc`"
          v-model="description"
          textarea-class="wl-field-control wl-textarea-control"
          data-testid="item-description"
          maxlength="2000"
          :placeholder="t('wlItemDescPlaceholder')"
        />
      </div>

      <button type="button" class="wl-hot-btn" data-testid="hot-toggle" :aria-pressed="hot" @click="hot = !hot">🔥 {{ t('wlHot') }}</button>

      <div class="wl-actions">
        <UiButton variant="primary" data-testid="item-save" :disabled="busy || uploading" @click="submit(false)">
          {{ mode === 'create' ? t('wlItemAdd') : t('wlSave') }}
        </UiButton>
        <UiButton v-if="mode === 'create'" variant="subtle" data-testid="item-save-more" :disabled="busy || uploading" @click="submit(true)">
          {{ t('wlSaveAndAdd') }}
        </UiButton>
      </div>
    </form>
  </UiModal>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { X } from '@lucide/vue';
import { uploadImage } from '../../api/client';
import { useI18n } from '../../composables/useI18n';
import { useActiveListener } from '../../composables/useViewActivity';
import { safeHttpUrl } from '../../utils/wishlistBoard';
import UiButton from '../ui/UiButton.vue';
import UiIconButton from '../ui/UiIconButton.vue';
import UiInput from '../ui/UiInput.vue';
import UiModal from '../ui/UiModal.vue';
import UiSegmentedControl from '../ui/UiSegmentedControl.vue';
import UiTextarea from '../ui/UiTextarea.vue';
import { useWishlistDialog } from './useWishlistDialog';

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

const modal = ref<{ root: HTMLElement | null } | null>(null);
const { trapTab } = useWishlistDialog(modal, () => emit('close'));

const uid = `wl-item-${Math.random().toString(36).slice(2, 9)}`;
const modalTitle = computed(() => (props.mode === 'create' ? t('wlItemNewTitle') : t('wlItemEditTitle')));
const title = ref(props.item?.title ?? '');
const url = ref(props.item?.url ?? '');
const description = ref(props.item?.description ?? '');
const imageUrl = ref<string | null>(props.item?.imageUrl ?? null);
// A freshly picked file is shown from memory: its stored URL is served only once the wish is saved.
const localPreview = ref<string | null>(null);
const previewSrc = computed(() => localPreview.value
  ?? (imageUrl.value ? (props.resolveImage ? props.resolveImage(imageUrl.value) : imageUrl.value) : ''));

let uploadGen = 0;

function setLocalPreview(file: File | null) {
  if (localPreview.value && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(localPreview.value);
  localPreview.value = file && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null;
}

function removePhoto() {
  uploadGen += 1;
  uploading.value = false;
  imageUrl.value = null;
  setLocalPreview(null);
  photoError.value = '';
}

const allowMultiple = ref(Boolean(props.item?.allowMultiple));
const qtyMode = computed<'one' | 'many'>({
  get: () => (allowMultiple.value ? 'many' : 'one'),
  set: (value) => { allowMultiple.value = value === 'many'; },
});
const qtyOptions = computed(() => [
  { value: 'one' as const, label: t('wlOne'), attrs: { 'data-testid': 'qty-option' } },
  { value: 'many' as const, label: t('wlMany'), attrs: { 'data-testid': 'qty-option' } },
]);

const hot = ref(props.item?.priority === 'high');
const titleError = ref(false);
const urlError = ref(false);
const photoError = ref('');
const uploading = ref(false);
const dragOver = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);

function reset() {
  title.value = '';
  url.value = '';
  description.value = '';
  removePhoto();
  allowMultiple.value = false;
  hot.value = false;
  titleError.value = false;
  urlError.value = false;
}

function submit(more: boolean) {
  if (uploading.value) return;
  const cleanTitle = title.value.trim();
  const cleanUrl = url.value.trim();
  titleError.value = !cleanTitle || cleanTitle.length > 160;
  urlError.value = Boolean(cleanUrl) && !safeHttpUrl(cleanUrl);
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
  if (!file.type.startsWith('image/')) {
    photoError.value = t('wlPhotoNotImage');
    return;
  }
  const gen = ++uploadGen;
  photoError.value = '';
  uploading.value = true;
  setLocalPreview(file);
  try {
    const uploaded = await uploadImage(file);
    if (gen !== uploadGen) return;
    imageUrl.value = uploaded.url;
  } catch (cause) {
    if (gen !== uploadGen) return;
    setLocalPreview(null);
    photoError.value = cause instanceof Error && cause.message ? cause.message : t('wlPhotoFailed');
  } finally {
    if (gen === uploadGen) uploading.value = false;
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

// Ctrl/Cmd+V anywhere while the modal (and its view) is active attaches a clipboard file.
function onPaste(event: ClipboardEvent) {
  const items = Array.from(event.clipboardData?.items ?? []);
  const imageItem = items.find((item) => item.kind === 'file' && item.type.startsWith('image/'));
  const fileItem = imageItem ?? items.find((item) => item.kind === 'file');
  const file = fileItem?.getAsFile() ?? event.clipboardData?.files?.[0] ?? null;
  if (!file) return;
  event.preventDefault();
  void attach(file);
}

useActiveListener(document, 'paste', onPaste);
onBeforeUnmount(() => {
  uploadGen += 1;
  uploading.value = false;
  setLocalPreview(null);
});
</script>
