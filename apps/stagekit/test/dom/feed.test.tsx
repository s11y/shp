import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { FeedArticles, FeedView } from "../../app/themes/feed";

const url = "https://blog.example/";
const draw = (feeds: Parameters<typeof FeedArticles>[0]["value"]) =>
  renderToStaticMarkup(
    <FeedArticles value={feeds}>
      <FeedView block={{ kind: "feed", id: "f", url, count: 1 }} className="" />
    </FeedArticles>,
  );

it("まだ保存していない URL は、保存すると出ると伝える", () => {
  expect(draw({})).toContain("保存すると記事が表示されます");
  expect(draw({ [url]: [] })).toBe("");
  expect(draw({ [url]: [{ title: "one", url }] })).toContain("one");
});
