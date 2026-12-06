import { amountInWords, INDIAN_STATES } from "@operant/core";
import { cn } from "@operant/ui";
import type { ReactNode } from "react";
import { type ClientInfo, type Doc, type DocKind, type Line, type Seller } from "../../lib/finance.ts";
import { ClassicDocument } from "./classic-document.tsx";

/*
 * The printable document. Tax invoices are laid out like Tally's standard GST invoice, which is
 * what Indian businesses and their accountants expect:
 *
 *   one ruled box · seller / consignee / buyer on the left, a grid of voucher details on the right ·
 *   an items table whose column rules run the full height, with the tax ledgers as rows inside it ·
 *   amount in words · HSN/SAC tax summary · tax in words, PAN and bank details · signatures.
 *
 * Quotes and credit notes keep the original design (classic-document.tsx).
 * Used in the app and on the client's public page. Prints on A4 via the browser's print to PDF.
 */

const TITLE: Record<DocKind, string> = { invoice: "Tax Invoice", quote: "Quotation", credit_note: "Credit Note" };
const NUMBER_LABEL: Record<DocKind, string> = { invoice: "Invoice No.", quote: "Quotation No.", credit_note: "Credit Note No." };

/** Tally's date style: 1-Aug-25. */
function tallyDate(d: string | null) {
  if (!d) return "";
  const t = new Date(`${d}T00:00:00`);
  return `${t.getDate()}-${t.toLocaleString("en-IN", { month: "short" })}-${String(t.getFullYear()).slice(-2)}`;
}

