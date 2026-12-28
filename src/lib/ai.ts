import type Anthropic from "@anthropic-ai/sdk";
import { CLOTHING_SIZES, shoeFromEu, shoeFromUk, type Category, type LabelRead, type Occasion } from "./domain";
import { toBase64 } from "./images";

export const MODEL = "claude-haiku-5-5";
export const MAX_LIST = 5000;
export const MAX_EACH = 20;

/** A message that is safe and useful to show as it is. */
export class AiError extends Error {}

async function connect(apiKey: string) {
  if (!apiKey) throw new AiError("Add your Claude API key in Settings first.");
  if (!navigator.onLine) throw new AiError("You're offline.");
  const { default: SDK } = await import("@anthropic-ai/sdk");
  // The key is the user's own, typed in on their own phone, and only ever sent to Anthropic.
  return { SDK, client: new SDK({ apiKey, dangerouslyAllowBrowser: true, timeout: 60_000 }) };
}

function explain(e: unknown, SDK: typeof Anthropic): AiError {
  if (e instanceof AiError) return e;
  if (e instanceof SDK.AuthenticationError) return new AiError("Claude didn't accept your API key. Check it in Settings.");
  if (e instanceof SDK.PermissionDeniedError) return new AiError("Your API key isn't allowed to use Claude Haiku 5.5.");
  if (e instanceof SDK.RateLimitError) return new AiError("Claude is busy or you've hit a limit. Wait a minute, then try again.");
  if (e instanceof SDK.BadRequestError) return new AiError("Claude refused the request. Check that your account has credit.");
  if (e instanceof SDK.APIConnectionError) return new AiError("Couldn't reach Claude. Check your connection.");
  if (e instanceof SDK.APIError) return new AiError("Claude had a problem. Try again in a moment.");
  return new AiError("Claude's answer couldn't be read. Try again.");
}

const nullable = (s: object) => ({ anyOf: [s, { type: "null" }] });
const object = (properties: Record<string, object>) => ({
  type: "object", additionalProperties: false, required: Object.keys(properties), properties,
});
const sizeFields = {
  size_text: nullable({ type: "string", description: "The size exactly as printed or written, e.g. '3-4 yrs' or 'EU 25'" }),
  clothing_size: nullable({ type: "string", enum: CLOTHING_SIZES }),
  shoe_number: nullable({ type: "number" }),
  shoe_system: nullable({ type: "string", enum: ["UK", "EU"] }),
  shoe_range: nullable({ type: "string", enum: ["infant", "adult"] }),
};
const itemFields = (cats: Category[]) => ({
  category: { type: "string", enum: cats.map((c) => c.value) },
  description: { type: "string", description: "Short, e.g. 'Blue dinosaur T-shirt'. No size or brand." },
  brand: nullable({ type: "string" }),
  occasion: { type: "string", enum: ["casual", "school", "occasion"] },
  ...sizeFields,
});

const SIZE_RULES = `Sizes:
- Only report a size you can actually read. Never guess one from how the item looks. If there is no readable size, every size field is null.
- clothing_size: the matching option for a children's clothing size. "24-36 months" is "2-3". A single age such as "3 years" is the range that starts there, "3-4". A height in cm is null unless an age is printed too.
- Shoes: give shoe_number and shoe_system (UK or EU), and leave clothing_size null. Numbers of 18 or more are EU. Ignore US sizes when a UK or EU size is shown, and leave the shoe fields null if only a US size is shown.
- shoe_range: "infant" or "adult" only when the text makes it clear, otherwise null.`;

const NOTES: Record<string, string> = {
  tshirt: "short-sleeve tops and vests worn as tops",
  jumper: "jumpers, hoodies, cardigans, sweatshirts",
  trousers: "trousers, leggings, jeans, joggers",
  dress: "dresses and skirts",
  underwear: "pants, vests, tights, bodysuits",
  trainers: "sporty shoes",
  "shoes-casual": "boots, wellies and other everyday shoes",
  sandals: "sandals, crocs, flip-flops",
};
const system = (cats: Category[]) => `You help a parent in the UK catalogue their children's clothes.

Categories:
${cats.map((c) => `- ${c.value}: ${c.label}${NOTES[c.value] ? ` (${NOTES[c.value]})` : ""}`).join("\n")}

Occasion: "occasion" for party or smart wear, "school" for nursery or school wear, otherwise "casual".
Brand: only if it is written or clearly visible, otherwise null.

${SIZE_RULES}`;

