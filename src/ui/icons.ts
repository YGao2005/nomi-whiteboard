const files = import.meta.glob<string>("./icons/**/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
});

export const ICON_FILES = {
  settings: "line/settings",
  account: "line/circle-user",
  billing: "line/credit-card",
  link: "line/link",
  lock: "line/lock",
  search: "line/search",
  externalLink: "line/external-link",
  check: "line/check",
  checkCircle: "line/circle-check",
  checkCircleFilled: "fill/circle-check",
  close: "line/close",
  closeCircle: "line/circle-close",
  add: "line/plus",
  edit: "line/pencil",
  copy: "line/copy",
  undo: "line/undo",
  retry: "line/redo",
  restart: "line/rotate-left",
  more: "line/more-horizontal",
  attach: "line/paperclip",
  chevronDown: "line/chevron-down",
  chevronRight: "line/chevron-right",
  chevronLeft: "line/chevron-left",
  back: "line/arrow-left",
  arrowUpRight: "line/arrow-up-right",
  send: "line/arrow-up-small",
  returnKey: "line/arrow-turn-down-left",
  warning: "line/triangle-warning",
  alert: "line/circle-warning",
  alertFilled: "fill/circle-warning",
  info: "line/circle-info",
  help: "line/circle-help",
  helpFilled: "fill/circle-help",
  shieldCheck: "line/shield-check",
  calendar: "line/calendar",
  clock: "line/clock",
  history: "line/history",
  hourglass: "line/hourglass",
  bell: "fill/bell",
  document: "line/file",
  documentText: "line/file-text",
  filePdf: "line/file-pdf",
  note: "line/note",
  folder: "line/folder",
  folderOpen: "line/folder-open",
  image: "line/image",
  mail: "line/mail",
  globe: "line/globe",
  chat: "line/chat",
  statement: "line/chat-text",
  space: "line/layers",
  tasks: "line/list-checklist",
  list: "line/list-unordered",
  numberedList: "line/list-ordered",
  grid: "line/grid",
  text: "line/text-align-left",
  chart: "line/chart-line",
  typingFailed: "line/note-close-corner",
  connector: "line/plug-connected",
  microphone: "line/microphone",
  microphoneOn: "fill/microphone",
  microphoneOff: "line/microphone-off",
  waveform: "line/waveform",
  replaySentence: "line/replay-text",
  follow: "line/crosshair",
  captions: "line/closed-captions",
  hint: "line/bulb",
  fit: "line/expand",
  zoomIn: "line/search-plus",
  zoomOut: "line/search-minus",
  panelRight: "line/panel-right",
  pointer: "line/navigation",
  readAloud: "line/volume-high",
  volumeMuted: "line/volume-close",
  volumeLow: "line/volume",
  volumeMedium: "line/volume-low",
  volumeHigh: "line/volume-high",
  play: "fill/play",
  pause: "fill/pause",
  stop: "fill/stop",
  pin: "line/pin",
  pinned: "fill/pin",
  unpin: "line/pin-off",
  dock: "line/panel-left",
  undock: "line/window",
  sidebar: "line/panel-left",
  window: "line/window",
  desktop: "line/monitor",
  capture: "line/scan",
  screenArea: "line/square-dashed",
  blank: "line/square-dashed",
  look: "line/eye",
  camera: "line/camera",
  circleSelect: "line/lasso",
  eraser: "line/eraser",
  keyboard: "line/keyboard",
  insert: "line/text-insert",
  stopCircle: "line/circle-stop",
  optionKey: "line/option",
  thumbsUp: "line/thumbs-up",
  thumbsDown: "line/thumbs-down",
  wave: "line/hand-wave",
  bookmark: "line/bookmark",
  bookmarked: "fill/bookmark",
  table: "line/table",
  editLine: "line/pencil-line-alt",
  fileMinus: "line/file-minus",
  sun: "line/sun",
  trash: "line/trash",
  download: "line/download",
  upload: "line/upload",
  sort: "line/sort-ascending",
  filter: "line/filter",
  menu: "tabler/menu-2",
  lessonPause: "tabler/player-pause",
  lessonPlay: "tabler/player-play",
  faceOff: "tabler/video-off",
  lost: "tabler/lifebuoy",
  toolLock: "tabler/lock",
  toolUnlock: "tabler/lock-open",
  toolHand: "tabler/hand-stop",
  toolSelect: "tabler/pointer",
  toolRectangle: "tabler/square",
  toolDiamond: "tabler/square-rotated",
  toolEllipse: "tabler/circle",
  toolArrow: "tabler/arrow-narrow-right",
  toolLine: "tabler/minus",
  toolDraw: "tabler/pencil",
  toolText: "tabler/typography",
  toolImage: "tabler/photo",
  toolEraser: "tabler/eraser",
  toolNote: "tabler/note",
  toolFrame: "tabler/frame",
} as const;

export type IconName = keyof typeof ICON_FILES;

export const ICON_NAMES = Object.keys(ICON_FILES) as IconName[];

export type IconSize = "s" | "m" | "l" | "xl";
export type IconWeight = "xs" | "s" | "m";

const svgOf = (name: IconName): string => {
  const svg = files[`./icons/${ICON_FILES[name]}.svg`];
  if (svg === undefined) throw new Error(`no icon file for ${name}`);
  return svg;
};

export interface IconOptions {
  size?: IconSize;
  weight?: IconWeight;
}

export const iconByGlyph = (glyph: string): IconName => {
  const found = ICON_NAMES.find((name) => ICON_FILES[name] === `tabler/${glyph}`);
  if (found === undefined) throw new Error(`no icon for glyph ${glyph}`);
  return found;
};

export const icon = (name: IconName, { size = "m", weight = "xs" }: IconOptions = {}): HTMLSpanElement => {
  const element = document.createElement("span");
  element.className = "nomi-icon";
  element.dataset["icon"] = name;
  element.dataset["size"] = size;
  element.dataset["weight"] = weight;
  element.setAttribute("aria-hidden", "true");
  element.innerHTML = svgOf(name);
  return element;
};
