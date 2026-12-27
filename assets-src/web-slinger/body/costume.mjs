// Texture du costume : à gauche l'image de référence elle-même (de face), à
// droite le dos, absent de l'image et dessiné dans le même style.
import sharp from "sharp";
import { SIZE } from "./camera.mjs";
import { headWidth } from "./gear.mjs";

export const HALF = 280; // demi-largeur couverte, en pixels de l'image
const SCALE = 2;
const W = HALF * 2 * SCALE;
const H = SIZE * SCALE;

// Prolonge le costume au-delà de son contour, en aplat noir ou blanc : c'est
// ce que montrent les côtés du corps, que l'image ne voit pas.
const FLAT = [31, 226];
function bleed(pixels, known) {
  let queue = [];
  known.forEach((k, i) => k && queue.push(i));
  let ring = 0;
  while (queue.length) {
    const next = [];
    for (const i of queue) {
      const x = i % W;
      for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
        if (j < 0 || j >= known.length || known[j]) continue;
        known[j] = 1;
        const flat = FLAT[pixels[i] > 128 ? 1 : 0];
        pixels[j] = pixels[i] + (flat - pixels[i]) * Math.min(1, ring / 5);
        next.push(j);
      }
    }
    queue = next;
    ring++;
  }
}

async function frontView(file, { outside }) {
  const grey = await sharp(file)
    .flatten({ background: "#fff" })
    .extract({ left: SIZE / 2 - HALF, top: 0, width: HALF * 2, height: SIZE })
    .greyscale()
    .resize(W, H, { kernel: "lanczos3" })
    .sharpen({ sigma: 1.4 })
    .toColourspace("b-w")
    .raw()
    .toBuffer();
  const pixels = Uint8Array.from(grey, (v) => (v < 90 ? Math.max(8, Math.min(100, 27 + (v - 30) * 1.7)) : v));
  // On écarte le bord (mêlé au fond blanc) et les oreilles, modélisées à part.
  // Hors du plastron et du masque, tout est noir : on ignore l'ombre au sol.
  const MARGIN = 4;
  const known = new Uint8Array(W * H);
  const clear = (x, y) => {
    for (const [a, b] of [[0, 0], [MARGIN, 0], [-MARGIN, 0], [0, MARGIN], [0, -MARGIN]]) {
      const [u, v] = [x + a, y + b];
      if (v < 0 || v >= SIZE || outside[v * SIZE + u]) return false;
    }
    return true;
  };
  for (let j = 0; j < H; j++) {
    const y = Math.floor(j / SCALE);
    for (let i = 0; i < W; i++) {
      const x = SIZE / 2 - HALF + Math.floor(i / SCALE);
      if (y < 68 && Math.abs(x - 511.5) > headWidth(y) - 3.5) continue;
      const pale = Math.abs(x - 511.5) < 114 && y < 476;
      if (!pale && pixels[j * W + i] > 110) continue;
      if (clear(x, y)) known[j * W + i] = 1;
    }
  }
  bleed(pixels, known);
  return pixels;
}

// Réseau de triangles fins, comme le tissu de l'image.
function weave(seed, [x0, y0, x1, y1], step) {
  let s = seed;
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const cols = Math.ceil((x1 - x0) / step);
  const rows = Math.ceil((y1 - y0) / step);
  const at = Array.from({ length: rows + 1 }, (_, r) => Array.from({ length: cols + 1 }, (_, c) => [x0 + (c + (random() - 0.5) * 0.8) * step, y0 + (r + (random() - 0.5) * 0.8) * step]));
  let d = "";
  const line = (a, b) => random() < 0.62 && (d += `M${a.map((v) => v.toFixed(1))}L${b.map((v) => v.toFixed(1))}`);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      line(at[r][c], at[r][c + 1]);
      line(at[r][c], at[r + 1][c]);
      line(at[r][c], at[r + 1][c + 1]);
    }
  }
  return `<path d="${d}" stroke="#48484c" stroke-width=".55" opacity=".8"/>`;
}

