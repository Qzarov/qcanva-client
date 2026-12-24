/** Copying the link of a Space: the public one while it is on, else the one its people open. */
import { buildFullShareUrl, sharesApi } from '../api/shares';
import { buildDirectResourceUrl } from '../sharing/directUrl';

/** Puts the link on the clipboard; `open` = anyone who has it gets in. Throws when nothing was copied. */
export async function copySpaceLink(spaceId: string): Promise<{ open: boolean }> {
  let open = false;
  const link = sharesApi.getState({ targetType: 'space', targetId: spaceId }).then((state) => state.link, () => null).then((shared) => {
    open = Boolean(shared && !shared.authRequired);
    return shared ? buildFullShareUrl(shared.url || `/s/${shared.token}`) : buildDirectResourceUrl('space', spaceId);
  });
  // Safari copies after a request only when it is handed the promise itself.
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': link.then((url) => new Blob([url], { type: 'text/plain' })) })]);
  } catch {
    await navigator.clipboard.writeText(await link);
  }
  return { open };
}
