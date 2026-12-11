Board.caps = (() => {
  const LIMIT = {
    things: 64, views: 8, labels: 32, parts: 64, region: 32, errors: 20, credits: 20, near: 5,
    name: 80, text: 160, asset: 120, message: 500, detail: 300, bytes: 262144,
  };
  const SLIDE = { parts: 32, things: 240, meshes: 370, canvases: 10 };
  const cut = new Set();

  class Capped extends Error {}
  const refusal = (key) => `the slide holds at most ${SLIDE[key]} ${key}`;
  const spend = (key) => {
    Board.late.check();
    if (++Board.run.made[key] > SLIDE[key]) throw new Capped(`${refusal(key)}: this part stopped at the cap`);
  };

  const begin = () => cut.clear();
  const list = (items, key, limit = LIMIT[key]) => {
    if (items.length <= limit) return items;
    cut.add(key);
    return items.slice(0, limit);
  };
  const text = (value, key) => {
    const s = String(value);
    if (s.length <= LIMIT[key]) return s;
    cut.add(key);
    return `${s.slice(0, LIMIT[key] - 1)}…`;
  };
  const size = (value) => JSON.stringify(value).length;

  const finish = (report) => {
    const rest = size({ ...report, things: [] });
    let room = LIMIT.bytes - rest, used = 0;
    const keep = report.things.findIndex((t) => (used += size(t) + 1) > room);
    if (keep >= 0) {
      cut.add("bytes");
      report.things = report.things.slice(0, keep);
    }
    if (cut.size) report.capped = [...cut].sort();
    return report;
  };

  return { LIMIT, SLIDE, Capped, refusal, spend, begin, list, text, finish };
})();
