// SPDX-License-Identifier: GPL-3.0-or-later
// The one place a published, commit-pinned asset's address is built (data/arkpedia-asset-delivery.json), so the host
// can change in one line: GitHub raw, or the R2 mirror, which keeps the same `{repository}/{commit}/{path}` layout.
// Pinned files are checked against their reviewed sizes and hashes wherever they are fetched, whichever host serves them.
import delivery from '../../data/arkpedia-asset-delivery.json' with { type: 'json' };

const REPOSITORY = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/, COMMIT = /^[a-f0-9]{40}$/;
/** `path` is already URL-encoded by the caller (or ''). */
export function assetUrl(repository, commit, path = '', template = delivery.template) {
  if (!REPOSITORY.test(repository ?? '') || !COMMIT.test(commit ?? '')) throw Error('Assets must use an immutable repository revision');
  return template.replace('{repository}', repository).replace('{commit}', commit).replace('{path}', path);
}
/** The directory a pinned revision's files are under, ending in '/'. */
export const assetBase = (repository, commit, template) => assetUrl(repository, commit, '', template);
const GITHUB_RAW = /^https:\/\/raw\.githubusercontent\.com\/(arkpedia\/[a-zA-Z0-9_.-]+)\/([a-f0-9]{40})\/(.+)$/;
/** A pinned GitHub address stored in data (token avatars) at the configured host; anything else unchanged. */
export function pinnedAssetUrl(url, template) {
  const m = typeof url === 'string' && url.match(GITHUB_RAW);
  return m ? assetUrl(m[1], m[2], m[3], template) : url;
}
