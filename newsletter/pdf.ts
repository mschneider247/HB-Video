// ----------------------------------------------------------------
// A PDF of JPEGs, one per page: the issue's images as a LinkedIn "document"
// (the swipeable carousel post). No library needed: each page draws one
// image XObject stored as-is (DCTDecode), so the JPEG bytes go in untouched.
// ----------------------------------------------------------------
import * as fs from "fs";

/** Width × height of a baseline or progressive JPEG (from its SOF marker). */
function jpegSize(buf: Buffer): { w: number; h: number; comps: number } {
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    // SOF0..SOF15, minus DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), comps: buf[i + 9] };
    }
    i += 2 + len;
  }
  throw new Error("Not a JPEG (no SOF marker).");
}

/** Writes the JPEGs to `file`, one per page, each page the image's size at 72 dpi. */
export function writeJpegPdf(file: string, jpegs: Buffer[], title = ""): void {
  const parts: Buffer[] = [];
  const offsets: number[] = [];
  let size = 0;
  const put = (b: Buffer | string) => {
    const buf = typeof b === "string" ? Buffer.from(b, "latin1") : b;
    parts.push(buf);
    size += buf.length;
  };
  const obj = (n: number, body: () => void) => {
    offsets[n] = size;
    put(`${n} 0 obj\n`);
    body();
    put("\nendobj\n");
  };

  put("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
  // 1 catalog, 2 pages, 3 info; then per page: page, contents, image.
  const pageIds = jpegs.map((_, i) => 4 + i * 3);
  obj(1, () => put("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => put(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${jpegs.length} >>`));
  const esc = (s: string) => s.replace(/[\\()]/g, m => `\\${m}`).replace(/[^\x20-\x7e]/g, "");
  obj(3, () => put(`<< /Title (${esc(title)}) /Producer (HB-Video) >>`));
  jpegs.forEach((jpg, i) => {
    const { w, h, comps } = jpegSize(jpg);
    const [page, contents, image] = [pageIds[i], pageIds[i] + 1, pageIds[i] + 2];
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    obj(page, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${contents} 0 R >>`));
    obj(contents, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    obj(image, () => {
      const space = comps === 1 ? "/DeviceGray" : comps === 4 ? "/DeviceCMYK" : "/DeviceRGB";
      put(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace ${space} /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
      put(jpg);
      put("\nendstream");
    });
  });

  const count = 4 + jpegs.length * 3;
  const xref = size;
  put(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) put(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  put(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  fs.writeFileSync(file, Buffer.concat(parts));
}
