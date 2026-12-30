<template>
  <UiModal
    v-if="open"
    ref="modalRef"
    teleport
    :teleport-disabled="teleportDisabled"
    backdrop-class="usp-backdrop"
    :label="dialogAriaLabel"
    :body-scroll="false"
    :show-grabber="false"
    :winter-decor="!showInfo"
    :close-on-escape="false"
    class="usp-panel usp-panel--overview"
    :class="{
      'usp-panel--has-footer': Boolean(state && state.capabilities.canSaveAsAlbum),
      'usp-panel--keyboard-open': isKeyboardOpen,
      'usp-panel--accounts-tab': isMobileLayout && !accountsOnly && activeTab === 1,
      'usp-panel--accounts-only': accountsOnly,
      'usp-panel--info': showInfo,
    }"
    :style="mobileKeyboardStyle"
    :data-keyboard-open="isKeyboardOpen ? 'true' : undefined"
    data-testid="unified-share-panel"
    tabindex="-1"
    @close="handleClose"
    @keydown.esc.stop.prevent="handleEscape"
  >
    <div class="usp-grabber" data-sheet-handle aria-hidden="true"></div>

    <AccessInfo v-if="showInfo" ref="info" :target="accessTarget" :title="resolvedTitle"
      @share="openSharing" @close="handleClose" />
    <template v-else>
        <header class="usp-header">
          <button v-if="showAccess" class="usp-close-btn" data-info-return type="button" :aria-label="t('accessBack')" @click="returnToInfo">
            <ArrowLeft :size="20" />
          </button>
          <div class="usp-header-title">
            <span class="usp-target-icon" aria-hidden="true">
              <component :is="targetIcon" :size="18" />
            </span>
            <div class="usp-header-text">
              <h2 class="usp-title">{{ resolvedTitle }}</h2>
              <span v-if="showAutoSyncBadge" class="usp-sync-badge" data-testid="usp-auto-sync-badge">
                <RefreshCw :size="12" aria-hidden="true" />
                {{ t('shareAutoSyncBadge') }}
              </span>
            </div>
          </div>
          <button
            type="button"
            class="usp-close-btn"
            :aria-label="t('close')"
            data-testid="usp-close-btn"
            @click="handleClose"
          >
            <X :size="18" aria-hidden="true" />
          </button>
        </header>

        <div class="usp-body ui-modal-scroll">
          <div v-if="loading" class="usp-loading" data-testid="usp-loading" aria-busy="true">
            <div class="usp-loading-grid">
              <div class="usp-skeleton usp-skeleton-pane"></div>
              <div class="usp-skeleton usp-skeleton-hub"></div>
              <div class="usp-skeleton usp-skeleton-pane"></div>
            </div>
          </div>

          <div v-else-if="loadError" class="usp-error-box" role="alert" data-testid="usp-load-error">
            <p>{{ loadError }}</p>
            <button type="button" class="usp-btn-secondary" @click="loadState">{{ t('retry') }}</button>
          </div>

          <template v-else-if="state">
            <p v-if="actionError" class="usp-inline-error" role="alert" data-testid="usp-action-error">
              {{ actionError }}
              <button v-if="needsRefresh" type="button" class="usp-btn-secondary" data-refresh-access @click="loadState">{{ t('refresh') }}</button>
            </p>

            <!-- Native Yandex Disk external link bar (clearly separated above Q Space split) -->
            <div v-if="state.capabilities.canNativeYandex" class="usp-yandex-bar" data-testid="usp-yandex-native-card">
              <div class="usp-yandex-head">
                <div class="usp-section-title">
                  <Cloud :size="15" aria-hidden="true" />
                  <span>{{ t('shareYandexNativeTitle') }}</span>
                </div>
                <span
                  class="usp-status-pill"
                  :class="state.nativePubUrl ? 'usp-status-pill--active' : 'usp-status-pill--muted'"
                  data-testid="usp-yandex-native-status"
                >
                  {{ state.nativePubUrl ? t('shareYandexNativeOpenStatus') : t('accessNativeOff') }}
                </span>
              </div>

              <div v-if="state.nativePubUrl" class="usp-yandex-controls">
                <button
                  type="button"
                  class="usp-yandex-copy-btn"
                  :class="{ 'usp-yandex-copy-btn--copied': copiedTarget === 'yandex' }"
                  :aria-label="t('copyLink')"
                  :title="state.nativePubUrl"
                  data-testid="usp-yandex-copy-btn"
                  @click="copyUrl(state.nativePubUrl, 'yandex')"
                >
                  <Link2 :size="14" class="usp-link-icon" aria-hidden="true" />
                  <span class="usp-link-url">{{ state.nativePubUrl }}</span>
                  <span v-if="copiedTarget === 'yandex'" class="usp-yandex-copied-tag">
                    <Check :size="14" aria-hidden="true" />
                    {{ t('copied') }}
                  </span>
                  <Copy v-else :size="14" class="usp-copy-icon" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  class="usp-btn-danger-ghost usp-yandex-action-btn"
                  :disabled="busy"
                  data-testid="usp-yandex-unpublish-btn"
                  @click="unpublishYandex"
                >
                  <Unlink :size="14" aria-hidden="true" />
                  <span>{{ t('shareYandexNativeUnpublish') }}</span>
                </button>
              </div>

              <div v-else class="usp-row-actions">
                <button
                  type="button"
                  class="usp-btn-primary"
                  :disabled="busy"
                  data-testid="usp-yandex-publish-btn"
                  @click="publishYandex"
                >
                  <Globe :size="15" aria-hidden="true" />
                  <span>{{ t('shareYandexNativePublish') }}</span>
                </button>
              </div>
            </div>

            <!-- Mobile (< 760px) tactile segmented control (hidden on desktop) -->
            <div v-if="!accountsOnly" class="usp-tabs-wrap" data-testid="usp-mobile-tabs">
              <span id="usp-tabs-label" class="usp-tabs-label" data-testid="usp-tabs-label">{{ t('shareTabsLabel') }}</span>
              <div class="usp-tabs" role="tablist" aria-labelledby="usp-tabs-label">
                <span ref="tabThumbEl" class="usp-tabs-thumb" aria-hidden="true"></span>
                <button
                  id="usp-tab-link"
                  type="button"
                  role="tab"
                  class="usp-tab"
                  :class="{ 'usp-tab--active': activeTab === 0 }"
                  :aria-selected="activeTab === 0"
                  :tabindex="activeTab === 0 ? 0 : -1"
                  aria-controls="usp-panel-link"
                  data-testid="usp-tab-link"
                  @click="selectMobileTab(0)"
                  @keydown.left.prevent="selectMobileTab(0)"
                  @keydown.right.prevent="selectMobileTab(1)"
                >
                  <span class="usp-tab-label">{{ isMobileLayout ? mobileLinkTabLabel : t('shareTabLink') }}</span>
                  <span
                    v-if="publicLinkEnabled"
                    class="usp-tab-dot"
                    data-testid="usp-tab-link-dot"
                    aria-hidden="true"
                  ></span>
                </button>
                <button
                  id="usp-tab-email"
                  type="button"
                  role="tab"
                  class="usp-tab"
                  :class="{ 'usp-tab--active': activeTab === 1 }"
                  :aria-selected="activeTab === 1"
                  :tabindex="activeTab === 1 ? 0 : -1"
                  aria-controls="usp-panel-email"
                  data-testid="usp-tab-email"
                  @click="selectMobileTab(1)"
                  @keydown.left.prevent="selectMobileTab(0)"
                  @keydown.right.prevent="selectMobileTab(1)"
                >
                  <span class="usp-tab-label">{{ t('shareTabEmail') }}</span>
                  <span
                    v-if="activeGrants.length"
                    class="usp-tab-badge"
                    :class="{ 'usp-tab-badge--active': activeTab === 1 }"
                    data-testid="usp-tab-email-badge"
                  >
                    {{ activeGrants.length }}
                  </span>
                </button>
              </div>
            </div>

            <!-- Horizontal two-section layout + single centered Copy-Link hub (desktop) / 2-pane swipe pager + sticky thumb bar (mobile) -->
            <div class="usp-split">
              <div
                ref="pagerViewportEl"
                class="usp-pager-viewport"
                :class="{ 'usp-pager-viewport--dragging': swipe.isDragging.value }"
                data-testid="usp-pager-viewport"
              >
                <div ref="pagerTrackEl" class="usp-pager-track" data-testid="usp-pager-track">
                  <!-- Left section / Tab 0: Public link access -->
                  <section
                    v-if="!accountsOnly"
                    id="usp-panel-link"
                    class="usp-pane usp-pane--public"
                    :role="isMobileLayout ? 'tabpanel' : undefined"
                    :aria-labelledby="isMobileLayout ? 'usp-tab-link' : undefined"
                    :inert="isMobileLayout && activeTab !== 0 ? true : undefined"
                    :aria-hidden="isMobileLayout && activeTab !== 0 ? 'true' : undefined"
                    data-testid="usp-link-section"
                  >
                    <div class="usp-pane-head">
                      <div class="usp-section-title">
                        <span
                          class="usp-section-icon"
                          :class="publicLinkEnabled ? 'usp-section-icon--active' : 'usp-section-icon--muted'"
                          aria-hidden="true"
                        >
                          <Globe v-if="publicLinkEnabled" :size="15" />
                          <Lock v-else :size="15" />
                        </span>
                        <span>{{ t('sharePublicLinkTitle') }}</span>
                      </div>

                      <label
                        class="usp-switch"
                        :class="{ 'usp-switch--checked': publicLinkEnabled, 'usp-switch--disabled': busy }"
                        data-swipe-ignore
                      >
                        <input
                          type="checkbox"
                          role="switch"
                          class="usp-switch-input"
                          :checked="publicLinkEnabled"
                          :aria-checked="publicLinkEnabled"
                          :aria-label="t('sharePublicLinkToggleAria')"
                          :disabled="busy"
                          data-testid="usp-public-switch"
                          @change="onTogglePublicLink($event)"
                        />
                        <span class="usp-switch-track" aria-hidden="true">
                          <span class="usp-switch-thumb"></span>
                        </span>
                      </label>
                    </div>

                    <div
                      v-if="state.capabilities.canNativeYandex"
                      class="usp-notice"
                      data-testid="usp-yandex-qspace-notice"
                    >
                      <AlertCircle :size="15" aria-hidden="true" />
                      <span>{{ t('shareYandexQspaceNotice') }}</span>
                    </div>

                    <!-- Calm private-access state when public link is OFF -->
                    <div v-if="!state.link" class="usp-private-state" data-testid="usp-public-off-state">
                      <div class="usp-private-icon" aria-hidden="true">
                        <Lock :size="18" />
                      </div>
                      <p class="usp-private-text">{{ t('accessLinkOff') }}</p>
                    </div>

                    <!-- Link controls when public link is ON -->
                    <div v-else class="usp-link-settings" data-testid="usp-link-settings">
                      <div v-if="isMobileLayout && state.capabilities.canEditLink" class="usp-mobile-role-chips" role="group" :aria-label="t('shareLinkRoleLabel')" data-testid="usp-mobile-link-role-chips">
                        <button
                          type="button"
                          class="usp-role-chip"
                          :class="{ 'usp-role-chip--active': state.link.role === 'viewer' }"
                          :aria-pressed="state.link.role === 'viewer'"
                          :disabled="busy"
                          data-testid="usp-link-role-chip-viewer"
                          @click="onChangeLinkRole('viewer')"
                        >
                          {{ compactRoleLabel('viewer') }}
                        </button>
                        <button
                          type="button"
                          class="usp-role-chip"
                          :class="{ 'usp-role-chip--active': state.link.role === 'editor' }"
                          :aria-pressed="state.link.role === 'editor'"
                          :disabled="busy"
                          data-testid="usp-link-role-chip-editor"
                          @click="onChangeLinkRole('editor')"
                        >
                          {{ compactRoleLabel('editor') }}
                        </button>
                      </div>

                      <div class="usp-controls-grid">
                        <div v-if="!isMobileLayout && state.capabilities.canEditLink" class="usp-field" data-testid="usp-link-role-field">
                          <label for="usp-link-role" class="usp-label">{{ t('shareLinkRoleLabel') }}</label>
                          <select
                            id="usp-link-role"
                            class="usp-select"
                            :value="state.link.role"
                            :disabled="busy"
                            data-testid="usp-link-role-select"
                            @change="onChangeLinkRole(($event.target as HTMLSelectElement).value as ShareLinkRole)"
                          >
                            <option value="viewer">{{ t('shareRoleViewer') }}</option>
                            <option value="editor">{{ t('shareRoleEditor') }}</option>
                          </select>
                        </div>

                        <div class="usp-field" data-testid="usp-expiry-field">
                          <label for="usp-expiry-select" class="usp-label">{{ t('shareExpiryLabel') }}</label>
                          <select
                            id="usp-expiry-select"
                            class="usp-select"
                            :value="expiryPreset"
                            :disabled="busy"
                            data-testid="usp-expiry-select"
                            @change="onChangeExpiry(($event.target as HTMLSelectElement).value)"
                          >
                            <option value="never">{{ t('shareExpiryNever') }}</option>
                            <option value="24h">{{ t('shareExpiry24h') }}</option>
                            <option value="7d">{{ t('shareExpiry7d') }}</option>
                            <option value="30d">{{ t('shareExpiry30d') }}</option>
                            <option v-if="expiryPreset === 'custom' && formattedExpiry" value="custom">
                              {{ t('shareExpiryUntil').replace('{date}', formattedExpiry) }}
                            </option>
                          </select>
                        </div>
                      </div>

                      <!-- Mobile-only collapsible summary row for secondary link controls -->
                      <button
                        type="button"
                        class="usp-more-trigger"
                        :aria-expanded="mobileAdvancedOpen"
                        data-testid="usp-more-settings-toggle"
                        @click="mobileAdvancedOpen = !mobileAdvancedOpen"
                      >
                        <SlidersHorizontal :size="15" class="usp-more-icon" aria-hidden="true" />
                        <span class="usp-more-title">{{ t('shareMoreSettings') }}</span>
                        <span class="usp-more-badges">
                          <span
                            v-if="state.link.passwordEnabled"
                            class="usp-pill-mini"
                            data-testid="usp-more-password-badge"
                          >
                            {{ t('sharePasswordActiveShort') }}
                          </span>
                          <span
                            v-if="state.capabilities.canListInPublic && state.link.listedInPublic && !state.link.publicHidden"
                            class="usp-pill-mini usp-pill-mini--neutral"
                          >
                            {{ t('sharePublicListedShort') }}
                          </span>
                        </span>
                        <ChevronRight
                          :size="16"
                          class="usp-chevron"
                          :class="{ 'usp-chevron--open': mobileAdvancedOpen }"
                          aria-hidden="true"
                        />
                      </button>

                      <div
                        v-show="!isMobileLayout || mobileAdvancedOpen"
                        class="usp-more-content"
                        data-testid="usp-more-settings-body"
                      >
                        <!-- Password protection -->
                        <div class="usp-subblock" data-testid="usp-password-section">
                          <label class="usp-checkbox" for="usp-password-toggle">
                            <input
                              id="usp-password-toggle"
                              type="checkbox"
                              :checked="passwordEditorOpen"
                              :disabled="busy"
                              data-testid="usp-password-toggle"
                              @change="onTogglePassword(($event.target as HTMLInputElement).checked)"
                            />
                            <span>{{ t('sharePasswordToggle') }}</span>
                            <span v-if="state.link.passwordEnabled" class="usp-pill-mini" data-testid="usp-password-set-badge">
                              {{ t('sharePasswordSetHint') }}
                            </span>
                          </label>

                          <div v-if="passwordEditorOpen" class="usp-password-form">
                            <label for="usp-password-input" class="usp-label">{{ t('sharePasswordLabel') }}</label>
                            <div class="usp-inline-row">
                              <input
                                id="usp-password-input"
                                v-model="passwordDraft"
                                type="password"
                                class="usp-input"
                                :placeholder="t('sharePasswordPlaceholder')"
                                autocomplete="new-password"
                                data-testid="usp-password-input"
                                @keydown.enter.prevent="savePassword"
                              />
                              <button
                                type="button"
                                class="usp-btn-primary"
                                :disabled="busy || !passwordDraft.trim()"
                                data-testid="usp-password-save-btn"
                                @click="savePassword"
                              >
                                {{ t('save') }}
                              </button>
                            </div>
                            <button
                              v-if="state.link.passwordEnabled"
                              type="button"
                              class="usp-btn-text-danger"
                              :disabled="busy"
                              data-testid="usp-password-clear-btn"
                              @click="clearPassword"
                            >
                              {{ t('sharePasswordClear') }}
                            </button>
                          </div>
                        </div>

                        <!-- Show in Public directory (strictly capabilities.canListInPublic) -->
                        <div v-if="state.capabilities.canListInPublic" class="usp-subblock" data-testid="usp-public-listing">
                          <label
                            class="usp-checkbox"
                            :class="{ 'usp-checkbox--locked': state.link.publicHidden }"
                            for="usp-list-public-checkbox"
                            @click="state.link.publicHidden && (hiddenNoteVisible = true)"
                          >
                            <input
                              id="usp-list-public-checkbox"
                              type="checkbox"
                              :checked="state.link.listedInPublic && !state.link.publicHidden"
                              :disabled="busy || state.link.passwordEnabled || state.link.publicHidden"
                              data-testid="usp-list-public-checkbox"
                              @change="onToggleListedInPublic(($event.target as HTMLInputElement).checked)"
                            />
                            <span>{{ t('showInPublic') }}</span>
                          </label>
                          <p v-if="state.link.publicHidden && hiddenNoteVisible" class="usp-helper-warn" role="status">
                            {{ t('hiddenByAdmin') }}
                          </p>
                        </div>

                        <!-- Collapsible Custom Slug (strictly capabilities.canCustomSlug, collapsed by default) -->
                        <div v-if="state.capabilities.canCustomSlug" class="usp-subblock" data-testid="usp-custom-slug-section">
                          <button
                            type="button"
                            class="usp-collapse-trigger"
                            :aria-expanded="slugExpanded"
                            data-testid="usp-slug-toggle"
                            @click="slugExpanded = !slugExpanded"
                          >
                            <ChevronRight :size="15" class="usp-chevron" :class="{ 'usp-chevron--open': slugExpanded }" aria-hidden="true" />
                            <span>{{ t('shareCustomSlugToggle') }}</span>
                            <span v-if="state.link.slug" class="usp-slug-preview">{{ effectiveSlugPrefix }}{{ state.link.slug }}</span>
                          </button>

                          <div v-if="slugExpanded" class="usp-slug-body" data-testid="usp-slug-body">
                            <label for="usp-slug-input" class="usp-label">{{ t('shareCustomSlugLabel') }}</label>
                            <div class="usp-slug-row">
                              <span class="usp-slug-prefix">{{ effectiveSlugPrefix }}</span>
                              <input
                                id="usp-slug-input"
                                v-model="slugDraft"
                                type="text"
                                class="usp-input usp-slug-input"
                                spellcheck="false"
                                autocapitalize="off"
                                autocomplete="off"
                                data-testid="usp-slug-input"
                                @keydown.enter.prevent="saveSlug"
                              />
                              <button
                                type="button"
                                class="usp-btn-primary"
                                :disabled="busy || Boolean(slugFormatError)"
                                data-testid="usp-slug-save-btn"
                                @click="saveSlug"
                              >
                                {{ t('save') }}
                              </button>
                            </div>
                            <p v-if="slugFormatError || slugServerError" class="usp-field-error" role="alert">
                              {{ slugServerError || slugFormatError }}
                            </p>
                            <p v-else class="usp-helper">{{ t('slugHint') }}</p>
                          </div>
                        </div>

                        <!-- Reissue link with inline confirmation -->
                        <div class="usp-reissue-area">
                          <button
                            v-if="!confirmReissue"
                            type="button"
                            class="usp-btn-secondary usp-reissue-btn"
                            :disabled="busy"
                            data-testid="usp-reissue-btn"
                            @click="confirmReissue = true"
                          >
                            <RefreshCw :size="14" aria-hidden="true" />
                            <span>{{ t('shareReissueBtn') }}</span>
                          </button>

                          <div v-else class="usp-confirm-box" role="alertdialog" :aria-label="t('shareReissueConfirmTitle')" data-testid="usp-reissue-confirm">
                            <p class="usp-confirm-title">{{ t('shareReissueConfirmTitle') }}</p>
                            <p class="usp-confirm-text">{{ t('shareReissueConfirmMessage') }}</p>
                            <div class="usp-confirm-actions">
                              <button
                                type="button"
                                class="usp-btn-danger"
                                :disabled="busy"
                                data-testid="usp-reissue-confirm-btn"
                                @click="reissueCurrentLink"
                              >
                                {{ t('shareReissueBtn') }}
                              </button>
                              <button
                                type="button"
                                class="usp-btn-secondary"
                                :disabled="busy"
                                @click="confirmReissue = false"
                              >
                                {{ t('cancel') }}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>

                      <button
                        v-if="isMobileLayout"
                        type="button"
                        class="usp-mobile-revoke-pill"
                        :disabled="busy"
                        data-testid="usp-mobile-revoke-link-btn"
                        @click="revokePublicLink"
                      >
                        <Unlink :size="14" aria-hidden="true" />
                        <span>{{ mobileRevokeLinkLabel }}</span>
                      </button>
                    </div>
                  </section>

                  <!-- Right section / Tab 1: Email access (always active & independent) -->
                  <section
                    id="usp-panel-email"
                    class="usp-pane usp-pane--grants"
                    :role="isMobileLayout && !accountsOnly ? 'tabpanel' : undefined"
                    :aria-labelledby="isMobileLayout && !accountsOnly ? 'usp-tab-email' : undefined"
                    :inert="isMobileLayout && !accountsOnly && activeTab !== 1 ? true : undefined"
                    :aria-hidden="isMobileLayout && !accountsOnly && activeTab !== 1 ? 'true' : undefined"
                    data-testid="usp-grants-section"
                  >
                    <div class="usp-pane-head">
                      <div class="usp-section-title">
                        <span class="usp-section-icon usp-section-icon--muted" aria-hidden="true">
                          <Users :size="15" />
                        </span>
                        <span>{{ t('accessDirect') }}</span>
                      </div>
                      <span v-if="activeGrants.length" class="usp-count-badge" data-testid="usp-grants-count">
                        {{ activeGrants.length }}
                      </span>
                    </div>

                    <form
                      class="usp-grant-form"
                      :class="{ 'usp-grant-form--mobile-compose': isMobileLayout }"
                      novalidate
                      @submit.prevent="inviteGrant"
                      @focusin="onInviteFocusIn"
                    >
                      <div class="usp-grant-compose" data-testid="usp-grant-compose">
                        <div class="usp-field usp-grant-email-field">
                          <label for="usp-grant-email" class="usp-label usp-grant-label">{{ t('shareEmailInputLabel') }}</label>
                          <ContactEmailInput
                            id="usp-grant-email"
                            v-model.trim="grantEmail"
                            :placeholder="inviteInputPlaceholder"
                            :exclude="excludedEmails"
                            data-testid="usp-grant-email"
                          />
                        </div>

                        <div class="usp-grant-row">
                          <div class="usp-field usp-grant-role-field">
                            <label for="usp-grant-role" class="usp-label usp-grant-label">{{ t('shareEmailRoleLabel') }}</label>
                            <div class="usp-grant-role-wrap">
                              <select
                                id="usp-grant-role"
                                v-model="grantRole"
                                class="usp-select usp-grant-role-select"
                                :aria-label="t('shareEmailRoleLabel')"
                                :disabled="busy || state.capabilities.grantRoles.length <= 1"
                                data-testid="usp-grant-role"
                              >
                                <option v-for="r in state.capabilities.grantRoles" :key="r" :value="r">
                                  {{ isMobileLayout ? compactRoleLabel(r) : roleLabel(r) }}
                                </option>
                              </select>
                              <ChevronDown v-if="isMobileLayout" :size="13" class="usp-grant-role-caret" aria-hidden="true" />
                            </div>
                          </div>

                          <button
                            type="submit"
                            class="usp-btn-primary usp-grant-submit"
                            :class="{ 'usp-grant-submit--circle': isMobileLayout }"
                            :aria-label="t('inviteBtn')"
                            :disabled="busy || !grantEmail.trim()"
                            data-testid="usp-grant-submit"
                          >
                            <template v-if="isMobileLayout">
                              <Loader2 v-if="invitingGrant" :size="18" class="usp-spin" aria-hidden="true" />
                              <ArrowRight v-else :size="18" aria-hidden="true" />
                            </template>
                            <template v-else>{{ t('inviteBtn') }}</template>
                          </button>
                        </div>
                      </div>
                    </form>

                    <p v-if="!state.grants.length" class="usp-empty-note" data-testid="usp-grants-empty">
                      {{ t('accessDirectEmpty') }}
                    </p>

                    <div v-else class="usp-grants-section-body">
                      <button
                        v-if="isMobileLayout"
                        type="button"
                        class="usp-grants-disclosure"
                        :class="{ 'usp-grants-disclosure--open': grantsExpanded }"
                        :aria-expanded="grantsExpanded"
                        aria-controls="usp-grants-list-el"
                        data-testid="usp-grants-disclosure"
                        @click="toggleGrantsDisclosure"
                      >
                        <span v-if="previewGrants.length" class="usp-mini-avatars" aria-hidden="true">
                          <span
                            v-for="grant in previewGrants"
                            :key="grant.userId"
                            class="usp-mini-avatar"
                          >
                            {{ grantInitial(grant) }}
                          </span>
                        </span>
                        <span class="usp-grants-disclosure-label">{{ grantsDisclosureLabel }}</span>
                        <ChevronRight
                          :size="16"
                          class="usp-chevron"
                          :class="{ 'usp-chevron--open': grantsExpanded }"
                          aria-hidden="true"
                        />
                      </button>

                      <ul
                        v-if="!isMobileLayout || grantsExpanded"
                        id="usp-grants-list-el"
                        class="usp-grants-list"
                        data-testid="usp-grants-list"
                      >
                        <li v-for="grant in state.grants" :key="grant.userId" class="usp-grant-item" :data-grant-user="grant.userId">
                          <span v-if="isMobileLayout" class="usp-grant-avatar" aria-hidden="true">{{ grantInitial(grant) }}</span>
                          <div class="usp-grant-who">
                            <AuthorContactPopover
                              v-if="handlesEnabled"
                              :person="grantPerson(grant)"
                              :in-modal="true"
                              class="usp-grant-name"
                            />
                            <span v-else class="usp-grant-name">{{ grant.name || visibleEmail(grant.email) || grant.userId }}</span>
                            <span v-if="grant.pending" class="usp-grant-pending" data-grant-pending>{{ t('accessWaiting') }}</span>
                            <span v-else-if="grantSubtitle(grant)" class="usp-grant-email">{{ grantSubtitle(grant) }}</span>
                          </div>
                          <select
                            v-if="state.capabilities.grantRoles.length > 1"
                            class="usp-select usp-grant-item-role"
                            :aria-label="t('shareEmailRoleLabel')"
                            :value="grant.role"
                            :disabled="busy"
                            data-testid="usp-grant-item-role"
                            @change="changeGrantRole(grant, $event)"
                          >
                            <option v-for="r in state.capabilities.grantRoles" :key="r" :value="r">
                              {{ isMobileLayout ? compactRoleLabel(r) : roleLabel(r) }}
                            </option>
                          </select>
                          <span v-else class="usp-grant-role-pill">{{ isMobileLayout ? compactRoleLabel(grant.role) : roleLabel(grant.role) }}</span>
                          <button
                            type="button"
                            class="usp-icon-danger-btn"
                            :aria-label="t(grant.pending ? 'accessCancelInvite' : 'accessRemovePerson')"
                            :disabled="busy"
                            data-testid="usp-grant-remove"
                            @click="removeGrant(grant)"
                          >
                            <Trash2 :size="15" aria-hidden="true" />
                          </button>
                        </li>
                      </ul>
                    </div>
                  </section>
                </div>
              </div>

              <!-- Single Copy-Link Hub: centered column on desktop (>= 760px), sticky thumb-zone bar on mobile (< 760px) -->
              <div v-if="accountsOnly" class="usp-address" data-testid="usp-space-address">
                <span class="usp-address-text">
                  <b>{{ t('shareSpaceAddress') }}</b>
                  <span>{{ t('accessSpaceAddressHint') }}</span>
                </span>
                <button
                  type="button"
                  class="usp-btn-secondary"
                  :disabled="!activeCopyUrl"
                  :title="activeCopyUrl"
                  data-testid="usp-copy-link-btn"
                  @click="copyUrl(activeCopyUrl, 'qspace')"
                >
                  <Check v-if="copiedTarget === 'qspace'" :size="15" aria-hidden="true" />
                  <Link2 v-else :size="15" aria-hidden="true" />
                  <span aria-live="polite">{{ copiedTarget === 'qspace' ? t('copied') : t('shareSpaceAddressCopy') }}</span>
                </button>
              </div>
              <div v-else class="usp-copy-axis" data-testid="usp-copy-hub">
                <span class="usp-axis-line" aria-hidden="true"></span>
                <button
                  type="button"
                  class="usp-copy-hub-btn"
                  :class="{
                    'usp-copy-hub-btn--public': publicLinkEnabled,
                    'usp-copy-hub-btn--private': !publicLinkEnabled,
                    'usp-copy-hub-btn--copied': copiedTarget === 'qspace',
                  }"
                  :disabled="!activeCopyUrl"
                  :title="activeCopyUrl"
                  :aria-label="copyButtonAriaLabel"
                  data-testid="usp-copy-link-btn"
                  @click="copyUrl(activeCopyUrl, 'qspace')"
                >
                  <span class="usp-copy-medallion" aria-hidden="true">
                    <Transition name="usp-icon-morph" mode="out-in">
                      <Check v-if="copiedTarget === 'qspace'" key="check" :size="18" />
                      <Copy v-else key="copy" :size="18" />
                    </Transition>
                  </span>
                  <span class="usp-copy-hub-text">
                    <span
                      class="usp-copy-hub-label"
                      :class="{ 'usp-copied-tag': copiedTarget === 'qspace' }"
                      aria-live="polite"
                    >
                      {{ copiedTarget === 'qspace' ? t('copied') : t('shareCopyLinkAction') }}
                    </span>
                    <span
                      class="usp-copy-hub-pill"
                      :class="publicLinkEnabled ? 'usp-copy-hub-pill--public' : 'usp-copy-hub-pill--private'"
                      data-testid="usp-copy-status-pill"
                    >
                      <Globe v-if="publicLinkEnabled && !state.link?.authRequired" :size="12" class="usp-pill-icon" aria-hidden="true" />
                      <Lock v-else :size="12" class="usp-pill-icon" aria-hidden="true" />
                      <span>
                        {{
                          state.link?.authRequired ? t('accessLinkAuth') : publicLinkEnabled
                            ? (isMobileLayout ? t('shareCopyBadgePublicShort') : t('shareCopyBadgePublic'))
                            : restrictedCopyLabel
                        }}
                      </span>
                    </span>
                    <span v-if="compactCopyUrl" class="usp-copy-hub-url">{{ compactCopyUrl }}</span>
                  </span>
                </button>
                <span class="usp-axis-line" aria-hidden="true"></span>
              </div>
            </div>
          </template>
        </div>

        <!-- Footer: Save as Album (share_bundle only) -->
        <footer v-if="state && state.capabilities.canSaveAsAlbum" class="usp-footer" data-testid="usp-save-album-footer">
          <button
            v-if="!albumSaveOpen"
            type="button"
            class="usp-btn-secondary usp-save-album-btn"
            :disabled="busy"
            data-testid="usp-save-as-album-btn"
            @click="openSaveAlbum"
          >
            <FolderPlus :size="16" aria-hidden="true" />
            <span>{{ t('shareSaveAsAlbum') }}</span>
          </button>

          <form v-else class="usp-album-form" data-testid="usp-save-album-form" @submit.prevent="confirmSaveAsAlbum">
            <label for="usp-album-name-input" class="usp-label">{{ t('shareSaveAsAlbumTitle') }}</label>
            <div class="usp-inline-row">
              <input
                id="usp-album-name-input"
                v-model.trim="albumNameDraft"
                type="text"
                class="usp-input"
                :placeholder="t('shareSaveAsAlbumPlaceholder')"
                data-testid="usp-album-name-input"
              />
              <button
                type="submit"
                class="usp-btn-primary"
                :disabled="busy || !albumNameDraft.trim()"
                data-testid="usp-album-save-confirm-btn"
              >
                {{ t('save') }}
              </button>
              <button
                type="button"
                class="usp-btn-secondary"
                :disabled="busy"
                @click="albumSaveOpen = false"
              >
                {{ t('cancel') }}
              </button>
            </div>
            <p v-if="state.link" class="usp-album-note">{{ t('shareSaveAsAlbumClosesLink') }}</p>
          </form>
        </footer>
    </template>
  </UiModal>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { LAYOUT, useMediaQuery } from '../composables/layoutMedia';
