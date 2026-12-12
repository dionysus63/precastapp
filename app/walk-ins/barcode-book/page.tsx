import { AppPermission } from "@/app/generated/prisma/client";
import { BackButton } from "@/components/dashboard/back-button";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { SectionCard } from "@/components/dashboard/section-card";
import { requirePermission } from "@/lib/auth/session";
import {
  bookEntriesWithProblems,
  bookEntryProblemLabels,
} from "@/lib/barcode-book/book";
import { loadBarcodeBookData } from "@/lib/barcode-book/book-data";
import { layOutBook } from "@/lib/barcode-book/book-layout";
import {
  tableBodyClassName,
  tableCellClassName,
  tableCompactClassName,
  tableHeaderCellStaticClassName,
  tableRowClassName,
} from "@/lib/table-styles";

/** How many products in no group are named before "and N more". */
const OUTSIDE_BOOK_SHOWN = 15;

const tickBoxClassName = "h-4 w-4 rounded border-slate-300";

/**
 * Walk-Ins → Barcode Book: print the book the dispatcher scans from. A
 * chapter per product group, built from what the app holds when the button
 * is pressed. A plain form that opens the PDF route in a new tab.
 */
export default async function BarcodeBookPage() {
  await requirePermission(AppPermission.DELIVERY_VIEW);
  const book = await loadBarcodeBookData();
  const layout = layOutBook(book.chapters);
  const problems = bookEntriesWithProblems(book.chapters);
  const productCount = book.chapters.reduce(
    (total, chapter) => total + chapter.entryCount,
    0,
  );

  return (
    <DashboardShell title="Barcode Book">
      <div className="space-y-4">
        <BackButton href="/walk-ins" label="Back to Walk-Ins" />

        <SectionCard
          title="Print the book"
          description="One chapter for every product group, in the order set on Settings, Product Groups. Prices are list prices. The book is built from what is in the app right now."
        >
          {layout.chapters.length === 0 ? (
            <p className="text-xs text-slate-600">
              No product group has products yet, so there is nothing to
              print. Add products to a group on Settings, Product Groups.
            </p>
          ) : (
            <form
              action="/api/barcode-book/pdf"
              method="get"
              target="_blank"
              className="space-y-3"
            >
              <input type="hidden" name="pick" value="1" />
              <table className={tableCompactClassName}>
                <thead>
                  <tr>
                    <th className={tableHeaderCellStaticClassName}>Print</th>
                    <th className={tableHeaderCellStaticClassName}>Chapter</th>
                    <th className={tableHeaderCellStaticClassName}>Products</th>
                    <th className={tableHeaderCellStaticClassName}>Pages</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClassName}>
                  <tr className={tableRowClassName}>
                    <td className={tableCellClassName}>
                      <input
                        type="checkbox"
                        name="cover"
                        value="1"
                        defaultChecked
                        aria-label="Print the inside cover"
                        className={tickBoxClassName}
                      />
                    </td>
                    <td className={tableCellClassName}>
                      <span className="font-semibold text-slate-900">
                        Inside cover
                      </span>
                      <span className="ml-1.5 text-slate-500">
                        New Walk-In Ticket barcode, how to scan, chapter list
                      </span>
                    </td>
                    <td className={tableCellClassName} />
                    <td className={tableCellClassName}>1</td>
                  </tr>
                  {layout.chapters.map((chapter) => (
                    <tr key={chapter.groupId} className={tableRowClassName}>
                      <td className={tableCellClassName}>
                        <input
                          type="checkbox"
                          name="group"
                          value={chapter.groupId}
                          defaultChecked
                          aria-label={`Print ${chapter.name}`}
                          className={tickBoxClassName}
                        />
                      </td>
                      <td
                        className={`${tableCellClassName} font-semibold text-slate-900`}
                      >
                        {chapter.name}
                      </td>
                      <td className={tableCellClassName}>
                        {chapter.entryCount}
                      </td>
                      <td className={tableCellClassName}>
                        {chapter.firstPage === chapter.lastPage
                          ? chapter.firstPage
                          : `${chapter.firstPage} to ${chapter.lastPage}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  className="rounded-lg btn-main px-4 py-2 text-xs font-semibold"
                >
                  Open Book PDF
                </button>
                <span className="text-xs text-slate-600">
                  {productCount} product{productCount === 1 ? "" : "s"} on{" "}
                  {layout.pageCount} page{layout.pageCount === 1 ? "" : "s"}.
                  Print at 100% (Actual size), not Fit to page, so the
                  barcodes keep their size.
                </span>
              </div>
            </form>
          )}
        </SectionCard>

        {problems.length > 0 ? (
          <SectionCard
            title="Printed without a barcode"
            count={problems.length}
            description="These are in the book with their description and price, but their code cannot be a barcode that scans. Change the code on the product, or pick these on screen."
          >
            <table className={tableCompactClassName}>
              <thead>
                <tr>
                  <th className={tableHeaderCellStaticClassName}>Chapter</th>
                  <th className={tableHeaderCellStaticClassName}>
                    Description
                  </th>
                  <th className={tableHeaderCellStaticClassName}>Code</th>
                  <th className={tableHeaderCellStaticClassName}>Why</th>
                </tr>
              </thead>
              <tbody className={tableBodyClassName}>
                {problems.map(({ chapterName, entry }) => (
                  <tr
                    key={`${chapterName}:${entry.productId}`}
                    className={tableRowClassName}
                  >
                    <td className={tableCellClassName}>{chapterName}</td>
                    <td className={tableCellClassName}>{entry.name}</td>
                    <td className={tableCellClassName}>{entry.code}</td>
                    <td className={tableCellClassName}>
                      The code{" "}
                      {entry.problem
                        ? bookEntryProblemLabels[entry.problem]
                        : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SectionCard>
        ) : null}

        {book.outsideBook.length > 0 ? (
          <SectionCard
            title="Not in the book"
            count={book.outsideBook.length}
            description="These products can go on a ticket but are in no product group, so the book does not have them. Put a product in a group on Settings, Product Groups to add it."
          >
            <table className={tableCompactClassName}>
              <thead>
                <tr>
                  <th className={tableHeaderCellStaticClassName}>
                    Description
                  </th>
                  <th className={tableHeaderCellStaticClassName}>Code</th>
                </tr>
              </thead>
              <tbody className={tableBodyClassName}>
                {book.outsideBook
                  .slice(0, OUTSIDE_BOOK_SHOWN)
                  .map((product) => (
                    <tr key={product.id} className={tableRowClassName}>
                      <td className={tableCellClassName}>{product.name}</td>
                      <td className={tableCellClassName}>
                        {product.productCode}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {book.outsideBook.length > OUTSIDE_BOOK_SHOWN ? (
              <p className="mt-2 text-xs text-slate-600">
                and {book.outsideBook.length - OUTSIDE_BOOK_SHOWN} more.
              </p>
            ) : null}
          </SectionCard>
        ) : null}
      </div>
    </DashboardShell>
  );
}
