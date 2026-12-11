import { expect, test } from "@playwright/test";
import { retryUrl } from "../src/app/retry";

test.describe("Try again starts the lesson again with the voice that was chosen", () => {
  const page = "https://demo.test/nomi-whiteboard/lesson.html?gw=https%3A%2F%2Fgw.test%2Fdemo";

  test("the voice and the speech switch stay on the address", () => {
    const again = retryUrl(page, "how a cache works", "deepgram", true);
    expect(again.searchParams.get("voice")).toBe("deepgram");
    expect(again.searchParams.get("speech")).toBe("1");
    expect(again.searchParams.get("autostart")).toBe("1");
    expect(again.searchParams.get("topic")).toBe("how a cache works");
    expect(again.searchParams.get("gw")).toBe("https://gw.test/demo");
  });

  test("a lesson without the speech route does not ask for it, and a lesson with no voice leaves the address as it was", () => {
    const tavus = retryUrl(page, "x", "tavus", false);
    expect(tavus.searchParams.get("voice")).toBe("tavus");
    expect(tavus.searchParams.has("speech")).toBe(false);
    expect(retryUrl(`${page}&voice=browser`, "x", "none", false).searchParams.get("voice")).toBe("browser");
  });
});
