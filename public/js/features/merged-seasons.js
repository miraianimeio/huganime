export const MERGED_SEASONS = {
  99147: {
    parts: [
      { id: 99147, malId: 35760, episodes: 12 },
      { id: 104578, malId: 38524, episodes: 10 }
    ]
  }
};

export const PART_TO_MAIN = {};
for (const [mainId, { parts }] of Object.entries(MERGED_SEASONS)) {
  for (const part of parts.slice(1)) PART_TO_MAIN[part.id] = Number(mainId);
}
