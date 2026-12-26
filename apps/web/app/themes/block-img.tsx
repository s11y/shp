import { createContext, useContext } from "react";
import type { BlockImage, ImageLayout } from "../../src/domain/section";
import { mediaPath } from "../storefront/media";

// Only the admin preview provides this: the files picked but not yet saved, by id.
export const PickedImageSrcs = createContext<Readonly<Record<string, string>>>({});

// The shape each layout draws at. CSS sets the actual size and crops to it.
const SIZES: Record<ImageLayout, { width: number; height: number }> = {
  thumb: { width: 96, height: 96 },
  card: { width: 640, height: 360 },
};

// An image on a block. Decorative: the text beside it is the accessible name.
export function BlockImg({ id, image, className }: { id: string; image: BlockImage; className: string }) {
  const picked = useContext(PickedImageSrcs)[id];
  return <img className={className} src={picked ?? mediaPath(image.key)} alt="" {...SIZES[image.layout]} loading="lazy" decoding="async" />;
}
