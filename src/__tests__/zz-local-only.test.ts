import { jest, describe, it, expect, afterEach, beforeEach } from "@jest/globals";
import { DiditSdk } from "../DiditSdk";
import { VerificationModal } from "../modal";
import { CSS_CLASSES } from "../constants";

const REFUSED = [
  ["http on another host", "http://verify.didit.me/session/token"],
  ["http on a host that starts like localhost", "http://localhost.example.test/session/token"],
  ["a script address", "javascript:void(0)"],
  ["a script address with mixed case and spaces", "  JavaScript:void(0)"],
  ["a script address with a line break inside the scheme", "java\nscript:void(0)"],
  ["a data address", "data:text/html,<p>page</p>"],
  ["a blob address", "blob:https://verify.didit.me/0f0e"],
  ["a file address", "file:///tmp/page.html"],
  ["about:blank", "about:blank"],
  ["a relative address", "/session/token"],
  ["an address without a scheme", "verify.didit.me/session/token"]
] as const;

const ACCEPTED = [
  "https://verify.didit.me/session/token",
  "https://identity.example.test/session/token",
  "https://identity.example.test:8443/session/token",
  "HTTPS://verify.didit.me/session/token",
  "http://localhost/session/token",
  "http://localhost:3000/session/token",
  "http://127.0.0.1:3000/session/token",
  "http://[::1]:3000/session/token"
];

function frames(): HTMLIFrameElement[] {
  return Array.from(document.querySelectorAll<HTMLIFrameElement>(`iframe.${CSS_CLASSES.iframe}`));
}

describe("verification addresses", () => {
  beforeEach(() => {
    const host = document.createElement("div");
    host.id = "embedded-host";
    document.body.appendChild(host);
  });

  afterEach(() => {
    DiditSdk.reset();
    document.getElementById("embedded-host")?.remove();
    document.getElementById("didit-sdk-styles")?.remove();
  });

  describe.each([
    ["modal", undefined],
    ["embedded", { embedded: true, embeddedContainerId: "embedded-host" }]
  ])("%s", (_mode, configuration) => {
    it.each(REFUSED)("fails and opens no frame for %s", async (_name, url) => {
      const onComplete = jest.fn();
      const onEvent = jest.fn();
      DiditSdk.shared.onComplete = onComplete;
      DiditSdk.shared.onEvent = onEvent;

      await DiditSdk.shared.startVerification({ url, configuration });

      expect(frames()).toHaveLength(0);
      expect(onEvent).not.toHaveBeenCalled();
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith({
        type: "failed",
        error: { type: "unknown", message: expect.stringContaining("Invalid options: url must") }
      });
      expect(DiditSdk.shared.state).toBe("error");
      expect(DiditSdk.shared.isPresented).toBe(false);
    });

    it.each(ACCEPTED)("opens %s", async (url) => {
      const onComplete = jest.fn();
      DiditSdk.shared.onComplete = onComplete;

      await DiditSdk.shared.startVerification({ url, configuration });

      expect(onComplete).not.toHaveBeenCalled();
      expect(frames()).toHaveLength(1);
      const opened = new URL(frames()[0].src);
      expect(opened.origin).toBe(new URL(url).origin);
      expect(opened.pathname).toBe("/session/token");
    });
  });

  it("closes the verification already open when the next address is refused", async () => {
    await DiditSdk.shared.startVerification({ url: ACCEPTED[0] });
    await DiditSdk.shared.startVerification({ url: "about:blank" });

    expect(frames()).toHaveLength(0);
    expect(DiditSdk.shared.state).toBe("error");
  });

  it.each(REFUSED)("the modal itself refuses %s", (_name, url) => {
    const modal = new VerificationModal(undefined, {
      onClose: () => {},
      onCloseConfirmed: () => {},
      onMessage: () => {},
      onIframeLoad: () => {}
    });

    expect(() => modal.open(url)).toThrow("Invalid options: url must");
    expect(frames()).toHaveLength(0);
    expect(modal.isOpen()).toBe(false);
  });
});