import { registerBackHandler } from '../composables/useBackHandler';
import { confirmDialog } from '../composables/appDialog';
import { useHorizontalSwipeTabs } from '../composables/useHorizontalSwipeTabs';
import UiModal from './ui/UiModal.vue';
import AccessInfo from './AccessInfo.vue';
import { invalidateAccessContext, type AccessTarget } from '../sharing/accessContext';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Code,
  Copy,
  File,
  FileText,
  Folder,
  FolderPlus,
  Globe,
  LayoutGrid,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Unlink,
  Users,
  X,
} from '@lucide/vue';
import SpaceIcon from './SpaceIcon.vue';
import {
  buildFullShareUrl,
  sharesApi,
  type ShareGrantRole,
  type ShareLinkRole,
  type ShareStateDto,
  type ShareTargetType,
} from '../api/shares';
import { spacesApi, type SpaceDetails } from '../api/spaces';
import { useI18n } from '../composables/useI18n';
import { buildDirectResourceUrl, formatCompactShareUrl } from '../sharing/directUrl';
import { slugFormatIsValid } from '../sharing/slug';
import ContactEmailInput from './ContactEmailInput.vue';
import AuthorContactPopover, { type AuthorContactPerson } from './sharing/AuthorContactPopover.vue';
import { formatDisplayName, formatIdentitySubtitle, normalizeHandleTag, visibleEmail } from '../notifications/handleDisplay';
import { isNotificationsAndHandlesEnabled } from '../notifications/notificationsFlag';