async function ask(apiKey: string, sys: string, content: Anthropic.ContentBlockParam[], schema: object, max_tokens: number) {
  const { SDK, client } = await connect(apiKey);
  try {
    const res = await client.messages.create({
      model: MODEL,
      max_tokens,
      system: sys,
      output_config: { effort: "low", format: { type: "json_schema", schema: schema as Record<string, unknown> } },
      messages: [{ role: "user", content }],
    });
    if (res.stop_reason === "refusal") throw new AiError("Claude wouldn't read this one. Fill it in by hand.");
    if (res.stop_reason === "max_tokens") throw new AiError("That was too much at once. Try a shorter list.");
    if (res.stop_reason !== "end_turn") throw new AiError("Claude didn't finish. Try again.");
    return JSON.parse(res.content.map((b) => (b.type === "text" ? b.text : "")).join("")) as Record<string, unknown>;
  } catch (e) {
    throw explain(e, SDK);
  }
}

async function image(blob: Blob): Promise<Anthropic.ImageBlockParam> {
  return { type: "image", source: { type: "base64", media_type: "image/jpeg", data: await toBase64(blob) } };
}

const str = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Turns what Claude read into one of our sizes. The conversion is done here, not by Claude. */
export function readSizes(r: Record<string, unknown>, kidShoe: string): LabelRead {
  const n = typeof r.shoe_number === "number" ? r.shoe_number : null;
  const range = r.shoe_range === "infant" || r.shoe_range === "adult" ? r.shoe_range : null;
  return {
    text: str(r.size_text, 60),
    clothing: CLOTHING_SIZES.includes(r.clothing_size as string) ? (r.clothing_size as string) : null,
    shoe: n === null ? null : r.shoe_system === "EU" || n >= 18 ? shoeFromEu(n) : shoeFromUk(n, range, kidShoe),
  };
}

export type Guess = { type: string; description: string; brand: string; occasion: Occasion; label: LabelRead | null; quantity: number };

export function readGuess(r: Record<string, unknown>, cats: Category[], kidShoe: string): Guess {
  const label = readSizes(r, kidShoe);
  const q = typeof r.quantity === "number" ? Math.round(r.quantity) : 1;
  return {
    type: cats.some((c) => c.value === r.category) ? (r.category as string) : (cats.find((c) => c.value === "other") ?? cats[0])?.value ?? "other",
    description: str(r.description),
    brand: str(r.brand, 60),
    occasion: r.occasion === "school" || r.occasion === "occasion" ? r.occasion : "casual",
    label: label.clothing || label.shoe ? label : null,
    quantity: Math.min(MAX_EACH, Math.max(1, q)),
  };
}

export async function readPhoto(apiKey: string, photo: Blob, cats: Category[], kidShoe: string) {
  const r = await ask(
    apiKey, system(cats),
    [await image(photo), { type: "text", text: "Describe the one main clothing item in this photo. A pair of shoes or socks is one item." }],
    object(itemFields(cats)), 4000,
  );
  return readGuess(r, cats, kidShoe);
}

export async function readLabel(apiKey: string, photo: Blob, kidShoe: string) {
  const r = await ask(
    apiKey, `You read the size and brand from photos of clothing and shoe labels.\n\n${SIZE_RULES}`,
    [await image(photo), { type: "text", text: "Read the size and the brand on this label. Use null for anything you can't read." }],
    object({ ...sizeFields, brand: nullable({ type: "string" }) }), 4000,
  );
  return { label: readSizes(r, kidShoe), brand: str(r.brand, 60) };
}

export async function readList(apiKey: string, text: string, cats: Category[], kidShoe: string): Promise<Guess[]> {
  const schema = object({ items: { type: "array", items: object({ ...itemFields(cats), quantity: { type: "integer" } }) } });
  const r = await ask(
    apiKey, system(cats),
    [{ type: "text", text: `Turn this list into clothing items. quantity is how many of that item there are, normally 1.\n\n<list>\n${text}\n</list>` }],
    schema, 16000,
  );
  return (Array.isArray(r.items) ? r.items : []).map((i) => readGuess(i as Record<string, unknown>, cats, kidShoe));
}

/** Checks the key and access to the model. Doesn't use any credit. */
export async function testKey(apiKey: string) {
  const { SDK, client } = await connect(apiKey);
  try {
    await client.models.retrieve(MODEL);
  } catch (e) {
    throw explain(e, SDK);
  }
}
