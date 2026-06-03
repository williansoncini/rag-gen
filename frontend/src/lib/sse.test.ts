import { afterEach, describe, expect, it, vi } from "vitest";

import { streamSse } from "@/lib/sse";

const encoder = new TextEncoder();

function buildStream(chunks: string[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
      controller.close();
    },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("streamSse", () => {
  it("parses fragmented event blocks and preserves order", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        buildStream([
          'event: meta\ndata: {"sessionId":"abc"',
          ',"retrievalMode":"semantic"}\n\n',
          'event: token\ndata: {"value":"Hel',
          'lo"}\n\n',
        ]),
        { status: 200 },
      ),
    );

    const events: Array<{ event: string; data: unknown }> = [];

    await streamSse("http://example.test/stream", { method: "POST" }, (event) => {
      events.push(event);
    });

    expect(fetchMock).toHaveBeenCalledWith("http://example.test/stream", { method: "POST" });
    expect(events).toEqual([
      {
        event: "meta",
        data: { sessionId: "abc", retrievalMode: "semantic" },
      },
      {
        event: "token",
        data: { value: "Hello" },
      },
    ]);
  });

  it("flushes a final event even when the stream ends without a blank separator", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(buildStream(['event: done\ndata: {"ok":true}']), { status: 200 }),
    );

    const events: Array<{ event: string; data: unknown }> = [];

    await streamSse("http://example.test/stream", {}, (event) => {
      events.push(event);
    });

    expect(events).toEqual([
      {
        event: "done",
        data: { ok: true },
      },
    ]);
  });

  it("throws the response body when the server rejects the stream", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("forbidden", { status: 403 }));

    await expect(streamSse("http://example.test/stream", {}, () => undefined)).rejects.toThrow(
      "forbidden",
    );
  });
});