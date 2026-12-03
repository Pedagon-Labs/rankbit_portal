import { resolve, join, extname } from "node:path";
import { stat } from "node:fs/promises";
import { indexConvertedImages } from "../server/rankbit-data.mjs";

export const imageReference =
  /<img\b[^>]*\bsrc\s*=\s*["']\/?assets\/images\/([a-f0-9]{32}\.(?:png|webp|jpe?g|gif))["']/gi;
const allowedImage = /^[a-f0-9]{32}\.(?:png|webp|jpe?g|gif)$/i;
export async function localAssets(dataRoot) {
  const root = resolve(dataRoot);
  const converted = await indexConvertedImages(root);
  return {
    async find(name) {
      if (!allowedImage.test(name)) return;
      const path =
        converted.get(name.slice(0, 32).toLowerCase()) ??
        join(root, "assets", "images", name);
      const file = await stat(path).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (!file?.isFile()) return;
      const format = extname(path).slice(1).toLowerCase();
      return { path, type: "image/" + (format === "jpg" ? "jpeg" : format) };
    },
  };
}
