// SPDX-License-Identifier: GPL-3.0-or-later
import { stageTileView } from '../../shared/arkpedia/stage-tile-view.js';
import { stageDeviceHasBody } from '../../shared/arkpedia/stage-device-markers.js';
const order = new Intl.Collator('en', { numeric: true });

export const escapeHtml = value => String(value).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function episode(stage) {
  if (stage.mode && !['main', 'sub'].includes(stage.mode)) return null;
  const match = /^(?:S|H|R|M|JT)?(\d+)-\d+$/i.exec(stage.code);
  return match ? Number(match[1]) : null;
}

/** The kind of harder mode a stage is ('' for the stage itself); the id suffix the data gives it. */
function variant(stage) {
  if (stage.id.endsWith('_challenge_mode')) return 'challenge';
  if (stage.id.endsWith('_adverse_environment')) return 'adverse';
  if (stage.id.endsWith('_six_star')) return 'sixStar';
  return '';
}
const VARIANT_RANK = { '': 0, challenge: 1, adverse: 2, sixStar: 3 };
/** The mode's name as the game's stage page shows it. Episodes 10-14 have Story, Standard and Adverse Environment
 * (Adverse is a separate level, as Challenge Mode is in 0-9). From 15 on the game data has one level per stage plus its
 * Strategic Simulation (stage_table `main_15-09#s`, the same level file with the SIX_STAR rules on top), and Strategic
 * Simulation is only offered on Adverse Combat: so the stage itself is Adverse Combat there. */
function modeLabel(stage) {
  const kind = variant(stage), ep = episode(stage);
  if (kind === 'challenge') return 'Challenge Mode';
  if (kind === 'adverse') return 'Adverse Environment';
  if (kind === 'sixStar') return 'Strategic Simulation';
  if (ep >= 10 && ep <= 14) return 'Standard Environment';
  if (ep >= 15) return 'Adverse Combat';
  return 'Normal';
}
/** The id of the stage a Challenge, Adverse or Strategic Simulation (six_star) variant is a mode of. */
const baseId = stage => stage.id.replace(/_(?:challenge_mode|adverse_environment|six_star)$/, '');

export function missionDirectory(stages, experimental) {
  const published = stages.filter(stage => experimental || !stage.testOnly);
  const available = stage => stage.availability !== 'blocked';
  // A harder mode whose own stage is not published (H10-1 to H14-4 exist only as Adverse) stands for itself.
  const ids = new Set(published.map(stage => stage.id)), alone = stage => !variant(stage) || !ids.has(baseId(stage));
  const story = published.filter(stage => available(stage) && episode(stage) !== null && alone(stage))
    .sort((a, b) => episode(a) - episode(b) || order.compare(a.code, b.code));
  const chapters = [...new Set(story.map(episode))];
  const training = published.filter(stage => available(stage) && /^TR-(?:S-)?\d+$/i.test(stage.code) && alone(stage))
    .sort((a, b) => order.compare(a.code, b.code));
  // "All stages": story episodes first, in numerical order, each stage followed by its harder modes; the rest after.
  const rank = stage => episode(stage) ?? Infinity;
  const everything = [...published].sort((a, b) => (rank(a) - rank(b) || 0) || order.compare(a.code, b.code)
    || order.compare(baseId(a), baseId(b)) || VARIANT_RANK[variant(a)] - VARIANT_RANK[variant(b)]);
  const byBase = new Map();
  for (const stage of published) byBase.set(baseId(stage), [...(byBase.get(baseId(stage)) ?? []), stage]);
  const directory = {
    story, chapters, training, published,
    group(stage) {
      if (story.includes(stage)) return String(episode(stage));
      if (training.includes(stage)) return 'training';
      // A harder mode belongs to the episode of the stage it is a mode of.
      const base = published.find(s => s.id === baseId(stage));
      if (base && base !== stage) { const g = directory.group(base); if (g !== 'all') return g; }
      return 'all';
    },
    /** The stage and its modes, easiest first; each with the game's name for it. */
    modes(stage) {
      return (byBase.get(baseId(stage)) ?? [stage]).slice().sort((a, b) => VARIANT_RANK[variant(a)] - VARIANT_RANK[variant(b)])
        .map(s => ({ stage: s, label: modeLabel(s) }));
    },
    list(group, search) {
      const query = search.trim().toLowerCase();
      if (query) {
        const words = query.split(/\s+/);
        // A code that is typed out comes first, then those that begin with it.
        const rank = stage => { const code = stage.code.toLowerCase(); return code === query ? 0 : code.startsWith(query) ? 1 : 2; };
        return published.filter(stage => {
          const label = [stage.code, stage.name, variant(stage) && modeLabel(stage)].join(' ').toLowerCase();
          return words.every(word => label.includes(word));
        }).sort((a, b) => rank(a) - rank(b));
      }
      if (group === 'all') return everything;
      return group === 'training' ? training : story.filter(stage => episode(stage) === Number(group));
    },
    next(stage) {
      const index = story.indexOf(stage);
      return index < 0 ? null : story[index + 1] ?? null;
    },
  };
  return directory;
}

