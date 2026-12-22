import { describe, expect, it } from "vitest";
import {
  FILE_DRAG_STAMP_PARAM,
  nextFileDragStamp,
  stampedFileDragUrl,
} from "@/lib/file-drag-url";

const ORIGIN = "http://lip-titan:3000";

describe("stampedFileDragUrl", () => {
  it("adds the stamp and keeps what the address already asks for", () => {
    const url = new URL(
      stampedFileDragUrl("/api/drill-sheets/abc/preview?download=1", ORIGIN, "s1"),
    );
    expect(url.origin).toBe(ORIGIN);
    expect(url.pathname).toBe("/api/drill-sheets/abc/preview");
    expect(url.searchParams.get("download")).toBe("1");
    expect(url.searchParams.get(FILE_DRAG_STAMP_PARAM)).toBe("s1");
  });

  it("works on an address with no query", () => {
    expect(stampedFileDragUrl("/api/files/7", ORIGIN, "s1")).toBe(
      `${ORIGIN}/api/files/7?${FILE_DRAG_STAMP_PARAM}=s1`,
    );
  });

  it("keeps a list of ids readable by the server", () => {
    const url = new URL(
      stampedFileDragUrl(
        "/api/jobs/j1/drill-sheets?structureIds=a,b&download=1",
        ORIGIN,
        "s1",
      ),
    );
    expect(url.searchParams.get("structureIds")).toBe("a,b");
  });

  it("gives a hover and the drag after it one address", () => {
    const href = "/api/quotes/q1/preview?download=1";
    expect(stampedFileDragUrl(href, ORIGIN, "s1")).toBe(
      stampedFileDragUrl(href, ORIGIN, "s1"),
    );
  });

  it("gives the next hover another address, so the shell pulls the file again", () => {
    const href = "/api/drill-sheets/abc/preview?download=1";
    const first = stampedFileDragUrl(href, ORIGIN, nextFileDragStamp());
    const second = stampedFileDragUrl(href, ORIGIN, nextFileDragStamp());
    expect(second).not.toBe(first);
  });
});

describe("nextFileDragStamp", () => {
  it("never repeats, even inside one millisecond", () => {
    const stamps = new Set(
      Array.from({ length: 50 }, () => nextFileDragStamp(1_000)),
    );
    expect(stamps.size).toBe(50);
  });
});
