const LONG_SIDE = 1024;
const MOST_CHARS = 260_000;
const QUALITIES = [0.85, 0.7, 0.55, 0.4];

export const shrink = async (picture: string): Promise<string> => {
  const image = new Image();
  image.src = picture;
  await image.decode();
  const scale = Math.min(1, LONG_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2d canvas to shrink the board picture");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  let url = "";
  for (const quality of QUALITIES) {
    url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= MOST_CHARS) break;
  }
  return url;
};
