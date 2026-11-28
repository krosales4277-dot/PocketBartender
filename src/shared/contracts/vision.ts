// POST /api/vision: photo → ingredients (mode "bar") or a dish (mode "food"). Signed-in only (D8 #4),
// rate-limit rule 1, daily Claude budget. The photo is processed in memory, never stored or logged.
import { z } from "zod";
import { Version } from "./common";

/** Base64 of a JPEG resized on the phone to ≤ 1568 px (~200–400 KB). 4 M chars ≈ 3 MB: under the 6 MB limit. */
export const MAX_IMAGE_BASE64_CHARS = 4_000_000;

export const VisionRequest = z.object({
  mode: z.enum(["bar", "food"]),
  image: z.object({
    mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    data: z.string().min(100).max(MAX_IMAGE_BASE64_CHARS).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  }).strict(),
}).strict();
export type VisionRequest = z.infer<typeof VisionRequest>;

export const VisionItem = z.object({
  /** TheCocktailDB ingredient name (lower-case), mapped server-side; the user can edit it. */
  name: z.string().min(1).max(60),
  /** What the photo showed, e.g. a brand ("Tanqueray"), for the chip's secondary text. */
  seen: z.string().max(80).nullable(),
  confidence: z.number().min(0).max(1),
});

export const Dish = z.object({
  name: z.string().min(1).max(80),
  /** Plain flavour words for pairing ("citrus", "spicy", "rich"); pairing rules are Lou's. */
  flavours: z.array(z.string().min(1).max(30)).max(8),
});

/** "bar": items filled, dish null. "food": dish set (or null if no dish seen), items may be empty. */
export const VisionResponse = z.object({
  version: Version,
  mode: z.enum(["bar", "food"]),
  items: z.array(VisionItem).max(40),
  dish: Dish.nullable(),
});
export type VisionResponse = z.infer<typeof VisionResponse>;
