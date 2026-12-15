import { CHAMELEON, SHAPESHIFTER, THEME_ANIMALS, THEME_CLASSES, type Theme } from "./insights-content";

export const SHARE_CARD_URL = "https://wantsandwonts.com/";

const WIDTH = 1080;
const HEIGHT = 1350;
const INK = "#1a1c2c";
const WHITE = "#f4f4f4";
const PIXEL_FONT = '"Press Start 2P", ui-monospace, monospace';
const BODY_FONT = '"VT323", ui-monospace, monospace';
const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

const colors: Record<Theme | "none", { accent: string; paper: string }> = {
  closeness: { accent: "#e98a9b", paper: "#f7dde2" },
  talk: { accent: "#73eff7", paper: "#dbeefd" },
  space: { accent: "#94b0c2", paper: "#e1e8ee" },
  roots: { accent: "#a7f070", paper: "#dcf3e2" },
  spotlight: { accent: "#ef7d57", paper: "#fff4d6" },
  hearth: { accent: "#ffcd75", paper: "#fce3d9" },
  care: { accent: "#b77fb7", paper: "#eedff0" },
  adventure: { accent: "#41a6f6", paper: "#dde4f8" },
  none: { accent: "#38b764", paper: "#eefbe4" },
};

const sparkle = (context: CanvasRenderingContext2D, x: number, y: number, step: number) => {
  context.fillRect(x - step, y - 3 * step, 2 * step, 6 * step);
  context.fillRect(x - 3 * step, y - step, 6 * step, 2 * step);
  context.fillRect(x - 2 * step, y - 2 * step, 4 * step, 4 * step);
};

/** Builds the exact preview and export from the public theme alone. */
export const createShareCard = async (theme: Theme | null): Promise<File> => {
  const creature = theme === null ? CHAMELEON : THEME_ANIMALS[theme];
  const characterClass = theme === null ? SHAPESHIFTER : THEME_CLASSES[theme];
  const { accent, paper } = colors[theme ?? "none"];

  await document.fonts?.ready;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable");

  context.fillStyle = INK;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = "#333c57";
  for (let x = 0; x < WIDTH; x += 36) context.fillRect(x, 0, 2, HEIGHT);
  for (let y = 0; y < HEIGHT; y += 36) context.fillRect(0, y, WIDTH, 2);

  context.fillStyle = "#11121f";
  context.fillRect(106, 106, 912, 1182);
  context.fillStyle = accent;
  context.fillRect(84, 84, 912, 1182);
  context.fillStyle = INK;
  context.fillRect(104, 104, 872, 1142);
  context.fillStyle = paper;
  context.fillRect(112, 112, 856, 1126);

  context.fillStyle = INK;
  context.font = `32px ${PIXEL_FONT}`;
  context.textBaseline = "middle";
  context.fillText("JUST FOR FUN", 146, 174);
  sparkle(context, 907, 171, 8);

  const art = { x: 146, y: 232, width: 788, height: 563 };
  context.fillRect(art.x, art.y, art.width, art.height);
  context.fillStyle = accent;
  context.fillRect(art.x + 8, art.y + 8, art.width - 16, art.height - 16);

  context.save();
  context.beginPath();
  context.rect(art.x + 8, art.y + 8, art.width - 16, art.height - 16);
  context.clip();
  context.fillStyle = "rgba(26, 28, 44, 0.10)";
  const tile = 24;
  for (let y = 0; y < art.height; y += tile) {
    const stagger = (y / tile) % 2 === 0 ? 0 : tile;
    for (let x = stagger; x < art.width; x += 2 * tile) {
      context.fillRect(art.x + x, art.y + y, tile, tile);
    }
  }

  // Step the corners of the light behind the animal to match the app's frame.
  context.fillStyle = paper;
  context.fillRect(354, 352, 372, 320);
  context.fillRect(378, 328, 324, 368);
  context.fillRect(402, 304, 276, 416);
  context.fillStyle = WHITE;
  sparkle(context, 266, 368, 10);
  sparkle(context, 810, 650, 12);
  sparkle(context, 305, 665, 6);
  sparkle(context, 813, 355, 7);

  context.fillStyle = INK;
  context.textAlign = "center";
  context.font = `306px ${EMOJI_FONT}`;
  context.fillText(creature.emoji, WIDTH / 2, 509, 420);
  context.restore();

  context.fillStyle = INK;
  context.textAlign = "center";
  context.font = `68px ${PIXEL_FONT}`;
  context.fillText(creature.name, WIDTH / 2, 885, 760);
  context.font = `68px ${BODY_FONT}`;
  context.fillText(characterClass.name, WIDTH / 2, 983, 760);

  context.fillStyle = INK;
  context.fillRect(146, 1081, 788, 112);
  context.fillStyle = WHITE;
  context.font = `54px ${BODY_FONT}`;
  context.fillText(new URL(SHARE_CARD_URL).hostname, WIDTH / 2, 1137, 752);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error("Could not create a PNG"));
    }, "image/png");
  });
  return new File([blob], "wants-and-wonts-card.png", { type: "image/png" });
};
