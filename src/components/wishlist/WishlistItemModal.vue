<template>
  <UiModal ref="modal" class="wl-modal wl-item-modal winter-letter" :data-wish-mode="mode" keyboard-aware backdrop-class="wl-modal-backdrop" :label="modalTitle" @close="emit('close')" @keydown.tab="trapTab">
    <header class="wl-modal-head">
      <h2>{{ modalTitle }}</h2>
      <img v-if="winterVisible" class="wl-addressed-envelope" :src="winterPost"
        :alt="t('wlWinterPost')" width="1250" height="455" draggable="false" />
      <UiIconButton :data-autofocus="autofocusTitle ? undefined : ''" :label="t('wlClose')" variant="clear" class="wl-close-btn" data-testid="modal-close" @click="emit('close')">
        <X :size="20" aria-hidden="true" />
      </UiIconButton>
    </header>
    <form novalidate @submit.prevent="submit(false)" @keydown.enter.ctrl.prevent="submit(false)" @keydown.enter.meta.prevent="submit(false)">
      <div class="wl-field is-title">
        <label :for="`${uid}-title`">{{ t('wlItemTitleLabel') }}</label>
        <!-- One line that grows: a title of up to 160 characters stays readable while it is being edited. -->
        <UiTextarea
          :id="`${uid}-title`"
          ref="titleField"
          v-model="title"
          textarea-class="wl-field-control wl-title-control"
          rows="1"
          autocomplete="off"
          enterkeyhint="next"
          :class="{ 'is-invalid': titleError }"
          data-testid="item-title"
          :data-autofocus="autofocusTitle ? '' : undefined"
          maxlength="160"
          :placeholder="t('wlItemTitlePlaceholder')"
          :aria-invalid="titleError"
          @keydown.enter.exact.prevent="onTitleEnter"
          @input="titleError = false"
        />
        <p v-if="titleError" class="wl-error" role="alert">{{ t('wlItemTitleError') }}</p>
      </div>

      <div class="wl-field is-url">
        <label :for="`${uid}-url`">{{ t('wlItemUrlLabel') }}</label>
        <UiInput
          :id="`${uid}-url`"
          v-model="url"
          input-class="wl-field-control"
          :class="{ 'is-invalid': urlError }"
          data-testid="item-url"
          type="url"
          inputmode="url"
          autocomplete="off"
          enterkeyhint="next"
          placeholder="https://ozon.ru/..."
          :aria-invalid="urlError"
          @keydown.enter.exact.prevent="focusField('desc', $event)"
          @input="urlError = false"
        />
        <p v-if="urlError" class="wl-error" role="alert">{{ t('wlItemUrlError') }}</p>
      </div>

      <div class="wl-field is-qty">
        <span class="wl-label">{{ t('wlHowMany') }}</span>
        <UiSegmentedControl v-model="qtyMode" class="wl-segment" :label="t('wlHowMany')" :options="qtyOptions" />
      </div>

      <div class="wl-field is-photo">
        <span class="wl-label">{{ t('wlPhotoLabel') }}</span>
        <div v-if="previewSrc" class="wl-photo" :class="{ 'is-uploading': uploading }" :aria-busy="uploading || undefined">
          <button type="button" class="wl-replace-photo" :aria-label="t('wlReplacePhoto')" @click="fileInput?.click()">
            <img :src="previewSrc" :alt="t('wlPhotoAlt')" data-testid="item-image" />
          </button>
          <UiButton variant="subtle" data-testid="item-image-remove" :title="t('wlPhotoRemove')" @click="removePhoto">
            <X class="wl-phone-only" :size="14" :stroke-width="2.6" aria-hidden="true" />
            <span class="wl-photo-remove-text">{{ t('wlPhotoRemove') }}</span>
          </UiButton>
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
        >
          <ImagePlus class="wl-phone-only" :size="22" aria-hidden="true" />
          <span class="wl-phone-only">{{ t('wlPhotoLabel') }}</span>
          <span class="wl-wide-only">{{ uploading ? t('wlPhotoUploading') : t('wlPhotoDrop') }}</span>
        </button>
        <input ref="fileInput" class="wl-visually-hidden" type="file" accept="image/*" tabindex="-1" aria-hidden="true" @change="onPick" />
      </div>
      <p v-if="photoError" class="wl-error wl-photo-error" role="alert" data-testid="item-photo-error">{{ photoError }}</p>

      <div class="wl-field is-desc">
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

      <div class="wl-actions">
        <UiButton variant="primary" data-testid="item-save" :disabled="busy || uploading" @click="submit(false)">
          <template v-if="mode === 'create'"><span class="wl-wide-only">{{ t('wlItemAdd') }}</span><span class="wl-phone-only">{{ t('wlAddShort') }}</span></template>
          <template v-else>{{ t('wlSave') }}</template>
        </UiButton>
        <UiButton v-if="mode === 'create'" variant="subtle" data-testid="item-save-more" :disabled="busy || uploading" @click="submit(true)">
          <span class="wl-wide-only">{{ t('wlSaveAndAdd') }}</span><span class="wl-phone-only">{{ t('wlAddAndMore') }}</span>
        </UiButton>
      </div>
    </form>
  </UiModal>
