import { describe, expect, it } from "vitest";
import {
  awaitingSheet,
  awaitingSheets,
  awaitingSheetsSentences,
  awaitingSheetsStatus,
  quotedDifferenceText,
  quotedListPrice,
  quotedPriceDifference,
  withoutQuotedPrices,
  type AwaitingSheet,
  type AwaitingSheetLine,
  type AwaitingSheetSource,
} from "@/lib/quotes/awaiting-sheets";
import { resolveCreateDrillSheetHref } from "@/lib/needs-drill-sheet";
import {
  IN_QUICK_BUILD_NOTE,
  SHEET_ON_JOB_NOTE,
} from "@/lib/quotes/saved-sheet-line";

const circularConfig = {
  templateId: "tpl",
  templateName: "48 MH",
  diameterFeet: 4,
  rimElevation: 6.5,
  lowInvertElevation: 0,
  bootCount: 2,
  detailLevel: "QUOTE",
  depthFeet: 6.5,
  wallPrice: 1200,
  bootsPrice: 190,
  totalPrice: 1390,
};

function line(patch: Partial<AwaitingSheetLine> = {}): AwaitingSheetLine {
  return {
    lineType: "CONFIGURABLE_STRUCTURE",
    statusNote: IN_QUICK_BUILD_NOTE,
    unitPrice: 1390,
    listPrice: null,
    structureConfigJson: circularConfig,
    quoteId: "q1",
    quoteNumber: "Q-26-131",
    ...patch,
  };
}

function source(patch: Partial<AwaitingSheetSource> = {}): AwaitingSheetSource {
  return {
    id: "js1",
    structureNumber: "MH-4",
    structureTemplateId: null,
    hasCalc: false,
    quoteLines: [line()],
    ...patch,
  };
}

function waiting(patch: Partial<AwaitingSheet> = {}): AwaitingSheet {
  return {
    jobStructureId: "js1",
    structureNumber: "MH-4",
    quoteId: "q1",
    quoteNumber: "Q-26-131",
    fromQuickBuild: true,
    quotedPrice: 1390,
    depthFeet: 6.5,
    ...patch,
  };
}

describe("awaitingSheet", () => {
  it("is a won quote's structure with no drill sheet yet", () => {
    expect(awaitingSheet(source())).toEqual(waiting());
  });

  it("is not a structure that already is a drill sheet", () => {
    expect(awaitingSheet(source({ structureTemplateId: "tpl" }))).toBeNull();
    expect(awaitingSheet(source({ hasCalc: true }))).toBeNull();
  });

  it("is not a structure typed on the job, a custom structure, or one with no number", () => {
    expect(awaitingSheet(source({ quoteLines: [] }))).toBeNull();
    expect(
      awaitingSheet(source({ quoteLines: [line({ lineType: "CUSTOM_STRUCTURE" })] })),
    ).toBeNull();
    expect(awaitingSheet(source({ structureNumber: "  " }))).toBeNull();
  });

  it("knows a line that did not come from the Quick Build grid", () => {
    const entry = awaitingSheet(
      source({ quoteLines: [line({ statusNote: SHEET_ON_JOB_NOTE })] }),
    );
    expect(entry?.fromQuickBuild).toBe(false);
    expect(awaitingSheet(source({ quoteLines: [line({ statusNote: null })] }))
      ?.fromQuickBuild).toBe(false);
  });

  it("lists every waiting structure and can drop the prices", () => {
    const list = awaitingSheets([
      source(),
      source({ id: "js2", structureNumber: "MH-5", structureTemplateId: "tpl" }),
      source({ id: "js3", structureNumber: "MH-6" }),
    ]);
    expect(list.map((entry) => entry.structureNumber)).toEqual(["MH-4", "MH-6"]);
    expect(withoutQuotedPrices(list).map((entry) => entry.quotedPrice)).toEqual([
      null,
      null,
    ]);
  });
});

describe("quotedListPrice", () => {
  it("is the line's price when it has no discount", () => {
    expect(quotedListPrice(line())).toBe(1390);
  });

  it("is the list price when the line has a discount", () => {
    expect(quotedListPrice(line({ unitPrice: 1251, listPrice: 1390 }))).toBe(1390);
  });

  it("adds the boots back when the quote lists them on their own lines", () => {
    expect(
      quotedListPrice(
        line({
          unitPrice: 1200,
          structureConfigJson: {
            ...circularConfig,
            bootsOnOwnLines: true,
            totalPrice: 1200,
          },
        }),
      ),
    ).toBe(1390);
  });

  it("is nothing for a line with no price", () => {
    expect(quotedListPrice(line({ unitPrice: null }))).toBeNull();
  });
});

