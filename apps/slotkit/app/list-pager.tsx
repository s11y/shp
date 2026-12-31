import { Pager } from "@shp/ui";
import { Link, useSearchParams } from "react-router";
import { z } from "zod";
import type { Paged } from "../src/store";

/** The lists that share a screen. Each keeps its page in the query and its card's id under its own name. */
type ListName = "pages" | "polls" | "bookings";

const PageNumber = z.coerce.number().int().min(1).catch(1);

export const wantedPage = (request: Request, list: ListName) => PageNumber.parse(new URL(request.url).searchParams.get(list));

/** Leaves the other lists of the screen on their pages, and opens at the top of this one. */
export function ListPager({ list, at }: { list: ListName; at: Omit<Paged<unknown>, "items"> }) {
  const [params] = useSearchParams();
  const to = (page: number) => {
    const next = new URLSearchParams(params);
    next.set(list, String(page));
    return `?${next}#${list}`;
  };
  return <Pager page={at.page} pages={at.pages} link={(page, look) => <Link to={to(page)} {...look} />} />;
}
