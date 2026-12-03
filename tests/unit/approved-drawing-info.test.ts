import { describe, expect, it } from "vitest";
import {
  CHANGED_AFTER_APPROVAL_NOTE,
  CHANGED_BEFORE_APPROVAL_NOTE,
  approvedDrawingDownloadUrl,
  approvedDrawingInfo,
} from "@/lib/approve-drawing/current";

const approvedAt = new Date(2026, 10, 30, 15, 42);
const minutes = (count: number) => new Date(approvedAt.getTime() + count * 60_000);

function file(sheetMadeAt: Date | null = null) {
  return { id: "file1", createdAt: approvedAt, sheetMadeAt };
}

describe("approvedDrawingInfo", () => {
  it("is null without a signed copy on file", () => {
    expect(approvedDrawingInfo({})).toBeNull();
    expect(approvedDrawingInfo({ calc: { updatedAt: approvedAt }, approvedDrawings: [] })).toBeNull();
  });

  it("gives the copy and the day it was approved", () => {
    expect(
      approvedDrawingInfo({
        calc: { updatedAt: minutes(-600) },
        approvedDrawings: [file(minutes(-300))],
      }),
    ).toEqual({
      fileId: "file1",
      approvedOn: "11-30-2026",
      changedNote: null,
      changedAtApproval: false,
    });
    expect(
      approvedDrawingInfo({
        approvedDrawings: [{ ...file(minutes(-300)), changedAtApproval: true }],
      })?.changedAtApproval,
    ).toBe(true);
    expect(approvedDrawingDownloadUrl("file1")).toBe("/api/approved-drawings/file1/download");
  });

  it("has no note for a structure with no sheet in the app", () => {
    expect(approvedDrawingInfo({ calc: null, approvedDrawings: [file()] })?.changedNote).toBeNull();
  });

  it("notes a sheet saved after approval", () => {
    expect(
      approvedDrawingInfo({
        calc: { updatedAt: minutes(1) },
        approvedDrawings: [file(minutes(-300))],
      })?.changedNote,
    ).toBe(CHANGED_AFTER_APPROVAL_NOTE);
  });

  it("notes a sheet saved between the print and the approval", () => {
    expect(
      approvedDrawingInfo({
        calc: { updatedAt: minutes(-100) },
        approvedDrawings: [file(minutes(-300))],
      })?.changedNote,
    ).toBe(CHANGED_BEFORE_APPROVAL_NOTE);
  });

  it("allows the minute the code's time is rounded to", () => {
    // Saved at :30, printed at :45: the code says :00.
    const made = new Date(2026, 10, 20, 10, 0, 0);
    const saved = new Date(2026, 10, 20, 10, 0, 30);
    expect(
      approvedDrawingInfo({
        calc: { updatedAt: saved },
        approvedDrawings: [file(made)],
      })?.changedNote,
    ).toBeNull();
  });

  it("has no note for a page picked by hand unless the sheet was saved after approval", () => {
    expect(
      approvedDrawingInfo({
        calc: { updatedAt: minutes(-100) },
        approvedDrawings: [file(null)],
      })?.changedNote,
    ).toBeNull();
  });
});
