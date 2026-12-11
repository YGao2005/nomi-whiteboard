import { iconByGlyph, type IconName } from "../icons";
import file from "./board-tools.json";

export interface BoardTool {
  id: string;
  name: string;
  key: string | null;
  number: string | null;
  glyph: string;
  glyphOn: string | null;
  tray: boolean;
  tooltip: string;
  icon: IconName;
  iconOn: IconName | null;
}

export const BOARD_TOOLS: readonly BoardTool[] = file.tools.map((tool) => ({
  ...tool,
  icon: iconByGlyph(tool.glyph),
  iconOn: tool.glyphOn === null ? null : iconByGlyph(tool.glyphOn),
}));

export const BAR_TOOLS = BOARD_TOOLS.filter((tool) => !tool.tray);

export const MORE_TOOLS = BOARD_TOOLS.filter((tool) => tool.tray);

export const DIVIDER_AFTER = "lock";

export const toolForKey = (key: string): BoardTool | undefined =>
  BOARD_TOOLS.find((tool) => tool.key?.toLowerCase() === key.toLowerCase() || tool.number === key);

export const SHAPE_TOOLS = ["rectangle", "diamond", "ellipse", "arrow", "line"] as const;

export interface PropertySections {
  brush: boolean;
  stroke: boolean;
  fill: boolean;
  width: boolean;
  style: boolean;
  remove: boolean;
}

const STROKED = new Set<string>([...SHAPE_TOOLS, "draw", "text", "sticky"]);

const FILLED = new Set<string>(["rectangle", "diamond", "ellipse", "sticky"]);

export const propertiesFor = (tool: string, selected: number, pen = true): PropertySections | null => {
  const drawn = STROKED.has(tool);
  if ((!drawn && selected === 0) || (tool === "draw" && !pen)) return null;
  const shape = (SHAPE_TOOLS as readonly string[]).includes(tool);
  const chosen = !drawn && selected > 0;
  return {
    brush: tool === "draw",
    stroke: true,
    fill: FILLED.has(tool) || chosen,
    width: shape || chosen,
    style: shape || chosen,
    remove: chosen,
  };
};

export const INK_NAMES = ["Default", "Red", "Yellow", "Blue"] as const;

export const INK_VARIABLES = [
  "--nomi-text-primary",
  "--nomi-error",
  "--nomi-warning",
  "--nomi-link",
] as const;
