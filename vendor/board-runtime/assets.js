Board.assets = (() => {
  const state = { base: "", packs: new Map(), files: new Map(), pool: { icon: [], image: [] }, byName: { icon: new Map(), image: new Map() }, resolved: new Map(), listed: [], web: new Map(), fresh: new Set(), gone: new Set() };
  const WEB_SLUG_CHARS = 40;
  const NEAR_MIN = 4;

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
      tagWords: [...new Set((item.tags || []).flatMap(tokens))],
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

  const index = () => {
    state.pool = { icon: [], image: [] };
    state.byName = { icon: new Map(), image: new Map() };
    state.resolved = new Map();
    for (const pack of [...state.listed, ...state.web.values()]) {
      for (const item of pack.items) {
        state.pool[item.kind].push(item);
        if (!state.byName[item.kind].has(item.name)) state.byName[item.kind].set(item.name, item);
      }
    }
  };

  const use = async (keys) => {
    const loaded = await Promise.all(keys.map((key) => load(key).catch(() => null)));
    state.listed = loaded.filter(Boolean);
    state.web.clear();
    state.fresh.clear();
    state.gone.clear();
    index();
    return keys.filter((key, i) => !loaded[i]);
  };

  const fnv = (text) => {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
    return h.toString(16).padStart(8, "0").slice(0, 4);
  };

  const webName = (what) => {
    const words = String(what).toLowerCase().match(/[a-z0-9]+/g) || [];
    const full = words.join("-");
    if (!full) return "web-none";
    if (full.length <= WEB_SLUG_CHARS) return `web-${full}`;
    return `web-${full.slice(0, WEB_SLUG_CHARS).replace(/-$/, "")}-${fnv(full)}`;
  };

  const webKey = (name) => `${name}@1`;

  const loadWeb = async (names) => {
    await Promise.all([...new Set(names)].map(async (name) => {
      state.fresh.add(name);
      try {
        const pack = build(webKey(name), await getJson(`${state.base}${webKey(name)}/pack.json`));
        state.web.set(name, pack);
        state.gone.delete(name);
      } catch (error) {
        state.web.delete(name);
        state.gone.add(name);
      }
    }));
    index();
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

  const knows = (item, part) => (item.parts || []).some((p) => p.name === part) || (item.absent || []).includes(part);

  const nearWord = (a, b) => a.length >= NEAR_MIN && b.length >= NEAR_MIN && distance(a, b) <= 1;

  const wordFit = (word, item) => {
    if (item.words.includes(word)) return 4;
    if (item.tagWords.includes(word)) return 3;
    if (item.words.some((w) => nearWord(word, w))) return 2;
    if (item.tagWords.some((w) => nearWord(word, w))) return 1;
    return 0;
  };

  const closestIcon = (words) => {
    let best = null, top = 0;
    for (const item of state.pool.icon) {
      let total = 0;
      for (const word of words) {
        const fit = wordFit(word, item);
        if (!fit) { total = 0; break; }
        total += fit;
      }
      const value = total - item.words.length * 0.1;
      if (total && value > top) { top = value; best = item; }
    }
    return best;
  };

  const resolveIcon = (query, words, joined) => {
    const key = String(query);
    if (state.resolved.has(key)) return state.resolved.get(key);
    let best = null, top = 0;
    for (const item of state.pool.icon) {
      const value = score(words, item);
      if (value > top) { top = value; best = item; }
    }
    const exactTop = best && top >= words.length * 2 - 0.5;
    if (!exactTop) best = words.length ? closestIcon(words) : null;
    const nearName = best && !exactTop && words.some((word) => wordFit(word, best) < 3);
    const found = !best
      ? { miss: { message: `no icon for "${query}"`, near: nearest("icon", words, joined) } }
      : nearName ? { item: best, from: key } : { item: best };
    state.resolved.set(key, found);
    return found;
  };

  const find = (kind, query, need) => {
    const words = tokens(query), joined = words.join("-");
    const exact = state.byName[kind].get(joined) || state.byName[kind].get(String(query));
    if (need && exact && !state.fresh.has(query) && need.some((part) => !knows(exact, part))) return { miss: { message: `no parts yet for picture "${query}"`, near: [], web: query } };
    if (exact) return { item: exact };
    if (need) return { miss: { message: `no picture "${query}"`, near: [], web: query } };
    if (kind === "icon") return resolveIcon(query, words, joined);
    return { miss: { message: `no image "${query}"`, near: nearest(kind, words, joined) } };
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

  const freshen = () => {
    state.fresh.clear();
    state.gone.clear();
  };
  const gone = (name) => state.gone.has(name);

  return { AssetError, setBase, use, find, fetchFiles, file, webName, loadWeb, freshen, gone };
})();
