/**
 * Menu ids (spec SY-20): 128 random bits in base64url, 22 characters, the same
 * shape the sync server expects. They identify a menu in this browser's storage
 * and in sync, and never appear in links.
 */

import { ID_PATTERN, randomBytes, toBase64Url } from "../../shared/bytes";

export const MENU_ID_PATTERN = ID_PATTERN;

export const newMenuId = (): string => toBase64Url(randomBytes(16));
