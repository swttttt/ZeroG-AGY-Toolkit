import { isAbsolute } from 'node:path';

/**
 * Paths that reach another computer or a device instead of a file on this one: UNC shares
 * (\\host\share\x, //host/share/x) and Windows' \\?\ and \\.\ namespaces (\\?\UNC\host\share\x,
 * \\.\pipe\x, \\.\PhysicalDrive0), however the slashes are mixed. Reading one on Windows makes
 * the system connect to that host and offer the user's sign-in (an NTLM hash), so a path that
 * came from outside is refused before anything touches it. On macOS and Linux "//x" is just "/x",
 * so refusing it there costs nothing and keeps the rule the same everywhere.
 */
export function isNetworkOrDevicePath(path: string): boolean {
  return /^[\\/]{2}/.test(path.trim()) || /^\\\?\?\\/.test(path.trim());
}

/** An absolute path, as this system reads one, to something on this computer's own disks. */
export function isLocalAbsolutePath(path: string): boolean {
  if (!path || path.includes('\0') || isNetworkOrDevicePath(path)) return false;
  return isAbsolute(path);
}
