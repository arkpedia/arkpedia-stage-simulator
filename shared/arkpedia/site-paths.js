// SPDX-License-Identifier: GPL-3.0-or-later
// Where the site lives on its host. The development server serves it from the root. A static build can put it under a
// path (tools/arkpedia/build-static.mjs --base /stage-simulator), which esbuild writes in place of the name below.
// Every address the browser requests starts with SITE_BASE; the build refuses one that does not.
/* global ARKPEDIA_SITE_BASE */
export const SITE_BASE = typeof ARKPEDIA_SITE_BASE === 'string' ? ARKPEDIA_SITE_BASE : '';
/** The page itself: the base's own address, or /arkpedia/ on a host that serves the site from its root. */
export const PAGE_URL = SITE_BASE ? `${SITE_BASE}/` : '/arkpedia/';
