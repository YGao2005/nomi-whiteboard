export const canRenderWebgl = (): boolean => {
  try {
    const canvas = new OffscreenCanvas(1, 1);
    return canvas.getContext("webgl2") !== null || canvas.getContext("webgl") !== null;
  } catch {
    return false;
  }
};
