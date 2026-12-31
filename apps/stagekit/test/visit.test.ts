import { describe, expect, it } from "vitest";
import { visitOf } from "../src/domain/visit";
import { UA } from "./user-agents";

const visit = (userAgent: string, referer?: string, query = "") =>
  visitOf(new Request(`https://me.example/${query}`, { headers: { "user-agent": userAgent, ...(referer ? { referer } : {}) } }));

describe("流入元", () => {
  it.each([
    ["https://l.instagram.com/", "instagram"],
    ["https://l.threads.com/", "threads"],
    ["https://lm.facebook.com/", "facebook"],
    ["https://t.co/abc", "x"],
    ["android-app://com.twitter.android/", "x"],
    ["https://www.tiktok.com/", "tiktok"],
    ["https://www.youtube.com/", "youtube"],
    ["https://www.google.co.jp/", "google"],
    ["android-app://com.google.android.googlequicksearchbox/", "google"],
    ["https://search.yahoo.co.jp/", "yahoo"],
    ["https://www.bing.com/", "bing"],
    ["https://mail.google.com/", "other"],
    ["https://notx.com/", "other"],
    ["https://instagram.com.evil.example/", "other"],
    ["https://me.example/", "direct"],
    ["not a url", "direct"],
    [undefined, "direct"],
  ])("Referer %s は %s", (referer, source) => {
    expect(visit(UA.safariIos, referer).source).toBe(source);
  });

  it.each([
    ["instagramIos", "instagram"],
    ["threadsIos", "threads"],
    ["facebookAndroid", "facebook"],
    ["xIos", "x"],
    ["tiktokIos", "tiktok"],
    ["lineAndroid", "line"],
  ] as const)("Referer がなくても %s は %s", (name, source) => {
    expect(visit(UA[name]).source).toBe(source);
  });

  it.each([
    ["?utm_source=Instagram", undefined, "instagram"],
    ["?utm_source=ig", undefined, "instagram"],
    ["?utm_source=youtube", "https://t.co/a", "youtube"],
    ["?utm_source=newsletter", undefined, "other"],
    ["?utm_source=newsletter", "https://t.co/a", "x"],
    ["?utm_source=direct", undefined, "other"],
    ["?utm_source=", undefined, "direct"],
  ])("%s と Referer %s は %s", (query, referer, source) => {
    expect(visit(UA.safariIos, referer, query).source).toBe(source);
  });
});

describe("端末", () => {
  it.each([
    [UA.safariIos, "mobile"],
    [UA.chromeAndroid, "mobile"],
    [UA.lineAndroid, "mobile"],
    [UA.chromeDesktop, "desktop"],
    [UA.chromeAndroid.replace(" Mobile", ""), "tablet"],
    [UA.safariIos.replace("iPhone;", "iPad;"), "tablet"],
    ["", "desktop"],
  ])("%s は %s", (userAgent, device) => {
    expect(visit(userAgent).device).toBe(device);
  });
});
