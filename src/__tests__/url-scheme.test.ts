import { describe, it, expect, afterEach } from "@jest/globals";
import { DiditSdk } from "../DiditSdk";
import type { VerificationResult } from "../types";
afterEach(() => { DiditSdk.shared.onComplete = undefined; DiditSdk.reset(); });
describe("verification URL scheme", () => {
  it.each(["javascript:void(parent.x=1)//", " JaVaScRiPt:void(0)//", "java\nscript:void(0)//", "data:text/html,x", "blob:https://a.example/1", "http://shop.example/x", "/relative"])("refuses %j", async (url) => {
    const results: VerificationResult[] = [];
    DiditSdk.shared.onComplete = (r) => results.push(r);
    await DiditSdk.shared.startVerification({ url });
    expect(results.map((r) => r.type)).toEqual(["failed"]);
    expect(document.querySelector("iframe[src]")).toBeNull();
  });
  it.each(["https://verify.didit.me/session/t", "https://verify.customer.example/session/t", "http://localhost:4173/x"])("opens %s", async (url) => {
    const results: VerificationResult[] = [];
    DiditSdk.shared.onComplete = (r) => results.push(r);
    await DiditSdk.shared.startVerification({ url });
    expect(results).toEqual([]);
    expect(document.querySelector("iframe")?.getAttribute("src")).toContain(url);
  });
});