const MAP_CLASS = { raised: 'raised', ground: 'road', entry: 'road', goal: 'road', 'ground-closed': 'closed', water: 'water' };
const shownDevices = stage => (stage.devices ?? []).filter(d => d.kind === 'device' && !d.hidden && Number.isInteger(d.row) && Number.isInteger(d.col) && stageDeviceHasBody(d));

// Positions in the stage are Cartesian, with row zero along the bottom.
export function briefingMap(stage) {
  const { rows, cols, tileGrid, tileLegend, spawnTiles = [], objectiveTiles = [] } = stage.geometry;
  const points = new Set();
  let cells = '';
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const view = stageTileView(tileLegend[tileGrid[row][col]]), y = rows - 1 - row;
    cells += '<rect x="' + col + '" y="' + y + '" width=".96" height=".96" class="map-' + (MAP_CLASS[view.kind] ?? 'wall') + '"/>';
    if (view.kind === 'ground-closed') cells += '<path class="map-hatch" d="M' + (col + .2) + ' ' + (y + .76) + 'l.56-.56"/>';
    if (view.feature && view.kind !== 'water') cells += '<rect x="' + (col + .1) + '" y="' + (y + .1) + '" width=".76" height=".76" class="map-feature" style="--tone:' +
      view.feature.color + '"><title>' + escapeHtml(view.feature.name) + '</title></rect>';
  }
  // Every device the level places in the open; a hidden one appears only when the stage switches it on.
  const devices = shownDevices(stage).map(d => '<path class="map-device" transform="translate(' + d.col + ' ' + (rows - 1 - d.row) +
    ')" d="M.48 .2 .76 .48 .48 .76 .2 .48z"><title>' + escapeHtml(d.name) + '</title></path>').join('');
  for (const path of Object.values(stage.pathing?.paths ?? {})) {
    let segment = [];
    const gaps = new Set(path.breaks);
    for (const [index, [x, y]] of (path.points ?? []).entries()) {
      if (gaps.has(index) && segment.length) { points.add(segment.join(' ')); segment = []; }
      segment.push((x + .48) + ',' + (rows - y - .52));
    }
    if (segment.length) points.add(segment.join(' '));
  }
  function gates(tiles, type) {
    return tiles.map(({ row, col }) => '<g class="map-' + type + '" transform="translate(' + col + ' ' + (rows - 1 - row) + ')"><rect width=".96" height=".96"/>' +
      (type === 'entry' ? '<path d="m.27 .26 .26 .22-.26 .22m.24-.44.26.22-.26.22"/>' : '<path d="m.48 .19 .27 .1v.22q0 .16-.27.3-.27-.14-.27-.3v-.22z"/>') + '</g>').join('');
  }
  return '<svg class="briefing-map" viewBox="-.17 -.17 ' + (cols + .3) + ' ' + (rows + .3) + '" role="img" aria-label="' +
    escapeHtml(stage.code) + ' terrain, enemy routes, entry and defence tiles">' + cells +
    [...points].map(p => '<polyline class="map-route" points="' + p + '"/>').join('') +
    gates(spawnTiles, 'entry') + gates(objectiveTiles, 'goal') + devices + '</svg>';
}

/** Wording of the briefing's field notes, kept together. */
export const FIELD_TEXT = {
  heading: 'On this field',
  closed: 'Hatched ground',
  closedNote: 'Enemies pass, but no operator can be deployed there.',
  device: (name, count) => count > 1 ? name + ' ×' + count : name,
  deviceNote: 'Stage device, marked with a diamond.',
};

/** What a reader cannot tell from the map alone: closed ground, special tiles and the devices placed on it. */
export function fieldNotes(stage) {
  const { tileGrid, tileLegend } = stage.geometry, notes = [];
  const views = [...new Set(tileGrid.flat())].map(type => stageTileView(tileLegend[type]));
  if (views.some(view => view.kind === 'ground-closed')) notes.push(['closed', '', FIELD_TEXT.closed, FIELD_TEXT.closedNote]);
  const features = new Map(views.filter(view => view.feature).map(view => [view.feature.name + '|' + view.feature.description, view.feature]));
  for (const feature of features.values()) notes.push(['feature', feature.color, feature.name, feature.description]);
  const counts = new Map();
  for (const device of shownDevices(stage)) counts.set(device.name, (counts.get(device.name) ?? 0) + 1);
  for (const [name, count] of counts) notes.push(['device', '', FIELD_TEXT.device(name, count), FIELD_TEXT.deviceNote]);
  if (!notes.length) return '';
  return '<section class="field-notes" aria-label="' + FIELD_TEXT.heading + '"><h3>' + FIELD_TEXT.heading + '</h3><ul>' + notes.map(([type, tone, name, note]) =>
    '<li class="note-' + type + '"' + (tone ? ' style="--tone:' + tone + '"' : '') + '><b>' + escapeHtml(name) + '</b> <span>' + escapeHtml(note) + '</span></li>').join('') + '</ul></section>';
}
