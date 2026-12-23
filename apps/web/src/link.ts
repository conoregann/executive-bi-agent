/** An investigation's own address. The ID follows `#`, so no server sees it. */
const PREFIX = '#/investigations/';

export function linkTo(id: string) {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}${PREFIX}${id}`;
}

/** The investigation the address names, if any. */
export function linkedId() {
  const { hash } = window.location;
  if (!hash.startsWith(PREFIX)) return undefined;
  const id = hash.slice(PREFIX.length);
  // Anything else is not an investigation, and opening it says so.
  return /^[A-Za-z0-9_-]{1,100}$/u.test(id) ? id : 'invalid';
}

/** Gives a new investigation its address, so Back returns to the last one. */
export function showLink(id: string) {
  window.history.pushState(null, '', linkTo(id));
}

/** Removes the address, so the next user does not open this one's. */
export function clearLink() {
  window.history.replaceState(null, '', window.location.pathname);
}
