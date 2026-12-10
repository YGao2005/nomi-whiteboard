Board.assets = (() => {
  const state = { base: "", packs: new Map(), files: new Map(), pool: { icon: [], image: [] }, byName: { icon: new Map(), image: new Map() } };

  class AssetError extends Error {}

  const getJson = async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new AssetError(`${response.status} ${url}`);
    return response.json();
  };
  const tokens = (query) => String(query).toLowerCase().trim().split(/[\s_-]+/).filter(Boolean);

  const build = (key, pack) => {
    const items = pack.items.map((item) => ({
      ...item,
      id: `${key}/${item.name}`,
      key,
      credit: item.credit ?? pack.credit ?? null,
      words: item.name.split("-"),
      labels: (item.tags || []).map((tag) => tag.toLowerCase()),
    }));
    return { key, items };
  };

  const load = (key) => {
    if (!state.packs.has(key)) {
      state.packs.set(key, getJson(`${state.base}${key}/pack.json`).then((pack) => build(key, pack)).catch((error) => {
        state.packs.delete(key);
        throw error;
      }));
    }
    return state.packs.get(key);
  };

  const use = async (keys) => {
    const loaded = await Promise.all(keys.map((key) => load(key).catch(() => null)));
    state.pool = { icon: [], image: [] };
    state.byName = { icon: new Map(), image: new Map() };
    for (const pack of loaded.filter(Boolean)) {
      for (const item of pack.items) {
        state.pool[item.kind].push(item);
        if (!state.byName[item.kind].has(item.name)) state.byName[item.kind].set(item.name, item);
      }
    }
    return keys.filter((key, i) => !loaded[i]);
  };

  const score = (words, item) => {
    let total = 0;
    for (const word of words) total += item.words.includes(word) ? 3 : item.labels.includes(word) ? 2 : item.name.includes(word) ? 1 : 0;
    return total - item.words.length * 0.1;
  };

  const distance = (a, b) => {
    let row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  };

  const nearest = (kind, words, joined) => state.pool[kind]
    .map((item) => ({ name: item.name, rank: score(words, item) * 10 - 10 * distance(joined, item.name) / Math.max(joined.length, item.name.length, 1) }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 5)
    .map((entry) => entry.name);

  const find = (kind, query) => {
    const words = tokens(query), joined = words.join("-");
    const exact = state.byName[kind].get(joined) || state.byName[kind].get(String(query));
    if (exact) return { item: exact };
    if (kind === "icon") {
      let best = null, top = 0;
      for (const item of state.pool.icon) {
        const value = score(words, item);
        if (value > top) { top = value; best = item; }
      }
      if (best && top >= words.length * 2 - 0.5) return { item: best };
    }
    const message = kind === "icon" ? `no icon for "${query}"` : `no image "${query}"`;
    return { miss: { message, near: nearest(kind, words, joined) } };
  };

  const fetchFiles = async (items) => {
    const missing = [...new Map(items.filter((item) => !state.files.has(item.id)).map((item) => [item.id, item])).values()];
    await Promise.all(missing.map(async (item) => {
      const url = `${state.base}${item.key}/${item.file}`;
      try {
        if (item.kind === "icon") {
          const data = await getJson(url);
          state.files.set(item.id, { box: data.box, style: data.style, paths: data.d.map((d) => ({ path: new Path2D(d), length: Board.pen.lengthOf(d) })) });
        } else {
          state.files.set(item.id, await Board.bitmap(url));
        }
      } catch (error) {
        throw new AssetError(`the file for "${item.name}" did not load: ${error.message}`);
      }
    }));
  };

  const setBase = (base) => { state.base = base; };
  const file = (item) => state.files.get(item.id);

  return { AssetError, setBase, use, find, fetchFiles, file };
})();
