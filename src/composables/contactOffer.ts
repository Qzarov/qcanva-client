import { ApiError, contacts as contactsApi } from '../api/client';
import { useContacts } from './useContacts';
import { useI18n } from './useI18n';
import { useToast } from './useToast';

type Person = { id?: string | null; name?: string | null; isContact?: boolean };

/**
 * After something of another person became mine: a toast that says so and, while they are not in the
 * contacts yet, offers to add them there.
 */
export async function offerContact(person: Person | null | undefined, key = 'contact-offer'): Promise<void> {
  const { t } = useI18n();
  const toast = useToast();
  const { contacts, ensureLoaded } = useContacts();
  const id = person?.id;
  const name = person?.name?.trim();
  if (!id || !name || person?.isContact) return;
  await Promise.resolve(ensureLoaded()).catch(() => undefined);
  if (contacts.value.some((contact) => (contact.userId ?? contact.contactUserId) === id)) return;
  toast.show(t('contactOffer').replace('{name}', name), 'success', 8000, {
    key,
    action: {
      label: t('contactOfferAdd'),
      onClick: () => {
        void contactsApi.create({ userId: id }).then((res) => {
          if (res?.contacts) contacts.value = res.contacts;
          toast.show(t('contactAdded'), 'success', 2800, { key });
        }).catch((error: unknown) => {
          const known = error instanceof ApiError && error.message === 'contact_exists';
          toast.show(t(known ? 'authorInContacts' : 'contactAddFailed'), known ? 'success' : 'error', 3500, { key });
        });
      },
    },
  });
}
