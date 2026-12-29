/** Turns a photo clockwise. */
export async function rotate(photo: Blob, degrees: 90 | 180 | 270): Promise<Blob> {
  const bmp = await createImageBitmap(photo);
  try {
    const canvas = document.createElement("canvas");
    const side = degrees !== 180;
    canvas.width = side ? bmp.height : bmp.width;
    canvas.height = side ? bmp.width : bmp.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This phone couldn't turn the photo.");
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((degrees * Math.PI) / 180);
    ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    return await new Promise((ok, no) =>
      canvas.toBlob((b) => (b ? ok(b) : no(new Error("This phone couldn't turn the photo."))), "image/jpeg", 0.92),
    );
  } finally {
    bmp.close();
  }
}

/** Shrinks a photo so its longest side is at most `max`, as a JPEG the right way up. */
export async function shrink(file: Blob, max: number, quality = 0.82): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * k));
    canvas.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This phone couldn't process the photo.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise((ok, no) =>
      canvas.toBlob((b) => (b ? ok(b) : no(new Error("This phone couldn't process the photo."))), "image/jpeg", quality),
    );
  } finally {
    bmp.close();
  }
}

export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
