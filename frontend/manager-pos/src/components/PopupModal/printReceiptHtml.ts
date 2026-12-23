export interface PrintReceiptOptions {
  /** Fallback order identifier or title suffix for the printed document. */
  orderLabel?: string | null;
  /** Keep Tailwind `.hidden` elements inside `.receipt-wrap` visible when printing. */
  revealHiddenChildren?: boolean;
}

const SELF_CONTAINED_RECEIPT_CSS = `
  @page { size: 80mm auto; margin: 4mm; }
  :root { color-scheme: light only; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    background: #ffffff !important;
    color: #111827 !important;
    height: auto !important;
    min-height: 0 !important;
    overflow: visible !important;
    visibility: visible !important;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
    -webkit-font-smoothing: antialiased;
  }
  .receipt-wrap {
    width: 100%;
    max-width: 400px;
    margin: 0 auto;
    padding: 12px;
    background: #ffffff !important;
    color: #111827 !important;
    visibility: visible !important;
  }
  .receipt-wrap .urqr-receipt-paper {
    width: 100% !important;
    max-width: 100% !important;
    padding: 6px 4px !important;
    background: #ffffff !important;
    color: #111827 !important;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace !important;
    font-size: 12px !important;
    line-height: 1.45 !important;
  }
  .urqr-receipt-paper .font-sans {
    font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
  }
  .urqr-receipt-paper .font-mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace !important;
  }
  .urqr-receipt-paper .flex { display: flex; }
  .urqr-receipt-paper .inline-flex { display: inline-flex; }
  .urqr-receipt-paper .grid { display: grid; }
  .urqr-receipt-paper .flex-col { flex-direction: column; }
  .urqr-receipt-paper .flex-wrap { flex-wrap: wrap; }
  .urqr-receipt-paper .items-center { align-items: center; }
  .urqr-receipt-paper .items-baseline { align-items: baseline; }
  .urqr-receipt-paper .items-start { align-items: flex-start; }
  .urqr-receipt-paper .justify-center { justify-content: center; }
  .urqr-receipt-paper .justify-between { justify-content: space-between; }
  .urqr-receipt-paper .justify-end { justify-content: flex-end; }
  .urqr-receipt-paper .shrink-0 { flex-shrink: 0; }
  .urqr-receipt-paper .text-center { text-align: center; }
  .urqr-receipt-paper .text-right { text-align: right; }
  .urqr-receipt-paper .text-left { text-align: left; }
  .urqr-receipt-paper .uppercase { text-transform: uppercase; }
  .urqr-receipt-paper .font-bold { font-weight: 700; }
  .urqr-receipt-paper .font-semibold { font-weight: 600; }
  .urqr-receipt-paper .font-medium { font-weight: 500; }
  .urqr-receipt-paper .whitespace-nowrap { white-space: nowrap; }
  .urqr-receipt-paper .break-words { overflow-wrap: break-word; word-break: break-word; }
  .urqr-receipt-paper .overflow-hidden { overflow: hidden; }
  .urqr-receipt-paper .tabular-nums { font-variant-numeric: tabular-nums; }
  .urqr-receipt-paper .grid-cols-\\[78px_8px_minmax\\(0\\,1fr\\)\\] {
    grid-template-columns: 78px 8px minmax(0, 1fr);
  }
  .urqr-receipt-paper .grid-cols-\\[minmax\\(0\\,1fr\\)_32px_68px_72px\\] {
    grid-template-columns: minmax(0, 1fr) 32px 68px 72px;
  }
  .urqr-receipt-paper .grid-cols-\\[1fr_28px_64px_66px\\] {
    grid-template-columns: minmax(0, 1fr) 32px 68px 72px;
  }
  .urqr-receipt-paper .gap-0\\.5 { gap: 2px; }
  .urqr-receipt-paper .gap-1 { gap: 4px; }
  .urqr-receipt-paper .gap-1\\.5 { gap: 6px; }
  .urqr-receipt-paper .gap-x-1 { column-gap: 4px; }
  .urqr-receipt-paper .border-t { border-top-width: 1px; border-top-style: solid; }
  .urqr-receipt-paper .border-b { border-bottom-width: 1px; border-bottom-style: solid; }
  .urqr-receipt-paper .border-dashed { border-style: dashed; }
  .urqr-receipt-paper .border-current { border-color: #111827; }
  .urqr-receipt-paper .border-\\[\\#9ca3af\\] { border-color: #9ca3af; }
  .urqr-receipt-paper .border-\\[\\#d1d5db\\] { border-color: #d1d5db; }
  .urqr-receipt-paper .border-b-\\[1\\.5px\\] { border-bottom-width: 1.5px; }
  .urqr-receipt-paper .last\\:border-0:last-child { border-width: 0; }
  .urqr-receipt-paper .my-2 { margin-top: 8px; margin-bottom: 8px; }
  .urqr-receipt-paper .my-2\\.5 { margin-top: 10px; margin-bottom: 10px; }
  .urqr-receipt-paper .mt-0\\.5 { margin-top: 2px; }
  .urqr-receipt-paper .mt-1 { margin-top: 4px; }
  .urqr-receipt-paper .mt-2 { margin-top: 8px; }
  .urqr-receipt-paper .mb-1 { margin-bottom: 4px; }
  .urqr-receipt-paper .mb-1\\.5 { margin-bottom: 6px; }
  .urqr-receipt-paper .mb-2 { margin-bottom: 8px; }
  .urqr-receipt-paper .mb-2\\.5 { margin-bottom: 10px; }
  .urqr-receipt-paper .py-1 { padding-top: 4px; padding-bottom: 4px; }
  .urqr-receipt-paper .py-1\\.5 { padding-top: 6px; padding-bottom: 6px; }
  .urqr-receipt-paper .pb-1 { padding-bottom: 4px; }
  .urqr-receipt-paper .pl-3 { padding-left: 12px; }
  .urqr-receipt-paper .text-\\[11px\\] { font-size: 11px; }
  .urqr-receipt-paper .text-\\[11\\.5px\\] { font-size: 11.5px; }
  .urqr-receipt-paper .text-\\[12px\\] { font-size: 12px; }
  .urqr-receipt-paper .text-\\[13px\\] { font-size: 13px; }
  .urqr-receipt-paper .text-\\[14px\\] { font-size: 14px; }
  .urqr-receipt-paper .text-\\[15px\\] { font-size: 15px; }
  .urqr-receipt-paper .text-\\[18px\\] { font-size: 18px; }
  .urqr-receipt-paper .leading-\\[1\\.45\\] { line-height: 1.45; }
  .urqr-receipt-paper .text-\\[\\#4b5563\\] { color: #4b5563 !important; }
  .urqr-receipt-paper .text-\\[\\#111827\\] { color: #111827 !important; }
  .urqr-receipt-paper .h-px { height: 1px; }
  .urqr-receipt-paper .w-\\[18px\\] { width: 18px; }
  .urqr-receipt-paper .bg-\\[\\#9ca3af\\] { background-color: #9ca3af; }
  .urqr-receipt-paper svg { display: inline-block; max-width: 100%; }
  .urqr-print-hide, [data-print-hide="true"] { display: none !important; }
`;

