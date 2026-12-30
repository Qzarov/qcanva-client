// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from "vitest";
import { MAX_IMAGE_UPLOAD_BYTES, textDocuments, uploadImage } from "./client";

describe("uploadImage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("POSTs multipart to /canvas/files with auth and returns url", async () => {
    localStorage.setItem("token", "tok");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true, status: 201, json: async () => ({ key: "images/a.png", url: "https://x/api/canvas/files/images/a.png" }),
    } as any);
    const file = new File([new Uint8Array([1, 2, 3])], "a.png", { type: "image/png" });
    const res = await uploadImage(file);
    expect(res.url).toContain("/api/canvas/files/");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("http://localhost:3001/api/canvas/files");
    expect((init as any).method).toBe("POST");
    expect((init as any).headers.Authorization).toBe("Bearer tok");
    expect((init as any).body).toBeInstanceOf(FormData);
  });

  it("rejects an unsupported format before upload", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const file = new File(["x"], "a.pdf", { type: "application/pdf" });
    await expect(uploadImage(file)).rejects.toMatchObject({
      status: 415,
      message: "Неподдерживаемый формат файла. Можно загрузить PNG, JPG, WEBP или GIF.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a file larger than 50 MB before upload", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const file = { name: "large.png", type: "image/png", size: MAX_IMAGE_UPLOAD_BYTES + 1 } as File;
    await expect(uploadImage(file)).rejects.toMatchObject({
      status: 413,
      message: "Файл слишком большой. Максимальный размер — 50 МБ.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("textDocuments.uploadAttachment and guest refreshImageToken", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("POSTs multipart to /text-documents/:id/attachments, renames generic clipboard image.png, and forwards ?st= share token", async () => {
    localStorage.setItem("token", "tok-user");
    window.history.replaceState({}, "", "/docs/doc-1?st=share-tok-7");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        src: "attachments/image-20261230-010203.png",
        fileName: "image-20261230-010203.png",
        storage: "qdisk",
        sizeBytes: 3,
        mime: "image/png",
      }),
    } as any);

    const file = new File([new Uint8Array([1, 2, 3])], "image.png", { type: "image/png" });
    const res = await textDocuments.uploadAttachment("doc-1", file);
    expect(res.src).toBe("attachments/image-20261230-010203.png");
    expect(res.storage).toBe("qdisk");

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("http://localhost:3001/api/text-documents/doc-1/attachments");
    expect((init as any).method).toBe("POST");
    expect((init as any).headers.Authorization).toBe("Bearer tok-user");
    expect((init as any).headers["X-Share-Token"]).toBe("share-tok-7");
    expect((init as any).credentials).toBe("include");
    const form = (init as any).body as FormData;
    const sent = form.get("file") as File;
    expect(sent.name).toMatch(/^image-\d{8}-\d{6}\.png$/);
  });

  it("preserves backend error codes (e.g. yandex_disconnected) on ApiError.body", async () => {
    localStorage.setItem("token", "tok-user");
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ code: "yandex_disconnected", message: "Yandex disconnected" }),
    } as any);
    const file = new File([new Uint8Array([1, 2, 3])], "diagram.png", { type: "image/png" });
    await expect(textDocuments.uploadAttachment("doc-1", file)).rejects.toMatchObject({
      status: 409,
      body: { code: "yandex_disconnected" },
    });
  });

  it("sends X-Share-Token and does not redirect guests on 401 when refreshing image token", async () => {
    window.history.replaceState({}, "", "/docs/doc-1?st=guest-share-9");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ message: "Unauthorized" }),
    } as any);

    await expect(textDocuments.refreshImageToken("doc-1")).rejects.toMatchObject({ status: 401 });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("http://localhost:3001/api/text-documents/doc-1/image-token");
    expect((init as any).headers["X-Share-Token"]).toBe("guest-share-9");
    expect((init as any).credentials).toBe("include");
  });
});
