// SPDX-License-Identifier: GPL-3.0-or-later
// The one place a published, commit-pinned asset's address is built (data/arkpedia-asset-delivery.json), so the host
// can change in one line. Pinned files are checked against their reviewed sizes and hashes wherever they are fetched,
// whichever host serves them.
//
// R2 (data/arkpedia-media-delivery.json): arkpedia-data's Content release copies every revision the simulator pins
// (data/arkpedia-asset-pins.json). With media reuse, a folder that did not change is stored only under the revision
// that first had it, so the R2 address can name an earlier revision than the pin. A file R2 is not known to hold
// keeps the template host (GitHub raw), so an incomplete copy only costs speed, never a missing file. Image and skin
// maps can also name single files stored at another revision than their folder (`files`).
import delivery from '../../data/arkpedia-asset-delivery.json' with { type: 'json' };
import media from '../../data/arkpedia-media-delivery.json' with { type: 'json' };

const REPOSITORY = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/, COMMIT = /^[a-f0-9]{40}$/;
// File types the R2 copy holds: arkpedia-data tools/asset-publisher/contract.mjs publicFile.
const R2_FILE = /\.(?:webp|png|jpe?g|gif|avif|svg|ico|json|atlas|skel|mp3|ogg|wav)$/;
const fill = (template, repository, commit, path) => template.replace('{repository}', repository).replace('{commit}', commit).replace('{path}', path);

/** The publisher's storage group of a repository path (arkpedia-data tools/asset-publisher/mediaDelivery.mjs). */
export function mediaGroup(name, path) {
  const parts = path.split('/');
  if (/^arkpedia-(?:sd|l2d)-assets$/.test(name) && parts[0] === 'models') {
    const bundle = parts.findIndex((part, i) => i > 0 && /^(?:[a-f0-9]{12}|[a-f0-9]{40})$/.test(part));
    return bundle < 0 ? 'models' : parts.slice(0, bundle + 1).join('/');
  }
  return parts.slice(0, -1).join('/');
}
/** Where R2 holds this pinned file (`path` URL-encoded), or null when it is not known to. */
export function r2Url(repository, commit, path, map = media) {
  const entry = map.revisions?.[`${repository}@${commit}`];
  if (!entry || !path) return null;
  const decoded = path.split(/[?#]/, 1)[0].split('/').map(part => { try { return decodeURIComponent(part); } catch { return part; } }).join('/');
  // The publisher copies only these file types (arkpedia-data contract.mjs publicFile);
  // bundles, prefabs and raw bytes stay on GitHub.
  if (!R2_FILE.test(decoded)) return null;
  const group = mediaGroup(repository.split('/')[1], decoded), file = decoded.slice(decoded.lastIndexOf('/') + 1);
  // A file named in `files` is stored at that revision, even when its folder is elsewhere; a deleted
  // file is named at a revision that does not hold it, so it never falls back to an older copy.
  const single = Object.entries(entry.files ?? {}).find(([, folders]) => folders[group]?.includes(file))?.[0];
  const stored = single ?? (entry.full ? (Object.hasOwn(entry.overrides, group) ? entry.overrides[group] : entry.base)
    : entry.groups?.[group] ?? map.groups?.[repository]?.[group]);
  return COMMIT.test(stored ?? '') ? fill(map.template, repository, stored, path) : null;
}
/** `path` is already URL-encoded by the caller (or ''). */
export function assetUrl(repository, commit, path = '', template = delivery.template) {
  if (!REPOSITORY.test(repository ?? '') || !COMMIT.test(commit ?? '')) throw Error('Assets must use an immutable repository revision');
  return (template === delivery.template && r2Url(repository, commit, path)) || fill(template, repository, commit, path);
}
/** The directory a pinned revision's files are under, ending in '/', at the template host; fetch through deliveredUrl. */
export const assetBase = (repository, commit, template) => assetUrl(repository, commit, '', template);
const GITHUB_RAW = /^https:\/\/raw\.githubusercontent\.com\/(arkpedia\/[a-zA-Z0-9_.-]+)\/([a-f0-9]{40})\/(.+)$/;
/** A pinned GitHub address stored in data (token avatars) at the configured host; anything else unchanged. */
export function pinnedAssetUrl(url, template) {
  const m = typeof url === 'string' && url.match(GITHUB_RAW);
  return m ? assetUrl(m[1], m[2], m[3], template) : url;
}
/** The address to fetch a file built from assetBase: R2 where it holds the file, otherwise unchanged. */
export function deliveredUrl(url, map = media) {
  const m = typeof url === 'string' && url.match(GITHUB_RAW);
  return (m && r2Url(m[1], m[2], m[3], map)) || url;
}
