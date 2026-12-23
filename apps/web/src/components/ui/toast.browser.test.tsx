import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AnchoredToastProvider, ToastProvider, toastManager } from "./toast";

describe("toastManager", () => {
  it("shows a toast added before any provider mounted", async () => {
    toastManager.add({ type: "info", title: "Raised before the first render" });

    await using _screen = await render(<ToastProvider>{null}</ToastProvider>);

    await expect.element(page.getByText("Raised before the first render")).toBeVisible();
  });

  it("clamps a long error description unless the toast asks for all of it", async () => {
    const clamped = "Clamped: the peer said no. ".repeat(8);
    const whole = "Whole: the peer said no. ".repeat(8);
    toastManager.add({ type: "error", title: "Clamped error", description: clamped });
    toastManager.add({
      type: "error",
      title: "Whole error",
      description: whole,
      data: { fullDescription: true },
    });

    await using _screen = await render(<ToastProvider>{null}</ToastProvider>);

    await expect.element(page.getByText(clamped.trim())).toHaveClass("line-clamp-4");
    await expect.element(page.getByText(whole.trim())).not.toHaveClass("line-clamp-4");
  });

  it("defaults to top-center and marks title-only confirmations compact", async () => {
    toastManager.add({ type: "success", title: "Copied link" });
    toastManager.add({ type: "info", title: "Detailed note", description: "More context here." });

    await using _screen = await render(<ToastProvider>{null}</ToastProvider>);

    expect(document.querySelector("[data-slot=toast-viewport]")).toHaveAttribute(
      "data-position",
      "top-center",
    );
    const compactToast =
      page.getByText("Copied link").element().closest("[data-slot=toast-root]") ??
      page.getByText("Copied link").element().closest("[data-position]");
    const detailedToast = page
      .getByText("Detailed note")
      .element()
      .closest("[data-compact-confirmation]");
    expect(compactToast).toHaveAttribute("data-compact-confirmation");
    expect(detailedToast).toBeNull();
  });

  it("keeps the empty anchored toast viewport out of the accessibility tree", async () => {
    await using _screen = await render(<AnchoredToastProvider>{null}</AnchoredToastProvider>);

    const anchoredViewport = document.querySelector("[data-slot=toast-viewport-anchored]");
    expect(anchoredViewport).toHaveAttribute("aria-live", "polite");
    expect(anchoredViewport).not.toHaveAttribute("tabindex");
    expect(anchoredViewport).toHaveProperty("onclick", null);
    expect(document.querySelector("[data-slot=toast-portal-anchored]")).toHaveAttribute(
      "role",
      "none",
    );
  });
});
