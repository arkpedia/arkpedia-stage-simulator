// SPDX-License-Identifier: GPL-3.0-or-later
// Source-only bridge. Selected browsers receive component references instead.
// The browser's subset of the pinned evidence: every template (tools/arkpedia/enemy-native-runtime.mjs).
import evidence from '../../data/arkpedia-enemy-native-runtime.json' with {type:'json'};
import {compileNativeBuffProgram} from './behavior-native-compiler.js';
const programs=new Map();
export function nativeBuffProgram(key){
  if(!programs.has(key))programs.set(key,compileNativeBuffProgram(key,k=>evidence.templates[k]));
  return programs.get(key);
}
export function nativeBuffProgramSupported(key,native){
  try{compileNativeBuffProgram(key,k=>native.$template(k));return true;}catch{return false;}
}
