// The address the simulator fetches for a reviewed pinned file: the pinned GitHub raw address, or the R2 copy of
// the same bytes where data/arkpedia-media-delivery.json knows one (R2 may store it under the earlier revision that
// first had it). Tests compare against this so they keep checking the reviewed revision whichever host serves it.
import {deliveredUrl} from '../../shared/arkpedia/asset-delivery.js';
export const pinnedAssetAddress=(repository,commit,path)=>
 deliveredUrl(`https://raw.githubusercontent.com/${repository}/${commit}/${path.split('/').map(encodeURIComponent).join('/')}`);
