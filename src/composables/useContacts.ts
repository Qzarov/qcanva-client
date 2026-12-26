import { ref } from 'vue';
import { contacts as contactsApi, type ContactSuggestion, type ContactView } from '../api/client';
import { isSyntheticEmail, normalizeHandleTag } from '../notifications/handleDisplay';

/** How long a loaded contact list is trusted before a share field asks the hub again. */
const FRESH_MS = 30_000;

const list = ref<ContactView[]>([]);
/** Potential contacts: people the user shares with, or who share with them, not saved yet. */
const suggested = ref<ContactSuggestion[]>([]);
let loadedAt = 0;
let pending: Promise<void> | null = null;

/**
 * The signed-in user's contacts, shared by every email/handle field that offers them.
 * Loaded on first use and refreshed when stale; a failed load leaves the list as it was,
 * so a share field simply offers nothing instead of failing.
 */
export function useContacts() {
  async function ensureLoaded(force = false) {
    if (!force && Date.now() - loadedAt < FRESH_MS) return;
    if (pending) return pending;
    pending = Promise.all([
      Promise.resolve().then(() => contactsApi.list()).then(({ contacts }) => { list.value = contacts; }),
      // A hub without suggestions (or a failed call) leaves just the contacts.
      Promise.resolve().then(() => contactsApi.suggestions()).then(({ suggestions }) => { suggested.value = suggestions; }).catch(() => undefined),
    ])
      .then(() => {
        loadedAt = Date.now();
      })
      .catch(() => undefined)
      .finally(() => {
        pending = null;
      });
    return pending;
  }

  return { contacts: list, suggestions: suggested, ensureLoaded };
}

/** For tests: forget the cached list. */
export function resetContactsCache() {
  list.value = [];
  suggested.value = [];
  loadedAt = 0;
  pending = null;
}

/**
 * What an email/handle field offers: the contacts, then the potential contacts not
 * among them - one list, so the same matching and choosing serve both.
 */
export function contactOffers(saved: ContactView[], potential: ContactSuggestion[]): ContactView[] {
  const knownEmails = new Set(saved.map((c) => c.email?.toLowerCase()).filter(Boolean) as string[]);
  const knownUserIds = new Set(saved.map((c) => c.userId ?? c.contactUserId).filter(Boolean) as string[]);
  return [
    ...saved,
    ...potential
      .filter((person) => {
        if (person.userId && knownUserIds.has(person.userId)) return false;
        if (person.email && knownEmails.has(person.email.toLowerCase())) return false;
        return true;
      })
      .map((person) => ({
        id: `suggested:${person.userId || person.email || person.handle || person.userName}`,
        email: person.email,
        name: null,
        userName: person.userName,
        userId: person.userId ?? null,
        handle: person.handle ?? null,
        telegramUsername: person.telegramUsername ?? null,
        createdAt: '',
      })),
  ];
}

/** Contacts matching what is typed: by address, @handle, @telegramUsername, own label or user name. */
export function filterContacts(items: ContactView[], query: string, exclude: string[] = [], limit = 8) {
  const rawNeedle = query.trim().toLowerCase();
  const bareNeedle = rawNeedle.replace(/^@+/, '');
  const skip = new Set(exclude.map((entry) => entry.trim().toLowerCase()));
  const skipBare = new Set(exclude.map((entry) => entry.trim().toLowerCase().replace(/^@+/, '')));

  return items
    .filter((contact) => {
      const emailLow = (contact.email ?? '').trim().toLowerCase();
      const handleLow = (contact.handle ?? '').trim().toLowerCase();
      const tgLow = (contact.telegramUsername ?? '').trim().toLowerCase();
      if (emailLow && skip.has(emailLow)) return false;
      if (handleLow && (skip.has(`@${handleLow}`) || skipBare.has(handleLow))) return false;
      if (tgLow && (skip.has(`@${tgLow}`) || skipBare.has(tgLow))) return false;
      return true;
    })
    .filter((contact) => {
      if (!rawNeedle) return true;
      const email = contact.email && !isSyntheticEmail(contact.email) ? contact.email.toLowerCase() : '';
      const handleTag = (normalizeHandleTag(contact.handle) ?? '').toLowerCase();
      const tgTag = (normalizeHandleTag(contact.telegramUsername) ?? '').toLowerCase();
      return (
        (email && email.includes(rawNeedle)) ||
        (handleTag && (handleTag.includes(rawNeedle) || handleTag.slice(1).includes(bareNeedle))) ||
        (tgTag && (tgTag.includes(rawNeedle) || tgTag.slice(1).includes(bareNeedle))) ||
        (contact.name ?? '').toLowerCase().includes(rawNeedle) ||
        (contact.userName ?? '').toLowerCase().includes(rawNeedle)
      );
    })
    .slice(0, limit);
}
