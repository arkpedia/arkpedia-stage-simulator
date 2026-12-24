#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Writes data/arkpedia-device-reviews.json: which stage devices still agree with their evidence.
import { writeFile } from 'node:fs/promises';
import { deviceReviews } from '../../shared/arkpedia/stage-device-review.js';
await writeFile(new URL('../../data/arkpedia-device-reviews.json', import.meta.url), JSON.stringify(deviceReviews(), null, 1) + '\n');
