import { existsSync } from "node:fs";
import { join } from "node:path";

export const loadDotEnv = (root: string): void => {
  const file = join(root, ".env");
  if (existsSync(file)) process.loadEnvFile(file);
};
