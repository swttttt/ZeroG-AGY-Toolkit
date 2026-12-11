// Types for the parts of scripts/cask.mjs that tests use.

export const CASK_FILE: string;

/** The cask's url template: the versioned universal zip, named from the cask's own `version`. */
export function caskUrl(repo?: string): string;

export function parseChecksums(text: string): Map<string, string>;

export function verifySignature(message: Buffer | string, signatureBase64: string, publicKeyPem: string): boolean;

/** The cask text with `version` and `sha256` set; throws when the url does not follow them. */
export function pinCask(text: string, version: string, sha256: string): string;