export type UnifiedShareCloseSummary = {
  hasLink: boolean;
  grantCount: number;
  pendingCount?: number;
  convertedToAlbum: boolean;
  targetId: string;
};

const props = withDefaults(defineProps<{
  open: boolean;
  targetType: ShareTargetType;
  targetId?: string;
  path?: string;
  isDir?: boolean;
  title?: string;
  teleportDisabled?: boolean;
  showAccess?: boolean;
  sourceId?: string;
  subPath?: string;
  autoSyncBadge?: boolean;
  /** Opens on the people instead of the public link. */
  startWith?: 'link' | 'people';
}>(), {
  targetId: '',
  path: '',
  isDir: false,
  title: '',
  teleportDisabled: false,
  autoSyncBadge: false,
  startWith: 'link',
});

const emit = defineEmits<{
  close: [summary: UnifiedShareCloseSummary];
  changed: [state: ShareStateDto];
  'saved-as-album': [space: SpaceDetails];
  feedback: [kind: 'success' | 'error', message: string];
}>();

const { t, locale } = useI18n();

const info = ref<InstanceType<typeof AccessInfo>>();
const accessTarget = computed<AccessTarget>(() => ({
  targetType: props.targetType, targetId: props.targetId, path: props.path,
  sourceId: props.sourceId, subPath: props.subPath,
}));
const sharing = ref(false);
const showInfo = computed(() => props.showAccess && !sharing.value);
function openSharing() {
  sharing.value = true;
  void loadState();
  nextTick(() => modalRef.value?.dialogEl?.querySelector<HTMLButtonElement>('[data-info-return]')?.focus({preventScroll:true}));
}
function returnToInfo() {
  sharing.value = false;
  nextTick(() => modalRef.value?.dialogEl?.querySelector<HTMLButtonElement>('[data-info-share]')?.focus({preventScroll:true}));
}
const modalRef = ref<InstanceType<typeof UiModal> | null>(null);
const pagerViewportEl = ref<HTMLElement | null>(null);
const pagerTrackEl = ref<HTMLElement | null>(null);
const tabThumbEl = ref<HTMLElement | null>(null);
const isMobileLayout = useMediaQuery(LAYOUT.shareCompact);
const activeTab = ref(0);
const mobileAdvancedOpen = ref(false);
const grantsExpanded = ref(false);
const grantsUserExpanded = ref(false);
const invitingGrant = ref(false);

const keyboardInset = ref(0);
const viewportHeight = ref<number | null>(null);
const isKeyboardOpen = computed(() => isMobileLayout.value && keyboardInset.value > 80);

const mobileKeyboardStyle = computed<Record<string, string> | undefined>(() => {
  if (!isKeyboardOpen.value || viewportHeight.value === null) return undefined;
  const maxH = Math.max(240, viewportHeight.value - 8);
  return {
    '--usp-kb-inset': `${keyboardInset.value}px`,
    '--usp-vv-height': `${viewportHeight.value}px`,
    maxHeight: `${maxH}px`,
    marginBottom: `${keyboardInset.value}px`,
  };
});

function syncDropdownViewportVar() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (isKeyboardOpen.value && viewportHeight.value !== null) {
    const avail = Math.max(96, viewportHeight.value - 196);
    root.style.setProperty('--usp-vv-dropdown-max-h', `${avail}px`);
    root.classList.add('usp-kb-active');
  } else {
    root.style.removeProperty('--usp-vv-dropdown-max-h');
    root.classList.remove('usp-kb-active');
  }
}

function updateVisualViewport() {
  if (typeof window === 'undefined' || !window.visualViewport) {
    keyboardInset.value = 0;
    viewportHeight.value = null;
    syncDropdownViewportVar();
    return;
  }
  const vv = window.visualViewport;
  const inset = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
  const nextHeight = Math.round(vv.height);
  const changed = inset !== keyboardInset.value || nextHeight !== viewportHeight.value;
  keyboardInset.value = inset;
  viewportHeight.value = nextHeight;
  if (isMobileLayout.value && inset > 80 && !grantsUserExpanded.value) {
    grantsExpanded.value = false;
  }
  syncDropdownViewportVar();
  if (changed && isMobileLayout.value) {
    void nextTick(() => {
      window.dispatchEvent(new Event('resize'));
    });
  }
}

