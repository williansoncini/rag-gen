export type SseEvent = {
  event: string;
  data: unknown;
};

function parseEventBlock(block: string): SseEvent | null {
  if (!block.trim()) {
    return null;
  }

  let event = "message";
  let data = "";

  for (const line of block.split(/\n/)) {
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    }
    if (line.startsWith("data:")) {
      data += line.slice(5).trim();
    }
  }

  if (!data) {
    return null;
  }

  return {
    event,
    data: JSON.parse(data),
  };
}

export async function streamSse(
  url: string,
  init: RequestInit,
  onEvent: (event: SseEvent) => void,
) {
  const response = await fetch(url, init);

  if (!response.ok) {
    throw new Error(await response.text());
  }

  if (!response.body) {
    throw new Error("Streaming body is not available in this browser");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    // SSE frames may arrive fragmented, so the parser keeps an internal buffer
    // until it finds the blank line that terminates each event block.
    buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, "\n");

    let separatorIndex = buffer.indexOf("\n\n");
    while (separatorIndex !== -1) {
      const chunk = buffer.slice(0, separatorIndex).trim();
      buffer = buffer.slice(separatorIndex + 2);
      const event = parseEventBlock(chunk);
      if (event) {
        onEvent(event);
      }
      separatorIndex = buffer.indexOf("\n\n");
    }

    if (done) {
      break;
    }
  }

  const tailEvent = parseEventBlock(buffer.trim());
  if (tailEvent) {
    onEvent(tailEvent);
  }
}
