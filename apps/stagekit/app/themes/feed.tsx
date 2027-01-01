import { createContext, useContext } from "react";
import type { FeedArticle } from "../../src/domain/feed";
import type { BlockOf } from "../../src/domain/section";

// The stored articles of each feed, by the URL of its block. They are not part of the sections.
export const FeedArticles = createContext<Readonly<Record<string, FeedArticle[]>>>({});

const dayName = (date: string) => date.split("-").map(Number).join("/");

// The newest articles, each a link. Only the admin preview has a URL whose feed has not been read yet.
export function FeedView({ block, className }: { block: BlockOf<"feed">; className: string }) {
  const articles = useContext(FeedArticles)[block.url];
  if (!articles) return <p className={`sk-feed sk-feed-unsaved ${className}`}>保存すると記事が表示されます</p>;
  if (articles.length === 0) return null;
  return (
    <ul className={`sk-feed ${className}`}>
      {articles.slice(0, block.count).map(({ title, url, date, image }, i) => (
        <li key={i}>
          <a href={url} rel="noopener noreferrer" data-stat={`link:${block.id}`}>
            {block.thumbnails && image ? <img src={image} alt="" width={96} height={54} loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : null}
            <span className="sk-feed-text">
              <span className="sk-feed-title">{title}</span>
              {date ? <time dateTime={date}>{dayName(date)}</time> : null}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