// Demi-dos (côté droit de l'image), répété en miroir.
const HALF_BACK = `
<path d="M0 0H70V70L58 118 44 140 40 158 52 172 0 190Z" fill="#e4e4e4"/>
<path d="M0 187L50 176 57 190 92 214 101 262 84 300 72 306 80 338 60 372 56 384 62 418 44 436 41 452 0 470Z" fill="#e6e6e6"/>
<g fill="none" stroke="#a9a9a9" stroke-width="1">
  <path d="M20 24C30 60 32 100 26 146M26 88L52 78M26 118L46 126M0 146L26 146 40 158M0 172L34 164 52 172"/>
  <path d="M50 176L40 204 62 232 60 270 84 300M0 316L38 300 60 270M38 300L46 344 60 372M46 344L0 356M46 344L34 392 56 384M34 392L0 400M34 392L30 430 41 452M30 430L0 438"/>
  <path d="M0 316V470" stroke="#bdbdbd"/>
</g>
<path d="M50 168L57 190 92 214 90 184Z" fill="#232325" stroke="#0a0a0b" stroke-width="1.6"/>
<path d="M93 184L138 200 172 236 176 274 164 290 144 268 126 246 104 244 101 220 88 204Z" fill="#242426" stroke="#0a0a0b" stroke-width="1.8"/>
<path d="M126 246L126 223 138 202M126 223L108 221 88 204M66 176L64 194M78 180L76 203" fill="none" stroke="#0a0a0b" stroke-width="1.5"/>
<path d="M92 205L106 219" stroke="#e8e8e8" stroke-width="3"/>
<g fill="none" stroke="#08080a" stroke-width="1.7">
  <path d="M0 470L41 452 62 448 96 440M62 448L74 486 94 520M0 470V545"/>
  <path d="M14 494L54 484 60 522 36 536 16 524ZM14 502L57 492"/>
  <path d="M94 520L104 506 124 504M94 520L100 632 126 632M94 576L124 548M97 594L124 584M52 632L97 594M44 618L92 578"/>
  <path d="M60 690C80 704 100 702 120 690M62 700C82 714 102 712 122 700M66 740L90 760 122 744M90 760L104 846"/>
  <path d="M190 366C200 372 212 372 222 364M204 380L222 440 226 484M194 474L236 466M198 492L240 484"/>
</g>
<g fill="none" stroke="#3d3d41" stroke-width=".9">
  <path d="M15.5 503L56 493M95 577L124 550M205 382L223 441M91 762L105 846M67 742L90 762"/>
</g>
<path d="M78 852H146V1010H70Z" fill="#1a1a1c"/>
<path d="M82 872H142V886H82ZM104 890V962M120 890V962M86 962L104 940 120 940 140 962" fill="none" stroke="#050506" stroke-width="1.7"/>
<path d="M76 968H176" stroke="#050506" stroke-width="2"/>`;

function backView() {
  const body = `<rect width="280" height="${SIZE}" fill="#1f1f21"/>${weave(11, [100, 290, 240, 480], 15)}${weave(23, [16, 470, 126, 850], 16)}${weave(5, [40, 300, 104, 470], 14)}${HALF_BACK}`;
  // Yin yang : cercle cerné de noir, entre les omoplates.
  const R = 35;
  const yinYang = `<g transform="translate(${HALF} 250)">
<circle r="${R + 5}" fill="#1c1c1e"/><circle r="${R + 1}" fill="#eeeeee"/>
<path d="M0 ${-R}A${R} ${R} 0 0 1 0 ${R}A${R / 2} ${R / 2} 0 0 1 0 0A${R / 2} ${R / 2} 0 0 0 0 ${-R}Z" fill="#1c1c1e"/>
<circle cy="${-R / 2}" r="${R * 0.15}" fill="#1c1c1e"/><circle cy="${R / 2}" r="${R * 0.15}" fill="#eeeeee"/></g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${HALF * 2} ${SIZE}">
<defs><g id="h">${body}</g></defs>
<use href="#h" transform="translate(${HALF} 0)"/><use href="#h" transform="translate(${HALF} 0) scale(-1 1)"/>${yinYang}</svg>`;
  return sharp(Buffer.from(svg)).flatten({ background: "#1f1f21" }).greyscale().toColourspace("b-w").raw().toBuffer();
}

export async function costume(file, image, out) {
  const [front, back] = await Promise.all([frontView(file, image), backView()]);
  const atlas = Buffer.alloc(W * 2 * H);
  for (let y = 0; y < H; y++) {
    atlas.set(front.subarray(y * W, (y + 1) * W), y * W * 2);
    atlas.set(back.subarray(y * W, (y + 1) * W), y * W * 2 + W);
  }
  const image2 = sharp(atlas, { raw: { width: W * 2, height: H, channels: 1 } });
  return image2.webp({ quality: 84, effort: 6 }).toFile(out);
}
