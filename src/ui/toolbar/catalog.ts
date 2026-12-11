import { iconByGlyph, type IconName } from "../icons";
import file from "./board-tools.json";
import { HOSTED_TOOLS } from "./hosted";

export interface BoardTool {
  id: string;
  name: string;
  key: string | null;
  number: string | null;
  glyph: string;
  tooltip: string;
  icon: IconName;
}

const catalogued = (id: string) => {
  const tool = file.tools.find((candidate) => candidate.id === id);
  if (tool === undefined) throw new Error(`board-tools.json has no tool ${id}`);
  return tool;
};

export const BOARD_TOOLS: readonly BoardTool[] = HOSTED_TOOLS.map((id) => {
  const tool = catalogued(id);
  return { ...tool, icon: iconByGlyph(tool.glyph) };
});

export const DIVIDER_AFTER = "selection";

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
