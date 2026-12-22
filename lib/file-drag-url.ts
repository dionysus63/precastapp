// The address a drag-out chip hands the desktop shell for its file.
//
// The shell keeps the file it pulled for an address for a minute (so the
// copy made on hover is the one the drag attaches). A page that saves
// without reloading keeps the same address, so the shell went on handing
// out the copy from before the save: a drill sheet changed in Quick Build
// dragged out as the old sheet. Each hover therefore gets a stamp of its
// own in the address, and the shell pulls the file again.
//
// Safe to import from both server and client modules.

/** The query value that carries the stamp. The server ignores it. */
export const FILE_DRAG_STAMP_PARAM = "dragStamp";

/**
 * `href` as a full address with `stamp` in its query. The same stamp gives
 * the same address, so the drag that follows a hover finds the hover's file.
 */
export function stampedFileDragUrl(
  href: string,
  origin: string,
  stamp: string,
): string {
  const url = new URL(href, origin);
  url.searchParams.set(FILE_DRAG_STAMP_PARAM, stamp);
  return url.toString();
}

let lastStamp = 0;

/** A stamp no earlier hover on this page has had. */
export function nextFileDragStamp(now: number = Date.now()): string {
  lastStamp = Math.max(now, lastStamp + 1);
  return lastStamp.toString(36);
}