function attachVisualViewportListeners() {
  if (typeof window === 'undefined' || !window.visualViewport) return;
  window.visualViewport.addEventListener('resize', updateVisualViewport);
  window.visualViewport.addEventListener('scroll', updateVisualViewport);
  updateVisualViewport();
}

function detachVisualViewportListeners() {
  if (typeof window !== 'undefined' && window.visualViewport) {
    window.visualViewport.removeEventListener('resize', updateVisualViewport);
    window.visualViewport.removeEventListener('scroll', updateVisualViewport);
  }
  keyboardInset.value = 0;
  viewportHeight.value = null;
  syncDropdownViewportVar();
}

watch(isMobileLayout, () => {
  syncDropdownViewportVar();
});

const state = ref<ShareStateDto | null>(null);
/** A regular Space opens only for accounts: the panel is its people and its address. */
const accountsOnly = computed(() => state.value?.capabilities.canPublicLink === false);
const loading = ref(false);
const loadError = ref('');
const actionError = ref('');
const needsRefresh = ref(false);
const busy = ref(false);

function blurActiveInsideHiddenPane(nextTab: number) {
  if (!isMobileLayout.value || typeof document === 'undefined') return;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return;
  const hiddenId = nextTab === 0 ? 'usp-panel-email' : 'usp-panel-link';
  if (active.closest(`#${hiddenId}`)) {
    active.blur();
  }
}

const swipe = useHorizontalSwipeTabs({
  viewportEl: pagerViewportEl,
  trackEl: pagerTrackEl,
  thumbEl: tabThumbEl,
  activeIndex: activeTab,
  tabCount: 2,
  enabled: () => isMobileLayout.value && !accountsOnly.value,
  onChange: (next) => {
    blurActiveInsideHiddenPane(next);
  },
});

function selectMobileTab(index: number) {
  swipe.selectTab(index);
}

const copiedTarget = ref<'qspace' | 'yandex' | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

const passwordEditorOpen = ref(false);
const passwordDraft = ref('');
const hiddenNoteVisible = ref(false);
const slugExpanded = ref(false);
const slugDraft = ref('');
const slugServerError = ref('');
const confirmReissue = ref(false);

const grantEmail = ref('');
const grantRole = ref<ShareGrantRole>('viewer');

const albumSaveOpen = ref(false);
const albumNameDraft = ref('');
const convertedToAlbum = ref(false);

let loadSeq = 0;

const targetIcon = computed(() => {
  switch (props.targetType) {
    case 'folder': return Folder;
    case 'text-document': return FileText;
    case 'html-document': return Code;
    case 'canvas':
    case 'interactive-template': return LayoutGrid;
    case 'space': return SpaceIcon;
    case 'yandex_ref': return Cloud;
    default: return File;
  }
});

const resolvedTitle = computed(() => state.value?.title || props.title || t('sharePanelHeading'));
const dialogAriaLabel = computed(() => `${t(showInfo.value ? 'access' : 'sharePanelHeading')}: ${resolvedTitle.value}`);
const showAutoSyncBadge = computed(() => Boolean(state.value?.autoSyncBadge || props.autoSyncBadge));

const publicLinkEnabled = computed(() => Boolean(state.value?.link));

const primaryShareUrl = computed(() => {
  const link = state.value?.link;
  if (!link) return '';
  return buildFullShareUrl(link.url || `/s/${link.token}`);
});

const directResourceUrl = computed(() => {
  const targetType = state.value?.targetType ?? props.targetType;
  const targetId = state.value?.targetId || props.targetId;
  return buildDirectResourceUrl(targetType, targetId);
});

const activeCopyUrl = computed(() => (publicLinkEnabled.value && !accountsOnly.value ? primaryShareUrl.value : directResourceUrl.value));
const compactCopyUrl = computed(() => formatCompactShareUrl(activeCopyUrl.value));
const restrictedCopyLabel = computed(() => {
  return (state.value?.targetType ?? props.targetType) === 'yandex_ref'
    ? t('accessSectionAddress')
    : t('accessItemAddress');
});
const copyButtonAriaLabel = computed(() => {
  const modeLabel = state.value?.link?.authRequired ? t('accessLinkAuth') : publicLinkEnabled.value ? t('shareCopyBadgePublic') : restrictedCopyLabel.value;
  return `${t('shareCopyLinkAction')} (${modeLabel})`;
});

const effectiveSlugPrefix = computed(() => {
  if (state.value?.link?.slugPrefix) return state.value.link.slugPrefix;
  if (props.targetType === 'canvas') return '/canvas/';
  if (props.targetType === 'text-document') return '/docs/';
  if (props.targetType === 'html-document') return '/html/';
  return '/s/';
});

const slugFormatError = computed(() => (slugFormatIsValid(slugDraft.value) ? '' : t('slugInvalidFormat')));

const expiryPreset = computed<'never' | '24h' | '7d' | '30d' | 'custom'>(() => {
  const expiresAt = state.value?.link?.expiresAt;
  if (!expiresAt) return 'never';
  const diffHours = (new Date(expiresAt).getTime() - Date.now()) / (1000 * 60 * 60);
  if (diffHours > 18 && diffHours <= 30) return '24h';
  if (diffHours > 24 * 6 && diffHours <= 24 * 8) return '7d';
  if (diffHours > 24 * 27 && diffHours <= 24 * 32) return '30d';
  return 'custom';
});

