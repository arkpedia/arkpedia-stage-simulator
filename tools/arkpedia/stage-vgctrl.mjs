// SPDX-License-Identifier: GPL-3.0-or-later
// Blood Debt program from the original level (shared/arkpedia/stage-vgctrl.js).
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readOriginalLevel } from './original-level.mjs';
import { VGCTRL, compileVgctrl, vgctrlNativeReviewed } from '../../shared/arkpedia/stage-vgctrl.js';

export async function prepareStageVgctrl({ root, rules, devices }) {
  if (!devices.some(d => d.key === VGCTRL)) return { vgctrl: null, sources: [] };
  if (!vgctrlNativeReviewed()) throw Error('Unreviewed Blood Debt source');
  const { level, source } = await readOriginalLevel(root, rules);
  const vgctrl = compileVgctrl(level);
  const exported = devices.filter(d => d.key === VGCTRL && d.hidden === false);
  if (exported.length !== (vgctrl?.controllers.length ?? 0)
    || exported.some((d, i) => d.row !== vgctrl.controllers[i].row || d.col !== vgctrl.controllers[i].col))
    throw Error('Blood Debt controllers differ from the level');
  const path = 'data/arkpedia-vgctrl-source.json';
  return { vgctrl, sources: [source, { path, sha256: createHash('sha256').update(await readFile(join(root, path))).digest('hex') }] };
}
