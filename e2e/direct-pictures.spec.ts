import { expect, test } from "@playwright/test";
import { answer, CORS, type Handler } from "./support/mock-api";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const meta = (value: string) => ({ value });

const commons = (): unknown => ({
  query: {
    pages: [
      {
        index: 1,
        title: "File:Map of the Thirteen Colonies.png",
        imageinfo: [
          {
            mime: "image/png",
            width: 1200,
            height: 900,
            thumburl: "https://upload.wikimedia.org/thumb/colonies-960.png",
            thumbwidth: 960,
            descriptionurl: "https://commons.wikimedia.org/wiki/File:Map_of_the_Thirteen_Colonies.png",
            extmetadata: {
              LicenseShortName: meta("CC BY-SA 4.0"),
              Artist: meta('<a href="x">Jane Mapper</a>'),
            },
          },
        ],
      },
      {
        index: 2,
        title: "File:Nonfree.png",
        imageinfo: [
          {
            mime: "image/png",
            width: 1200,
            height: 900,
            descriptionurl: "https://commons.wikimedia.org/wiki/File:Nonfree.png",
            extmetadata: { LicenseShortName: meta("Fair use") },
          },
        ],
      },
    ],
  },
});

test.describe("direct pictures from Wikimedia, in the browser", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("finds a freely licensed picture and keeps the credit; parts come from two agreeing looks", async ({
    page,
  }) => {
    const seen: string[] = [];
    const wiki: Handler = ({ url }) => {
      seen.push(url);
      const host = new URL(url).host;
      if (host === "www.wikidata.org") return { status: 200, json: { search: [] } };
      return { status: 200, json: commons() };
    };
    await page.route(/(wikidata|commons)\.wikimedia\.org|www\.wikidata\.org/, async (route) => {
      const request = route.request();
      await answer(route, wiki({ url: request.url(), method: "GET", headers: {}, body: "" }));
    });
    await page.route("https://upload.wikimedia.org/**", (route) =>
      route.fulfill({ status: 200, headers: { ...CORS, "content-type": "image/png" }, body: PNG }),
    );
    let looks = 0;
    await page.route("https://api.anthropic.com/**", async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      looks += 1;
      const text = JSON.stringify({
        parts: [
          {
            name: "Virginia",
            at: [0.4, 0.6],
            region: [
              [0.3, 0.5],
              [0.5, 0.5],
              [0.4, 0.7],
            ],
          },
        ],
      });
      return route.fulfill({ status: 200, headers: CORS, json: { content: [{ type: "text", text }] } });
    });
    const reply = await page.evaluate(async () => {
      const path = "/src/direct/pictures.ts";
      const { WikimediaPictures } = (await import(path)) as typeof import("../src/direct/pictures");
      return new WikimediaPictures({ anthropicKey: "sk-ant-test" }).fetch({
        what: "Map of the Thirteen Colonies",
        parts: ["Virginia", "Narnia"],
      });
    });
    expect(reply?.credit).toBe("Jane Mapper, CC BY-SA 4.0, via Wikimedia Commons");
    expect(reply?.mime).toBe("image/png");
    expect(reply?.width).toBe(960);
    expect(reply?.data.length).toBeGreaterThan(10);
    expect(reply?.parts.map((p) => p.name)).toEqual(["Virginia"]);
    expect(reply?.missing).toEqual(["Narnia"]);
    expect(looks).toBe(2);
    expect(seen.every((url) => new URL(url).searchParams.get("origin") === "*")).toBe(true);
    expect(seen.some((url) => url.includes("Nonfree"))).toBe(false);
  });

  test("no picture found gives null, not an error", async ({ page }) => {
    await page.route(/wikimedia\.org|www\.wikidata\.org/, (route) =>
      route.fulfill({ status: 200, headers: CORS, json: { query: { pages: [] }, search: [] } }),
    );
    const reply = await page.evaluate(async () => {
      const path = "/src/direct/pictures.ts";
      const { WikimediaPictures } = (await import(path)) as typeof import("../src/direct/pictures");
      return new WikimediaPictures().fetch({ what: "zzzz nothing", parts: [] });
    });
    expect(reply).toBeNull();
  });
});