const formattedExpiry = computed(() => {
  const expiresAt = state.value?.link?.expiresAt;
  if (!expiresAt) return '';
  try {
    return new Date(expiresAt).toLocaleDateString(locale.value === 'ru' ? 'ru-RU' : 'en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return expiresAt;
  }
});

const handlesEnabled = computed(() => isNotificationsAndHandlesEnabled());

const excludedEmails = computed(() => {
  const excluded: string[] = [];
  for (const g of state.value?.grants ?? []) {
    if (g.email) excluded.push(g.email);
    const h = normalizeHandleTag(g.handle);
    if (h) excluded.push(h);
    const tg = normalizeHandleTag(g.telegramUsername);
    if (tg) excluded.push(tg);
  }
  return excluded;
});

function grantPerson(grant: ShareStateDto['grants'][number]): AuthorContactPerson {
  return {
    id: grant.userId,
    name: formatDisplayName(grant, ''),
    email: grant.email ?? null,
    handle: grant.handle ?? null,
    telegramUsername: grant.telegramUsername ?? null,
  };
}

function grantSubtitle(grant: ShareStateDto['grants'][number]): string | null {
  if (!handlesEnabled.value) return grant.name ? visibleEmail(grant.email) : null;
  return formatIdentitySubtitle(grant, formatDisplayName(grant, ''));
}

const mobileLinkTabLabel = computed(() => (locale.value === 'ru' ? 'Ссылка' : 'Link'));
const mobileRevokeLinkLabel = computed(() => (locale.value === 'ru' ? 'Отключить ссылку' : 'Disable link'));
const inviteInputPlaceholder = computed(() => {
  if (isMobileLayout.value) {
    return locale.value === 'ru' ? '@имя или email' : '@handle or email';
  }
  return handlesEnabled.value ? t('shareIdentifierPlaceholder') : t('email');
});

const activeGrants = computed(() => state.value?.grants.filter(grant => !grant.pending) ?? []);
const pendingCount = computed(() => (state.value?.grants.length ?? 0) - activeGrants.value.length);
const previewGrants = computed(() => activeGrants.value.slice(0, 3));
const grantsDisclosureLabel = computed(() => [
  activeGrants.value.length ? t('accessDirect') + ' · ' + activeGrants.value.length : '',
  pendingCount.value ? t('accessPendingTotal').replace('{count}', String(pendingCount.value)) : '',
].filter(Boolean).join(' · '));

function grantInitial(grant: ShareStateDto['grants'][number]): string {
  const source = (grant.name || grant.handle || visibleEmail(grant.email) || grant.userId || '?').replace(/^@/, '').trim();
  return (source.charAt(0) || '?').toUpperCase();
}

function compactRoleLabel(role: ShareGrantRole | ShareLinkRole): string {
  if (role === 'editor' && props.targetType === 'space') return t('accessContributor');
  if (locale.value === 'ru') {
    if (role === 'editor') return 'Редактор';
    if (role === 'contributor') return 'Участник';
    return 'Чтение';
  }
  if (role === 'editor') return 'Editor';
  if (role === 'contributor') return 'Contributor';
  return 'Viewer';
}

function toggleGrantsDisclosure() {
  grantsExpanded.value = !grantsExpanded.value;
  grantsUserExpanded.value = grantsExpanded.value;
}

function onInviteFocusIn(event: FocusEvent) {
  if (!isMobileLayout.value) return;
  const target = event.target as HTMLElement | null;
  if (target && target.tagName === 'INPUT' && !grantsUserExpanded.value) {
    grantsExpanded.value = false;
  }
}

async function revokePublicLink() {
  if (!state.value?.link) return;
  await runMutation(async () => {
    if (!state.value?.link) return;
    await sharesApi.revokeLink(state.value.link.id);
    state.value = { ...state.value, link: null };
    passwordEditorOpen.value = false;
    confirmReissue.value = false;
  });
}

function roleLabel(role: ShareGrantRole | ShareLinkRole): string {
  if (role === 'editor' && props.targetType === 'space') return t('accessContributor');
  if (role === 'editor') return t('shareRoleEditor');
  if (role === 'contributor') return t('shareRoleContributor');
  return t('shareRoleViewer');
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function syncLocalFormFromState(next: ShareStateDto) {
  passwordEditorOpen.value = Boolean(next.link?.passwordEnabled);
  passwordDraft.value = '';
  slugDraft.value = next.link?.slug || '';
  slugServerError.value = '';
  hiddenNoteVisible.value = false;
  confirmReissue.value = false;
  const roles = next.capabilities.grantRoles;
  const firstRole = roles[0];
  if (firstRole && !roles.includes(grantRole.value)) {
    grantRole.value = firstRole;
  }
}

async function loadState() {
  if (!props.open || showInfo.value) return;
  if (!props.targetId && !props.path) return;
  const seq = ++loadSeq;
  loading.value = true;
  loadError.value = '';
  actionError.value = '';
  needsRefresh.value = false;
  try {
    let resolvedTargetId = props.targetId || undefined;
    const resolvedPath = props.path || undefined;
    if (props.targetType === 'yandex_ref' && !resolvedTargetId && resolvedPath) {
      const refRes = await sharesApi.ensureYandexRef(resolvedPath, props.isDir);
      if (seq !== loadSeq) return;
      resolvedTargetId = refRes.id;
    }
    const fetched = await sharesApi.getState({
      targetType: props.targetType,
      ...(resolvedTargetId ? { targetId: resolvedTargetId } : {}),
      ...(resolvedPath ? { path: resolvedPath } : {}),
    });
    if (seq !== loadSeq) return;
    state.value = fetched;
    if (accountsOnly.value) grantsExpanded.value = true;
    syncLocalFormFromState(fetched);
  } catch (err) {
    if (seq !== loadSeq) return;
    loadError.value = errorMessage(err, t('shareStateLoadFailed'));
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

function currentTargetPayload() {
  const s = state.value;
  return {
    targetType: s?.targetType ?? props.targetType,
    ...(s?.targetId || props.targetId ? { targetId: s?.targetId || props.targetId } : {}),
    ...(s?.yandexPath || props.path ? { path: s?.yandexPath || props.path } : {}),
  };
}

async function runMutation(task: () => Promise<void>): Promise<boolean> {
  busy.value = true;
  actionError.value = '';
  needsRefresh.value = false;
  try {
    await task();
    invalidateAccessContext();
    if (state.value) emit('changed', state.value);
    return true;
  } catch (err) {
    const conflict = err as { status?: number; body?: { code?: string } };
    needsRefresh.value = conflict?.status === 409;
    if (needsRefresh.value && conflict.body?.code === 'space_member_role_confirmation_required') {
      grantsExpanded.value = true;
      grantsUserExpanded.value = true;
      actionError.value = t('accessSpaceUseList');
    } else {
      actionError.value = needsRefresh.value ? t('accessInvalid') : errorMessage(err, t('shareActionFailed'));
    }
    return false;
  } finally {
    busy.value = false;
  }
}

async function copyUrl(url: string, target: 'qspace' | 'yandex') {
  if (!url) return;
  try {
    await navigator.clipboard?.writeText(url);
  } catch {
    // Clipboard may be unavailable in non-HTTPS or test environments
  }
  copiedTarget.value = target;
  emit('feedback', 'success', t('yandexLinkCopied'));
  if (copiedTimer) clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    copiedTarget.value = null;
  }, 1600);
}

async function publishYandex() {
  const yPath = state.value?.yandexPath || props.path;
  if (!yPath) return;
  await runMutation(async () => {
    const res = await sharesApi.publishYandexNative(yPath, state.value?.isDir ?? props.isDir);
    if (state.value) {
      state.value = {
        ...state.value,
        targetId: res.refId || state.value.targetId,
        nativePubUrl: res.nativePubUrl,
      };
    }
    emit('feedback', 'success', t('shareYandexNativeOpenStatus'));
  });
}

async function unpublishYandex() {
  const yPath = state.value?.yandexPath || props.path;
  if (!yPath) return;
  await runMutation(async () => {
    await sharesApi.unpublishYandexNative(yPath);
    if (state.value) {
      state.value = { ...state.value, nativePubUrl: null };
    }
    emit('feedback', 'success', t('myLinksYandexUnpublished'));
  });
}

async function onTogglePublicLink(event: Event) {
  const input = event.target as HTMLInputElement;
  const enabled = input.checked;
  if (!state.value || enabled === publicLinkEnabled.value) return;

  const ok = await runMutation(async () => {
    if (!enabled) {
      if (state.value?.link) {
        await sharesApi.revokeLink(state.value.link.id);
        state.value = { ...state.value, link: null };
        passwordEditorOpen.value = false;
        confirmReissue.value = false;
      }
      return;
    }
    const nextLink = await sharesApi.upsertLink({
      ...currentTargetPayload(),
      authRequired: false,
    });
    if (state.value) {
      state.value = { ...state.value, link: nextLink };
      syncLocalFormFromState(state.value);
    }
  });
  if (!ok) {
    input.checked = publicLinkEnabled.value;
  }
}

function currentLinkPayload() {
  const link = state.value!.link!;
  return { ...currentTargetPayload(), expectedLinkId: link.id, authRequired: link.authRequired };
}

async function onChangeLinkRole(role: ShareLinkRole) {
  if (!state.value?.link || !state.value.capabilities.canEditLink) return;
  await runMutation(async () => {
    const nextLink = await sharesApi.upsertLink({
      ...currentLinkPayload(),
      role,
    });
    if (state.value) state.value = { ...state.value, link: nextLink };
  });
}

async function onChangeExpiry(preset: string) {
  if (!state.value?.link || preset === 'custom') return;
  const now = Date.now();
  let expiresAt: string | null = null;
  if (preset === '24h') expiresAt = new Date(now + 24 * 60 * 60 * 1000).toISOString();
  else if (preset === '7d') expiresAt = new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();
  else if (preset === '30d') expiresAt = new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString();
  await runMutation(async () => {
    const nextLink = await sharesApi.upsertLink({
      ...currentLinkPayload(),
      expiresAt,
    });
    if (state.value) state.value = { ...state.value, link: nextLink };
  });
}

async function onTogglePassword(enabled: boolean) {
  passwordEditorOpen.value = enabled;
  if (!enabled && state.value?.link?.passwordEnabled) {
    await clearPassword();
  }
}

async function savePassword() {
  const pw = passwordDraft.value.trim();
  if (!pw || !state.value?.link) return;
  await runMutation(async () => {
    const nextLink = await sharesApi.upsertLink({
      ...currentLinkPayload(),
      password: pw,
    });
    if (state.value) state.value = { ...state.value, link: nextLink };
    passwordDraft.value = '';
    passwordEditorOpen.value = true;
    emit('feedback', 'success', t('sharePasswordSaved'));
  });
}

async function clearPassword() {
  if (!state.value?.link) return;
  await runMutation(async () => {
    const nextLink = await sharesApi.upsertLink({
      ...currentLinkPayload(),
      clearPassword: true,
    });
    if (state.value) state.value = { ...state.value, link: nextLink };
    passwordDraft.value = '';
    passwordEditorOpen.value = false;
  });
}

async function onToggleListedInPublic(checked: boolean) {
  if (!state.value?.link || !state.value.capabilities.canListInPublic) return;
  await runMutation(async () => {
    const nextLink = await sharesApi.upsertLink({
      ...currentLinkPayload(),
      listedInPublic: checked,
    });
    if (state.value) state.value = { ...state.value, link: nextLink };
  });
}

async function saveSlug() {
  if (!state.value?.link || !state.value.capabilities.canCustomSlug || slugFormatError.value) return;
  busy.value = true;
  slugServerError.value = '';
  actionError.value = '';
  needsRefresh.value = false;
  try {
    const nextLink = await sharesApi.upsertLink({
      ...currentLinkPayload(),
      slug: slugDraft.value.trim() || null,
    });
    if (state.value) {
      state.value = { ...state.value, link: nextLink };
      slugDraft.value = nextLink.slug || '';
      emit('changed', state.value);
    }
  } catch (err) {
    slugServerError.value = errorMessage(err, t('shareActionFailed'));
    if ((err as { status?: number })?.status === 409) {
      actionError.value = t('accessInvalid');
      needsRefresh.value = true;
    }
  } finally {
    busy.value = false;
  }
}

async function reissueCurrentLink() {
  if (!state.value?.link) return;
  await runMutation(async () => {
    const nextLink = await sharesApi.reissueLink(state.value!.link!.id);
    if (state.value) {
      state.value = { ...state.value, link: nextLink };
      confirmReissue.value = false;
    }
    emit('feedback', 'success', t('myLinksReissued'));
  });
}

async function inviteGrant() {
  const raw = grantEmail.value.trim();
  if (!raw || !state.value) return;
  invitingGrant.value = true;
  try {
    await runMutation(async () => {
      const isHandleInput = handlesEnabled.value && (raw.startsWith('@') || !raw.includes('@'));
      const created = await sharesApi.addGrant({
        ...currentTargetPayload(),
        ...(isHandleInput ? { identifier: raw } : { email: raw }),
        role: grantRole.value,
      });
      if (state.value) {
        const existingIdx = state.value.grants.findIndex((g) => g.userId === created.userId);
        const nextGrants = [...state.value.grants];
        if (existingIdx >= 0) nextGrants[existingIdx] = created;
        else nextGrants.push(created);
        state.value = { ...state.value, grants: nextGrants };
      }
      grantEmail.value = '';
    });
  } finally {
    invitingGrant.value = false;
  }
}

type DirectGrant = ShareStateDto['grants'][number];
let confirmingGrant = false;
async function confirmSpaceLoss(grant: DirectGrant, remove: boolean) {
  const shown = state.value;
  if (!shown || busy.value || confirmingGrant) return false;
  if (shown.targetType !== 'space' || grant.pending || (!remove && grant.role === 'viewer')) return true;
  const version = loadSeq;
  confirmingGrant = true;
  try {
    const scope = t('accessScopeSpace').replace('{name}', resolvedTitle.value);
    const effect = remove ? t('accessImpactSpace').replace('{name}', resolvedTitle.value)
      : t('accessImpactRole').replace('{scope}', scope).replace('{role}', roleLabel('viewer'));
    const accepted = await confirmDialog({
      title: t(remove ? 'accessRevokeQuestion' : 'accessChangeQuestion'),
      message: effect.replace('{person}', formatDisplayName(grant, grant.userId)) + ' ' + t('accessSpaceLoss'),
      confirmLabel: t(remove ? 'accessRevoke' : 'accessApply'),
      danger: true,
    });
    return accepted && version === loadSeq && props.open && state.value === shown;
  } finally {
    confirmingGrant = false;
  }
}

async function changeGrantRole(grant: DirectGrant, event: Event) {
  const input = event.target as HTMLSelectElement;
  const role = input.value as ShareGrantRole;
  // Keep the confirmed value until the hub accepts the change, including on cancel or error.
  input.value = grant.role;
  const shown = state.value;
  if (!shown || role === grant.role || !shown.capabilities.grantRoles.includes(role)) return;
  if (role === 'viewer' && !await confirmSpaceLoss(grant, false)) return;
  if (state.value !== shown || busy.value) return;
  await runMutation(async () => {
    const updated = await sharesApi.updateGrant({
      targetType: shown.targetType, targetId: shown.targetId, userId: grant.userId, role,
    });
    if (state.value === shown) {
      state.value = { ...shown, grants: shown.grants.map(g => g.userId === grant.userId ? updated : g) };
    }
  });
}

async function removeGrant(grant: DirectGrant) {
  const shown = state.value;
  if (!shown || !await confirmSpaceLoss(grant, true) || state.value !== shown) return;
  if (grant.pending && !grant.invitationId) {
    needsRefresh.value = true;
    actionError.value = t('accessInvalid');
    return;
  }
  await runMutation(async () => {
    await sharesApi.removeGrant({
      targetType: shown.targetType, targetId: shown.targetId, userId: grant.userId,
      ...(grant.pending ? { pendingOnly: true, expectedInvitationId: grant.invitationId } : {}),
    });
    if (state.value === shown) {
      state.value = { ...shown, grants: shown.grants.filter(g => g.userId !== grant.userId) };
    }
  });
}

function openSaveAlbum() {
  albumNameDraft.value = state.value?.title || props.title || '';
  albumSaveOpen.value = true;
}

async function confirmSaveAsAlbum() {
  const name = albumNameDraft.value.trim();
  if (!name || !state.value) return;
  await runMutation(async () => {
    const updatedSpace = await spacesApi.update(state.value!.targetId, { kind: 'album', name });
    convertedToAlbum.value = true;
    albumSaveOpen.value = false;
    grantsExpanded.value = true;
    if (state.value) {
      state.value = {
        ...state.value,
        title: updatedSpace.name || name,
        spaceKind: 'album',
        link: null,
        capabilities: {
          ...state.value.capabilities,
          canPublicLink: false,
          canSaveAsAlbum: false,
        },
      };
    }
    emit('saved-as-album', updatedSpace);
    emit('feedback', 'success', t('myLinksSavedAsAlbum').replace('{name}', updatedSpace.name || name));
  });
}

function handleClose() {
  emit('close', {
    hasLink: Boolean(state.value?.link || state.value?.nativePubUrl),
    grantCount: activeGrants.value.length,
    ...(pendingCount.value ? { pendingCount: pendingCount.value } : {}),
    convertedToAlbum: convertedToAlbum.value,
    targetId: state.value?.targetId || props.targetId,
  });
}

function handleEscape() {
  if (confirmingGrant) return;
  if (confirmReissue.value) {
    confirmReissue.value = false;
    return;
  }
  if (albumSaveOpen.value) {
    albumSaveOpen.value = false;
    return;
  }
  if (info.value?.back()) return;
  if (sharing.value) return returnToInfo();
  handleClose();
}

const onWindowKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && props.open) {
    event.preventDefault();
    event.stopPropagation();
    handleEscape();
  }
};

let unregisterBack: (() => void) | null = null;

watch(
  () => [props.open, props.targetType, props.targetId, props.path, props.sourceId, props.subPath, props.showAccess] as const,
  ([isOpen]) => {
    loadSeq++;
    state.value = null;
    sharing.value = false;
    if (isOpen) {
      convertedToAlbum.value = false;
      albumSaveOpen.value = false;
      slugExpanded.value = false;
      confirmReissue.value = false;
      const people = props.startWith === 'people';
      activeTab.value = people ? 1 : 0;
      mobileAdvancedOpen.value = false;
      grantsExpanded.value = people;
      grantsUserExpanded.value = people;
      swipe.reset();
      window.addEventListener('keydown', onWindowKeydown);
      attachVisualViewportListeners();
      void loadState();
      void nextTick(() => {
        if (!unregisterBack) {
          unregisterBack = registerBackHandler(() => {
            handleEscape();
            return true;
          });
        }
        modalRef.value?.dialogEl?.focus({ preventScroll: true });
      });
    } else {
      window.removeEventListener('keydown', onWindowKeydown);
      detachVisualViewportListeners();
      unregisterBack?.();
      unregisterBack = null;
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  loadSeq++;
  window.removeEventListener('keydown', onWindowKeydown);
  detachVisualViewportListeners();
  unregisterBack?.();
  unregisterBack = null;
  if (copiedTimer) clearTimeout(copiedTimer);
});
</script>

<style scoped>
@keyframes usp-reveal {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.usp-grabber {
  display: none;
}

.usp-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 15px 18px 13px 20px;
  border-bottom: 1px solid var(--ui-modal-divider, var(--ui-border));
  flex-shrink: 0;
}

.usp-header-title {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}

.usp-target-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: var(--ui-glass-accent-bg, var(--ui-brand-soft));
  color: var(--ui-glass-accent-text, var(--ui-brand-soft-on));
  flex-shrink: 0;
}

.usp-header-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.usp-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.01em;
  color: var(--ui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.usp-sync-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--ui-success-foreground, var(--ui-brand));
  font-weight: 500;
}

.usp-close-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  color: var(--ui-text-secondary);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 150ms ease, color 150ms ease, transform 120ms var(--usp-ease-out);
}

@media (hover: hover) and (pointer: fine) {
  .usp-close-btn:hover {
    background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
    color: var(--ui-text);
  }
}

.usp-close-btn:active {
  transform: scale(0.95);
}

.usp-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 20px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* Loading skeletons matching the two-column + hub geometry */
.usp-loading-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 156px minmax(0, 1fr);
  gap: 14px;
  align-items: center;
}

