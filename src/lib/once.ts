/** Things that happen once per browser session or once per device, kept per account. */
const key = (userId: string, name: string) => `patrioty.once.${userId}.${name}`;

/** True the first time it is asked, false afterwards. */
export function once(store: Storage, userId: string, name: string): boolean {
  if (store.getItem(key(userId, name)) !== null) return false;
  store.setItem(key(userId, name), '1');
  return true;
}

/** Signing out ends the session of this account. */
export function endSession(userId: string): void {
  for (const name of Object.keys(sessionStorage)) {
    if (name.startsWith(key(userId, ''))) sessionStorage.removeItem(name);
  }
}
