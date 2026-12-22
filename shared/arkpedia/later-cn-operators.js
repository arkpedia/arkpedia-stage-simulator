// SPDX-License-Identifier: GPL-3.0-or-later
// Operators that came with a CN client after the first pinned one; tools/arkpedia/later-cn-operators.mjs adds them.
export const LATER_CN_OPERATORS = Object.freeze({
  char_4170_hdbell: { release: '26-12-16', sourceChannel: 'cn', displayNameFrom: 'appellation', mechanic: 'hdbell', secondaryFactions: true,
    skillIds: ["skchr_hdbell_1", "skchr_hdbell_2"], talentKeys: ["atk"], passiveTalentKeys: [],
    skillIconFiles: {"skchr_hdbell_1": "Herdbells - 花椰菜冲击.webp", "skchr_hdbell_2": "Herdbells - 蔬菜大拼盘.webp"} },
  char_4245_alga: { release: '26-12-16', sourceChannel: 'cn', displayNameFrom: 'appellation', mechanic: 'alga', secondaryFactions: true,
    skillIds: ["skchr_alga_1", "skchr_alga_2"], talentKeys: ["alga[atk_up].atk", "alga[check_enemy].atk"], passiveTalentKeys: [],
    skillIconFiles: {"skchr_alga_1": "Ольга - 交叉施压.webp", "skchr_alga_2": "Ольга - 只为我的答案.webp"} },
  char_4241_renatu: { release: '26-12-16', sourceChannel: 'cn', displayNameFrom: 'appellation', mechanic: 'renatu', secondaryFactions: true,
    skillIds: ["skchr_renatu_1", "skchr_renatu_2"], talentKeys: ["damage_scale", "trigger_delay"], passiveTalentKeys: [],
    skillIconFiles: {"skchr_renatu_1": "Renature - 无接触救助.webp", "skchr_renatu_2": "Renature - 标志重捕法.webp"} },
  char_4169_caledo: { release: '26-12-16', sourceChannel: 'cn', displayNameFrom: 'appellation', mechanic: 'caledo', secondaryFactions: true,
    skillIds: ["skchr_caledo_1", "skchr_caledo_2"], talentKeys: ["hp_ratio_1", "hp_ratio_2", "max_hp"], passiveTalentKeys: [],
    skillIconFiles: {"skchr_caledo_1": "Caleido - 无公差切割.webp", "skchr_caledo_2": "Caleido - “多面镜”.webp"} },
  char_4232_hbound: { release: '26-12-16', sourceChannel: 'cn', displayNameFrom: 'appellation', mechanic: 'hbound', secondaryFactions: true,
    skillIds: ["skchr_hbound_1", "skchr_hbound_2"], talentKeys: ["heavy_hitrate", "hitrate", "value"], passiveTalentKeys: [],
    skillIconFiles: {"skchr_hbound_1": "Homebound - 触礁.webp", "skchr_hbound_2": "Homebound - 座浅.webp"} },
  char_393_toledo: { release: '26-12-16', sourceChannel: 'cn', displayNameFrom: 'appellation', mechanic: 'toledo', secondaryFactions: true,
    skillIds: ["skchr_toledo_1", "skchr_toledo_2"], talentKeys: ["damage_scale"], passiveTalentKeys: [],
    skillIconFiles: {"skchr_toledo_1": "de Toledo - 以假乱真.webp", "skchr_toledo_2": "de Toledo - 危言耸听.webp"} },
  char_4240_roland: { release: '26-12-16', sourceChannel: 'cn', displayNameFrom: 'appellation', mechanic: 'roland', secondaryFactions: true,
    skillIds: ["skchr_roland_1", "skchr_roland_2"], talentKeys: ["atk_scale", "cnt"], passiveTalentKeys: [],
    skillIconFiles: {"skchr_roland_1": "Roland - 循心之所向.webp", "skchr_roland_2": "Roland - 行无涯之路.webp"} },
});
/** Whose summon each token is. */
export const LATER_CN_TOKENS = Object.freeze({ token_10067_toledo_tldptm: 'char_393_toledo', token_10072_roland_rabbtr: 'char_4240_roland' });