</template>

<script setup lang="ts">
import winterPost from '../../assets/winter/wishes/winter-post-addressed.webp';
import { useWinterTheme } from '../../composables/useWinterTheme';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ImagePlus, X } from '@lucide/vue';
import { uploadImage } from '../../api/client';
import { COARSE_POINTER, matchesMedia } from '../../composables/layoutMedia';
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
  defaultPriority?: 'normal' | 'high';
  busy?: boolean;
  /** Turns a stored image URL into one the browser can load (tokenized route). */
  resolveImage?: (url: string) => string;
}>();
/** `more` = «Сохранить и добавить ещё»: the parent calls `reset()` once the save went through. */
const emit = defineEmits<{ save: [payload: WishlistItemFormPayload, more: boolean]; close: [] }>();
const { t } = useI18n();
const { winterVisible } = useWinterTheme();

const modal = ref<{ root: HTMLElement | null } | null>(null);
const { trapTab } = useWishlistDialog(modal, () => emit('close'));

const uid = `wl-item-${Math.random().toString(36).slice(2, 9)}`;
const modalTitle = computed(() => (props.mode === 'create' ? t('wlItemNewTitle') : t('wlItemEditTitle')));
const title = ref(props.item?.title ?? '');
const titleField = ref<{ field: HTMLTextAreaElement | null } | null>(null);
// An existing wish opens to be looked at first: on a phone the keyboard waits for a tap on a field.
const autofocusTitle = props.mode === 'create' || !matchesMedia(COARSE_POINTER);

function focusField(name: 'title' | 'url' | 'desc', event?: KeyboardEvent) {
  if (event?.isComposing) return;
  document.getElementById(`${uid}-${name}`)?.focus();
}
function onTitleEnter(event: KeyboardEvent) {
  focusField('url', event);
}

/** Browsers without `field-sizing: content` get the same growth from here. */
function growTitle() {
  const el = titleField.value?.field;
  if (!el || (typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content'))) return;
  el.style.height = 'auto';
  if (el.scrollHeight) el.style.height = `${el.scrollHeight + 2}px`;
}
onMounted(growTitle);
watch(title, (value) => {
  // A pasted title may bring line breaks: the board shows it as one paragraph.
  if (/[\r\n]/.test(value)) title.value = value.replace(/\s*[\r\n]+\s*/g, ' ');
  void nextTick(growTitle);
});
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
  const priority: 'normal' | 'high' =
    props.mode === 'edit'
      ? (props.item?.priority ?? 'normal')
      : (props.defaultPriority ?? 'normal');
  emit('save', {
    title: cleanTitle,
    description: description.value.trim(),
    url: cleanUrl || null,
    imageUrl: imageUrl.value,
    priority,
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
