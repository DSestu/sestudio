/** Whether the page is out of sight, or under a menu or a sheet that is open. */
export const covered = (): boolean => document.hidden
  || [...document.querySelectorAll('[role="dialog"], details[open]')].some(e => !e.closest('[inert]'))