/** Amounts in the body carry no currency sign, as on Tally invoices: 7,83,133.00. */
const num = (paise: number) => (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (q: number) => Number(q).toLocaleString("en-IN", { maximumFractionDigits: 3 });
const rate = (r: number) => `${Number(r)}%`;
const stateName = (code: string | null) => (code ? (INDIAN_STATES[code] ?? code) : null);
/** "Rupees Nine Lakh … Only" → "INR Nine Lakh … Only", as Tally prints it. */
const inWords = (paise: number, currency: string) => amountInWords(paise, currency).replace(/^Rupees /, "INR ");

type DocLike = Pick<
  Doc,
  "kind" | "number" | "status" | "issueDate" | "dueDate" | "currency" | "placeOfSupply" | "supplyType" | "subtotal" | "discountTotal" | "taxableTotal" | "cgst" | "sgst" | "igst" | "roundOff" | "total" | "amountPaid" | "notes" | "terms"
>;

/* ---------------- Small building blocks ---------------- */

/** A small grey-free label, the way Tally prints field names (9pt, regular). */
const Label = ({ children }: { children: ReactNode }) => <div className="text-[11px] leading-tight">{children}</div>;

/** One cell of the voucher-details grid: a label with its value in bold underneath. */
function Detail({ label, value, className }: { label: string; value?: ReactNode; className?: string }) {
  return (
    <div className={cn("min-h-[30px] px-1.5 py-0.5", className)}>
      <Label>{label}</Label>
      <div className="font-bold">{value || " "}</div>
    </div>
  );
}

/** A party block (seller, consignee or buyer). */
function Party({ heading, name, lines, fields }: { heading?: string; name: string; lines: (string | null | undefined)[]; fields: [string, string | null | undefined][] }) {
  const shown = fields.filter(([, v]) => v);
  return (
    <div className="px-1.5 py-0.5">
      {heading ? <Label>{heading}</Label> : null}
      <div className="font-bold">{name}</div>
      {lines.filter(Boolean).map((l, i) => (
        <div key={i} className="whitespace-pre-line">
          {l}
        </div>
      ))}
      {shown.length ? (
        <div className="grid grid-cols-[auto_auto_1fr] gap-x-1">
          {shown.map(([k, v]) => (
            <div key={k} className="contents">
              <span>{k}</span>
              <span>:</span>
              <span>{v}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ---------------- The document ---------------- */

type DocumentProps = { doc: DocLike; lines: Line[]; seller: Seller; client: ClientInfo; className?: string };

/** Invoices print in the Tally layout; quotes and credit notes keep their original design. */
export function InvoiceDocument(props: DocumentProps) {
  return props.doc.kind === "invoice" ? <TaxInvoice {...props} /> : <ClassicDocument {...props} />;
}

function TaxInvoice({ doc, lines, seller, client, className }: DocumentProps) {
  const intra = doc.supplyType === "intra";
  const exported = doc.supplyType === "export";
  const taxTotal = doc.cgst + doc.sgst + doc.igst;
  const hasTax = taxTotal > 0;
  const hasDiscount = lines.some((l) => Number(l.discountPct) > 0);
  const bank = seller.bank ?? {};
  const sellerName = seller.legalName ?? seller.name;
  // GST law: a seller without a GSTIN can't issue a tax invoice; what they issue is a "Bill of Supply".
  const title = doc.kind === "invoice" && !seller.gstin ? "Bill of Supply" : TITLE[doc.kind];
  const unitOf = (l: Line) => (l.unit && l.unit !== "unit" ? l.unit : "");

  // The tax ledgers printed inside the items table, one per rate (Tally's "CGST 9%", "SGST 9%" rows).
  const rates = [...new Set(lines.filter((l) => (l.taxAmount ?? 0) > 0).map((l) => Number(l.taxRate)))].sort((a, b) => a - b);
  const half = (tax: number) => Math.floor(tax / 2); // the odd paisa goes to SGST, as in computeTotals
  const taxRows: { label: string; rate: string; amount: number }[] = [];
  for (const r of rates) {
    const tax = lines.filter((l) => Number(l.taxRate) === r).map((l) => l.taxAmount ?? 0);
    if (intra) {
      taxRows.push({ label: `CGST ${rate(r / 2)}`, rate: String(r / 2), amount: tax.reduce((s, t) => s + half(t), 0) });
      taxRows.push({ label: `SGST ${rate(r / 2)}`, rate: String(r / 2), amount: tax.reduce((s, t) => s + t - half(t), 0) });
    } else if (!exported) {
      taxRows.push({ label: `IGST ${rate(r)}`, rate: String(r), amount: tax.reduce((s, t) => s + t, 0) });
    }
  }
  // Re-sort so all CGST rows come before SGST rows, as Tally lists ledgers.
  taxRows.sort((a, b) => a.label.slice(0, 4).localeCompare(b.label.slice(0, 4)));

  // HSN/SAC summary: one row per HSN code and rate.
  const hsnRows = new Map<string, { hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number }>();
  for (const l of lines) {
    const key = `${l.hsnSac ?? ""}|${Number(l.taxRate)}`;
    const row = hsnRows.get(key) ?? { hsn: l.hsnSac ?? "", rate: Number(l.taxRate), taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    const tax = l.taxAmount ?? 0;
    row.taxable += l.amount ?? 0;
    if (intra) {
      row.cgst += half(tax);
      row.sgst += tax - half(tax);
    } else row.igst += tax;
    hsnRows.set(key, row);
  }
  const hsn = [...hsnRows.values()];

  // A total quantity only makes sense when every line uses the same unit.
  const units = new Set(lines.map(unitOf));
  const totalQty = units.size === 1 ? `${qty(lines.reduce((s, l) => s + Number(l.quantity), 0))} ${[...units][0]}`.trim() : "";

  const cell = "border-black px-1.5";
  const th = cn(cell, "border-b py-1 text-center align-top text-[11px] font-normal");

  return (
    <article className={cn("invoice-doc relative bg-white p-6 text-[12px] leading-[1.3] text-black sm:p-8", className, "min-w-[720px]")} style={{ fontFamily: "Arial, Helvetica, sans-serif" }}>
      {doc.status === "void" ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="-rotate-12 rounded-lg border-4 border-[#b81f33]/40 px-8 py-2 text-6xl font-bold text-[#b81f33]/30">VOID</span>
        </div>
      ) : null}
      {doc.status === "paid" ? (
        <div className="pointer-events-none absolute right-12 top-24 -rotate-12 rounded-lg border-4 border-[#2e8b6e]/50 px-5 py-1 text-3xl font-bold text-[#2e8b6e]/60">PAID</div>
      ) : null}

      <h1 className="mb-1 text-center text-[16px] font-bold">{title}</h1>

      <div className="border border-black">
        {/* ---- Parties (left) and voucher details (right) ---- */}
        <div className="grid grid-cols-[51%_49%]">
          <div className="divide-y divide-black border-r border-black">
            <Party
              name={sellerName}
              lines={[seller.address]}
              fields={[
                ["GSTIN/UIN", seller.gstin],
                ["State Name", seller.stateCode ? `${stateName(seller.stateCode)}, Code : ${seller.stateCode}` : null],
                ["Contact", seller.phone],
                ["E-Mail", seller.email],
              ]}
            />
            {/* Operant has no separate ship-to address yet, so the consignee is the buyer, as Tally prints it by default. */}
            <Party
              heading="Consignee (Ship to)"
              name={client.legalName ?? client.name}
              lines={[client.billingAddress, client.country !== "IN" ? client.country : null]}
              fields={[
                ["GSTIN/UIN", client.gstin],
                ["State Name", client.stateCode ? `${stateName(client.stateCode)}, Code : ${client.stateCode}` : null],
              ]}
            />
            <Party
              heading="Buyer (Bill to)"
              name={client.legalName ?? client.name}
              lines={[client.billingAddress, client.country !== "IN" ? client.country : null]}
              fields={[
                ["GSTIN/UIN", client.gstin],
                ["State Name", client.stateCode ? `${stateName(client.stateCode)}, Code : ${client.stateCode}` : null],
                ["Place of Supply", exported ? "Outside India (export)" : stateName(doc.placeOfSupply)],
              ]}
            />
          </div>

          <div className="grid grid-cols-2 content-start [&>*]:border-b [&>*]:border-black [&>*:nth-child(odd)]:border-r">
            <Detail label={NUMBER_LABEL[doc.kind]} value={doc.number ?? "Draft"} />
            <Detail label="Dated" value={tallyDate(doc.issueDate)} />
            <Detail label="Delivery Note" />
            <Detail
              label={doc.kind === "quote" ? "Valid till" : "Mode/Terms of Payment"}
              value={doc.kind !== "credit_note" && doc.dueDate ? (doc.kind === "quote" ? tallyDate(doc.dueDate) : `Due by ${tallyDate(doc.dueDate)}`) : null}
            />
            <Detail label="Reference No. & Date." />
            <Detail label="Other References" />
            <Detail label="Buyer's Order No." />
            <Detail label="Dated" />
            <Detail label="Dispatch Doc No." />
            <Detail label="Delivery Note Date" />
            <Detail label="Dispatched through" />
            <Detail label="Destination" />
            <Detail label="Terms of Delivery" className="col-span-2 min-h-[40px] !border-b-0 !border-r-0" />
          </div>
        </div>

        {/* ---- Items: column rules run the full height; tax ledgers are rows inside ---- */}
        <table className="w-full table-fixed border-collapse border-t border-black">
          <colgroup>
            {/* Sl, Particulars, HSN/SAC, Quantity, Rate, per, (Disc. %), Amount. Rate and Amount are wide enough for crores. */}
            <col className="w-[4%]" />
            <col />
            <col className="w-[8%]" />
            <col className="w-[9%]" />
            <col className="w-[13%]" />
            <col className="w-[7%]" />
            {hasDiscount ? <col className="w-[7%]" /> : null}
            <col className="w-[16%]" />
          </colgroup>
          <thead>
            <tr className="[&>th]:border-l [&>th:first-child]:border-l-0">
              <th className={th}>
                Sl
                <br />
                No.
              </th>
              <th className={th}>Particulars</th>
              <th className={th}>
                HSN/<wbr />
                SAC
              </th>
              <th className={th}>Quantity</th>
              <th className={th}>Rate</th>
              <th className={th}>per</th>
              {hasDiscount ? <th className={th}>Disc. %</th> : null}
              <th className={th}>Amount</th>
            </tr>
          </thead>
          <tbody className="[&_td]:border-l [&_td]:border-black [&_td:first-child]:border-l-0 [&_td]:align-top">
            {lines.map((l, i) => {
              const [name = "", ...rest] = l.description.split("\n");
              return (
                <tr key={l.id ?? i}>
                  <td className={cn(cell, "pt-1.5 text-center")}>{i + 1}</td>
                  <td className={cn(cell, "pt-1.5")}>
                    <div className="font-bold">{name}</div>
                    {rest.length ? <div className="whitespace-pre-line pl-3 text-[11.5px] italic">{rest.join("\n")}</div> : null}
                  </td>
                  <td className={cn(cell, "pt-1.5 text-center")}>{l.hsnSac ?? ""}</td>
                  <td className={cn(cell, "pt-1.5 text-right font-bold")}>
                    {qty(l.quantity)} {unitOf(l)}
                  </td>
                  <td className={cn(cell, "whitespace-nowrap pt-1.5 text-right")}>{num(l.unitPrice)}</td>
                  <td className={cn(cell, "pt-1.5 text-[11.5px] [overflow-wrap:anywhere]")}>{unitOf(l)}</td>
                  {hasDiscount ? <td className={cn(cell, "pt-1.5 text-right")}>{Number(l.discountPct) ? rate(l.discountPct) : ""}</td> : null}
                  <td className={cn(cell, "whitespace-nowrap pt-1.5 text-right font-bold")}>{num(l.amount ?? 0)}</td>
                </tr>
              );
            })}
            {taxRows.map((t, i) => (
              <tr key={t.label} className={i === 0 ? "[&>td]:pt-3" : undefined}>
                <td className={cell} />
                <td className={cn(cell, "text-right font-bold italic")}>{t.label}</td>
                <td className={cell} />
                <td className={cell} />
                <td className={cn(cell, "text-right")}>{t.rate}</td>
                <td className={cell}>%</td>
                {hasDiscount ? <td className={cell} /> : null}
                <td className={cn(cell, "whitespace-nowrap text-right font-bold")}>{num(t.amount)}</td>
              </tr>
            ))}
            {doc.roundOff ? (
              <tr>
                <td className={cell} />
                <td className={cn(cell, "font-bold italic")}>Rounding Off</td>
                <td className={cell} />
                <td className={cell} />
                <td className={cell} />
                <td className={cell} />
                {hasDiscount ? <td className={cell} /> : null}
                <td className={cn(cell, "text-right font-bold")}>
                  {doc.roundOff < 0 ? "(-)" : ""}
                  {num(Math.abs(doc.roundOff))}
                </td>
              </tr>
            ) : null}
            {/* Empty space with the column rules carried down, as on a printed Tally invoice. */}
            <tr className="h-12">
              {Array.from({ length: hasDiscount ? 8 : 7 }, (_, i) => (
                <td key={i} className={cell} />
              ))}
            </tr>
            <tr className="border-t border-black">
              <td className={cell} />
              <td className={cn(cell, "py-1 text-right")}>Total</td>
              <td className={cell} />
              <td className={cn(cell, "py-1 text-right font-bold")}>{totalQty}</td>
              <td className={cell} />
              <td className={cell} />
              {hasDiscount ? <td className={cell} /> : null}
              <td className={cn(cell, "whitespace-nowrap py-1 text-right text-[13.5px] font-bold")}>
                {doc.currency === "INR" ? "₹" : doc.currency} {num(doc.total)}
              </td>
            </tr>
          </tbody>
        </table>

        {/* ---- Amount in words ---- */}
        <div className="border-t border-black px-1.5 py-1">
          <div className="flex justify-between text-[10.5px]">
            <span>Amount Chargeable (in words)</span>
            <span className="italic">E. &amp; O.E</span>
          </div>
          <div className="font-bold">{inWords(doc.total, doc.currency)}</div>
          {doc.kind === "invoice" && doc.amountPaid ? (
            <div className="mt-0.5 text-right">
              Amount received <b>{num(doc.amountPaid)}</b> · Balance due <b>{num(doc.total - doc.amountPaid)}</b>
            </div>
          ) : null}
        </div>

        {/* ---- HSN/SAC summary ---- */}
        {hasTax ? (
          <table className="w-full table-fixed border-collapse border-t border-black text-[11.5px] [&_td]:border-l [&_td]:border-black [&_td:first-child]:border-l-0 [&_th]:border-l [&_th]:border-black [&_th:first-child]:border-l-0">
            <colgroup>
              <col />
              <col className="w-[12%]" />
              {intra ? (
                <>
                  <col className="w-[7%]" />
                  <col className="w-[12%]" />
                  <col className="w-[7%]" />
                  <col className="w-[12%]" />
                </>
              ) : (
                <>
                  <col className="w-[7%]" />
                  <col className="w-[12%]" />
                </>
              )}
              <col className="w-[12%]" />
            </colgroup>
            <thead>
              <tr>
                <th rowSpan={2} className={th}>
                  HSN/SAC
                </th>
                <th rowSpan={2} className={th}>
                  Taxable
                  <br />
                  Value
                </th>
                {intra ? (
                  <>
                    <th colSpan={2} className={th}>
                      CGST
                    </th>
                    <th colSpan={2} className={th}>
                      SGST/UTGST
                    </th>
                  </>
                ) : (
                  <th colSpan={2} className={th}>
                    IGST
                  </th>
                )}
                <th rowSpan={2} className={th}>
                  Total
                  <br />
                  Tax Amount
                </th>
              </tr>
              <tr>
                <th className={th}>Rate</th>
                <th className={th}>Amount</th>
                {intra ? (
                  <>
                    <th className={th}>Rate</th>
                    <th className={th}>Amount</th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {hsn.map((r) => (
                <tr key={`${r.hsn}|${r.rate}`} className="border-b border-black">
                  <td className={cn(cell, "py-0.5")}>{r.hsn}</td>
                  <td className={cn(cell, "py-0.5 text-right")}>{num(r.taxable)}</td>
                  {intra ? (
                    <>
                      <td className={cn(cell, "py-0.5 text-right")}>{rate(r.rate / 2)}</td>
                      <td className={cn(cell, "py-0.5 text-right")}>{num(r.cgst)}</td>
                      <td className={cn(cell, "py-0.5 text-right")}>{rate(r.rate / 2)}</td>
                      <td className={cn(cell, "py-0.5 text-right")}>{num(r.sgst)}</td>
                    </>
                  ) : (
                    <>
                      <td className={cn(cell, "py-0.5 text-right")}>{rate(r.rate)}</td>
                      <td className={cn(cell, "py-0.5 text-right")}>{num(r.igst)}</td>
                    </>
                  )}
                  <td className={cn(cell, "py-0.5 text-right")}>{num(r.cgst + r.sgst + r.igst)}</td>
                </tr>
              ))}
              <tr className="font-bold">
                <td className={cn(cell, "py-0.5 text-right")}>Total</td>
                <td className={cn(cell, "py-0.5 text-right")}>{num(doc.taxableTotal)}</td>
                {intra ? (
                  <>
                    <td className={cell} />
                    <td className={cn(cell, "py-0.5 text-right")}>{num(doc.cgst)}</td>
                    <td className={cell} />
                    <td className={cn(cell, "py-0.5 text-right")}>{num(doc.sgst)}</td>
                  </>
                ) : (
                  <>
                    <td className={cell} />
                    <td className={cn(cell, "py-0.5 text-right")}>{num(doc.igst)}</td>
                  </>
                )}
                <td className={cn(cell, "py-0.5 text-right")}>{num(taxTotal)}</td>
              </tr>
            </tbody>
          </table>
        ) : null}

        {/* ---- Tax in words, remarks and declaration, PAN, bank details ---- */}
        <div className="border-t border-black px-1.5 py-1.5">
          {hasTax ? (
            <div className="flex gap-2">
              <span className="shrink-0 text-[10.5px] leading-[18px]">Tax Amount (in words) :</span>
              <span className="font-bold">{inWords(taxTotal, doc.currency)}</span>
            </div>
          ) : null}
          {exported ? <div className="mt-1">Export of services, zero-rated (supply under LUT, without payment of IGST).</div> : null}

          <div className="mt-2 grid grid-cols-[42%_58%] gap-x-2">
            <div className="flex flex-col justify-end gap-2">
              {doc.terms ? (
                <div>
                  <Label>Declaration</Label>
                  <div className="whitespace-pre-line">{doc.terms}</div>
                </div>
              ) : null}
              {seller.pan ? (
                <div className="grid grid-cols-[auto_1fr] gap-x-2">
                  <span className="text-[11.5px]">Company's PAN :</span>
                  <b>{seller.pan}</b>
                </div>
              ) : null}
            </div>
            {doc.kind !== "credit_note" && (bank.accountNumber || bank.upiId) ? (
              <div className="text-[11.5px]">
                <div>Company's Bank Details</div>
                <div className="grid grid-cols-[auto_1fr] gap-x-3">
                  {(
                    [
                      ["A/c Holder's Name", bank.accountName],
                      ["Bank Name", bank.bankName],
                      ["A/c No.", bank.accountNumber],
                      ["Branch & IFS Code", bank.ifsc],
                      ["UPI ID", bank.upiId],
                    ] as const
                  )
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k} className="contents">
                        <span>{k}:</span>
                        <b>{v}</b>
                      </div>
                    ))}
                </div>
              </div>
            ) : (
              <div />
            )}
          </div>
        </div>

        {/* ---- Remarks (where Tally puts the customer's seal) and the signature ---- */}
        <div className="grid min-h-[60px] grid-cols-2 border-t border-black">
          <div className="border-r border-black px-1.5 py-1">
            <Label>Remarks:</Label>
            {doc.notes ? <div className="whitespace-pre-line">{doc.notes}</div> : null}
          </div>
          <div className="flex flex-col items-end justify-between px-1.5 py-1 text-[11px]">
            <b>for {sellerName}</b>
            <span>Authorised Signatory</span>
          </div>
        </div>
      </div>

      <p className="mt-1 text-center text-[11.5px]">This is a Computer Generated {doc.kind === "invoice" ? "Invoice" : "Document"}</p>
    </article>
  );
}