.usp-skeleton {
  border-radius: 14px;
  background: var(--ui-surface-subtle);
  animation: usp-pulse 1.4s ease-in-out infinite;
}

.usp-skeleton-pane {
  height: 220px;
}

.usp-skeleton-hub {
  height: 112px;
  border-radius: 16px;
}

@keyframes usp-pulse {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 0.9; }
}

.usp-error-box {
  padding: 16px;
  border-radius: 12px;
  border: 1px solid var(--ui-danger);
  background: var(--ui-danger-soft);
  color: var(--ui-danger-foreground);
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: flex-start;
  font-size: 13px;
}

.usp-error-box p {
  margin: 0;
}

.usp-inline-error {
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--ui-danger-soft);
  color: var(--ui-danger-foreground);
  font-size: 13px;
  line-height: 1.4;
}

/* External Native Yandex Disk bar */
.usp-yandex-bar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 13px;
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  background: var(--ui-glass-card-bg, var(--ui-surface-subtle));
}

.usp-yandex-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.usp-yandex-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.usp-yandex-copy-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 240px;
  min-width: 0;
  min-height: 38px;
  padding: 6px 11px;
  border-radius: 9px;
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  text-align: left;
  transition: border-color 150ms ease, background-color 150ms ease, transform 120ms var(--usp-ease-out);
}

@media (hover: hover) and (pointer: fine) {
  .usp-yandex-copy-btn:hover {
    border-color: var(--ui-glass-accent-border, var(--ui-brand));
  }
}

.usp-yandex-copy-btn:active {
  transform: scale(0.985);
}

.usp-yandex-copy-btn--copied {
  border-color: var(--ui-success, var(--ui-brand));
  background: var(--ui-success-soft, var(--ui-brand-soft));
}

.usp-yandex-copied-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ui-success-foreground, var(--ui-brand));
  flex-shrink: 0;
}

.usp-yandex-action-btn {
  flex-shrink: 0;
}

/* Mobile-only segmented control & secondary-settings accordion (hidden on desktop >= 760px) */
.usp-tabs-wrap,
.usp-more-trigger {
  display: none;
}

.usp-more-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* Main two-column split + centered Copy-Link axis (Desktop >= 760px) */
.usp-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 176px minmax(0, 1fr);
  align-items: stretch;
  gap: 0;
}

.usp-pager-viewport,
.usp-pager-track {
  display: contents;
}

.usp-pane--public {
  grid-column: 1;
  grid-row: 1;
}

.usp-pane--grants {
  grid-column: 3;
  grid-row: 1;
}

.usp-pane {
  display: flex;
  flex-direction: column;
  gap: 13px;
  padding: 16px;
  border-radius: 14px;
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  background: var(--ui-glass-card-bg, var(--ui-surface-subtle));
  min-width: 0;
}

.usp-pane-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 28px;
}

.usp-section-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 650;
  color: var(--ui-text);
  min-width: 0;
}

.usp-section-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  flex-shrink: 0;
  transition: background-color 180ms ease, color 180ms ease;
}

.usp-section-icon--active {
  background: var(--ui-glass-accent-bg, var(--ui-brand-soft));
  color: var(--ui-glass-accent-text, var(--ui-success-foreground));
}

.usp-section-icon--muted {
  background: var(--ui-surface-subtle);
  color: var(--ui-text-secondary);
}

.usp-count-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 22px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--ui-surface-subtle);
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  font-size: 11.5px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  color: var(--ui-text-secondary);
}

/* Tactile iOS/macOS pill switch */
.usp-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  flex-shrink: 0;
}

.usp-switch--disabled {
  opacity: 0.52;
  cursor: not-allowed;
}

.usp-switch-input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
  margin: 0;
  pointer-events: none;
}

.usp-switch-track {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 44px;
  height: 26px;
  padding: 3px;
  border-radius: 999px;
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  background: var(--ui-surface-subtle);
  transition: background-color 180ms ease, border-color 180ms ease;
}

.usp-switch--checked .usp-switch-track {
  background: var(--ui-modal-cta-bg, var(--ui-brand));
  border-color: transparent;
}

.usp-switch-thumb {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.28);
  transform: translateX(0);
  transition: transform 200ms var(--usp-ease-out);
}

.usp-switch--checked .usp-switch-thumb {
  transform: translateX(18px);
}

.usp-switch:active:not(.usp-switch--disabled) .usp-switch-thumb {
  transform: scale(0.94);
}

.usp-switch--checked:active:not(.usp-switch--disabled) .usp-switch-thumb {
  transform: translateX(18px) scale(0.94);
}

.usp-switch-input:focus-visible + .usp-switch-track {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

/* Private-only calm empty state (Public Link OFF) */
.usp-private-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 10px;
  padding: 20px 16px;
  margin-top: 2px;
  border-radius: 12px;
  border: 1px dashed var(--ui-modal-border, var(--ui-border));
  background: var(--ui-surface-subtle);
  animation: usp-reveal 180ms var(--usp-ease-out);
}

.usp-private-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--ui-modal-surface, var(--ui-surface-solid));
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  color: var(--ui-text-secondary);
}

.usp-private-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.48;
  color: var(--ui-text-secondary);
}

.usp-link-settings {
  display: flex;
  flex-direction: column;
  gap: 12px;
  animation: usp-reveal 200ms var(--usp-ease-out);
}

/* Centered Copy-Link Axis & Elevated Tactile Hub */
.usp-copy-axis {
  grid-column: 2;
  grid-row: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 0 10px;
  gap: 10px;
}

/* A regular Space: one column of people, its address under them */
.usp-panel--accounts-only .usp-split {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.usp-address {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 0 4px;
}

.usp-address-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  font-size: 13px;
  line-height: 1.35;
  color: var(--ui-text-secondary);
}

.usp-address-text b {
  font-size: 14px;
  font-weight: 600;
  color: var(--ui-text);
}

.usp-address .usp-btn-secondary {
  flex-shrink: 0;
}

.usp-album-note {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.35;
  color: var(--ui-text-secondary);
}

.usp-axis-line {
  width: 1px;
  flex: 1 1 24px;
  min-height: 18px;
  background: var(--ui-modal-divider, var(--ui-border));
}

.usp-copy-hub-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 9px;
  width: 100%;
  padding: 15px 10px 13px;
  border-radius: 16px;
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  background: var(--ui-modal-surface, var(--ui-surface-solid));
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.16);
  color: var(--ui-text);
  font: inherit;
  text-align: center;
  cursor: pointer;
  transition:
    transform 140ms var(--usp-ease-out),
    border-color 180ms ease,
    background-color 180ms ease,
    box-shadow 180ms ease;
}

.usp-copy-hub-btn--public {
  border-color: var(--ui-glass-accent-border, var(--ui-brand));
  background: linear-gradient(180deg, var(--ui-glass-accent-bg, var(--ui-brand-soft)), transparent 78%), var(--ui-modal-surface, var(--ui-surface-solid));
}

.usp-copy-hub-btn--copied {
  border-color: var(--ui-success, var(--ui-brand));
  background: linear-gradient(180deg, var(--ui-success-soft, var(--ui-brand-soft)), transparent 84%), var(--ui-modal-surface, var(--ui-surface-solid));
}

@media (hover: hover) and (pointer: fine) {
  .usp-copy-hub-btn:hover:not(:disabled) {
    transform: translateY(-1px);
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.22);
    border-color: var(--ui-glass-accent-border, var(--ui-brand));
  }
}

.usp-copy-hub-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.usp-copy-hub-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.usp-copy-medallion {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 999px;
  background: var(--ui-surface-subtle);
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  color: var(--ui-text);
  flex-shrink: 0;
  transition: background-color 180ms ease, border-color 180ms ease, color 180ms ease;
}

.usp-copy-hub-btn--public .usp-copy-medallion {
  background: var(--ui-modal-cta-bg, var(--ui-brand));
  border-color: transparent;
  color: var(--ui-modal-cta-on, #06180a);
}

.usp-copy-hub-btn--copied .usp-copy-medallion {
  background: var(--ui-success, var(--ui-brand));
  border-color: transparent;
  color: var(--ui-modal-cta-on, #06180a);
}

.usp-copy-hub-text {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  min-width: 0;
  width: 100%;
}

.usp-copy-hub-label {
  font-size: 13px;
  font-weight: 650;
  line-height: 1.25;
  color: var(--ui-text);
}

.usp-copied-tag {
  color: var(--ui-success-foreground, var(--ui-brand));
}

.usp-copy-hub-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  max-width: 100%;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  transition: background-color 180ms ease, color 180ms ease;
}

.usp-pill-icon {
  flex-shrink: 0;
}

.usp-copy-hub-pill--public {
  background: var(--ui-glass-accent-bg, var(--ui-brand-soft));
  color: var(--ui-glass-accent-text, var(--ui-success-foreground));
}

.usp-copy-hub-pill--private {
  background: var(--ui-surface-subtle);
  color: var(--ui-text-secondary);
}

.usp-copy-hub-url {
  max-width: 100%;
  font-size: 11px;
  line-height: 1.25;
  color: var(--ui-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Copy -> Check icon morph */
.usp-icon-morph-enter-active,
.usp-icon-morph-leave-active {
  transition: opacity 120ms var(--usp-ease-out), transform 140ms var(--usp-ease-out);
}

.usp-icon-morph-enter-from {
  opacity: 0;
  transform: scale(0.82);
}

.usp-icon-morph-leave-to {
  opacity: 0;
  transform: scale(0.82);
}

.usp-status-pill {
  font-size: 12px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: 999px;
}

.usp-status-pill--active {
  background: var(--ui-success-soft, var(--ui-brand-soft));
  color: var(--ui-success-foreground, var(--ui-brand-soft-on));
}

.usp-status-pill--muted {
  background: var(--ui-surface-subtle);
  color: var(--ui-text-secondary);
}

.usp-notice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 11px;
  border-radius: 10px;
  background: var(--ui-info-soft, var(--ui-surface-subtle));
  color: var(--ui-info-foreground, var(--ui-text));
  font-size: 12px;
  line-height: 1.42;
}

.usp-notice svg {
  flex-shrink: 0;
  margin-top: 2px;
}

.usp-link-icon,
.usp-copy-icon {
  color: var(--ui-text-secondary);
  flex-shrink: 0;
}

.usp-link-url {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.usp-controls-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(128px, 1fr));
  gap: 10px;
}

.usp-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.usp-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--ui-text-secondary);
}

.usp-input,
.usp-select,
:deep(.contact-email-field > input) {
  box-sizing: border-box;
  width: 100%;
  min-height: 38px;
  padding: 7px 10px;
  border-radius: 9px;
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  background-color: var(--ui-surface-subtle);
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
  transition: border-color 150ms ease, box-shadow 150ms ease;
}

.usp-input::placeholder,
:deep(.contact-email-field > input)::placeholder {
  color: var(--ui-text-muted);
}

.usp-input:focus,
.usp-select:focus,
:deep(.contact-email-field > input:focus) {
  outline: none;
  border-color: var(--ui-glass-accent-border, var(--ui-focus));
  box-shadow: 0 0 0 3px var(--ui-glass-accent-bg, rgba(32, 207, 69, 0.14));
}

