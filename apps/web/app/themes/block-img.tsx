import { createContext, useContext } from "react";
import type { ImageLayout, StoredImage } from "../../src/domain/section";
import { mediaPath } from "../storefront/media";

// Only the admin preview provides this: the files picked but not yet saved, by id.
export const PickedImageSrcs = createContext<Readonly<Record<string, string>>>({});

// The shape each image draws at. CSS sets the actual size and crops to it. No layout is a slide.
const SIZES: Record<ImageLayout | "slide", { width: number; height: number }> = {
  thumb: { width: 96, height: 96 },
  card: { width: 640, height: 360 },
  slide: { width: 640, height: 640 },
};

export function BlockImg({
  id,
  image,
  className,
  // Empty is decorative: the text beside the image is the accessible name.
  alt = "",
  eager = false,
}: {
  id: string;
  image: StoredImage;
  className?: string;
  alt?: string;
  eager?: boolean;
}) {
  const picked = useContext(PickedImageSrcs)[id];
  return <img className={className} src={picked ?? mediaPath(image.key)} alt={alt} {...SIZES[image.layout ?? "slide"]} loading={eager ? undefined : "lazy"} decoding="async" />;
}
