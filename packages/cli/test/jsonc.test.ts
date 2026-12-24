import assert from "node:assert/strict";
import { test } from "node:test";
import { parseJsonc } from "../src/jsonc.ts";

test("comments and trailing commas go; comment-like text inside strings stays", () => {
  assert.deepEqual(parseJsonc('{ // c\n "a": "http://x/*y*/", /* b */ "b": [1, 2,], }'), { a: "http://x/*y*/", b: [1, 2] });
});
