/** The "test on my WhatsApp" form of a test restaurant, as other parts of the site see it. */

/** Its door on the test page. /demo/<token>#porta-whatsapp opens the page on it. */
export const WHATSAPP_DOOR_ID = 'porta-whatsapp';

const SHOWN = 'seatable:test-code-shown';

/** The form sits in four places, and only the page that holds the session cares: hence an event. */
export function announceTestCode(): void {
  window.dispatchEvent(new Event(SHOWN));
}

export function onTestCodeShown(listener: () => void): () => void {
  window.addEventListener(SHOWN, listener);
  return () => window.removeEventListener(SHOWN, listener);
}