.usp-select {
  color-scheme: dark;
  background-color: var(--ui-modal-surface, var(--ui-surface-solid, #1e2022));
  color: var(--ui-text, #f8fff8);
}

.usp-select option,
.usp-select optgroup {
  background-color: var(--ui-modal-surface, var(--ui-surface-solid, #1e2022));
  color: var(--ui-text, #f8fff8);
}

.usp-subblock {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--ui-modal-divider, var(--ui-border));
}

.usp-checkbox {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  font-size: 13px;
  color: var(--ui-text);
  cursor: pointer;
}

.usp-checkbox input {
  accent-color: var(--ui-brand);
  width: 16px;
  height: 16px;
  margin: 0;
  flex-shrink: 0;
}

.usp-checkbox--locked {
  opacity: 0.72;
}

.usp-pill-mini {
  margin-left: auto;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--ui-success-soft, var(--ui-brand-soft));
  color: var(--ui-success-foreground, var(--ui-brand-soft-on));
}

.usp-pill-mini--neutral {
  background: var(--ui-surface-subtle);
  color: var(--ui-text-secondary);
}

.usp-password-form,
.usp-slug-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.usp-inline-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.usp-inline-row .usp-input {
  flex: 1;
  min-width: 0;
}

.usp-collapse-trigger {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 34px;
  padding: 3px 2px;
  border: 0;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  text-align: left;
}

.usp-chevron {
  transition: transform 160ms var(--usp-ease-out);
  color: var(--ui-text-secondary);
  flex-shrink: 0;
}

.usp-chevron--open {
  transform: rotate(90deg);
}

.usp-slug-preview {
  margin-left: auto;
  font-size: 12px;
  color: var(--ui-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 140px;
}

.usp-slug-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.usp-slug-prefix {
  font-size: 12px;
  color: var(--ui-text-secondary);
  white-space: nowrap;
}

.usp-helper {
  margin: 0;
  font-size: 12px;
  color: var(--ui-text-secondary);
  line-height: 1.4;
}

.usp-helper-warn,
.usp-field-error {
  margin: 0;
  font-size: 12px;
  color: var(--ui-danger-foreground);
  line-height: 1.4;
}

.usp-reissue-area {
  padding-top: 8px;
  border-top: 1px solid var(--ui-modal-divider, var(--ui-border));
}

.usp-confirm-box {
  padding: 11px 12px;
  border-radius: 10px;
  border: 1px solid var(--ui-warning, var(--ui-border));
  background: var(--ui-warning-soft, var(--ui-surface-subtle));
  color: var(--ui-text);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.usp-confirm-title {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
}

.usp-confirm-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.4;
  color: var(--ui-text-secondary);
}

.usp-confirm-actions {
  display: flex;
  gap: 8px;
  margin-top: 4px;
  flex-wrap: wrap;
}

.usp-row-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.usp-btn-primary,
.usp-btn-secondary,
.usp-btn-danger,
.usp-btn-danger-ghost,
.usp-btn-text-danger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 38px;
  padding: 0 13px;
  border-radius: 9px;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 150ms ease,
    border-color 150ms ease,
    opacity 150ms ease,
    transform 120ms var(--usp-ease-out);
}

.usp-btn-primary:active:not(:disabled),
.usp-btn-secondary:active:not(:disabled),
.usp-btn-danger:active:not(:disabled),
.usp-btn-danger-ghost:active:not(:disabled),
.usp-btn-text-danger:active:not(:disabled) {
  transform: scale(0.97);
}

.usp-btn-primary {
  border: 1px solid transparent;
  background: var(--ui-modal-cta-bg, var(--ui-brand));
  color: var(--ui-modal-cta-on, #06180a);
}

@media (hover: hover) and (pointer: fine) {
  .usp-btn-primary:hover:not(:disabled) {
    filter: brightness(1.06);
  }
  .usp-btn-secondary:hover:not(:disabled) {
    background: var(--ui-glass-btn-hover, var(--ui-surface));
  }
}

.usp-btn-secondary {
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
  color: var(--ui-text);
}

.usp-btn-danger {
  border: 1px solid var(--ui-danger);
  background: var(--ui-danger);
  color: var(--ui-danger-on, #ffffff);
}

.usp-btn-danger-ghost {
  border: 1px solid var(--ui-danger);
  background: var(--ui-danger-soft);
  color: var(--ui-danger-foreground);
}

.usp-btn-text-danger {
  align-self: flex-start;
  min-height: 32px;
  padding: 0 6px;
  border: 0;
  background: transparent;
  color: var(--ui-danger-foreground);
  font-size: 12.5px;
}

.usp-btn-primary:disabled {
  background: var(--ui-surface-subtle);
  border-color: var(--ui-modal-border, var(--ui-border));
  color: var(--ui-text-muted);
  cursor: not-allowed;
}

.usp-btn-secondary:disabled,
.usp-btn-danger:disabled,
.usp-btn-danger-ghost:disabled,
.usp-btn-text-danger:disabled,
.usp-icon-danger-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.usp-grant-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.usp-grant-compose {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.usp-grant-role-wrap {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
}

.usp-grant-role-caret {
  display: none;
}

.usp-grants-section-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

@keyframes usp-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.usp-spin {
  animation: usp-spin 0.8s linear infinite;
}

.usp-grant-row {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}

.usp-grant-role-field {
  flex: 1;
}

.usp-empty-note {
  margin: 0;
  padding: 12px;
  border-radius: 10px;
  background: var(--ui-surface-subtle);
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--ui-text-secondary);
}

.usp-grants-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.usp-grant-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 10px 11px;
  border-radius: 10px;
  background: var(--ui-surface-subtle);
  border: 1px solid var(--ui-modal-border, var(--ui-border));
}

.usp-grant-who {
  grid-column: 1 / -1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.usp-grant-name {
  font-size: 13px;
  font-weight: 550;
  color: var(--ui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.usp-grant-email {
  font-size: 12px;
  color: var(--ui-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.usp-grant-item-role {
  width: 100%;
  min-width: 0;
  min-height: 34px;
  padding: 4px 8px;
  font-size: 12.5px;
}

.usp-grant-role-pill {
  justify-self: start;
  font-size: 12px;
  font-weight: 500;
  color: var(--ui-text-secondary);
  padding: 4px 9px;
  border-radius: 999px;
  background: var(--ui-modal-surface, var(--ui-surface));
}

.usp-icon-danger-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ui-danger-foreground);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 150ms ease, transform 120ms var(--usp-ease-out);
}

@media (hover: hover) and (pointer: fine) {
  .usp-icon-danger-btn:hover:not(:disabled) {
    background: var(--ui-danger-soft);
  }
}

.usp-icon-danger-btn:active:not(:disabled) {
  transform: scale(0.94);
}

.usp-footer {
  padding: 12px 20px;
  border-top: 1px solid var(--ui-modal-divider, var(--ui-border));
  background: transparent;
  flex-shrink: 0;
}

.usp-save-album-btn {
  width: 100%;
}

.usp-album-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* Mobile / narrow viewport (< 760px): segmented control + swipeable 2-pane pager + sticky thumb-zone Copy bar */
@media (max-width: 759px) {
  .usp-grabber {
    display: block;
    width: 34px;
    height: 4px;
    border-radius: 999px;
    background: var(--ui-modal-border, var(--ui-border));
    margin: 7px auto 0;
    flex-shrink: 0;
  }

  .usp-header {
    padding: 6px 10px 6px 14px;
    gap: 8px;
    border-bottom: 0;
  }

  .usp-header-title {
    gap: 8px;
    flex: 1;
    min-width: 0;
  }

  .usp-target-icon {
    width: 28px;
    height: 28px;
    border-radius: 999px;
  }

  .usp-title {
    font-size: 16px;
    line-height: 1.25;
  }

  .usp-close-btn {
    border-radius: 999px;
    background: var(--ui-surface-subtle);
  }

  .usp-body {
    padding: 0;
    gap: 0;
    overflow: hidden;
  }

  .usp-loading {
    padding: 16px;
  }

  .usp-loading-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }

  .usp-skeleton-pane {
    height: 120px;
  }

  .usp-skeleton-hub {
    height: 52px;
  }

  .usp-error-box {
    margin: 14px 16px;
  }

  .usp-inline-error {
    margin: 10px 16px 0;
    flex-shrink: 0;
  }

  .usp-yandex-bar {
    border-radius: 0;
    border-top: 0;
    border-left: 0;
    border-right: 0;
    padding: 10px 16px;
    flex-shrink: 0;
  }

  /* Tactile Pill & Circle segmented control */
  .usp-tabs-wrap {
    display: flex;
    flex-direction: column;
    gap: 0;
    padding: 2px 14px 8px;
    border-bottom: 1px solid var(--ui-modal-divider, var(--ui-border));
    flex-shrink: 0;
  }

  .usp-tabs-label {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .usp-tabs {
    position: relative;
    display: grid;
    grid-template-columns: 1fr 1fr;
    padding: 3px;
    border-radius: 999px;
    background: var(--ui-surface-subtle);
    border: 1px solid var(--ui-modal-border, var(--ui-border));
  }

  .usp-tabs-thumb {
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 3px;
    width: calc(50% - 3px);
    border-radius: 999px;
    background: var(--ui-modal-surface, var(--ui-surface-solid));
    border: 1px solid var(--ui-modal-border, var(--ui-border));
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.22);
    pointer-events: none;
  }

  .usp-tab {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 40px;
    padding: 0 12px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ui-text-secondary);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition: color 160ms var(--usp-ease-out), transform 110ms var(--usp-ease-out);
  }

  .usp-tab--active {
    color: var(--ui-text);
  }

  .usp-tab:active {
    transform: scale(0.97);
  }

  .usp-tab-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: var(--ui-modal-cta-bg, var(--ui-brand));
    flex-shrink: 0;
  }

  .usp-tab-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 19px;
    height: 19px;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--ui-modal-surface, var(--ui-surface-solid));
    border: 1px solid var(--ui-modal-border, var(--ui-border));
    color: var(--ui-text-secondary);
    font-size: 11px;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
    transition: background-color 160ms ease, color 160ms ease, border-color 160ms ease;
  }

  .usp-tab-badge--active {
    background: var(--ui-glass-accent-bg, var(--ui-brand-soft));
    border-color: transparent;
    color: var(--ui-glass-accent-text, var(--ui-success-foreground));
  }

  /* 2-pane horizontal swipeable pager + sticky thumb-zone copy bar */
  .usp-split {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }

  .usp-pager-viewport {
    display: flex;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    touch-action: pan-y;
  }

  .usp-pager-viewport--dragging {
    user-select: none;
    -webkit-user-select: none;
  }

  .usp-pager-track {
    display: flex;
    width: 200%;
    min-width: 200%;
    flex: 1;
    min-height: 0;
  }

  .usp-pane {
    flex: 0 0 50%;
    width: 50%;
    max-width: 50%;
    box-sizing: border-box;
    padding: 12px 14px 14px;
    border: 0;
    border-radius: 0;
    background: transparent;
    overflow-y: auto;
    overscroll-behavior-y: contain;
    gap: 10px;
  }

  /* Email tab title + count already live in the top segmented control */
  .usp-pane--grants .usp-pane-head {
    display: none;
  }

  /* Compact private-only state on mobile (no sprawling dashed card) */
  .usp-private-state {
    flex: 0 0 auto;
    flex-direction: row;
    justify-content: flex-start;
    text-align: left;
    gap: 10px;
    padding: 10px 14px;
    border-radius: 999px;
    border-style: solid;
  }

  .usp-private-icon {
    width: 30px;
    height: 30px;
    border-radius: 999px;
    flex-shrink: 0;
  }

  .usp-private-text {
    font-size: 12.5px;
    line-height: 1.3;
  }

  /* Oval permission chips on mobile Link tab */
  .usp-mobile-role-chips {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
  }

  .usp-role-chip {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 0 14px;
    border-radius: 999px;
    border: 1px solid var(--ui-modal-border, var(--ui-border));
    background: var(--ui-surface-subtle);
    color: var(--ui-text-secondary);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, transform 120ms var(--usp-ease-out);
  }

  .usp-role-chip--active {
    background: var(--ui-glass-accent-bg, var(--ui-brand-soft));
    border-color: var(--ui-glass-accent-border, var(--ui-brand));
    color: var(--ui-glass-accent-text, var(--ui-brand-soft-on));
  }

  .usp-role-chip:active:not(:disabled) {
    transform: scale(0.97);
  }

  .usp-controls-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .usp-mobile-revoke-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 100%;
    min-height: 44px;
    padding: 0 16px;
    border-radius: 999px;
    border: 1px solid var(--ui-modal-border, var(--ui-border));
    background: transparent;
    color: var(--ui-danger-foreground);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition: background-color 150ms ease, transform 120ms var(--usp-ease-out);
  }

  .usp-mobile-revoke-pill:active:not(:disabled) {
    background: var(--ui-danger-soft);
    transform: scale(0.98);
  }

  /* Keyboard-proof top single-row compose bar on mobile Accounts tab */
  .usp-grant-form--mobile-compose .usp-grant-label {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .usp-grant-form--mobile-compose .usp-grant-compose {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    width: 100%;
    box-sizing: border-box;
    padding: 4px 4px 4px 12px;
    border-radius: 999px;
    border: 1px solid var(--ui-modal-border, var(--ui-border));
    background: var(--ui-surface-subtle);
  }

  .usp-grant-form--mobile-compose .usp-grant-compose:focus-within {
    border-color: var(--ui-glass-accent-border, var(--ui-focus));
    box-shadow: 0 0 0 3px var(--ui-glass-accent-bg, rgba(32, 207, 69, 0.14));
  }

  .usp-grant-form--mobile-compose .usp-grant-email-field {
    flex: 1 1 auto;
    min-width: 0;
    gap: 0;
  }

  .usp-grant-form--mobile-compose :deep(.contact-email-field > input) {
    min-height: 44px;
    padding: 6px 4px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    box-shadow: none;
    font-size: 16px;
  }

  .usp-grant-form--mobile-compose :deep(.contact-email-field > input:focus) {
    border: 0;
    box-shadow: none;
  }

  .usp-grant-form--mobile-compose .usp-grant-row {
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .usp-grant-form--mobile-compose .usp-grant-role-field {
    flex: 0 0 auto;
    gap: 0;
  }

  .usp-grant-form--mobile-compose .usp-grant-role-wrap {
    width: auto;
    min-height: 44px;
    display: inline-flex;
    align-items: center;
  }

  .usp-grant-form--mobile-compose .usp-grant-role-select {
    appearance: none;
    -webkit-appearance: none;
    width: auto;
    max-width: 96px;
    min-height: 44px;
    height: 44px;
    padding: 0 24px 0 10px;
    border-radius: 999px;
    border: 1px solid var(--ui-modal-border, var(--ui-border));
    background-color: var(--ui-modal-surface, var(--ui-surface-solid));
    font-size: 13px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .usp-grant-form--mobile-compose .usp-grant-role-caret {
    display: block;
    position: absolute;
    right: 8px;
    pointer-events: none;
    color: var(--ui-text-secondary);
  }

  .usp-grant-submit--circle {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    padding: 0;
    border-radius: 999px;
    flex-shrink: 0;
  }

  /* Collapsible invited people disclosure pill */
  .usp-grants-disclosure {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 6px 14px 6px 10px;
    border-radius: 999px;
    border: 1px solid var(--ui-modal-border, var(--ui-border));
    background: var(--ui-surface-subtle);
    color: var(--ui-text);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
    text-align: left;
    -webkit-tap-highlight-color: transparent;
    transition: background-color 150ms ease, border-color 150ms ease, transform 120ms var(--usp-ease-out);
  }

  .usp-grants-disclosure:active {
    transform: scale(0.985);
  }

  .usp-mini-avatars {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
  }

  .usp-mini-avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 999px;
    background: var(--ui-glass-accent-bg, var(--ui-brand-soft));
    color: var(--ui-glass-accent-text, var(--ui-brand-soft-on));
    border: 2px solid var(--ui-modal-surface, var(--ui-surface-solid));
    font-size: 11px;
    font-weight: 700;
    margin-left: -7px;
  }

  .usp-mini-avatar:first-child {
    margin-left: 0;
  }

  .usp-grants-disclosure-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .usp-grant-avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 999px;
    background: var(--ui-surface-subtle);
    border: 1px solid var(--ui-modal-border, var(--ui-border));
    color: var(--ui-text);
    font-size: 12.5px;
    font-weight: 700;
    flex-shrink: 0;
  }

  /* Laconic collapsible secondary controls on mobile */
  .usp-more-trigger {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 44px;
    padding: 8px 0 4px;
    border: 0;
    border-top: 1px solid var(--ui-modal-divider, var(--ui-border));
    background: transparent;
    color: var(--ui-text);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
    text-align: left;
    -webkit-tap-highlight-color: transparent;
    transition: color 140ms ease, transform 120ms var(--usp-ease-out);
  }

  .usp-more-trigger:active {
    transform: scale(0.985);
  }

  .usp-more-icon {
    color: var(--ui-text-secondary);
    flex-shrink: 0;
  }

  .usp-more-title {
    min-width: 0;
  }

  .usp-more-badges {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .usp-more-badges .usp-pill-mini {
    margin-left: 0;
  }

  .usp-more-content {
    gap: 10px;
  }

  .usp-subblock {
    padding-top: 10px;
  }

  .usp-reissue-area {
    padding-top: 10px;
  }

  .usp-reissue-btn {
    width: 100%;
  }

  /* Compact pill-styled member rows on mobile */
  .usp-grants-list {
    gap: 2px;
    border-top: 0;
  }

  .usp-grant-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 2px;
    border: 0;
    border-bottom: 1px solid var(--ui-modal-divider, var(--ui-border));
    border-radius: 0;
    background: transparent;
  }

  .usp-grant-item:last-child {
    border-bottom: 0;
  }

  .usp-grant-who {
    flex: 1;
    min-width: 0;
  }

  .usp-grant-item-role {
    width: auto;
    max-width: 102px;
    min-height: 44px;
    height: 44px;
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 12.5px;
    flex-shrink: 0;
  }

  .usp-icon-danger-btn {
    border-radius: 999px;
  }

  .usp-btn-primary,
  .usp-btn-secondary,
  .usp-btn-danger,
  .usp-btn-danger-ghost,
  .usp-input,
  .usp-select {
    border-radius: 999px;
  }

  /* Keyboard-open ultra-compact mode */
  .usp-panel--keyboard-open .usp-grabber,
  .usp-panel--keyboard-open .usp-sync-badge {
    display: none;
  }

  .usp-panel--keyboard-open .usp-header {
    padding: 4px 10px 4px 14px;
  }

  .usp-panel--keyboard-open .usp-tabs-wrap {
    padding: 2px 14px 6px;
  }

  .usp-panel--keyboard-open .usp-pane {
    padding: 8px 14px 10px;
    gap: 8px;
  }

  .usp-pane--grants {
    min-height: 0;
    overflow-y: auto;
    padding-bottom: max(12px, env(safe-area-inset-bottom, 0px));
  }

  .usp-panel--accounts-tab .usp-copy-axis,
  .usp-panel--keyboard-open.usp-panel--accounts-tab .usp-footer,
  .usp-panel--keyboard-open .usp-empty-note {
    display: none;
  }

  /* Matte sticky thumb-zone Copy-Link footer bar */
  .usp-copy-axis {
    flex-direction: row;
    width: 100%;
    box-sizing: border-box;
    flex-shrink: 0;
    padding: 10px 16px max(12px, env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--ui-modal-divider, var(--ui-border));
    background: var(--ui-modal-surface, var(--ui-surface-solid));
    gap: 0;
  }

  .usp-panel--has-footer .usp-copy-axis {
    padding-bottom: 10px;
  }

  .usp-panel--accounts-only .usp-split {
    gap: 0;
  }

  .usp-panel--accounts-only .usp-pager-track {
    width: 100%;
    min-width: 100%;
    transform: none !important; /* the swipe between two panes leaves its offset here */
  }

  .usp-panel--accounts-only .usp-pane {
    flex: 1 1 100%;
    width: 100%;
    max-width: 100%;
  }

  .usp-address {
    flex-shrink: 0;
    padding: 10px 14px max(12px, env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--ui-modal-divider, var(--ui-border));
  }

  .usp-panel--keyboard-open .usp-address {
    display: none;
  }

  .usp-axis-line {
    display: none;
  }

  .usp-copy-hub-btn {
    flex-direction: row;
    align-items: center;
    justify-content: flex-start;
    width: 100%;
    max-width: 100%;
    min-height: 48px;
    padding: 7px 10px 7px 8px;
    border-radius: 999px;
    text-align: left;
    gap: 10px;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.14);
  }

  .usp-copy-medallion {
    width: 34px;
    height: 34px;
  }

  .usp-copy-hub-text {
    flex: 1;
    min-width: 0;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: auto;
  }

  .usp-copy-hub-label {
    font-size: 13.5px;
    font-weight: 650;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .usp-copy-hub-pill {
    flex-shrink: 0;
    padding: 4px 9px;
    font-size: 11px;
  }

  .usp-copy-hub-url {
    display: none;
  }

  .usp-footer {
    padding: 10px 16px max(12px, env(safe-area-inset-bottom, 0px));
    background: var(--ui-modal-surface, var(--ui-surface-solid));
  }

  .usp-switch {
    min-height: 44px;
    min-width: 44px;
    justify-content: flex-end;
  }

  .usp-close-btn,
  .usp-yandex-copy-btn,
  .usp-btn-primary,
  .usp-btn-secondary,
  .usp-btn-danger,
  .usp-btn-danger-ghost,
  .usp-btn-text-danger,
  .usp-collapse-trigger,
  .usp-checkbox,
  .usp-input,
  .usp-select,
  :deep(.contact-email-field > input),
  .usp-icon-danger-btn {
    min-height: 44px;
  }

  .usp-input,
  .usp-select:not(.usp-grant-role-select):not(.usp-grant-item-role),
  :deep(.contact-email-field > input) {
    font-size: 16px;
  }

  .usp-close-btn,
  .usp-icon-danger-btn {
    width: 44px;
  }
}

.usp-grant-pending {
  font-size: 12px;
  line-height: 1.4;
  color: var(--ui-text-secondary);
  overflow-wrap: anywhere;
}

/* Keep one vertical scroll surface for the overview and the original swipe pager.
   Only the selected tab contributes height. Both remain mounted during a swipe. */
.usp-panel--overview .usp-body {
  flex: 1 1 auto;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior-y: contain;
}

.usp-panel--overview .usp-body > * {
  flex-shrink: 0;
}

@media (max-width: 759px) {
  /* The sticky address belongs to the full scrolling body, even when the
     overview and tabs fill the viewport before the first pane starts. */
  .usp-panel--overview .usp-split {
    display: contents;
  }

  .usp-panel--overview .usp-pager-viewport {
    flex: none;
  }

  .usp-panel--overview .usp-pager-track {
    align-items: flex-start;
  }

  .usp-panel--overview .usp-pane {
    overflow: visible;
  }

  .usp-panel--overview .usp-pane[aria-hidden='true'] {
    height: 0;
    min-height: 0;
  }

  .usp-panel--overview .usp-copy-axis,
  .usp-panel--overview .usp-address {
    position: sticky;
    bottom: 0;
    z-index: var(--z-sticky-chrome);
    background-color: var(--ui-modal-surface);
  }

  .usp-panel--overview .usp-tab,
  .usp-panel--overview .usp-close-btn {
    min-width: 44px;
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .usp-skeleton,
  .usp-private-state,
  .usp-link-settings {
    animation: none !important;
  }

  .usp-chevron,
  .usp-close-btn,
  .usp-switch-track,
  .usp-switch-thumb,
  .usp-tab,
  .usp-tab-badge,
  .usp-more-trigger,
  .usp-copy-hub-btn,
  .usp-copy-medallion,
  .usp-yandex-copy-btn,
  .usp-btn-primary,
  .usp-btn-secondary,
  .usp-btn-danger,
  .usp-btn-danger-ghost,
  .usp-icon-danger-btn {
    transition: opacity 120ms ease, background-color 120ms ease, border-color 120ms ease !important;
    transform: none !important;
  }

  .usp-switch--checked .usp-switch-thumb {
    transform: translateX(18px) !important;
  }

  .usp-icon-morph-enter-from,
  .usp-icon-morph-leave-to {
    transform: none;
  }
}
</style>

<style>
.ui-modal-backdrop.usp-backdrop {
  --usp-ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ui-modal-padding: 16px;
  --ui-modal-z-index: var(--z-modal, 1000);
}

.ui-modal-backdrop.usp-backdrop .ui-modal.usp-panel {
  width: min(920px, calc(100vw - 32px));
  max-height: min(86dvh, 720px);
  border-radius: 18px;
  outline: none;
}

.ui-modal-backdrop.usp-backdrop .ui-modal.usp-panel--accounts-only {
  width: min(560px, calc(100vw - 32px));
}

.ui-modal-backdrop.usp-backdrop .ui-modal.usp-panel--info {
  width: min(482px, calc(100vw - 32px));
  border-radius: 22px;
}
.usp-panel [data-info-return] { flex: 0 0 44px; }
.usp-panel [data-info-return] + .usp-header-title { flex: 1; }
.ui-modal-backdrop.usp-backdrop .ui-modal.usp-panel--overview {
  --ease-out: var(--usp-ease-out);
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
  --sheet-in: 420ms var(--ease-drawer);
}

.ui-modal.usp-panel :is(button, input, select, a):focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

.ui-modal.usp-panel .usp-grant-compose input:focus-visible {
  outline: none;
}

@media (max-width: 759px) {
  .ui-modal-backdrop.usp-backdrop {
    align-items: flex-end;
    padding: 0;
  }

  .ui-modal-backdrop.usp-backdrop .ui-modal.usp-panel,
  .ui-modal-backdrop.usp-backdrop .ui-modal.usp-panel--accounts-only {
    width: 100%;
    max-width: 100vw;
    max-height: 90dvh;
    border-radius: 20px 20px 0 0;
    border-bottom: 0;
    border-left: 0;
    border-right: 0;
    padding-bottom: 0;
  }

  .ui-modal.usp-panel--has-footer .usp-copy-axis {
    padding-bottom: 10px;
  }

  :root.usp-kb-active .contact-email-list {
    max-height: var(--usp-vv-dropdown-max-h, 160px);
    border-radius: 16px;
  }
}

/* Non-scoped theme overrides for native <select>/<option> contrast in Light theme
   (avoiding Vue 3 scoped-CSS bug with :global(.parent) .child). */
:root[data-theme='light'] .usp-panel .usp-select {
  color-scheme: light;
  background-color: var(--ui-modal-surface, #ffffff);
  color: var(--ui-text, #172019);
}

:root[data-theme='light'] .usp-panel .usp-select option,
:root[data-theme='light'] .usp-panel .usp-select optgroup {
  background-color: var(--ui-modal-surface, #ffffff);
  color: var(--ui-text, #172019);
}

:root[data-theme='light'] .usp-panel .usp-copy-hub-btn {
  box-shadow: 0 6px 20px rgba(26, 48, 31, 0.11);
}

:root[data-theme='light'] .usp-panel .usp-tabs-thumb {
  box-shadow: 0 1px 4px rgba(26, 48, 31, 0.11);
}

@media (hover: hover) and (pointer: fine) {
  :root[data-theme='light'] .usp-panel .usp-copy-hub-btn:hover:not(:disabled) {
    box-shadow: 0 10px 26px rgba(26, 48, 31, 0.16);
  }
}
</style>
