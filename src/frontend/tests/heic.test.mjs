import test from "node:test";
import assert from "node:assert/strict";
import { isHeicFile, convertHeicToJpeg } from "../lib/images/heic.ts";

test("HEIC photos are detected by type or by name", () => {
  for (const file of [
    { name: "IMG_0001.HEIC", type: "image/heic" },
    { name: "photo.heif", type: "image/heif" },
    // Chrome on Windows sometimes gives HEIC files an empty type.
    { name: "IMG_0001.HEIC", type: "" },
    { name: "photo.heif", type: "" },
  ])
    assert.equal(
      isHeicFile(file),
      true,
      `${file.name} (${file.type || "no type"})`,
    );
});

test("other images are not treated as HEIC", () => {
  for (const file of [
    { name: "photo.jpg", type: "image/jpeg" },
    { name: "photo.png", type: "image/png" },
    { name: "photo.webp", type: "image/webp" },
    { name: "heic-notes.txt", type: "text/plain" },
    { type: "image/jpeg" },
  ])
    assert.equal(isHeicFile(file), false, `${file.name ?? "unnamed"}`);
});

test("conversion returns a JPEG with the same base name", async () => {
  const heic = new File(["heic bytes"], "IMG_0001.HEIC", {
    type: "image/heic",
  });
  let received;
  const fakeConvert = async (blob) => {
    received = blob;
    return new Blob(["jpeg bytes"], { type: "image/jpeg" });
  };

  const jpeg = await convertHeicToJpeg(heic, fakeConvert);

  assert.equal(received, heic, "the original photo is passed to the converter");
  assert.equal(jpeg.name, "IMG_0001.jpg");
  assert.equal(jpeg.type, "image/jpeg");
  assert.equal(await jpeg.text(), "jpeg bytes");
});

test("a photo that can't be decoded gives a clear error", async () => {
  const heic = new File(["broken"], "broken.heic", { type: "image/heic" });
  const failingConvert = async () => {
    throw new Error("decoder failed");
  };

  await assert.rejects(convertHeicToJpeg(heic, failingConvert), (error) => {
    assert.match(error.message, /couldn't be converted/);
    assert.equal(error.cause.message, "decoder failed");
    return true;
  });
});
