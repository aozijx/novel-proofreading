// 封面：书目录里找图，给索引提供占位字，构建时用 Sharp 转成 WebP 副本
import { COVER_MAX_HEIGHT, COVER_NAMES } from "../common/constants/index.ts";
import { errorMessage } from "../common/error.ts";
import { isFile } from "../io/fs.ts";
import { resolveInside } from "../common/paths.ts";
import type { BookConfig } from "../../../contracts/index.ts";

// 封面占位用的首字：从书名自动取，书名带书名号或空格也照取第一个字
export function coverTextOf(title: string): string {
  for (const char of title) {
    const codePoint = char.codePointAt(0) as number;
    if ((codePoint >= 0x4e00 && codePoint <= 0x9fff) || /[\p{L}\p{N}]/u.test(char)) return char;
  }
  return "书";
}

// 书目录里有图就用：book.json 写了 cover 以它为准，没写就按常见文件名自动认
export function findCover(book: BookConfig, bookDir: string): string | null {
  const declared = book.cover;
  if (declared) {
    const path = resolveInside(bookDir, declared);
    if (isFile(path)) return path;
  }
  for (const name of COVER_NAMES) {
    const candidate = resolveInside(bookDir, name);
    if (isFile(candidate)) return candidate;
  }
  return null;
}

// round 对 .5 取偶
function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff > 0.5) return floor + 1;
  if (diff < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

// 把封面转成 data 目录里的 webp 副本，顺手缩到显示尺寸（高不超过 168px）。
// 原图留在书目录里不动：源素材可能有别的用途，这里只管浏览器要下载的那一份。
export async function encodeCoverWebp(source: string): Promise<Buffer> {
  try {
    // Sharp 带着原生库，加载要两三百毫秒；只有真要转码封面时才加载
    const { default: sharp } = await import("sharp");
    const image = sharp(source);
    const meta = await image.metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    if (height > COVER_MAX_HEIGHT) {
      const scaledWidth = Math.max(1, roundHalfEven((width * COVER_MAX_HEIGHT) / height));
      image.resize(scaledWidth, COVER_MAX_HEIGHT, { fit: "fill", kernel: "lanczos3" });
    }
    return await image
      .removeAlpha()
      .toColourspace("srgb")
      .webp({ quality: 82, effort: 6 })
      .toBuffer();
  } catch (error) {
    const detail = errorMessage(error);
    throw new Error(`封面转码失败：${source}：${detail}`);
  }
}