function collectHeadStylesHtml(): string {
  return Array.from(
    document.querySelectorAll<HTMLStyleElement | HTMLLinkElement>(
      'style, link[rel="stylesheet"]',
    ),
  )
    .map((node) => {
      if (node.tagName.toLowerCase() === "link") {
        const link = node as HTMLLinkElement;
        const hrefAttr = link.getAttribute("href");
        if (!hrefAttr) return "";
        const resolvedHref = new URL(hrefAttr, window.location.href).href.replace(
          /"/g,
          "&quot;",
        );
        const media = link.media ? ` media="${link.media.replace(/"/g, "&quot;")}"` : "";
        return `<link rel="stylesheet" href="${resolvedHref}"${media}>`;
      }
      return `<style>${node.textContent ?? ""}</style>`;
    })
    .join("\n  ");
}

function buildPrintableReceiptDocumentHtml(
  contentEl: HTMLElement,
  options?: PrintReceiptOptions,
): string {
  const safeOrderId = (options?.orderLabel || "Receipt").replace(/[<>&"']/g, "");
  const printClone = contentEl.cloneNode(true) as HTMLElement;
  printClone.querySelectorAll('[data-print-hide="true"]').forEach((node) => node.remove());
  const clonedHeadStyles = collectHeadStylesHtml();
  const revealHiddenRule = options?.revealHiddenChildren
    ? ".receipt-wrap .hidden { display: block !important; }"
    : "";

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>URQR Receipt ${safeOrderId}</title>
  ${clonedHeadStyles}
  <style data-urqr-receipt-base="true">
    ${SELF_CONTAINED_RECEIPT_CSS}
    ${revealHiddenRule}
    @media print {
      html, body, body *, .receipt-wrap, .receipt-wrap * {
        visibility: visible !important;
      }
      body { padding: 0 !important; background: #ffffff !important; color: #111827 !important; }
      .receipt-wrap {
        position: static !important;
        width: 100% !important;
        max-width: 80mm !important;
        padding: 0 !important;
        margin: 0 auto !important;
        background: #ffffff !important;
        color: #111827 !important;
      }
      .receipt-wrap .urqr-receipt-paper {
        width: 100% !important;
        max-width: 100% !important;
        padding: 2px 1px !important;
      }
      .urqr-print-hide, [data-print-hide="true"] { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="receipt-wrap print-receipt">${printClone.innerHTML}</div>
</body>
</html>`;
}

function scheduleDocumentPrint(
  targetDoc: Document,
  onTrigger: () => void,
  targetWin?: Window,
): void {
  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    if (targetWin && targetWin.closed) return;
    printed = true;
    onTrigger();
  };

  const links =
    typeof targetDoc.querySelectorAll === "function"
      ? Array.from(
          targetDoc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
        )
      : [];
  const waitForStyles = Promise.all(
    links.map(
      (link) =>
        new Promise<void>((resolve) => {
          if (link.sheet) {
            resolve();
            return;
          }
          const done = () => resolve();
          link.addEventListener("load", done, { once: true });
          link.addEventListener("error", done, { once: true });
        }),
    ),
  );
  const waitForFonts =
    targetDoc.fonts &&
    "ready" in targetDoc.fonts &&
    targetDoc.fonts.ready &&
    typeof targetDoc.fonts.ready.catch === "function"
      ? targetDoc.fonts.ready.catch(() => undefined)
      : Promise.resolve();

  void Promise.all([waitForStyles, waitForFonts]).then(() => {
    window.setTimeout(triggerPrint, 60);
  });

  if (targetWin) {
    targetWin.addEventListener("load", () => {
      window.setTimeout(triggerPrint, 80);
    });
  }
  window.setTimeout(triggerPrint, 250);
}

/**
 * Print a receipt element consistently across desktop/mobile browsers using
 * a clean light-scheme document with inlined receipt layout styles, with a
 * hidden iframe fallback if popups are blocked.
 */
export function printReceiptElement(
  contentEl: HTMLElement | null | undefined,
  options?: PrintReceiptOptions,
): boolean {
  if (!contentEl || typeof window === "undefined") {
    if (typeof window !== "undefined") window.print();
    return false;
  }

  const html = buildPrintableReceiptDocumentHtml(contentEl, options);
  const win = window.open("", "_blank", "width=460,height=720");

  if (win && win.document) {
    win.document.write(html);
    win.document.close();
    scheduleDocumentPrint(
      win.document,
      () => {
        win.focus();
        win.print();
      },
      win,
    );
    return true;
  }

  if (typeof document !== "undefined" && document.body) {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.opacity = "0";
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentDocument ?? iframe.contentWindow?.document;
    const frameWin = iframe.contentWindow;
    if (frameDoc && frameWin) {
      frameDoc.open();
      frameDoc.write(html);
      frameDoc.close();
      const cleanup = () => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      };
      frameWin.addEventListener("afterprint", cleanup, { once: true });
      scheduleDocumentPrint(
        frameDoc,
        () => {
          frameWin.focus();
          frameWin.print();
          window.setTimeout(cleanup, 1500);
        },
        frameWin,
      );
      return true;
    }
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  }

  window.print();
  return true;
}
