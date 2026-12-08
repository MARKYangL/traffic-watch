/**
 * "My links" live in this browser only (no accounts): each entry keeps the manage token
 * returned at creation, which is the only way to read stats or delete the link.
 */
import type { Created } from "./api";

export interface SavedLink {
  code: string;
  shortUrl: string;
  url: string;
  createdAt: string;
  expiresAt: string | null;
  token: string;
}

const KEY = "hop-links";

export function loadLinks(storage: Storage = localStorage): SavedLink[] {
  try {
    const v = JSON.parse(storage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((l) => l && typeof l.code === "string" && typeof l.token === "string") : [];
  } catch {
    return [];
  }
}

export function saveLinks(links: SavedLink[], storage: Storage = localStorage) {
  storage.setItem(KEY, JSON.stringify(links));
}

export function fromCreated(c: Created): SavedLink {
  return { code: c.code, shortUrl: c.shortUrl, url: c.url, createdAt: c.createdAt, expiresAt: c.expiresAt, token: c.manageToken };
}

/** Newest first, no duplicates. */
export function addLink(links: SavedLink[], link: SavedLink): SavedLink[] {
  return [link, ...links.filter((l) => l.shortUrl !== link.shortUrl)];
}
