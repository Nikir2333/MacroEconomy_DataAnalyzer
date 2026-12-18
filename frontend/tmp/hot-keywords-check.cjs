"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/lib/hot-keywords.ts
var hot_keywords_exports = {};
__export(hot_keywords_exports, {
  matchedKeywordIds: () => matchedKeywordIds,
  resolveKeywords: () => resolveKeywords,
  scoreWeekKeywords: () => scoreWeekKeywords,
  titleMatches: () => titleMatches
});
module.exports = __toCommonJS(hot_keywords_exports);
function resolveKeywords(selected, concepts) {
  return selected.map((label) => {
    const def = concepts.find((c) => c.label.toLowerCase() === label.toLowerCase());
    if (def) {
      return {
        id: def.id,
        label: def.label,
        keywords: def.keywords,
        category: def.category,
        speculative: def.speculative
      };
    }
    return {
      id: `custom:${label}`,
      label,
      keywords: [label],
      category: "\u81EA\u5B9A\u4E49",
      speculative: true
    };
  });
}
var escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function titleMatches(title, keyword) {
  if (!title || !keyword) return false;
  const isAscii = /^[\x20-\x7e]+$/.test(keyword);
  if (isAscii) {
    return new RegExp(`(^|[^a-z0-9])${escapeRegExp(keyword)}([^a-z0-9]|$)`, "i").test(title);
  }
  return title.includes(keyword);
}
function matchedKeywordIds(title, defs) {
  return defs.filter((def) => def.keywords.some((k) => titleMatches(title, k))).map((def) => def.id);
}
function scoreWeekKeywords(week, defs) {
  const matchesByConcept = /* @__PURE__ */ new Map();
  const platformSets = /* @__PURE__ */ new Map();
  const boards = week.boards.map((board) => ({
    ...board,
    items: board.items.map((item) => {
      const ids = matchedKeywordIds(item.title, defs);
      for (const id of ids) {
        const list = matchesByConcept.get(id) ?? [];
        list.push({
          platform: board.platform,
          name: board.name,
          rank: item.rank,
          title: item.title,
          url: item.url
        });
        matchesByConcept.set(id, list);
        const set = platformSets.get(id) ?? /* @__PURE__ */ new Set();
        set.add(board.platform);
        platformSets.set(id, set);
      }
      return { ...item, concepts: ids };
    })
  }));
  const concepts = defs.map((def) => {
    const matches = (matchesByConcept.get(def.id) ?? []).sort((a, b) => a.rank - b.rank);
    const raw = matches.reduce((sum, m) => sum + Math.max(0, (21 - m.rank) / 20), 0);
    const divisor = Math.max(1, platformSets.get(def.id)?.size ?? 0);
    return {
      id: def.id,
      label: def.label,
      category: def.category,
      speculative: def.speculative,
      score: Math.round(raw / divisor * 100) / 100,
      platforms: platformSets.get(def.id)?.size ?? 0,
      hits: matches.length,
      matches
    };
  }).sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  const fever = concepts.filter((c) => c.speculative && c.hits > 0);
  const feverIndex = Math.min(100, Math.round(fever.reduce((s, c) => s + c.score, 0) * 10) / 10);
  return { ...week, boards, concepts, fever, feverIndex };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  matchedKeywordIds,
  resolveKeywords,
  scoreWeekKeywords,
  titleMatches
});