describe("awaitingSheetsStatus", () => {
  const list = [
    waiting({ structureNumber: "MH-3" }),
    waiting({ structureNumber: "MH-4" }),
    waiting({ structureNumber: "MH-5" }),
    // An old workbook line: finished elsewhere unless it is in the grid.
    waiting({ structureNumber: "MH-9", fromQuickBuild: false }),
  ];

  it("sorts the waiting structures by where they stand in the grid", () => {
    const status = awaitingSheetsStatus(list, [
      { structureNumber: "mh-3", ready: true },
      { structureNumber: "MH-4", ready: false },
      { structureNumber: "MH-7", ready: true },
    ]);
    expect(status).toEqual({
      quoteNumbers: ["Q-26-131"],
      ready: ["MH-3"],
      needNumbers: ["MH-4"],
      notInGrid: ["MH-5"],
    });
    expect(awaitingSheetsSentences(status!)).toEqual([
      "Quote Q-26-131 was won. 3 of its structures have no drill sheet yet.",
      "MH-4 still needs its rim and inverts. Type the rim, inverts and angles in its column.",
      "MH-3 has the full rim and inverts. Create Drill Sheets makes its drill sheet for the won quote.",
      "MH-5 is on the won quote but no longer in this grid. Add a structure with that number to make its drill sheet.",
    ]);
  });

  it("says nothing when no waiting structure has to do with the grid", () => {
    expect(awaitingSheetsStatus([list[3]], [])).toBeNull();
    expect(awaitingSheetsStatus([], [{ structureNumber: "MH-1", ready: true }])).toBeNull();
  });

  it("counts a number typed twice in the grid as not ready", () => {
    const status = awaitingSheetsStatus(
      [waiting({ structureNumber: "MH-3" })],
      [
        { structureNumber: "MH-3", ready: true },
        { structureNumber: "MH-3", ready: true },
      ],
    );
    expect(status?.needNumbers).toEqual(["MH-3"]);
  });

  it("words several structures and quotes in the plural", () => {
    const status = awaitingSheetsStatus(
      [
        waiting({ structureNumber: "MH-3" }),
        waiting({ structureNumber: "MH-4", quoteNumber: "Q-26-140" }),
        waiting({ structureNumber: "MH-9", fromQuickBuild: false }),
      ],
      [
        { structureNumber: "MH-3", ready: false },
        { structureNumber: "MH-4", ready: false },
        { structureNumber: "MH-9", ready: true },
      ],
    );
    expect(awaitingSheetsSentences(status!)).toEqual([
      "Quotes Q-26-131 and Q-26-140 were won. 3 of their structures have no drill sheet yet.",
      "MH-3 and MH-4 still need their rim and inverts. Type the rim, inverts and angles in their columns.",
      "MH-9 has the full rim and inverts. Create Drill Sheets makes its drill sheet for the won quote.",
    ]);
  });
});

describe("quotedPriceDifference", () => {
  it("says how far today's price is from the quoted one", () => {
    expect(quotedPriceDifference(1390, 1520)).toEqual({ amount: 130, direction: "more" });
    expect(quotedPriceDifference(1390, 1300.5)).toEqual({ amount: 89.5, direction: "less" });
  });

  it("words the difference short enough for the grid's column", () => {
    expect(quotedDifferenceText({ amount: 276, direction: "more" })).toBe("276 more");
    expect(quotedDifferenceText({ amount: 1276.4, direction: "less" })).toBe("1,276 less");
    expect(quotedDifferenceText({ amount: 0.25, direction: "more" })).toBe("0.25 more");
  });

  it("says nothing when they match or today's price is not known", () => {
    expect(quotedPriceDifference(1390, 1390)).toBeNull();
    expect(quotedPriceDifference(1390, null)).toBeNull();
  });
});

describe("resolveCreateDrillSheetHref", () => {
  it("sends a structure still in the Quick Build grid to the job's Quick Build", () => {
    expect(
      resolveCreateDrillSheetHref("js1", "q1", circularConfig, {
        jobId: "job1",
        statusNote: IN_QUICK_BUILD_NOTE,
      }),
    ).toBe("/jobs/job1?tab=quick-build&view=new");
  });

  it("keeps the old path for any other line", () => {
    expect(
      resolveCreateDrillSheetHref("js1", "q1", circularConfig, {
        jobId: "job1",
        statusNote: null,
      }),
    ).toBe("/quotes/q1/edit/structures");
    expect(resolveCreateDrillSheetHref("js1", "q1", circularConfig)).toBe(
      "/quotes/q1/edit/structures",
    );
    expect(
      resolveCreateDrillSheetHref("js1", "q1", circularConfig, {
        jobId: null,
        statusNote: IN_QUICK_BUILD_NOTE,
      }),
    ).toBe("/quotes/q1/edit/structures");
  });
});
